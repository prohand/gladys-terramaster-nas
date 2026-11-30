// -----------------------------------------------------------------------------
// Scene triggers (manifest `scene_triggers`).
//
// Every refresh of the NAS goes through the detector, which turns the
// TRANSITIONS between two snapshots into scene events: a drive that becomes
// faulty, a drive that crosses the overheating threshold, a volume that
// crosses the "almost full" threshold. The NAS going offline / coming back
// is fired by the monitor (src/monitor.js), which sees the failed refreshes.
//
// One event per transition, never one per poll: the first snapshot is only a
// baseline, and the thresholds have a hysteresis so a value hovering around
// them does not fire again and again.
// -----------------------------------------------------------------------------

import { diskIds } from './devices/disk.js';
import { nasIds, nasName } from './devices/nas.js';
import { toGigabytes, volumeIds } from './devices/volume.js';

// Trigger keys, as declared in the manifest. Keys are forever: scenes store them.
export const SCENE_TRIGGERS = {
  DISK_PROBLEM: 'disk_problem',
  DISK_OVERHEATING: 'disk_overheating',
  VOLUME_ALMOST_FULL: 'volume_almost_full',
  NAS_OFFLINE: 'nas_offline',
  NAS_ONLINE: 'nas_online',
};

// A hot drive must cool down by this much before it can fire again.
const TEMPERATURE_HYSTERESIS = 3;
// A full volume must free this many points of usage before it can fire again.
const USAGE_HYSTERESIS = 2;

/**
 * Next armed state of a threshold with hysteresis: `true` above the threshold,
 * `false` once back under (threshold - hysteresis), unchanged in between.
 */
function aboveThreshold(previous, value, threshold, hysteresis) {
  if (value === null || value === undefined) {
    return previous;
  }
  if (value >= threshold) {
    return true;
  }
  if (value <= threshold - hysteresis || previous === undefined) {
    return false;
  }
  return previous;
}

export class SceneEventDetector {
  constructor() {
    this.reset();
  }

  /** Forget everything: the next snapshot is a new baseline. */
  reset() {
    this.health = new Map();
    this.hot = new Map();
    this.full = new Map();
  }

  /**
   * Scene events (`{ key, data }`) for the transitions of this snapshot.
   * `data` only carries the keys the trigger declares (fields + variables).
   */
  detect(gladys, snapshot, config) {
    const events = [];
    for (const disk of snapshot.disks) {
      const device = diskIds(gladys, snapshot, disk).device;

      const wasHealthy = this.health.get(device);
      if (disk.healthy !== null) {
        if (wasHealthy === true && disk.healthy === false) {
          events.push({
            key: SCENE_TRIGGERS.DISK_PROBLEM,
            data: {
              device,
              disk_name: disk.name,
              disk_model: disk.model,
              status_code: disk.status,
            },
          });
        }
        this.health.set(device, disk.healthy);
      }

      const wasHot = this.hot.get(device);
      const isHot = aboveThreshold(
        wasHot,
        disk.temperature,
        config.overheat_celsius,
        TEMPERATURE_HYSTERESIS,
      );
      if (wasHot === false && isHot === true) {
        events.push({
          key: SCENE_TRIGGERS.DISK_OVERHEATING,
          data: {
            device,
            disk_name: disk.name,
            temperature: disk.temperature,
            threshold: config.overheat_celsius,
          },
        });
      }
      if (isHot !== undefined) {
        this.hot.set(device, isHot);
      }
    }

    for (const volume of snapshot.volumes) {
      const device = volumeIds(gladys, snapshot, volume).device;
      const wasFull = this.full.get(device);
      const isFull = aboveThreshold(
        wasFull,
        volume.usage,
        config.volume_alert_percent,
        USAGE_HYSTERESIS,
      );
      if (wasFull === false && isFull === true) {
        events.push({
          key: SCENE_TRIGGERS.VOLUME_ALMOST_FULL,
          data: {
            device,
            volume_name: volume.name,
            usage: volume.usage,
            free_gb: toGigabytes(volume.available),
          },
        });
      }
      if (isFull !== undefined) {
        this.full.set(device, isFull);
      }
    }
    return events;
  }
}

/** Event of the NAS going offline or coming back (`nas_offline` / `nas_online`). */
export function connectionEvent(gladys, key, snapshot, host) {
  return {
    key,
    data: {
      device: nasIds(gladys, snapshot).device,
      nas_name: nasName(snapshot),
      host,
    },
  };
}
