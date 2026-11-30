// -----------------------------------------------------------------------------
// Test fixtures: TOS answers shaped like the captures of the Home Assistant
// integration, a fake TOS client for the monitor, and a fake TOS web server
// (a `fetch` implementation) for the client. Nothing touches the network.
// -----------------------------------------------------------------------------

import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { decryptBody, deriveKey } from '../src/tos/crypto.js';

const ok = (data) => ({ is_login: true, code: true, msg: 'success', code_num: 0, data });

/** Raw answers of a healthy 4-bay NAS, one per endpoint of the client. */
export function rawAnswers(overrides = {}) {
  return {
    hardware: ok({ fan: { is_auto: true, level: 4 }, stand_by: 30, buzzer: true }),
    temperature: ok({
      fan_speed: 1250,
      cpu_temperature: '48°C/118°F',
      sys_temperature: '41°C/105°F',
    }),
    diskStatus: ok([
      {
        name: 'Disk 1',
        device: '/dev/sda',
        slot: 1,
        serial: 'ZL2ABC01',
        temperature: '38°C/100°F',
        power_on_hours: 12000,
        status: 0,
      },
      {
        name: 'Disk 2',
        device: '/dev/sdb',
        slot: 2,
        serial: 'ZL2ABC02',
        temperature: '40°C/104°F',
        power_on_hours: 11000,
        status: 0,
      },
      { name: 'unknown disk', device: '/dev/sdc', slot: 3, status: 0 },
    ]),
    diskList: ok([
      { device: '/dev/sda', model: 'ST4000VN008' },
      { device: '/dev/sdb', model: 'ST4000VN008' },
    ]),
    overview: ok({ model: 'F4-424', device_name: null, slot_data: [] }),
    volumes: ok({
      'a1b2c3d4-0001': {
        show_name: '${global,volume}1',
        name: 'vol1',
        total: { value: 1000, unit: 'GB' },
        used: { value: 600, unit: 'GB' },
        available: { value: 400, unit: 'GB' },
        usage: 60,
      },
    }),
    processor: ok({ Processor: 'Intel N95' }),
    cpu: ok({
      cpu: [
        [0, 5],
        [1, 12.5],
      ],
      cpu0: [[0, 10]],
    }),
    memory: ok({
      RealtimeUsage: {
        mem: [
          [0, 30],
          [1, 31.2],
        ],
      },
      Memory: { used: '2496.0 MB', total: '8192.0 MB' },
    }),
    network: ok([
      {
        eth: 'eth1',
        ipaddress: '',
        mac: '6C:BF:B5:00:00:02',
        speed: '0 Mbps',
        ip4_gw_state: false,
      },
      {
        eth: 'eth0',
        ipaddress: '192.168.1.50',
        mac: '6C:BF:B5:00:00:01',
        speed: '2500 Mbps',
        ip4_gw_state: true,
      },
    ]),
    system: ok([
      { label: ['TOSversion'], value: '6.0.794' },
      { label: ['startTime'], value: '864000' },
    ]),
    ...overrides,
  };
}

/** Change one disk of the raw answers (by device node). */
export function withDisk(raw, device, changes) {
  return {
    ...raw,
    diskStatus: ok(
      raw.diskStatus.data.map((disk) => (disk.device === device ? { ...disk, ...changes } : disk)),
    ),
  };
}

/** Change the usage of the volume of the raw answers. */
export function withVolumeUsage(raw, usage) {
  const [[uuid, volume]] = Object.entries(raw.volumes.data);
  return {
    ...raw,
    volumes: ok({
      [uuid]: {
        ...volume,
        usage,
        used: { value: usage * 10, unit: 'GB' },
        available: { value: 1000 - usage * 10, unit: 'GB' },
      },
    }),
  };
}

/**
 * Fake TosClient for the monitor: serves `raw` (editable), records the
 * hardware writes, and fails every call while `failure` is set.
 */
export function createFakeClient(raw = rawAnswers()) {
  const client = {
    raw,
    failure: null,
    writes: [],
    logins: 0,
    async login() {
      if (client.failure) throw client.failure;
      client.logins += 1;
    },
    async setHardware(hardware) {
      if (client.failure) throw client.failure;
      client.writes.push(hardware);
      client.raw = { ...client.raw, hardware: ok(hardware) };
      return ok(null);
    },
  };
  for (const name of Object.keys(raw)) {
    client[name] = async () => {
      if (client.failure) throw client.failure;
      return client.raw[name];
    };
  }
  return client;
}

/**
 * Fake TOS web server behind a `fetch` implementation: hands out the RSA key,
 * the Date and the CSRF cookie on every answer, checks the encrypted login
 * like TOS, and refuses the reads without a session.
 */
export function createFakeTos({ username = 'admin', password = 'secret', date } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });
  const serverDate = date ?? 'Mon, 30 Nov 2026 20:47:12 GMT';
  const server = {
    requests: [],
    sessions: 0,
    loggedIn: false,
    answers: rawAnswers(),
    hardwareWrites: [],
    // Set to make the next reads answer "please login" (expired session).
    expireSession() {
      server.loggedIn = false;
    },
  };
  const routes = {
    '/v2/hardware/': 'hardware',
    '/v2/resource/temperature': 'temperature',
    '/v2/disk/GetDiskStatus': 'diskStatus',
    '/v2/disk/GetDiskListData': 'diskList',
    '/v2/disk/GetOverview': 'overview',
    '/v2/storage/list/volume': 'volumes',
    '/v2/systemStatus/NasProcessorInfo': 'processor',
    '/v2/systemStatus/CPUMonitor': 'cpu',
    '/v2/systemStatus/MemoryMonitor': 'memory',
    '/v2/networkSet/GetInterfaceList': 'network',
    '/v2/system/board/system': 'system',
  };

  const answer = (status, body, cookies = []) => {
    const headers = new Headers({
      'x-rsa-token': Buffer.from(publicKey).toString('base64'),
      date: serverDate,
      'content-type': 'application/json',
    });
    headers.append('set-cookie', 'X-Csrf-Token=csrf-123; Path=/');
    for (const cookie of cookies) {
      headers.append('set-cookie', cookie);
    }
    return new Response(JSON.stringify(body), { status, headers });
  };

  // PKCS#1 v1.5 unpadding by hand: some Node releases refuse privateDecrypt
  // with RSA_PKCS1_PADDING.
  const decryptPassword = (base64) => {
    const block = privateDecrypt(
      { key: privateKey, padding: constants.RSA_NO_PADDING },
      Buffer.from(base64, 'base64'),
    );
    return block.subarray(block.indexOf(0, 2) + 1).toString('utf8');
  };

  const decrypt = (init) => {
    const { enc } = JSON.parse(init.body);
    const sentDate = Buffer.from(init.headers['X-Security-Code'], 'base64').toString('utf8');
    return JSON.parse(decryptBody(enc, deriveKey(publicKey, sentDate)));
  };

  const hasSession = (init) =>
    server.loggedIn &&
    init.headers['X-Csrf-Token'] === 'csrf-123' &&
    String(init.headers.Cookie ?? '').includes(`session=s${server.sessions}`);

  server.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    server.requests.push({ method: init.method, path, headers: init.headers });
    if (path === '/v2/login/state') {
      return answer(403, { code: false, code_num: 117, msg: 'please login' });
    }
    if (path === '/v2/login') {
      const body = decrypt(init);
      if (body.username !== username || decryptPassword(body.password) !== password) {
        return answer(200, { code: false, code_num: 5, msg: 'wrong password' });
      }
      server.sessions += 1;
      server.loggedIn = true;
      return answer(200, { code: true, code_num: 0, data: {} }, [
        `session=s${server.sessions}; Path=/; HttpOnly`,
      ]);
    }
    if (!hasSession(init)) {
      return answer(200, { code: false, code_num: 117, msg: 'please login' });
    }
    if (path === '/v2/hardware/set') {
      const hardware = decrypt(init);
      if (username !== 'admin') {
        return answer(200, { code: false, code_num: 90, msg: 'not permitted' });
      }
      server.hardwareWrites.push(hardware);
      return answer(200, { code: true, code_num: 0, data: null });
    }
    const route = routes[path];
    if (!route) {
      return answer(404, { code: false, code_num: 404, msg: 'not found' });
    }
    return answer(200, server.answers[route]);
  };
  return server;
}
