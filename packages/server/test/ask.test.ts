import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { validateAskProgram } from '@vana/shared/askSpec';
import { createPool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { SimHost } from '../src/simHost.js';
import { buildApi } from '../src/api.js';
import type { AskModel } from '../src/ask/model.js';
import { testDatabaseUrl } from './testDatabase.js';

const url = testDatabaseUrl();
const maybe = url ? describe : describe.skip;
const pool = url ? createPool(url) : null;
const speciesDir = fileURLToPath(new URL('../../../config/species', import.meta.url));

let host: SimHost;
const apps: FastifyInstance[] = [];

beforeAll(async () => {
  if (!url) return;
  await migrate(pool!);
  await pool!.query('truncate events, snapshots, human_motion, follows, viewers, tracks, animal_archive cascade');
  host = new SimHost({ pool: pool!, seed: 5, speciesDir, initialAgents: { sambar: 10 }, minPopulation: { sambar: 10 }, landscape: null });
  await host.boot();
  await host.advance(24);
});

afterAll(async () => {
  // fetch() keeps idle keep-alive sockets open, which would make close() wait forever.
  for (const app of apps) { app.server.closeAllConnections(); await app.close(); }
  await host?.abort(); await pool?.end(); });

/** Every request the Ask route makes on its own app, so the test can prove it only reads. */
async function app(ask: Parameters<typeof buildApi>[0]['ask'] = {}, askPerMinute = 100, publicReadsPerMinute = 0) {
  const built = buildApi({ host, pool: pool!, limits: { publicReadsPerMinute, askPerMinute }, ask });
  const seen: string[] = [];
  built.addHook('onRequest', async (req) => { seen.push(`${req.method} ${req.url}`); });
  await built.ready();
  apps.push(built);
  return { api: built, seen };
}

type Sse = { event: string; data: unknown }[];
function sse(body: string): Sse {
  return body.split('\n\n').filter((block) => block.trim()).map((block) => {
    const lines = block.split('\n');
    const event = lines.find((l) => l.startsWith('event: '))!.slice(7);
    const data = lines.filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
    return { event, data: JSON.parse(data) };
  });
}
const ask = async (api: FastifyInstance, q: string, extra = '') => api.inject({ url: `/ask?q=${encodeURIComponent(q)}${extra}` });
type Facts = Record<string, { kind: string } & Record<string, unknown>>;
const factsOf = (events: Sse) => (events.find((e) => e.event === 'facts')!.data as { facts: Facts }).facts;
const programOf = (events: Sse) => events.find((e) => e.event === 'program')!.data as { program: string; mode: string; reason?: string };

maybe('GET /ask', () => {
  it('streams facts, a validated replay program and a done event, without a model', async () => {
    const { api } = await app();
    const res = await ask(api, 'How many sambar are left?');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(res.headers['x-mode']).toBe('replay');
    expect(res.headers['x-facts-digest']).toMatch(/^[0-9a-f]{16}$/);
    const events = sse(res.body);
    expect(events.map((e) => e.event)).toEqual(['facts', 'program', 'done']);
    const facts = factsOf(events), program = programOf(events);
    expect(program.mode).toBe('replay');
    expect(program.reason).toBe('model_not_configured');
    const kinds = Object.fromEntries(Object.entries(facts).map(([ref, f]) => [ref, f.kind as never]));
    expect(validateAskProgram(program.program, kinds).ok).toBe(true);
  });

  it('reports the same figures as the public read routes', async () => {
    const { api } = await app();
    const world = (await api.inject({ url: '/world' })).json();
    const facts = factsOf(sse((await ask(api, 'How many sambar are left?')).body));
    const species = Object.values(facts).find((f) => f.kind === 'species')!;
    const population = Object.values(facts).find((f) => f.kind === 'population')!;
    expect(species.living).toBe(world.population.sambar);
    expect(population.total).toBe(Object.values(world.population as Record<string, number>).reduce((a, b) => a + b, 0));
    expect(population.asOfWorldTime).toBe(world.worldTime);

    const list = (await api.inject({ url: '/animals/list?species=sambar&limit=500' })).json();
    const oldest = [...list.animals].sort((a, b) => b.ageDays - a.ageDays || (a.id < b.id ? -1 : 1))[0];
    const passport = (await api.inject({ url: `/animals/${oldest.id}/passport` })).json();
    const life = Object.values(factsOf(sse((await ask(api, 'Tell me the life story of the oldest sambar')).body))).find((f) => f.kind === 'life')!;
    expect(life).toMatchObject({ animalId: oldest.id, ageDays: Math.floor(passport.ageDays), lifeStage: passport.lifeStage,
      alive: passport.alive, generation: passport.generation, offspring: passport.lineage.offspring.length });
  });

  it('only reads public observation routes', async () => {
    const { api, seen } = await app();
    for (const q of ['Tell me the life story of the oldest sambar', 'Show me the last hunt', 'How many sambar are left?', 'Who is chasing the bounty?'])
      expect((await ask(api, q)).statusCode).toBe(200);
    const internal = seen.filter((line) => !line.startsWith('GET /ask'));
    expect(internal.length).toBeGreaterThan(0);
    for (const line of internal) {
      expect(line).toMatch(/^GET \//);
      expect(line).not.toMatch(/\/(agents\/me|admin|insights|rewards|ownership|play|challenges)|\/congo\/admin/);
    }
  });

  it('keeps a valid live program and marks it live', async () => {
    const model: AskModel = async function* ({ user }) {
      const ref = /(S\d) species -> SpeciesCard/.exec(user)![1]!;
      yield 'root = Answer([a])\n';
      yield `a = SpeciesCard("${ref}")`;
    };
    const { api } = await app({ model });
    const res = await ask(api, 'How many sambar are left?');
    expect(res.headers['x-mode']).toBe('live');
    const events = sse(res.body);
    expect(events.filter((e) => e.event === 'chunk').length).toBe(2);
    expect(programOf(events)).toMatchObject({ mode: 'live', program: expect.stringMatching(/SpeciesCard\("S\d"\)/) });
    expect(events.at(-1)!.event).toBe('done');
  });

  it('drops a live program that names an unknown id and sends the code-built one', async () => {
    const model: AskModel = async function* () { yield 'root = Answer([a])\na = LifeStory("L9")'; };
    const { api } = await app({ model });
    const program = programOf(sse((await ask(api, 'How many sambar are left?')).body));
    expect(program).toMatchObject({ mode: 'replay', reason: 'invalid_output' });
    expect(program.program).not.toContain('L9');
  });

  it('falls back when the model fails, and replay mode never calls it', async () => {
    let calls = 0;
    const model: AskModel = async function* () { calls++; throw new Error('provider down'); };
    const { api } = await app({ model });
    expect(programOf(sse((await ask(api, 'Show me the last hunt')).body))).toMatchObject({ mode: 'replay', reason: 'provider_unavailable' });
    expect(calls).toBe(1);
    expect(programOf(sse((await ask(api, 'Show me the last hunt', '&mode=replay')).body))).toMatchObject({ mode: 'replay', reason: 'replay_requested' });
    expect(calls).toBe(1);
  });

  it('rejects empty and over-long questions', async () => {
    const { api } = await app();
    expect((await api.inject({ url: '/ask' })).statusCode).toBe(400);
    expect((await ask(api, '   ')).statusCode).toBe(400);
    expect((await ask(api, 'a'.repeat(201))).statusCode).toBe(400);
    expect((await ask(api, 'a'.repeat(200))).statusCode).toBe(200);
  });

  it('refuses instead of streaming an empty answer when the records cannot be read', async () => {
    const { api } = await app({}, 100, 1);
    const res = await ask(api, 'Show me the last hunt');
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: 'checkpoint_history_unavailable' });
  });

  it('does not abort the model over real HTTP while the client is still listening', async () => {
    let abortedAtStart: boolean | null = null, abortedLater: boolean | null = null;
    const model: AskModel = async function* ({ user, signal }) {
      abortedAtStart = signal.aborted;
      await new Promise((resolve) => setTimeout(resolve, 100));
      abortedLater = signal.aborted;
      yield `root = Answer([a])\na = SpeciesCard("${/(S\d) species/.exec(user)![1]}")`;
    };
    const { api } = await app({ model });
    const base = await api.listen({ port: 0, host: '127.0.0.1' });
    const events = sse(await (await fetch(`${base}/ask?q=${encodeURIComponent('How many sambar are left?')}`)).text());
    expect([abortedAtStart, abortedLater]).toEqual([false, false]);
    expect(programOf(events).mode).toBe('live');
  });

  it('aborts the model when the client goes away', async () => {
    let started!: () => void;
    const begun = new Promise<void>((resolve) => { started = resolve; });
    const ended = new Promise<boolean>((resolve) => {
      const model: AskModel = async function* ({ signal }) {
        started();
        await new Promise((r) => { const t = setTimeout(r, 3000); signal.addEventListener('abort', () => { clearTimeout(t); r(null); }); });
        resolve(signal.aborted);
        yield '';
      };
      void app({ model }).then(async ({ api }) => {
        const base = await api.listen({ port: 0, host: '127.0.0.1' });
        const client = new AbortController();
        const res = await fetch(`${base}/ask?q=${encodeURIComponent('How many sambar are left?')}`, { signal: client.signal });
        await begun;
        client.abort();
        await res.body?.cancel().catch(() => undefined);
      });
    });
    expect(await ended).toBe(true);
  });

  it('has a rate limit of its own', async () => {
    const { api } = await app({}, 2);
    expect((await ask(api, 'hello')).statusCode).toBe(200);
    expect((await ask(api, 'hello')).statusCode).toBe(200);
    const third = await ask(api, 'hello');
    expect(third.statusCode).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
  });
});
