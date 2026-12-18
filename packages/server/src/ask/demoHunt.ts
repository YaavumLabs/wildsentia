import type { Pool } from 'pg';
import type { SimHost } from '../simHost.js';

/*
 * A demo world for "Ask the forest" that has a hunt to show. A fresh world has recorded no hunt,
 * so "Show me the last hunt" honestly falls back to the event timeline. This steps a seeded world
 * one hour at a time until the simulation itself records a hunt with its recording, then saves a
 * checkpoint so the public read routes (and so Ask) can see it. Nothing is staged or written here:
 * the hunt, its outcome and its recording are the simulation's own event records.
 */

/** A small seeded world on the default terrain, without a landscape, that records a tiger hunt within a few world hours (used by the test). */
export const HUNT_DEMO = {
  world: {
    seed: 7,
    initialAgents: { dhole: 12, tiger: 3, leopard: 3, chital: 80, sambar: 40 },
    minPopulation: {},
    landscape: null,
  },
  /** A bound, so a world that never hunts gives up instead of running on. */
  maxHours: 48,
} as const;

export interface RecordedHunt { eventId: string; worldTime: number; hours: number }

/**
 * The newest saved hunt between two animals, as Ask picks it, when that hunt has a recording.
 * A newer hunt without one would be the one Ask shows, so it does not count.
 */
async function newestRecordedHunt(pool: Pool, until: number): Promise<{ id: string; world_time: string } | null> {
  const { rows } = await pool.query<{ id: string; world_time: string; recorded: boolean }>(
    `select id, world_time, encounter is not null as recorded from events
      where type = 'hunt' and cardinality(actors) >= 2 and world_time <= $1
      order by world_time desc, id desc limit 1`, [until]);
  const newest = rows[0];
  return newest?.recorded ? { id: newest.id, world_time: newest.world_time } : null;
}

/**
 * Advances the world until it has recorded a hunt, at most `maxHours` world hours, and checkpoints
 * it. Returns that hunt, or null when none was recorded: the caller then keeps the honest fallback.
 */
export async function advanceToRecordedHunt(host: SimHost, pool: Pool, maxHours: number): Promise<RecordedHunt | null> {
  if (!Number.isSafeInteger(maxHours) || maxHours < 0) throw new Error('invalid maxHours');
  for (let hours = 0; hours <= maxHours; hours++) {
    if (hours > 0) await host.advance(1);
    const hunt = await newestRecordedHunt(pool, host.world.now());
    if (hunt) {
      await host.snapshotNow();
      return { eventId: hunt.id, worldTime: Number(hunt.world_time), hours };
    }
  }
  return null;
}
