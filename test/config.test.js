import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, DEFAULT_CONFIG, isConfigured } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig keeps user values over the defaults, trimmed', () => {
  const config = normalizeConfig({ host: ' 192.168.1.50 ', username: 'admin ', password: ' p ' });
  assert.equal(config.host, '192.168.1.50');
  assert.equal(config.username, 'admin');
  assert.equal(config.password, ' p ', 'a password is never trimmed');
});

test('normalizeConfig coerces numeric strings coming from a form', () => {
  const config = normalizeConfig({ port: '5443', poll_frequency: '600', overheat_celsius: '50' });
  assert.equal(config.port, 5443);
  assert.equal(config.poll_frequency, 600);
  assert.equal(config.overheat_celsius, 50);
});

test('normalizeConfig falls back to the defaults and keeps a sane refresh interval', () => {
  const config = normalizeConfig({ port: '', poll_frequency: 'abc', volume_alert_percent: null });
  assert.equal(config.port, DEFAULT_CONFIG.port);
  assert.equal(config.poll_frequency, DEFAULT_CONFIG.poll_frequency);
  assert.equal(config.volume_alert_percent, DEFAULT_CONFIG.volume_alert_percent);
  assert.equal(normalizeConfig({ poll_frequency: 5 }).poll_frequency, 30, '30 s minimum');
});

test('the overheating protection is on unless explicitly switched off', () => {
  assert.equal(normalizeConfig().overheat_protection, true);
  assert.equal(normalizeConfig({ overheat_protection: false }).overheat_protection, false);
  assert.equal(normalizeConfig({ overheat_protection: 'false' }).overheat_protection, false);
});

test('isConfigured needs the address, the user and the password', () => {
  assert.equal(isConfigured(normalizeConfig()), false);
  assert.equal(isConfigured(normalizeConfig({ host: 'nas', username: 'admin' })), false);
  assert.equal(
    isConfigured(normalizeConfig({ host: 'nas', username: 'admin', password: 'x' })),
    true,
  );
});
