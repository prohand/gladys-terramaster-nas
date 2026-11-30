// -----------------------------------------------------------------------------
// Integration configuration.
//
// The configuration is filled in by the user in Gladys, from the `config_schema`
// declared in `gladys-assistant-integration.json`. The SDK fetches it for you
// (`gladys.getConfig()`) and notifies you of every change through
// `gladys.onConfigUpdated()`.
//
// This module only provides defaults and normalizes the received object, so the
// rest of the code never has to deal with `undefined`.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest.
export const DEFAULT_CONFIG = {
  host: '',
  port: 8181, // TOS web interface, HTTP
  username: '',
  password: '',
  // Seconds between two reads of the NAS. TOS shells out to smartctl for the
  // disk temperatures: poll gently.
  poll_frequency: 60,
  // Every manual fan mode disables the firmware's own ramp-up: hand control
  // back to it when the hottest disk reaches this temperature.
  overheat_protection: true,
  overheat_celsius: 55,
  // Usage (%) above which a volume fires the `volume_almost_full` trigger.
  volume_alert_percent: 90,
};

const MIN_POLL_SECONDS = 30;

const numberOr = (value, fallback) => {
  const number = Number(value);
  return value === null || value === undefined || value === '' || !Number.isFinite(number)
    ? fallback
    : number;
};

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    host: String(raw.host ?? DEFAULT_CONFIG.host).trim(),
    username: String(raw.username ?? DEFAULT_CONFIG.username).trim(),
    password: String(raw.password ?? DEFAULT_CONFIG.password),
    // Force the types: config may arrive as strings from a form.
    port: numberOr(raw.port, DEFAULT_CONFIG.port),
    poll_frequency: Math.max(
      MIN_POLL_SECONDS,
      numberOr(raw.poll_frequency, DEFAULT_CONFIG.poll_frequency),
    ),
    overheat_protection: raw.overheat_protection !== false && raw.overheat_protection !== 'false',
    overheat_celsius: numberOr(raw.overheat_celsius, DEFAULT_CONFIG.overheat_celsius),
    volume_alert_percent: numberOr(raw.volume_alert_percent, DEFAULT_CONFIG.volume_alert_percent),
  };
}

/** True once the user filled in what is needed to reach the NAS. */
export function isConfigured(config) {
  return config.host !== '' && config.username !== '' && config.password !== '';
}
