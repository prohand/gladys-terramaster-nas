// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`, SDK v0.14+, Gladys 5.1+).
//
// Each entry is keyed by the action `key` declared in the manifest and
// registered by index.js with `gladys.onSceneAction(key, ...)`. `fields`
// arrive RESOLVED (scene variables substituted, defaults applied, validated by
// the core); the handler resolves the declared `outputs` (scalars only).
// Throwing fails this action only: the scene logs it and continues.
//
// The scene TRIGGERS are fired by the refresh loop (src/monitor.js and
// src/events.js), never as a consequence of an action: a scene bound to that
// event would loop through the integration.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

export const SCENE_ACTIONS = {
  // Change the fan mode of the NAS (needs a TOS administrator account).
  async set_fan_mode(monitor, { fields }) {
    logger.info(`Scene action set_fan_mode <- ${fields.mode}`);
    const mode = await monitor.setFanMode(fields.mode);
    return { fan_mode: mode };
  },

  // Read the NAS now; the outputs let the following actions of the scene
  // gate on the result (a scene action is never a condition by itself).
  async refresh_nas(monitor) {
    logger.info('Scene action refresh_nas');
    try {
      await monitor.refresh();
    } catch (err) {
      logger.warn(`refresh_nas: ${err.message}`);
      return { reachable: false };
    }
    return monitor.summary();
  },
};
