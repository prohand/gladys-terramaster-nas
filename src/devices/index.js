// -----------------------------------------------------------------------------
// Device registry.
//
// The devices are built from the last NAS snapshot (src/tos/models.js): the
// NAS itself, one device per drive and one per volume. Each type lives in its
// own file and exposes the same helpers: its external ids, its discovery
// payload (every feature carries `name`, `min`, `max`, `read_only` and
// `has_feedback`) and its states.
// -----------------------------------------------------------------------------

import { buildNasDevice, nasName, nasStates, NAS_FEATURE, NAS_TYPE } from './nas.js';
import { buildDiskDevice, diskStates } from './disk.js';
import { buildVolumeDevice, volumeStates } from './volume.js';

/** Discovery payload of every device the snapshot describes. */
export function buildDiscoveredDevices(gladys, snapshot) {
  if (!snapshot) {
    return [];
  }
  const name = nasName(snapshot);
  return [
    buildNasDevice(gladys, snapshot),
    ...snapshot.disks.map((disk) => buildDiskDevice(gladys, snapshot, disk, name)),
    ...snapshot.volumes.map((volume) => buildVolumeDevice(gladys, snapshot, volume, name)),
  ];
}

/** Every state of the snapshot, in the publishStates format. */
export function buildStates(gladys, snapshot) {
  if (!snapshot) {
    return [];
  }
  return [
    ...nasStates(gladys, snapshot),
    ...snapshot.disks.flatMap((disk) => diskStates(gladys, snapshot, disk)),
    ...snapshot.volumes.flatMap((volume) => volumeStates(gladys, snapshot, volume)),
  ];
}

/**
 * Signature of the device structure (ids and feature ids): the devices are
 * re-published only when it changes (a drive added, a volume created...).
 */
export function devicesSignature(devices) {
  return JSON.stringify(
    devices.map((device) => [
      device.external_id,
      device.name,
      device.features.map((feature) => [feature.external_id, feature.max]),
    ]),
  );
}

/**
 * True when the feature is the fan mode of a NAS (the only command). Read
 * from the id itself, so a command still routes before the first snapshot.
 */
export function isFanModeFeature(gladys, featureExternalId) {
  return (
    typeof featureExternalId === 'string' &&
    featureExternalId.startsWith(gladys.externalId(`${NAS_TYPE}:`)) &&
    featureExternalId.endsWith(`:${NAS_FEATURE.FAN_MODE}`)
  );
}
