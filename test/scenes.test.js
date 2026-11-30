import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { SCENE_TRIGGERS } from '../src/events.js';
import { NasMonitor } from '../src/monitor.js';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { TosError } from '../src/tos/client.js';
import { createFakeClient, withDisk, withVolumeUsage } from './fixtures.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const CONFIG = normalizeConfig({ host: '192.168.1.50', username: 'admin', password: 'secret' });

const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function setup() {
  const gladys = createFakeGladys();
  const client = createFakeClient();
  const monitor = new NasMonitor(gladys, { createClient: () => client });
  monitor.configure(CONFIG);
  return { gladys, client, monitor };
}

test('every trigger is really fired, with only the keys it declares', async () => {
  const { gladys, client, monitor } = setup();
  await monitor.refresh();
  client.raw = withVolumeUsage(
    withDisk(withDisk(client.raw, '/dev/sda', { status: 1 }), '/dev/sdb', { temperature: '60°C' }),
    95,
  );
  await monitor.refresh();
  client.failure = new TosError('down');
  await monitor.refresh().catch(() => {});
  await monitor.refresh().catch(() => {});
  client.failure = null;
  await monitor.refresh();

  const fired = new Set(gladys.fake.sceneEvents.map((event) => event.key));
  for (const key of Object.values(SCENE_TRIGGERS)) {
    assert.ok(fired.has(key), `trigger "${key}" was never fired`);
  }
  const devices = new Set(gladys.fake.discoveredDevices.map((device) => device.external_id));
  for (const { key, data } of gladys.fake.sceneEvents) {
    const trigger = declarationOf('scene_triggers', key);
    assert.ok(trigger, `trigger "${key}" is not declared`);
    // The core keeps the `fields` keys (filters) and the `variables` keys
    // (exposed to the scene): any other key would be silently dropped.
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    for (const [dataKey, value] of Object.entries(data)) {
      assert.ok(declared.includes(dataKey), `${key}: data.${dataKey} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${dataKey}`);
    }
    // A `"source": "devices"` filter stores a device external_id.
    assert.ok(devices.has(data.device), `${key}: data.device is not one of our devices`);
  }
});

test('set_fan_mode changes the fan and returns the declared output', async () => {
  const { client, monitor } = setup();
  await monitor.refresh();
  const outputs = await SCENE_ACTIONS.set_fan_mode(monitor, { fields: { mode: 'medium' } });
  assert.deepEqual(outputs, { fan_mode: 'medium' });
  assert.deepEqual(client.writes.at(-1).fan, { is_auto: false, level: 4 });
  const declared = keysOf(declarationOf('scene_actions', 'set_fan_mode').outputs);
  assert.deepEqual(Object.keys(outputs), declared);
  const modes = declarationOf('scene_actions', 'set_fan_mode').fields[0].options.map(
    (o) => o.value,
  );
  assert.deepEqual(modes, ['auto', 'low', 'medium', 'full']);
});

test('refresh_nas returns a summary made of declared scalar outputs', async () => {
  const { monitor } = setup();
  const outputs = await SCENE_ACTIONS.refresh_nas(monitor, { fields: {} });
  assert.deepEqual(outputs, {
    reachable: true,
    unhealthy_disks: 0,
    cpu_usage: 12.5,
    memory_usage: 31.2,
    max_disk_temperature: 40,
    max_volume_usage: 60,
    fan_mode: 'auto',
  });
  const declared = keysOf(declarationOf('scene_actions', 'refresh_nas').outputs);
  for (const key of Object.keys(outputs)) {
    assert.ok(declared.includes(key), `output "${key}" is not declared, the core would drop it`);
  }
});

test('refresh_nas reports an unreachable NAS through its output, without failing', async () => {
  // A scene action is never a condition: the scene author gates on the output.
  const { client, monitor } = setup();
  client.failure = new TosError('down');
  assert.deepEqual(await SCENE_ACTIONS.refresh_nas(monitor, { fields: {} }), { reachable: false });
});
