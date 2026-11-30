// -----------------------------------------------------------------------------
// The NAS monitor: the refresh loop of the integration.
//
// Every `poll_frequency` seconds it reads the NAS through the TOS web API,
// then publishes everything Gladys needs from that one snapshot:
//   - the devices, again only when their structure changed (a drive added...);
//   - the states, through publishChangedStates (only what changed);
//   - the scene events of the transitions (src/events.js);
//   - the connection status and the transport badge (local / unreachable);
//   - a nudge to the dashboard widget.
// It also runs the overheating protection of the Home Assistant integration:
// a manual fan mode disables the firmware's own ramp-up, so when the hottest
// drive reaches the threshold the fan goes back to automatic.
//
// The loop runs on its own timer rather than through Gladys polls: the scene
// triggers and the protection must keep working even before the user has
// added the devices.
// -----------------------------------------------------------------------------

import { createLogger, DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { isConfigured } from './config.js';
import { buildDiscoveredDevices, buildStates, devicesSignature } from './devices/index.js';
import { connectionEvent, SceneEventDetector, SCENE_TRIGGERS } from './events.js';
import { TosAuthError, TosClient, TosPermissionError } from './tos/client.js';
import { buildSnapshot, FAN_MODES } from './tos/models.js';

const logger = createLogger({ name: 'monitor' });

// Re-send an unchanged value every 30 minutes, so it stays recently dated.
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;
// One lost answer is not an outage: the NAS is offline after two in a row.
const FAILURES_BEFORE_OFFLINE = 2;

export const WIDGET_KEY = 'nas_status';

const MESSAGES = {
  notConfigured: {
    en: 'Fill in the address, user and password of the NAS.',
    fr: "Renseignez l'adresse, l'utilisateur et le mot de passe du NAS.",
    de: 'Geben Sie Adresse, Benutzer und Passwort des NAS ein.',
    es: 'Indique la dirección, el usuario y la contraseña del NAS.',
  },
  authFailed: {
    en: 'The NAS refused the user or the password.',
    fr: "Le NAS a refusé l'utilisateur ou le mot de passe.",
    de: 'Das NAS hat Benutzer oder Passwort abgelehnt.',
    es: 'El NAS rechazó el usuario o la contraseña.',
  },
  unreachable: {
    en: 'The NAS does not answer: check its address and port.',
    fr: 'Le NAS ne répond pas : vérifiez son adresse et son port.',
    de: 'Das NAS antwortet nicht: Adresse und Port prüfen.',
    es: 'El NAS no responde: compruebe su dirección y su puerto.',
  },
};

export class NasMonitor {
  /**
   * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
   * @param {object} [options]
   * @param {(config: object) => TosClient} [options.createClient] - tests.
   */
  constructor(gladys, { createClient } = {}) {
    this.gladys = gladys;
    this.createClient =
      createClient ??
      ((config) =>
        new TosClient({
          host: config.host,
          port: config.port,
          username: config.username,
          password: config.password,
        }));
    this.detector = new SceneEventDetector();
    this.config = null;
    this.client = null;
    this.snapshot = null;
    // null = unknown yet, true = answered last time, false = offline.
    this.online = null;
    this.failures = 0;
    this.lastError = null;
    this.signature = null;
    this.timer = null;
    this.inflight = null;
  }

  /** Apply a (new) configuration: a new client, a new baseline. */
  configure(config) {
    this.config = config;
    this.client = isConfigured(config) ? this.createClient(config) : null;
    this.snapshot = null;
    this.online = null;
    this.failures = 0;
    this.lastError = null;
    this.signature = null;
    this.detector.reset();
  }

  /** Start the refresh loop: one read now, then every poll_frequency seconds. */
  async start() {
    this.stop();
    if (!this.client) {
      await this.gladys.setConnectionStatus(false, MESSAGES.notConfigured);
      return;
    }
    this.timer = setInterval(() => {
      this.refresh().catch(() => {});
    }, this.config.poll_frequency * 1000);
    await this.refresh().catch(() => {});
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Read the NAS and publish the result. Concurrent callers (timer, scene
   * action, widget button) share the same read. Rejects when the NAS could
   * not be read.
   */
  refresh() {
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  async doRefresh() {
    if (!this.client) {
      throw new Error('The NAS is not configured');
    }
    let snapshot;
    try {
      snapshot = await this.read();
    } catch (err) {
      await this.handleFailure(err);
      throw err;
    }
    await this.protectAgainstOverheating(snapshot);
    await this.publish(snapshot);
    return snapshot;
  }

  async read() {
    const client = this.client;
    const [
      hardware,
      temperature,
      diskStatus,
      diskList,
      overview,
      volumes,
      processor,
      cpu,
      memory,
      network,
      system,
    ] = await Promise.all([
      client.hardware(),
      client.temperature(),
      client.diskStatus(),
      client.diskList(),
      client.overview(),
      client.volumes(),
      client.processor(),
      client.cpu(),
      client.memory(),
      client.network(),
      client.system(),
    ]);
    return buildSnapshot(
      {
        hardware,
        temperature,
        diskStatus,
        diskList,
        overview,
        volumes,
        processor,
        cpu,
        memory,
        network,
        system,
      },
      this.config.host,
    );
  }

  async publish(snapshot) {
    const { gladys } = this;
    const previous = this.snapshot;
    this.snapshot = snapshot;
    this.failures = 0;
    this.lastError = null;

    const devices = buildDiscoveredDevices(gladys, snapshot);
    const signature = devicesSignature(devices);
    const structureChanged = signature !== this.signature;
    if (structureChanged) {
      await gladys.publishDiscoveredDevices(devices);
      this.signature = signature;
    }
    await gladys.publishChangedStates(buildStates(gladys, snapshot), {
      heartbeat: STATE_HEARTBEAT_MS,
    });

    const events = this.detector.detect(gladys, snapshot, this.config);
    if (this.online === false && previous) {
      events.push(connectionEvent(gladys, SCENE_TRIGGERS.NAS_ONLINE, snapshot, this.config.host));
    }
    for (const event of events) {
      logger.info(`Scene event ${event.key}`);
      await gladys.publishSceneEvent(event.key, event.data);
    }

    if (this.online !== true || structureChanged) {
      if (this.online !== true) {
        logger.info(
          `Connected to ${snapshot.model ?? 'the NAS'} (TOS ${snapshot.tosVersion ?? '?'})`,
        );
        await gladys.setConnectionStatus(true);
      }
      await this.publishTransports(DEVICE_TRANSPORTS.LOCAL);
    }
    this.online = true;
    gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  async handleFailure(err) {
    const { gladys } = this;
    this.failures += 1;
    this.lastError = err;
    logger.warn(`NAS refresh failed (${this.failures} in a row): ${err.message}`);
    if (err instanceof TosAuthError) {
      await gladys.setConnectionStatus(false, MESSAGES.authFailed);
      return;
    }
    if (this.failures < FAILURES_BEFORE_OFFLINE || this.online === false) {
      return;
    }
    const wasOnline = this.online === true;
    this.online = false;
    await gladys.setConnectionStatus(false, MESSAGES.unreachable);
    if (this.snapshot) {
      await this.publishTransports(DEVICE_TRANSPORTS.UNREACHABLE);
    }
    if (wasOnline && this.snapshot) {
      const event = connectionEvent(
        gladys,
        SCENE_TRIGGERS.NAS_OFFLINE,
        this.snapshot,
        this.config.host,
      );
      logger.info(`Scene event ${event.key}`);
      await gladys.publishSceneEvent(event.key, event.data);
    }
    gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  async publishTransports(transport) {
    const entries = buildDiscoveredDevices(this.gladys, this.snapshot).map((device) => ({
      external_id: device.external_id,
      transport,
    }));
    if (entries.length > 0) {
      await this.gladys.publishTransports(entries);
    }
  }

  async protectAgainstOverheating(snapshot) {
    const { config } = this;
    if (
      !config.overheat_protection ||
      snapshot.fanMode === null ||
      snapshot.fanMode === 'auto' ||
      snapshot.maxDiskTemperature === null ||
      snapshot.maxDiskTemperature < config.overheat_celsius
    ) {
      return;
    }
    logger.warn(
      `Hottest disk at ${snapshot.maxDiskTemperature}°C (>= ${config.overheat_celsius}°C) ` +
        `with the fan in ${snapshot.fanMode} mode: back to automatic`,
    );
    try {
      await this.client.setHardware({ ...snapshot.hardware, fan: { ...FAN_MODES.auto } });
      snapshot.hardware = { ...snapshot.hardware, fan: { ...FAN_MODES.auto } };
      snapshot.fanMode = 'auto';
    } catch (err) {
      logger.error(`Could not restore the automatic fan mode: ${err.message}`);
    }
  }

  /**
   * Set the fan mode (`auto`, `low`, `medium`, `full`). Read-modify-write: TOS
   * expects the whole hardware object back. Needs an administrator account.
   */
  async setFanMode(mode) {
    if (!Object.hasOwn(FAN_MODES, mode)) {
      throw new Error(`Unknown fan mode "${mode}" (auto, low, medium or full)`);
    }
    if (!this.client) {
      throw new Error('The NAS is not configured');
    }
    const current = (await this.client.hardware())?.data ?? {};
    try {
      await this.client.setHardware({ ...current, fan: { ...FAN_MODES[mode] } });
    } catch (err) {
      if (err instanceof TosPermissionError) {
        throw new Error('Changing the fan mode needs a TOS administrator account', { cause: err });
      }
      throw err;
    }
    logger.info(`Fan mode set to ${mode}`);
    await this.refresh().catch(() => {});
    return mode;
  }

  /** Short summary of the last read, for the scene action outputs. */
  summary() {
    const snapshot = this.snapshot;
    if (!snapshot || this.online === false) {
      return { reachable: false };
    }
    const usages = snapshot.volumes.map((volume) => volume.usage).filter((u) => u !== null);
    const outputs = {
      reachable: true,
      unhealthy_disks: snapshot.disks.filter((disk) => disk.healthy === false).length,
      cpu_usage: snapshot.cpuPercent,
      memory_usage: snapshot.memoryPercent,
      max_disk_temperature: snapshot.maxDiskTemperature,
      max_volume_usage: usages.length > 0 ? Math.max(...usages) : null,
      fan_mode: snapshot.fanMode,
    };
    // Outputs are scalars: leave out what the NAS did not report.
    return Object.fromEntries(Object.entries(outputs).filter(([, value]) => value !== null));
  }
}

/**
 * Handler of the `test_connection` manifest action: log in with the values
 * of the form and say what answered.
 */
export async function testConnection(monitor, config) {
  if (!isConfigured(config)) {
    return MESSAGES.notConfigured;
  }
  const client = monitor.createClient(config);
  try {
    await client.login();
    const overview = (await client.overview())?.data ?? {};
    const model = overview.model ?? 'TerraMaster';
    return {
      en: `Connected to the ${model} NAS.`,
      fr: `Connexion réussie au NAS ${model}.`,
      de: `Verbindung zum NAS ${model} hergestellt.`,
      es: `Conexión correcta con el NAS ${model}.`,
    };
  } catch (err) {
    if (err instanceof TosAuthError) {
      return MESSAGES.authFailed;
    }
    logger.warn(`Connection test failed: ${err.message}`);
    return MESSAGES.unreachable;
  }
}
