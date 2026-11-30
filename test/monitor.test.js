import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { NasMonitor, testConnection, WIDGET_KEY } from '../src/monitor.js';
import { SCENE_TRIGGERS } from '../src/events.js';
import { NAS_FEATURE, nasIds } from '../src/devices/nas.js';
import { diskIds } from '../src/devices/disk.js';
import { TosAuthError, TosError, TosPermissionError } from '../src/tos/client.js';
import { createFakeClient, withDisk, withVolumeUsage } from './fixtures.js';

const CONFIG = normalizeConfig({ host: '192.168.1.50', username: 'admin', password: 'secret' });

function setup(config = CONFIG) {
  const gladys = createFakeGladys();
  const client = createFakeClient();
  const monitor = new NasMonitor(gladys, { createClient: () => client });
  monitor.configure(config);
  return { gladys, client, monitor };
}

const eventsOf = (gladys, key) => gladys.fake.sceneEvents.filter((event) => event.key === key);

test('a refresh publishes the devices, the states, the status and the transports', async () => {
  const { gladys, monitor } = setup();
  const snapshot = await monitor.refresh();
  assert.equal(gladys.fake.discoveredDevices.length, 4);
  const ids = nasIds(gladys, snapshot);
  assert.equal(gladys.fake.lastState(ids.feature(NAS_FEATURE.CPU_TEMPERATURE)), 48);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.equal(gladys.fake.transports.length, 4);
  assert.ok(gladys.fake.transports.every((entry) => entry.transport === 'local'));
  assert.ok(gladys.fake.widgetRefreshes.includes(WIDGET_KEY), 'the widget is nudged');
  assert.equal(gladys.fake.sceneEvents.length, 0, 'the first read is a baseline');
});

test('the devices are published again only when their structure changes', async () => {
  const { gladys, client, monitor } = setup();
  await monitor.refresh();
  await monitor.refresh();
  const publications = () =>
    gladys.fake.requests.filter((r) => r.path.endsWith('/discovered_device')).length;
  assert.equal(publications(), 1);
  const raw = client.raw;
  client.raw = { ...raw, diskStatus: { ...raw.diskStatus, data: raw.diskStatus.data.slice(0, 1) } };
  await monitor.refresh();
  assert.equal(publications(), 2);
});

test('only the changed states are sent again', async () => {
  const { gladys, client, monitor } = setup();
  await monitor.refresh();
  const sent = gladys.fake.states.length;
  await monitor.refresh();
  assert.equal(gladys.fake.states.length, sent, 'nothing changed, nothing sent');
  client.raw = withDisk(client.raw, '/dev/sda', { temperature: '39°C' });
  await monitor.refresh();
  assert.equal(gladys.fake.states.length, sent + 1);
});

test('a drive that becomes faulty fires disk_problem once', async () => {
  const { gladys, client, monitor } = setup();
  const snapshot = await monitor.refresh();
  client.raw = withDisk(client.raw, '/dev/sdb', { status: 3 });
  await monitor.refresh();
  await monitor.refresh();
  const events = eventsOf(gladys, SCENE_TRIGGERS.DISK_PROBLEM);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].data, {
    device: diskIds(gladys, snapshot, snapshot.disks[1]).device,
    disk_name: 'Disk 2',
    disk_model: 'ST4000VN008',
    status_code: 3,
  });
});

test('disk_overheating fires on the threshold, once, with a hysteresis', async () => {
  const { gladys, client, monitor } = setup(
    normalizeConfig({ ...CONFIG, overheat_protection: false }),
  );
  await monitor.refresh();
  const temperatures = ['55°C', '54°C', '56°C', '51°C', '55°C'];
  for (const temperature of temperatures) {
    client.raw = withDisk(client.raw, '/dev/sda', { temperature });
    await monitor.refresh();
  }
  const events = eventsOf(gladys, SCENE_TRIGGERS.DISK_OVERHEATING);
  // 55 fires, 54 and 56 stay hot (within 3 °C), 51 re-arms, 55 fires again.
  assert.equal(events.length, 2);
  assert.equal(events[0].data.temperature, 55);
  assert.equal(events[0].data.threshold, 55);
  assert.equal(events[0].data.disk_name, 'Disk 1');
});

test('volume_almost_full fires when a volume crosses the configured usage', async () => {
  const { gladys, client, monitor } = setup();
  await monitor.refresh();
  client.raw = withVolumeUsage(client.raw, 91);
  await monitor.refresh();
  client.raw = withVolumeUsage(client.raw, 92);
  await monitor.refresh();
  const events = eventsOf(gladys, SCENE_TRIGGERS.VOLUME_ALMOST_FULL);
  assert.equal(events.length, 1);
  assert.equal(events[0].data.volume_name, 'Volume 1');
  assert.equal(events[0].data.usage, 91);
  assert.equal(events[0].data.free_gb, 90);
});

test('the NAS is offline after two failed reads, then back online', async () => {
  const { gladys, client, monitor } = setup();
  await monitor.refresh();
  client.failure = new TosError('NAS unreachable (EHOSTUNREACH)');
  await assert.rejects(monitor.refresh());
  assert.equal(
    eventsOf(gladys, SCENE_TRIGGERS.NAS_OFFLINE).length,
    0,
    'one failure is not an outage',
  );
  await assert.rejects(monitor.refresh());
  await assert.rejects(monitor.refresh());
  const offline = eventsOf(gladys, SCENE_TRIGGERS.NAS_OFFLINE);
  assert.equal(offline.length, 1, 'one event per outage');
  assert.equal(offline[0].data.host, '192.168.1.50');
  assert.equal(offline[0].data.nas_name, 'TerraMaster F4-424');
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.ok(gladys.fake.transports.at(-1).transport === 'unreachable');
  assert.deepEqual(monitor.summary(), { reachable: false });

  client.failure = null;
  await monitor.refresh();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.NAS_ONLINE).length, 1);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.ok(gladys.fake.transports.at(-1).transport === 'local');
});

test('refused credentials are reported, without an offline event', async () => {
  const { gladys, client, monitor } = setup();
  await monitor.refresh();
  client.failure = new TosAuthError('Login refused');
  await assert.rejects(monitor.refresh());
  await assert.rejects(monitor.refresh());
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /refused/);
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.NAS_OFFLINE).length, 0);
});

test('the overheating protection puts a manual fan back to automatic', async () => {
  const { client, monitor } = setup();
  client.raw = withDisk(
    {
      ...client.raw,
      hardware: { code: true, data: { fan: { is_auto: false, level: 0 }, buzzer: true } },
    },
    '/dev/sda',
    { temperature: '57°C' },
  );
  const snapshot = await monitor.refresh();
  assert.deepEqual(client.writes, [{ fan: { is_auto: true, level: -1 }, buzzer: true }]);
  assert.equal(snapshot.fanMode, 'auto');
});

test('the overheating protection can be switched off', async () => {
  const { client, monitor } = setup(normalizeConfig({ ...CONFIG, overheat_protection: false }));
  client.raw = withDisk(
    { ...client.raw, hardware: { code: true, data: { fan: { is_auto: false, level: 0 } } } },
    '/dev/sda',
    { temperature: '57°C' },
  );
  await monitor.refresh();
  assert.deepEqual(client.writes, []);
});

test('setFanMode writes the whole hardware object back and refreshes', async () => {
  const { gladys, client, monitor } = setup();
  await monitor.refresh();
  assert.equal(await monitor.setFanMode('full'), 'full');
  assert.deepEqual(client.writes.at(-1), {
    fan: { is_auto: false, level: 8 },
    stand_by: 30,
    buzzer: true,
  });
  const fanMode = nasIds(gladys, monitor.snapshot).feature(NAS_FEATURE.FAN_MODE);
  assert.equal(
    gladys.fake.states.findLast((s) => s.device_feature_external_id === fanMode).text,
    'full',
  );
  await assert.rejects(monitor.setFanMode('turbo'), /Unknown fan mode/);
});

test('setFanMode explains that a non-administrator cannot change the fan', async () => {
  const { client, monitor } = setup();
  client.setHardware = async () => {
    throw new TosPermissionError('/v2/hardware/set: not permitted');
  };
  await assert.rejects(monitor.setFanMode('auto'), /administrator/);
});

test('an unconfigured monitor says so and does not loop', async () => {
  const gladys = createFakeGladys();
  const monitor = new NasMonitor(gladys, { createClient: () => assert.fail('no client') });
  monitor.configure(normalizeConfig());
  await monitor.start();
  assert.equal(monitor.timer, null);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  await assert.rejects(monitor.refresh(), /not configured/);
});

test('start reads now, then every poll_frequency seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { client, monitor } = setup(normalizeConfig({ ...CONFIG, poll_frequency: 120 }));
  let reads = 0;
  const cpu = client.cpu;
  client.cpu = async () => {
    reads += 1;
    return cpu();
  };
  await monitor.start();
  assert.equal(reads, 1);
  t.mock.timers.tick(120_000);
  await monitor.inflight;
  assert.equal(reads, 2);
  monitor.stop();
  t.mock.timers.tick(120_000);
  assert.equal(reads, 2, 'stopped');
});

test('the test_connection action reports the model, a refused login or no answer', async () => {
  const { client, monitor } = setup();
  assert.match((await testConnection(monitor, CONFIG)).en, /F4-424/);
  client.failure = new TosAuthError('refused');
  assert.match((await testConnection(monitor, CONFIG)).fr, /refusé/);
  client.failure = new TosError('down');
  assert.match((await testConnection(monitor, CONFIG)).en, /does not answer/);
  assert.match((await testConnection(monitor, normalizeConfig())).en, /Fill in/);
});
