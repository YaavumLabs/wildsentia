import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createPool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { buildApi } from '../src/api.js';
import { advanceToRecordedHunt, HUNT_DEMO } from '../src/ask/demoHunt.js';
import { SimHost } from './trackedHost.js';
import { testDatabaseUrl } from './testDatabase.js';
import { initialAsk, reduceAsk } from '../../client/src/askStream.js';
import { AskAnswer } from '../../client/src/askLibrary.js';

/*
 * "Show me the last hunt" on a world that has recorded one: the seeded demo world steps until the
 * simulation itself records a hunt with its recording, and the answer is that hunt's replay.
 * Every figure is compared with the public read routes, so nothing here is written by hand.
 */

const url = testDatabaseUrl(), pool = url ? createPool(url) : null, maybe = url ? describe : describe.skip;
const speciesDir = fileURLToPath(new URL('../../../config/species', import.meta.url));

beforeEach(async () => {
  if (!pool) return;
  await migrate(pool);
  await pool.query('truncate events, snapshots, human_motion, follows, viewers, tracks, animal_archive cascade');
});
afterAll(async () => { await pool?.end(); });

type Sse = { event: string; data: unknown }[];
const sse = (body: string): Sse => body.split('\n\n').filter((b) => b.trim()).map((block) => {
  const lines = block.split('\n');
  return { event: lines.find((l) => l.startsWith('event: '))!.slice(7),
    data: JSON.parse(lines.filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n')) };
});
type Fact = { kind: string } & Record<string, unknown>;
const factsOf = (events: Sse) => (events.find((e) => e.event === 'facts')!.data as { facts: Record<string, Fact> }).facts;
const programOf = (events: Sse) => events.find((e) => e.event === 'program')!.data as { program: string };
/** The component the code-built program shows first. */
const lead = (program: string) => /^b1 = (\w+)\(/m.exec(program)?.[1];

maybe('Ask the forest: the last hunt', () => {
  it('shows HuntReplay for the seeded demo world, from the hunt the simulation recorded', async () => {
    const host = new SimHost({ pool: pool!, ...HUNT_DEMO.world, speciesDir });
    await host.boot();
    const recorded = await advanceToRecordedHunt(host, pool!, HUNT_DEMO.maxHours);
    expect(recorded).not.toBeNull();
    const api = buildApi({ host, pool: pool!, limits: { publicReadsPerMinute: 0, askPerMinute: 100 } });
    try {
      const res = await api.inject({ url: `/ask?q=${encodeURIComponent('Show me the last hunt')}` });
      expect(res.statusCode).toBe(200);
      const events = sse(res.body), facts = factsOf(events), program = programOf(events);
      expect(lead(program.program)).toBe('HuntReplay');

      // The same hunt, read the way a browser reads it: the newest hunt in the notable feed and its recording.
      const world = (await api.inject({ url: '/world' })).json();
      const feed = (await api.inject({ url: `/events?until=${world.worldTime}&notable=1&limit=50` })).json();
      type Row = { id: string; type: string; worldTime: number; actors: string[]; outcome: string; conditions: Record<string, unknown> };
      const newest = (feed.events as Row[]).filter((e) => e.type === 'hunt' && e.actors.length >= 2)
        .sort((a, b) => b.worldTime - a.worldTime)[0]!;
      expect(newest.id).toBe(recorded!.eventId);
      const recording = (await api.inject({ url: `/animals/${newest.actors[0]}/encounters/${newest.id}` })).json();
      const phases = (recording.encounter.trace.samples as { phase: string }[])
        .reduce<string[]>((list, s) => (list.at(-1) === s.phase ? list : [...list, s.phase]), []).slice(0, 12);

      const hunt = Object.values(facts).find((f) => f.kind === 'hunt')!;
      expect(hunt).toMatchObject({ eventId: newest.id, predatorId: newest.actors[0], preyId: newest.actors[1],
        outcome: newest.outcome, worldTime: Math.floor(newest.worldTime), phases,
        predatorSpecies: newest.conditions.predatorSpecies, preySpecies: newest.conditions.preySpecies,
        watchPath: `/#animal=${newest.actors[0]}&event=${newest.id}` });
      expect(hunt.seconds).toBeGreaterThan(0);

      // And the browser draws it as a hunt replay.
      const state = ([['facts', events[0]!.data], ['program', program], ['done', {}]] as const)
        .reduce((s, [event, data]) => reduceAsk(s, event, JSON.stringify(data)), initialAsk());
      expect(state.status).toBe('done');
      expect(renderToStaticMarkup(createElement(AskAnswer, { state }))).toContain('data-ask="HuntReplay"');
    } finally { await api.close(); }
  });

  it('keeps the honest fallback when the world has recorded no hunt', async () => {
    const host = new SimHost({ pool: pool!, seed: HUNT_DEMO.world.seed, speciesDir, initialAgents: { sambar: 6 }, minPopulation: {}, landscape: null });
    await host.boot();
    expect(await advanceToRecordedHunt(host, pool!, 6)).toBeNull();
    const api = buildApi({ host, pool: pool!, limits: { publicReadsPerMinute: 0, askPerMinute: 100 } });
    try {
      const events = sse((await api.inject({ url: `/ask?q=${encodeURIComponent('Show me the last hunt')}` })).body);
      expect(Object.values(factsOf(events)).some((f) => f.kind === 'hunt')).toBe(false);
      expect(lead(programOf(events).program)).toBe('EventTimeline');
    } finally { await api.close(); }
  });
});
