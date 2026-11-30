import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { NasMonitor } from '../src/monitor.js';
import { NAS_STATUS_WIDGET, WIDGETS } from '../src/widgets.js';
import { TosError } from '../src/tos/client.js';
import { createFakeClient, withDisk, withVolumeUsage } from './fixtures.js';

const CONFIG = normalizeConfig({ host: '192.168.1.50', username: 'admin', password: 'secret' });
const widget = WIDGETS[NAS_STATUS_WIDGET];

function setup(config = CONFIG) {
  const gladys = createFakeGladys();
  const client = createFakeClient();
  const monitor = new NasMonitor(gladys, { createClient: () => client });
  monitor.configure(config);
  return { gladys, client, monitor };
}

// What the SDK passes to onWidgetGet, plus the monitor index.js adds.
const getContent = (gladys, monitor) =>
  widget.get(gladys, { settings: {}, language: 'en', units: 'metric', monitor });

const statusItems = (content) => content.components.find((c) => c.type === 'status').items;

test('the nas_status content is rendered exactly as sent', async () => {
  const { gladys, monitor } = setup();
  await monitor.refresh();
  const content = await getContent(gladys, monitor);
  // [] = nothing the core would drop, truncate or trim to the content budget.
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.components.filter((c) => c.type === 'value').length, 4);
  assert.equal(content.components.filter((c) => c.type === 'button').length, 3);
});

test('the live tiles reference features the integration publishes', async () => {
  const { gladys, monitor } = setup();
  await monitor.refresh();
  const featureIds = new Set(
    gladys.fake.discoveredDevices.flatMap((device) => device.features.map((f) => f.external_id)),
  );
  for (const tile of (await getContent(gladys, monitor)).components.filter(
    (c) => c.device_feature,
  )) {
    assert.ok(featureIds.has(tile.device_feature), `unknown feature ${tile.device_feature}`);
  }
});

test('problems show in color: faulty drive, full volume, unreachable NAS', async () => {
  const { gladys, client, monitor } = setup();
  client.raw = withVolumeUsage(withDisk(client.raw, '/dev/sda', { status: 1 }), 95);
  await monitor.refresh();
  let content = await getContent(gladys, monitor);
  assert.deepEqual(validateWidgetContent(content), []);
  const items = statusItems(content);
  assert.equal(items.find((i) => i.label.en === 'Drives').color, 'danger');
  assert.equal(items.find((i) => i.label === 'Volume 1').color, 'danger');
  assert.match(items.find((i) => i.label === 'Volume 1').value.fr, /95% · 50 Go libres/);

  client.failure = new TosError('down');
  await monitor.refresh().catch(() => {});
  await monitor.refresh().catch(() => {});
  content = await getContent(gladys, monitor);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(statusItems(content)[0].color, 'danger');
});

test('before the first read and without configuration the content stays valid', async () => {
  const waiting = setup();
  let content = await getContent(waiting.gladys, waiting.monitor);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(statusItems(content)[0].value.en, 'Waiting for data');

  const unconfigured = setup(normalizeConfig());
  content = await getContent(unconfigured.gladys, unconfigured.monitor);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(statusItems(content)[0].value.en, 'Not configured');
  assert.equal(content.components.filter((c) => c.type === 'button').length, 0);
});

test('every button action of the content is handled and answers a short toast', async () => {
  const { gladys, client, monitor } = setup();
  await monitor.refresh();
  const buttons = (await getContent(gladys, monitor)).components.filter((c) => c.action);
  for (const { action } of buttons) {
    const message = await widget.action(gladys, {
      actionKey: action.key,
      params: action.params ?? {},
      settings: {},
      monitor,
    });
    assert.ok(message.en && message.fr && message.de && message.es, `${action.key}: 4 languages`);
    assert.ok(message.en.length <= 200, 'toasts are capped at 200 characters');
  }
  assert.deepEqual(
    client.writes.map((w) => w.fan),
    [
      { is_auto: true, level: -1 },
      { is_auto: false, level: 8 },
    ],
  );
});

test('an unknown widget action fails, so the user sees the error', async () => {
  const { gladys, monitor } = setup();
  await assert.rejects(
    widget.action(gladys, { actionKey: 'nope', params: {}, settings: {}, monitor }),
    /Unknown widget action/,
  );
});
