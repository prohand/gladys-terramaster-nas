// -----------------------------------------------------------------------------
// Device type: one storage volume of the NAS.
//
// Usage (%), used and free space, from /storage/list/volume. One Gladys device
// per volume, keyed on the NAS identity plus the volume uuid TOS gives it.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const VOLUME_TYPE = 'volume';

export const VOLUME_FEATURE = {
  USAGE: 'usage',
  USED: 'used',
  FREE: 'free',
};

const GIGABYTE = 1024 ** 3;

const sanitize = (value) => String(value).replace(/[^A-Za-z0-9._-]/g, '-');

/** Bytes -> gigabytes, one decimal. */
export const toGigabytes = (bytes) =>
  bytes === null || bytes === undefined ? null : Math.round((bytes / GIGABYTE) * 10) / 10;

export function volumeIds(gladys, snapshot, volume) {
  return gladys.externalIds(VOLUME_TYPE, sanitize(`${snapshot.identity}-${volume.uuid}`));
}

export function volumeName(nasName, volume) {
  return `${nasName} – ${volume.name}`;
}

const sizeFeature = (name, externalId, totalGigabytes) => ({
  name,
  external_id: externalId,
  category: DEVICE_FEATURE_CATEGORIES.DATA,
  type: DEVICE_FEATURE_TYPES.DATA.SIZE,
  unit: DEVICE_FEATURE_UNITS.GIGABYTE,
  min: 0,
  max: totalGigabytes,
  read_only: true,
  has_feedback: false,
  keep_history: true,
});

export function buildVolumeDevice(gladys, snapshot, volume, nasName) {
  const ids = volumeIds(gladys, snapshot, volume);
  // The range of the size features is the volume capacity, rounded up.
  const total = Math.max(1, Math.ceil(toGigabytes(volume.total) ?? 1));
  return {
    name: volumeName(nasName, volume),
    external_id: ids.device,
    features: [
      {
        name: 'Usage',
        external_id: ids.feature(VOLUME_FEATURE.USAGE),
        category: DEVICE_FEATURE_CATEGORIES.UNKNOWN,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.PERCENT,
        min: 0,
        max: 100,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      sizeFeature('Used space', ids.feature(VOLUME_FEATURE.USED), total),
      sizeFeature('Free space', ids.feature(VOLUME_FEATURE.FREE), total),
    ],
  };
}

export function volumeStates(gladys, snapshot, volume) {
  const ids = volumeIds(gladys, snapshot, volume);
  const values = [
    [VOLUME_FEATURE.USAGE, volume.usage],
    [VOLUME_FEATURE.USED, toGigabytes(volume.used)],
    [VOLUME_FEATURE.FREE, toGigabytes(volume.available)],
  ];
  return values
    .filter(([, value]) => value !== null)
    .map(([key, state]) => ({ device_feature_external_id: ids.feature(key), state }));
}
