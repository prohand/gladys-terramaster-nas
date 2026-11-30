// -----------------------------------------------------------------------------
// Dashboard widget `nas_status` (manifest `widgets`, SDK v0.14+, Gladys 5.1+).
//
// What a NAS owner checks at a glance: live tiles for the load and the
// temperatures (bound to the NAS device features, they follow the published
// states in real time), a status list (connection, fan, drives, volumes, TOS
// version) built from the last snapshot of the monitor, and three buttons:
// read the NAS now, fan back to automatic, fan at full speed.
//
// The monitor nudges the widget after every refresh (requestWidgetRefresh),
// so the TTL is only a safety net.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { nasIds, NAS_FEATURE } from './devices/nas.js';
import { toGigabytes } from './devices/volume.js';
import { WIDGET_KEY } from './monitor.js';

const logger = createLogger({ name: 'widgets' });

export const NAS_STATUS_WIDGET = WIDGET_KEY;

// Keys of the `button` actions the content declares (unique per content: the
// core drops a button repeating a key). The fan buttons carry their mode.
export const WIDGET_ACTIONS = { REFRESH: 'refresh', FAN_AUTO: 'fan_auto', FAN_FULL: 'fan_full' };
const FAN_ACTIONS = [WIDGET_ACTIONS.FAN_AUTO, WIDGET_ACTIONS.FAN_FULL];

// The status list holds 10 rows at most: 5 fixed, 5 volumes.
const MAX_VOLUME_ROWS = 5;

const FAN_MODE_TEXT = {
  auto: { en: 'Automatic', fr: 'Automatique', de: 'Automatisch', es: 'Automático' },
  low: { en: 'Low', fr: 'Bas', de: 'Niedrig', es: 'Bajo' },
  medium: { en: 'Medium', fr: 'Moyen', de: 'Mittel', es: 'Medio' },
  full: { en: 'Full speed', fr: 'Pleine vitesse', de: 'Volle Leistung', es: 'Máxima' },
};

const TEXT = {
  connection: { en: 'Connection', fr: 'Connexion', de: 'Verbindung', es: 'Conexión' },
  online: { en: 'Online', fr: 'En ligne', de: 'Online', es: 'En línea' },
  offline: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
  waiting: {
    en: 'Waiting for data',
    fr: 'En attente',
    de: 'Warte auf Daten',
    es: 'Esperando datos',
  },
  notConfigured: {
    en: 'Not configured',
    fr: 'Non configuré',
    de: 'Nicht konfiguriert',
    es: 'No configurado',
  },
  fan: { en: 'Fan', fr: 'Ventilateur', de: 'Lüfter', es: 'Ventilador' },
  disks: { en: 'Drives', fr: 'Disques', de: 'Laufwerke', es: 'Discos' },
  tos: { en: 'TOS version', fr: 'Version TOS', de: 'TOS-Version', es: 'Versión TOS' },
  cpu: { en: 'CPU', fr: 'CPU', de: 'CPU', es: 'CPU' },
  memory: { en: 'Memory', fr: 'Mémoire', de: 'Speicher', es: 'Memoria' },
  cpuTemperature: { en: 'CPU temp.', fr: 'Temp. CPU', de: 'CPU-Temp.', es: 'Temp. CPU' },
  hottestDisk: {
    en: 'Hottest drive',
    fr: 'Disque le + chaud',
    de: 'Heißestes Laufwerk',
    es: 'Disco más caliente',
  },
  refresh: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  fanAuto: { en: 'Fan auto', fr: 'Ventil. auto', de: 'Lüfter auto', es: 'Ventilador auto' },
  fanFull: { en: 'Fan full', fr: 'Ventil. à fond', de: 'Lüfter voll', es: 'Ventilador máx.' },
};

// Fill a template in every language: `{ en: 'x {n}' }` + { n: 2 } -> 'x 2'. A
// value may itself be multi-language (a fan mode name): its own text is used.
const format = (texts, values) =>
  Object.fromEntries(
    Object.entries(texts).map(([lang, text]) => [
      lang,
      text.replace(/\{(\w+)\}/g, (_, key) => {
        const value = values[key];
        return String(value !== null && typeof value === 'object' ? value[lang] : value);
      }),
    ]),
  );

function disksRow(snapshot) {
  const total = snapshot.disks.length;
  const faulty = snapshot.disks.filter((disk) => disk.healthy === false).length;
  if (faulty > 0) {
    return {
      label: TEXT.disks,
      icon: 'hard-drive',
      value: format(
        {
          en: '{n} with a problem / {t}',
          fr: '{n} en défaut / {t}',
          de: '{n} fehlerhaft / {t}',
          es: '{n} con fallo / {t}',
        },
        { n: faulty, t: total },
      ),
      color: WIDGET_COLORS.DANGER,
    };
  }
  return {
    label: TEXT.disks,
    icon: 'hard-drive',
    value: format(
      { en: '{t} healthy', fr: '{t} sains', de: '{t} in Ordnung', es: '{t} correctos' },
      { t: total },
    ),
    color: WIDGET_COLORS.SUCCESS,
  };
}

function volumeRow(volume, alertPercent) {
  const free = toGigabytes(volume.available);
  let color = WIDGET_COLORS.SUCCESS;
  if (volume.usage === null) {
    color = WIDGET_COLORS.NEUTRAL;
  } else if (volume.usage >= alertPercent) {
    color = WIDGET_COLORS.DANGER;
  } else if (volume.usage >= alertPercent - 10) {
    color = WIDGET_COLORS.WARNING;
  }
  const usage = volume.usage === null ? '?' : `${volume.usage}%`;
  return {
    label: volume.name,
    icon: 'database',
    value:
      free === null
        ? usage
        : format(
            {
              en: '{u} · {f} GB free',
              fr: '{u} · {f} Go libres',
              de: '{u} · {f} GB frei',
              es: '{u} · {f} GB libres',
            },
            { u: usage, f: free },
          ),
    color,
  };
}

function fanRow(snapshot) {
  const mode = FAN_MODE_TEXT[snapshot.fanMode];
  let value = '?';
  if (mode && snapshot.fanRpm !== null) {
    value = format(
      { en: '{m} · {r} RPM', fr: '{m} · {r} tr/min', de: '{m} · {r} U/min', es: '{m} · {r} RPM' },
      { m: mode, r: snapshot.fanRpm },
    );
  } else if (mode) {
    value = mode;
  } else if (snapshot.fanRpm !== null) {
    value = `${snapshot.fanRpm} RPM`;
  }
  return {
    label: TEXT.fan,
    icon: 'wind',
    value,
    color: snapshot.fanMode === 'auto' ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.INFO,
  };
}

function connectionRow(monitor) {
  if (!monitor.client) {
    return {
      label: TEXT.connection,
      icon: 'wifi',
      value: TEXT.notConfigured,
      color: WIDGET_COLORS.WARNING,
    };
  }
  if (monitor.online === false) {
    return {
      label: TEXT.connection,
      icon: 'wifi-off',
      value: TEXT.offline,
      color: WIDGET_COLORS.DANGER,
    };
  }
  if (!monitor.snapshot) {
    return {
      label: TEXT.connection,
      icon: 'wifi',
      value: TEXT.waiting,
      color: WIDGET_COLORS.NEUTRAL,
    };
  }
  return { label: TEXT.connection, icon: 'wifi', value: TEXT.online, color: WIDGET_COLORS.SUCCESS };
}

const tile = (label, icon, deviceFeature) => ({
  type: 'value',
  label,
  icon,
  device_feature: deviceFeature,
});

/** Content of the widget, from the current state of the monitor. */
export function buildNasStatusContent(gladys, monitor) {
  const { snapshot } = monitor;
  const components = [];
  if (snapshot) {
    const ids = nasIds(gladys, snapshot);
    components.push(
      tile(TEXT.cpu, 'cpu', ids.feature(NAS_FEATURE.CPU_USAGE)),
      tile(TEXT.memory, 'layers', ids.feature(NAS_FEATURE.MEMORY_USAGE)),
      tile(TEXT.cpuTemperature, 'thermometer', ids.feature(NAS_FEATURE.CPU_TEMPERATURE)),
      tile(TEXT.hottestDisk, 'hard-drive', ids.feature(NAS_FEATURE.MAX_DISK_TEMPERATURE)),
    );
  }
  const items = [connectionRow(monitor)];
  if (snapshot) {
    items.push(fanRow(snapshot), disksRow(snapshot));
    for (const volume of snapshot.volumes.slice(0, MAX_VOLUME_ROWS)) {
      items.push(volumeRow(volume, monitor.config.volume_alert_percent));
    }
    if (snapshot.tosVersion) {
      items.push({
        label: TEXT.tos,
        icon: 'info',
        value: snapshot.tosVersion.slice(0, 40),
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
  }
  components.push({ type: 'status', items });
  if (monitor.client) {
    components.push({
      type: 'button',
      label: TEXT.refresh,
      icon: 'refresh-cw',
      style: 'secondary',
      action: { key: WIDGET_ACTIONS.REFRESH },
    });
  }
  if (snapshot) {
    components.push(
      {
        type: 'button',
        label: TEXT.fanAuto,
        icon: 'wind',
        style: 'secondary',
        action: { key: WIDGET_ACTIONS.FAN_AUTO, params: { mode: 'auto' } },
      },
      {
        type: 'button',
        label: TEXT.fanFull,
        icon: 'wind',
        style: 'secondary',
        action: { key: WIDGET_ACTIONS.FAN_FULL, params: { mode: 'full' }, confirm: true },
      },
    );
  }
  return { ttl_seconds: 300, components };
}

export const WIDGETS = {
  [NAS_STATUS_WIDGET]: {
    async get(gladys, { monitor }) {
      logger.debug(`onWidgetGet <- ${NAS_STATUS_WIDGET}`);
      return buildNasStatusContent(gladys, monitor);
    },

    // `params` are the ones declared in the content (never user input).
    // After a successful action the core drops the cached content and every
    // open dashboard refetches it.
    async action(gladys, { actionKey, params, monitor }) {
      logger.info(`onWidgetAction <- ${NAS_STATUS_WIDGET}.${actionKey}`);
      if (actionKey === WIDGET_ACTIONS.REFRESH) {
        await monitor.refresh();
        return {
          en: 'NAS refreshed',
          fr: 'NAS actualisé',
          de: 'NAS aktualisiert',
          es: 'NAS actualizado',
        };
      }
      if (FAN_ACTIONS.includes(actionKey)) {
        const mode = await monitor.setFanMode(params.mode);
        return format(
          { en: 'Fan: {m}', fr: 'Ventilateur : {m}', de: 'Lüfter: {m}', es: 'Ventilador: {m}' },
          { m: FAN_MODE_TEXT[mode] },
        );
      }
      // Throwing acks the action as failed: the message reaches the user.
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },
};
