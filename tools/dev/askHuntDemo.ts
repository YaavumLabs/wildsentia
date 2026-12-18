/**
 * Starts the server for an "Ask the forest" demo with a hunt to show. A fresh world has recorded
 * no hunt yet, so "Show me the last hunt" would honestly fall back to the event timeline. This
 * steps the configured world (same seed, terrain and species as the server) until the simulation
 * itself records a hunt with its recording, saves a checkpoint, and then starts the normal server,
 * which restores that checkpoint. Nothing is staged: the hunt is the simulation's own record.
 * LOCAL ONLY: it refuses to run unless VANA_DEV_DEMO=1 and DATABASE_URL is on this machine.
 *
 *   DATABASE_URL=postgres://…@127.0.0.1/local VANA_DEV_DEMO=1 VANA_TERRAIN_PROFILE=congo_v1 npx tsx tools/dev/askHuntDemo.ts
 *
 * Use a fresh local database: Ask reads the newest 50 notable events, and an older saved world may
 * need the server's VANA_ALLOW_Vnn_UPGRADE flags, which this step does not pass on.
 * A Congo world with WORLD_SEED=7 records its first hunt after 3 world hours. It also works as a
 * Windows start script: `npm run dev:server` does not start there (its entry check compares a
 * file URL with a Windows path), while this calls startServer() directly.
 */
import { fileURLToPath } from 'node:url';
import { createPool } from '../../packages/server/src/db/pool.js';
import { SimHost } from '../../packages/server/src/simHost.js';
import { startServer } from '../../packages/server/src/index.js';
import { worldProfile, worldSettings } from '../../packages/server/src/worldSettings.js';
import { advanceToRecordedHunt } from '../../packages/server/src/ask/demoHunt.js';
import { assertLocalDemo } from './congoDemo.js';

const MAX_HOURS = Number(process.env.VANA_ASK_DEMO_HUNT_HOURS ?? 24);

async function main(): Promise<void> {
  assertLocalDemo(process.env);
  const { seed, worldHoursPerRealHour } = worldSettings(process.env);
  const { terrainProfile, speciesDir } = worldProfile(process.env, fileURLToPath(new URL('../../config', import.meta.url)));
  const communityProfile = process.env.VANA_COMMUNITY_PROFILE ?? 'none';
  if (communityProfile !== 'none' && communityProfile !== 'household_v1') throw new Error('invalid VANA_COMMUNITY_PROFILE');
  const pool = createPool(process.env.DATABASE_URL!);
  const host = new SimHost({ pool, seed, speciesDir, worldHoursPerRealHour, terrainProfile, communityProfile });
  try {
    await host.boot();
    const hunt = await advanceToRecordedHunt(host, pool, MAX_HOURS);
    console.log(hunt
      ? `ask demo: hunt ${hunt.eventId} recorded at world time ${hunt.worldTime} (${hunt.hours} world hours stepped)`
      : `ask demo: no hunt recorded within ${MAX_HOURS} world hours; "Show me the last hunt" will show the event timeline`);
  } finally {
    await host.stop();
    await pool.end();
  }
  await startServer();
}

void main().catch((e) => { console.error(e); process.exit(1); });
