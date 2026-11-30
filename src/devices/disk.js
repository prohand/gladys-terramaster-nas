// -----------------------------------------------------------------------------
// Device type: one physical drive of the NAS.
//
// Temperature, problem flag (TOS reports a non-zero status for a failing or
// faulty drive) and power-on hours, from /disk/GetDiskStatus. One Gladys device
// per drive, keyed on its serial number: a drive moved to another bay keeps
// its history.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const DISK_TYPE = 'disk';

export const DISK_FEATURE = {
  TEMPERATURE: 'temperature',
  PROBLEM: 'problem',
  POWER_ON_HOURS: 'power-on-hours',
};

// Keep the external id parsable: ':' separates its parts.
const sanitize = (value) => String(value).replace(/[^A-Za-z0-9._-]/g, '-');

/**
 * Platform id of a drive: its serial number, unique worldwide. Without one,
 * the NAS identity plus the device node (/dev/sda -> sda).
 */
export function diskPlatformId(snapshot, disk) {
  if (disk.serial) {
    return sanitize(disk.serial);
  }
  return sanitize(`${snapshot.identity}-${disk.device.split('/').pop()}`);
}

export function diskIds(gladys, snapshot, disk) {
  return gladys.externalIds(DISK_TYPE, diskPlatformId(snapshot, disk));
}

export function diskName(nasName, disk) {
  return `${nasName} – ${disk.name}`;
}

export function buildDiskDevice(gladys, snapshot, disk, nasName) {
  const ids = diskIds(gladys, snapshot, disk);
  const params = [];
  if (disk.model) {
    params.push({ name: 'MODEL', value: String(disk.model) });
  }
  if (disk.serial) {
    params.push({ name: 'SERIAL', value: disk.serial });
  }
  return {
    name: diskName(nasName, disk),
    external_id: ids.device,
    params,
    features: [
      {
        name: 'Temperature',
        external_id: ids.feature(DISK_FEATURE.TEMPERATURE),
        category: DEVICE_FEATURE_CATEGORIES.DEVICE_TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -20,
        max: 100,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Problem',
        external_id: ids.feature(DISK_FEATURE.PROBLEM),
        category: DEVICE_FEATURE_CATEGORIES.UNKNOWN,
        type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
        min: 0,
        max: 1,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Power-on hours',
        external_id: ids.feature(DISK_FEATURE.POWER_ON_HOURS),
        category: DEVICE_FEATURE_CATEGORIES.DURATION,
        type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
        unit: DEVICE_FEATURE_UNITS.HOURS,
        min: 0,
        max: 1000000,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
    ],
  };
}

export function diskStates(gladys, snapshot, disk) {
  const ids = diskIds(gladys, snapshot, disk);
  const values = [
    [DISK_FEATURE.TEMPERATURE, disk.temperature],
    [DISK_FEATURE.PROBLEM, disk.healthy === null ? null : disk.healthy ? 0 : 1],
    [DISK_FEATURE.POWER_ON_HOURS, disk.powerOnHours],
  ];
  return values
    .filter(([, value]) => value !== null)
    .map(([key, state]) => ({ device_feature_external_id: ids.feature(key), state }));
}
