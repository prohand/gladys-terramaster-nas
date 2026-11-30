import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import {
  decryptBody,
  deriveKey,
  encryptBody,
  rsaEncrypt,
  salt,
  securityCode,
} from '../src/tos/crypto.js';
import { TosAuthError, TosClient, TosError, TosPermissionError } from '../src/tos/client.js';
import {
  buildSnapshot,
  fanModeOf,
  latestSample,
  nasIdentity,
  parseSize,
  parseSizeString,
  parseTemperature,
  resolveName,
} from '../src/tos/models.js';
import { createFakeTos, rawAnswers } from './fixtures.js';

const PEM = '-----BEGIN RSA PUBLIC KEY-----\nMIIBCgKCAQEA\n-----END RSA PUBLIC KEY-----\n';

// --- crypto -------------------------------------------------------------------

test('the salt splices the UTC hour, then the 10-minute bucket, into the PEM', () => {
  // 20:47 UTC -> hour 20 at index 20, then bucket 40 at index 40.
  const date = 'Mon, 30 Nov 2026 20:47:12 GMT';
  const once = `${PEM.slice(0, 20)}20${PEM.slice(20)}`;
  assert.equal(salt(PEM, date), `${once.slice(0, 40)}40${once.slice(40)}`);
});

test('the salt reads the hour in UTC whatever the offset of the Date header', () => {
  assert.equal(
    salt(PEM, 'Mon, 30 Nov 2026 21:47:12 +0100'),
    salt(PEM, 'Mon, 30 Nov 2026 20:47:12 GMT'),
  );
  assert.throws(() => salt(PEM, 'not a date'), /Invalid server date/);
});

test('the AES key is the hex MD5 of the salt, taken as 32 ASCII bytes', () => {
  const date = 'Mon, 30 Nov 2026 03:05:00 GMT';
  const key = deriveKey(PEM, date);
  assert.equal(key.length, 32);
  assert.equal(key.toString('utf8'), createHash('md5').update(salt(PEM, date)).digest('hex'));
});

test('a body survives the AES-256-GCM envelope', () => {
  const key = deriveKey(PEM, 'Mon, 30 Nov 2026 03:05:00 GMT');
  const payload = encryptBody('{"fan":{"is_auto":true}}', key);
  assert.match(payload, /^[0-9a-f]+$/);
  // iv (12) + ciphertext (24) + tag (16), in hex.
  assert.equal(payload.length, (12 + 24 + 16) * 2);
  assert.equal(decryptBody(payload, key), '{"fan":{"is_auto":true}}');
});

test('X-Security-Code is the base64 of the Date header', () => {
  assert.equal(
    Buffer.from(securityCode('Mon, 30 Nov 2026 03:05:00 GMT'), 'base64').toString(),
    'Mon, 30 Nov 2026 03:05:00 GMT',
  );
});

test('the password is one base64 RSA block, and too long a password is refused', () => {
  const { publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });
  assert.equal(Buffer.from(rsaEncrypt(publicKey, 'secret'), 'base64').length, 256);
  assert.throws(() => rsaEncrypt(publicKey, 'x'.repeat(246)), /longer than 245 bytes/);
});

// --- client -------------------------------------------------------------------

const clientFor = (server, overrides = {}) =>
  new TosClient({
    host: '192.168.1.50',
    username: 'admin',
    password: 'secret',
    fetch: server.fetch,
    ...overrides,
  });

test('the client logs in on the first read and sends the CSRF token on every request', async () => {
  const server = createFakeTos();
  const client = clientFor(server);
  const answer = await client.temperature();
  assert.equal(answer.data.fan_speed, 1250);
  assert.equal(server.sessions, 1, 'one login');
  const reads = server.requests.filter((r) => r.path === '/v2/resource/temperature');
  assert.equal(reads.length, 2, 'refused once, then read again after the login');
  assert.equal(reads.at(-1).headers['X-Csrf-Token'], 'csrf-123');
  assert.equal(server.requests[0].headers.Referer, 'http://192.168.1.50:8181/tos/');
});

test('concurrent reads share one login', async () => {
  const server = createFakeTos();
  const client = clientFor(server);
  await Promise.all([client.cpu(), client.memory(), client.system()]);
  assert.equal(server.sessions, 1);
});

test('an expired session is renewed transparently', async () => {
  const server = createFakeTos();
  const client = clientFor(server);
  await client.cpu();
  server.expireSession();
  const answer = await client.cpu();
  assert.equal(answer.code, true);
  assert.equal(server.sessions, 2);
});

test('a wrong password is a TosAuthError', async () => {
  const server = createFakeTos();
  const client = clientFor(server, { password: 'wrong' });
  await assert.rejects(client.cpu(), TosAuthError);
});

test('the hardware settings go out encrypted, whole', async () => {
  const server = createFakeTos();
  const client = clientFor(server);
  const hardware = { fan: { is_auto: false, level: 8 }, stand_by: 30, buzzer: true };
  await client.setHardware(hardware);
  assert.deepEqual(server.hardwareWrites, [hardware]);
  const write = server.requests.find((r) => r.path === '/v2/hardware/set');
  assert.ok(write.headers['X-Security-Code'], 'the envelope carries X-Security-Code');
});

test('a non-administrator changing the hardware gets a TosPermissionError', async () => {
  const server = createFakeTos({ username: 'viewer' });
  const client = clientFor(server, { username: 'viewer' });
  await client.cpu();
  await assert.rejects(
    client.setHardware({ fan: { is_auto: true, level: -1 } }),
    TosPermissionError,
  );
  assert.equal(server.sessions, 1, 'a permission problem is not a session problem');
});

test('an unreachable NAS and a non-TOS answer are TosErrors', async () => {
  const down = clientFor(
    {
      fetch: async () => {
        throw new TypeError('fetch failed', { cause: { code: 'EHOSTUNREACH' } });
      },
    },
    {},
  );
  await assert.rejects(
    down.cpu(),
    (err) => err instanceof TosError && /EHOSTUNREACH/.test(err.message),
  );

  const notTos = clientFor({ fetch: async () => new Response('<html></html>', { status: 200 }) });
  await assert.rejects(notTos.cpu(), /unexpected answer/);
});

test('an IPv6 address is bracketed in the URL', () => {
  assert.equal(
    new TosClient({ host: 'fe80::1', username: 'a', password: 'b' }).baseUrl,
    'http://[fe80::1]:8181',
  );
});

// --- models -------------------------------------------------------------------

test('the TOS value formats are parsed', () => {
  assert.equal(parseTemperature('44°C/111°F'), 44);
  assert.equal(parseTemperature(41.5), 41.5);
  assert.equal(parseTemperature('42'), 42);
  assert.equal(parseTemperature('n/a'), null);
  assert.equal(parseSize({ value: 2, unit: 'KB' }), 2048);
  assert.equal(parseSize({ value: 1, unit: 'XB' }), null);
  assert.equal(parseSizeString('4096.0 MB'), 4096 * 1024 ** 2);
  assert.equal(parseSizeString(null), null);
  assert.equal(
    latestSample([
      [0, 1],
      [1, '7.5'],
    ]),
    7.5,
    'the LAST sample is the current one',
  );
  assert.equal(latestSample([]), null);
  assert.equal(resolveName('${global,storagepool}1'), 'Storage Pool 1');
  assert.equal(resolveName('${global,raid_group}2'), 'Raid Group 2');
  assert.equal(resolveName('', 'vol1'), 'vol1');
});

test('the fan mode trusts is_auto before the level', () => {
  assert.equal(fanModeOf({ is_auto: true, level: 4 }), 'auto');
  assert.equal(fanModeOf({ is_auto: false, level: 0 }), 'low');
  assert.equal(fanModeOf({ is_auto: false, level: 4 }), 'medium');
  assert.equal(fanModeOf({ is_auto: false, level: 8 }), 'full');
  assert.equal(fanModeOf(undefined), null);
});

test('the snapshot gathers every endpoint', () => {
  const snapshot = buildSnapshot(rawAnswers(), '192.168.1.50');
  assert.equal(snapshot.identity, '6cbfb5000001', 'MAC of the first interface by name');
  assert.equal(snapshot.model, 'F4-424');
  assert.equal(snapshot.tosVersion, '6.0.794');
  assert.equal(snapshot.uptimeSeconds, 864000);
  assert.equal(snapshot.fanMode, 'auto');
  assert.equal(snapshot.fanRpm, 1250);
  assert.equal(snapshot.cpuTemperature, 48);
  assert.equal(snapshot.systemTemperature, 41);
  assert.equal(snapshot.cpuPercent, 12.5);
  assert.equal(snapshot.memoryPercent, 31.2);
  assert.equal(snapshot.memoryTotal, 8192 * 1024 ** 2);
  assert.equal(snapshot.disks.length, 2, 'the empty bay is not a drive');
  assert.deepEqual(
    snapshot.disks.map((d) => [d.name, d.serial, d.model, d.temperature, d.healthy]),
    [
      ['Disk 1', 'ZL2ABC01', 'ST4000VN008', 38, true],
      ['Disk 2', 'ZL2ABC02', 'ST4000VN008', 40, true],
    ],
  );
  assert.equal(snapshot.maxDiskTemperature, 40);
  assert.equal(snapshot.volumes.length, 1);
  assert.equal(snapshot.volumes[0].name, 'Volume 1');
  assert.equal(snapshot.volumes[0].usage, 60);
});

test('a firmware that leaves fields out still gives a snapshot', () => {
  const empty = { code: true, data: null };
  const raw = Object.fromEntries(Object.keys(rawAnswers()).map((key) => [key, empty]));
  const snapshot = buildSnapshot(raw, 'NAS.local');
  assert.equal(snapshot.identity, 'nas.local', 'no MAC: the configured host');
  assert.equal(snapshot.fanMode, null);
  assert.equal(snapshot.cpuPercent, null);
  assert.deepEqual(snapshot.disks, []);
  assert.deepEqual(snapshot.volumes, []);
  assert.equal(snapshot.maxDiskTemperature, null);
});

test('the NAS identity does not depend on the order of the interfaces', () => {
  const a = [
    { name: 'eth1', mac: '000000000002' },
    { name: 'eth0', mac: '000000000001' },
  ];
  assert.equal(nasIdentity(a, 'h'), nasIdentity([...a].reverse(), 'h'));
});
