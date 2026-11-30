// -----------------------------------------------------------------------------
// Device type: the NAS itself.
//
// System sensors read from the TOS web API (CPU and memory load, CPU, system
// and hottest-disk temperatures, fan speed, uptime, TOS version) and the one
// control the TOS interface offers: the fan mode (automatic, low, medium,
// full), a text/select feature.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { FAN_MODES } from '../tos/models.js';

export const NAS_TYPE = 'nas';

// Feature keys: part of the external ids, never renamed.
export const NAS_FEATURE = {
  CPU_USAGE: 'cpu-usage',
  MEMORY_USAGE: 'memory-usage',
  CPU_TEMPERATURE: 'cpu-temperature',
  SYSTEM_TEMPERATURE: 'system-temperature',
  MAX_DISK_TEMPERATURE: 'max-disk-temperature',
  FAN_SPEED: 'fan-speed',
  FAN_MODE: 'fan-mode',
  UPTIME: 'uptime',
  TOS_VERSION: 'tos-version',
};

const FAN_MODE_LABELS = { auto: 'Automatic', low: 'Low', medium: 'Medium', full: 'Full speed' };

const round = (value, digits = 1) =>
  value === null || value === undefined ? null : Number(value.toFixed(digits));

export function nasIds(gladys, snapshot) {
  return gladys.externalIds(NAS_TYPE, snapshot.identity);
}

export function nasName(snapshot) {
  return snapshot.deviceName ?? `TerraMaster ${snapshot.model ?? 'NAS'}`;
}

const percentFeature = (name, externalId) => ({
  name,
  external_id: externalId,
  category: DEVICE_FEATURE_CATEGORIES.UNKNOWN,
  type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
  unit: DEVICE_FEATURE_UNITS.PERCENT,
  min: 0,
  max: 100,
  read_only: true,
  has_feedback: false,
  keep_history: true,
});

const temperatureFeature = (name, externalId) => ({
  name,
  external_id: externalId,
  category: DEVICE_FEATURE_CATEGORIES.DEVICE_TEMPERATURE_SENSOR,
  type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
  unit: DEVICE_FEATURE_UNITS.CELSIUS,
  min: -20,
  max: 120,
  read_only: true,
  has_feedback: false,
  keep_history: true,
});

export function buildNasDevice(gladys, snapshot) {
  const ids = nasIds(gladys, snapshot);
  return {
    name: nasName(snapshot),
    external_id: ids.device,
    features: [
      percentFeature('CPU usage', ids.feature(NAS_FEATURE.CPU_USAGE)),
      percentFeature('Memory usage', ids.feature(NAS_FEATURE.MEMORY_USAGE)),
      temperatureFeature('CPU temperature', ids.feature(NAS_FEATURE.CPU_TEMPERATURE)),
      temperatureFeature('System temperature', ids.feature(NAS_FEATURE.SYSTEM_TEMPERATURE)),
      temperatureFeature('Hottest disk temperature', ids.feature(NAS_FEATURE.MAX_DISK_TEMPERATURE)),
      {
        name: 'Fan speed (RPM)',
        external_id: ids.feature(NAS_FEATURE.FAN_SPEED),
        category: DEVICE_FEATURE_CATEGORIES.UNKNOWN,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        min: 0,
        max: 10000,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Fan mode',
        external_id: ids.feature(NAS_FEATURE.FAN_MODE),
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.SELECT,
        min: 0,
        max: 0,
        read_only: false,
        has_feedback: true,
        keep_history: false,
        supported_options: Object.keys(FAN_MODES).map((value, index) => ({
          value,
          label: FAN_MODE_LABELS[value],
          sort_order: index,
        })),
      },
      {
        name: 'Uptime',
        external_id: ids.feature(NAS_FEATURE.UPTIME),
        category: DEVICE_FEATURE_CATEGORIES.DURATION,
        type: DEVICE_FEATURE_TYPES.DURATION.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.DAYS,
        min: 0,
        max: 100000,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
      {
        name: 'TOS version',
        external_id: ids.feature(NAS_FEATURE.TOS_VERSION),
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
    ],
  };
}

/** The states of the NAS features; values TOS did not report are left out. */
export function nasStates(gladys, snapshot) {
  const ids = nasIds(gladys, snapshot);
  const numeric = [
    [NAS_FEATURE.CPU_USAGE, round(snapshot.cpuPercent)],
    [NAS_FEATURE.MEMORY_USAGE, round(snapshot.memoryPercent)],
    [NAS_FEATURE.CPU_TEMPERATURE, round(snapshot.cpuTemperature)],
    [NAS_FEATURE.SYSTEM_TEMPERATURE, round(snapshot.systemTemperature)],
    [NAS_FEATURE.MAX_DISK_TEMPERATURE, round(snapshot.maxDiskTemperature)],
    [NAS_FEATURE.FAN_SPEED, round(snapshot.fanRpm, 0)],
    // A tenth of a day: one new value every 2.4 hours, not one per poll.
    [
      NAS_FEATURE.UPTIME,
      snapshot.uptimeSeconds === null ? null : round(snapshot.uptimeSeconds / 86400),
    ],
  ];
  const states = numeric
    .filter(([, value]) => value !== null)
    .map(([key, state]) => ({ device_feature_external_id: ids.feature(key), state }));
  if (snapshot.fanMode) {
    states.push({
      device_feature_external_id: ids.feature(NAS_FEATURE.FAN_MODE),
      text: snapshot.fanMode,
    });
  }
  if (snapshot.tosVersion) {
    states.push({
      device_feature_external_id: ids.feature(NAS_FEATURE.TOS_VERSION),
      text: snapshot.tosVersion,
    });
  }
  return states;
}
