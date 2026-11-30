import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  buildDiscoveredDevices,
  buildStates,
  devicesSignature,
  isFanModeFeature,
} from '../src/devices/index.js';
import { NAS_FEATURE, nasIds } from '../src/devices/nas.js';
import { diskIds } from '../src/devices/disk.js';
import { buildSnapshot } from '../src/tos/models.js';
import { rawAnswers, withDisk } from './fixtures.js';

const gladys = createFakeGladys();
const snapshot = buildSnapshot(rawAnswers(), '192.168.1.50');

test('the snapshot gives the NAS, one device per drive and one per volume', () => {
  const devices = buildDiscoveredDevices(gladys, snapshot);
  assert.deepEqual(
    devices.map((device) => device.name),
    [
      'TerraMaster F4-424',
      'TerraMaster F4-424 – Disk 1',
      'TerraMaster F4-424 – Disk 2',
      'TerraMaster F4-424 – Volume 1',
    ],
  );
  assert.deepEqual(buildDiscoveredDevices(gladys, null), [], 'nothing before the first read');
});

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks the payload like the host API does: external_id
  // prefix, known category/type/unit, the NOT NULL feature columns... A
  // refusal is a 400 for the WHOLE list.
  const fresh = createFakeGladys();
  await fresh.publishDiscoveredDevices(buildDiscoveredDevices(fresh, snapshot));
  assert.equal(fresh.fake.discoveredDevices.length, 4);
});

test('every feature carries the columns Gladys needs to create it', () => {
  // Gladys stores these columns NOT NULL: a missing one fails only when the
  // user clicks "Add" (HTTP 422 "t_device_feature.min cannot be null").
  for (const device of buildDiscoveredDevices(gladys, snapshot)) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name ?? feature.external_id}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
      assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('no device is polled by Gladys: the monitor runs its own loop', () => {
  for (const device of buildDiscoveredDevices(gladys, snapshot)) {
    assert.equal(device.poll_frequency, undefined, `${device.name}: polled for nothing`);
  }
});

test('the external ids rest on platform ids: MAC, drive serial, volume uuid', () => {
  const [nas, disk1, , volume] = buildDiscoveredDevices(gladys, snapshot);
  assert.equal(nas.external_id, gladys.externalIds('nas', '6cbfb5000001').device);
  assert.equal(disk1.external_id, gladys.externalIds('disk', 'ZL2ABC01').device);
  assert.equal(
    volume.external_id,
    gladys.externalIds('volume', '6cbfb5000001-a1b2c3d4-0001').device,
  );
  const ids = buildDiscoveredDevices(gladys, snapshot).map((d) => d.external_id);
  assert.equal(new Set(ids).size, ids.length, 'unique');
});

test('a drive without serial number is keyed on the NAS and its device node', () => {
  const raw = withDisk(rawAnswers(), '/dev/sdb', { serial: '' });
  const noSerial = buildSnapshot(raw, '192.168.1.50');
  assert.equal(
    diskIds(gladys, noSerial, noSerial.disks[1]).device,
    gladys.externalIds('disk', '6cbfb5000001-sdb').device,
  );
});

test('the fan mode is a text/select feature with the four TOS presets', () => {
  const [nas] = buildDiscoveredDevices(gladys, snapshot);
  const fan = nas.features.find((f) => f.external_id.endsWith(':fan-mode'));
  assert.equal(fan.read_only, false);
  assert.deepEqual(
    fan.supported_options.map((option) => option.value),
    ['auto', 'low', 'medium', 'full'],
  );
  assert.ok(isFanModeFeature(gladys, fan.external_id));
  assert.ok(!isFanModeFeature(gladys, nasIds(gladys, snapshot).feature(NAS_FEATURE.CPU_USAGE)));
  assert.ok(!isFanModeFeature(gladys, 'ext:other:nas:x:fan-mode'));
});

test('Gladys accepts the states, which only reference published features', async () => {
  const fresh = createFakeGladys();
  const states = buildStates(fresh, snapshot);
  await fresh.publishStates(states);
  const featureIds = new Set(
    buildDiscoveredDevices(fresh, snapshot).flatMap((d) => d.features.map((f) => f.external_id)),
  );
  for (const state of states) {
    assert.ok(featureIds.has(state.device_feature_external_id), state.device_feature_external_id);
  }
  const ids = nasIds(fresh, snapshot);
  assert.equal(fresh.fake.lastState(ids.feature(NAS_FEATURE.CPU_USAGE)), 12.5);
  assert.equal(fresh.fake.lastState(ids.feature(NAS_FEATURE.UPTIME)), 10, '864000 s = 10 days');
  const disk1 = diskIds(fresh, snapshot, snapshot.disks[0]);
  assert.equal(fresh.fake.lastState(disk1.feature('problem')), 0);
  assert.equal(fresh.fake.lastState(disk1.feature('temperature')), 38);
});

test('a faulty drive publishes its problem flag', () => {
  const faulty = buildSnapshot(withDisk(rawAnswers(), '/dev/sda', { status: 2 }), '192.168.1.50');
  const disk1 = diskIds(gladys, faulty, faulty.disks[0]);
  const problem = buildStates(gladys, faulty).find(
    (s) => s.device_feature_external_id === disk1.feature('problem'),
  );
  assert.equal(problem.state, 1);
});

test('the structure signature changes with the devices, not with the values', () => {
  const before = devicesSignature(buildDiscoveredDevices(gladys, snapshot));
  const hotter = buildSnapshot(withDisk(rawAnswers(), '/dev/sda', { temperature: '50°C' }), 'h');
  assert.equal(devicesSignature(buildDiscoveredDevices(gladys, hotter)), before);
  const raw = rawAnswers();
  const oneDisk = buildSnapshot(
    { ...raw, diskStatus: { ...raw.diskStatus, data: raw.diskStatus.data.slice(0, 1) } },
    'h',
  );
  assert.notEqual(devicesSignature(buildDiscoveredDevices(gladys, oneDisk)), before);
});
