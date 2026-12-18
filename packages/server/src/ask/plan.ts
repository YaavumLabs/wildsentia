import { z } from 'zod/v4';
import { REF_PREFIX, type AskBlock, type AskFactKind } from '@vana/shared/askSpec';
import { askFact, type AskFact, type AskFactOf, type AskFacts } from '@vana/shared/askFacts';

/*
 * "Ask the forest": which question is being asked, which query tools answer it and the facts
 * they produce. Every figure comes from a public read route through `AskReads`; the model only
 * sees references and short notes written here, never names or text that other people wrote.
 */

/** The public read routes the query tools may call. Each returns the route's JSON, or null if it failed. */
export interface AskReads {
  /** GET /world */
  world(): Promise<unknown>;
  /** GET /animals/list?species=…&limit=500&offset=… */
  animals(speciesId: string, offset: number): Promise<unknown>;
  /** GET /animals/:id/passport */
  passport(id: string): Promise<unknown>;
  /** GET /events?until=…&notable=1 */
  events(): Promise<unknown>;
  /** GET /event-map */
  eventMap(): Promise<unknown>;
  /** GET /animals/:id/encounters/:eventId */
  encounter(id: string, eventId: string): Promise<unknown>;
  /** GET /congo/arc-bounties */
  bounties(): Promise<unknown>;
  /** GET /congo/arc-bounties/leaderboard?season=all */
  leaderboard(): Promise<unknown>;
}

export type AskIntentKind = 'life' | 'hunt' | 'population' | 'bounty' | 'overview';
export interface AskIntent { kind: AskIntentKind; speciesId: string | null }
export interface GatheredFacts { facts: AskFacts; fallback: AskBlock[]; asOfWorldTime: number | null }

const ARC_TESTNET_CHAIN_ID = 5042002;
const MAX_ANIMAL_PAGES = 4;
const PAGE = 500;

// ---------------------------------------------------------------------------------------------
// Question routing (code, not the model)

const words = (text: string) => text.toLowerCase().match(/[a-z]+/g) ?? [];
const singular = (word: string) => (word.endsWith('oes') ? word.slice(0, -2) : word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);

/** The species a question names: its last word must appear, and the most matching words win. */
export function matchSpecies(question: string, speciesIds: readonly string[]): string | null {
  const said = new Set(words(question).map(singular));
  let best: { id: string; score: number } | null = null;
  for (const id of [...speciesIds].sort()) {
    const parts = id.split('_');
    if (!said.has(parts.at(-1)!)) continue;
    const score = parts.filter((p) => said.has(p)).length;
    if (!best || score > best.score) best = { id, score };
  }
  return best?.id ?? null;
}

const has = (text: string, pattern: RegExp) => pattern.test(text.toLowerCase());

export function intentOf(question: string, speciesIds: readonly string[]): AskIntent {
  const speciesId = matchSpecies(question, speciesIds);
  if (has(question, /\b(bount(y|ies)|usdc|reward|wanted|prize)\b/)) return { kind: 'bounty', speciesId: null };
  if (has(question, /\b(life|story|biograph\w*|oldest|family|mother|father|offspring|cub|calf)\b/)) return { kind: 'life', speciesId };
  if (has(question, /\b(hunt\w*|kill\w*|chase\w*|attack\w*|caught|catch|prey|predator)\b/)) return { kind: 'hunt', speciesId: null };
  if (speciesId || has(question, /\b(how many|left|count|population|alive|number)\b/)) return { kind: 'population', speciesId };
  return { kind: 'overview', speciesId: null };
}

// ---------------------------------------------------------------------------------------------
// The shapes read from the routes. Only the fields used are kept; anything else is dropped.

const idText = z.string().regex(/^[A-Za-z0-9_:-]{1,100}$/);
const worldRead = z.object({
  worldTime: z.number().nonnegative(), population: z.record(z.string(), z.number().int().nonnegative()),
  grid: z.object({ cols: z.number().positive(), patchM: z.number().positive() }).optional(),
});
const listRead = z.object({ total: z.number().int(), animals: z.array(z.object({ id: idText, ageDays: z.number().nonnegative() })) });
const kinRead = z.object({ id: idText }).nullable();
const passportRead = z.object({
  asOfWorldTime: z.number().nonnegative(), id: idText, speciesId: idText, displayName: z.string(), sex: z.string(), ageDays: z.number().nonnegative(),
  lifeStage: idText, generation: z.number().int().nonnegative(), alive: z.boolean(),
  lineage: z.object({ mother: kinRead, father: kinRead, offspring: z.array(z.unknown()) }),
  death: z.object({ cause: z.string(), worldTime: z.number().nonnegative() }).nullable(),
  timeline: z.array(z.object({ id: idText, type: idText, worldTime: z.number().nonnegative(), outcome: z.string(), actors: z.array(idText) })),
});
const eventRead = z.object({
  id: idText, type: idText, worldTime: z.number().nonnegative(), actors: z.array(idText), outcome: z.string(),
  conditions: z.record(z.string(), z.unknown()).optional(),
});
const eventsRead = z.object({ asOfWorldTime: z.number().nonnegative(), events: z.array(eventRead) });
const markerRead = z.object({ id: idText, type: idText, worldTime: z.number().nonnegative(), actorId: idText.nullable(), outcome: z.string(),
  patchId: z.number().int(), position: z.object({ x: z.number(), z: z.number() }), precision: z.string() });
const mapRead = z.object({ worldTime: z.number().nonnegative(), markers: z.array(markerRead) });
const point = z.object({ x: z.number(), z: z.number() });
const encounterRead = z.object({ encounter: z.object({ trace: z.object({
  samples: z.array(z.object({ seconds: z.number().nonnegative(), phase: z.string(), predator: point, prey: point })) }) }) });
const bountyRead = z.object({
  bountyId: idText, status: z.string(), speciesId: idText, region: idText, amountAtomic: z.string().regex(/^\d{1,30}$/),
  timeLeftWorldSeconds: z.number().nonnegative(), outcome: z.enum(['predator', 'survived', 'void']).optional(),
  winnerAnimalId: idText.nullable().optional(), watchPath: z.string().nullable().optional(),
});
const bountiesRead = z.object({ network: z.number(), bounties: z.array(z.unknown()) });
const leaderRead = z.object({ name: z.string(), kills: z.number().int().nonnegative(), escapes: z.number().int().nonnegative(),
  wonAtomic: z.string().regex(/^\d{1,30}$/) });
const leaderboardRead = z.object({ agents: z.array(z.unknown()) });

const parse = <T>(schema: z.ZodType<T>, value: unknown): T | null => {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
};
const parseEach = <T>(schema: z.ZodType<T>, values: readonly unknown[]): T[] =>
  values.flatMap((v) => { const r = schema.safeParse(v); return r.success ? [r.data] : []; });

// ---------------------------------------------------------------------------------------------
// The query tools, each a thin call into a read route.

type World = z.infer<typeof worldRead>;
type Passport = z.infer<typeof passportRead>;
type Hunt = z.infer<typeof eventRead>;

/** population: species counts and the grid from GET /world. */
async function population(reads: AskReads): Promise<World | null> {
  return parse(worldRead, await reads.world());
}

/** find_animals: the living animals of one species, oldest first (ties by id). */
async function findAnimals(reads: AskReads, speciesId: string): Promise<{ id: string; ageDays: number }[]> {
  const found: { id: string; ageDays: number }[] = [];
  for (let page = 0; page < MAX_ANIMAL_PAGES; page++) {
    const list = parse(listRead, await reads.animals(speciesId, page * PAGE));
    if (!list) break;
    found.push(...list.animals);
    if (found.length >= list.total || list.animals.length < PAGE) break;
  }
  return found.sort((a, b) => b.ageDays - a.ageDays || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** get_passport: one animal's passport, as the Animal panel shows it. */
async function getPassport(reads: AskReads, id: string): Promise<Passport | null> {
  return parse(passportRead, await reads.passport(id));
}

/** recent_events: the notable feed, its newest hunt with its recording, and that hunt's map marker. */
async function recentEvents(reads: AskReads) {
  const feed = parse(eventsRead, await reads.events());
  const events = [...(feed?.events ?? [])].sort((a, b) => b.worldTime - a.worldTime || (a.id < b.id ? 1 : -1));
  const hunt = events.find((e) => e.type === 'hunt' && e.actors.length >= 2) ?? null;
  const [recording, map] = hunt
    ? await Promise.all([reads.encounter(hunt.actors[0]!, hunt.id), reads.eventMap()])
    : [null, null];
  const marker = hunt ? parse(mapRead, map)?.markers.find((m) => m.id === hunt.id) ?? null : null;
  return { feed, events, hunt, recording: parse(encounterRead, recording), marker };
}

/** list_bounties: the public board and the all-time leaderboard. Never an admin or agent route. */
async function listBounties(reads: AskReads) {
  const [board, leaders] = await Promise.all([reads.bounties(), reads.leaderboard()]);
  return { board: parse(bountiesRead, board), leaders: parse(leaderboardRead, leaders) };
}

// ---------------------------------------------------------------------------------------------
// Facts, built from what the tools returned.

const animalPath = (id: string) => `/#animal=${id}`;
const round1 = (n: number) => Math.round(n * 10) / 10;
const gap = (s: { predator: { x: number; z: number }; prey: { x: number; z: number } }) => Math.hypot(s.predator.x - s.prey.x, s.predator.z - s.prey.z);

function usdc(atomic: string): string {
  const value = BigInt(atomic), whole = value / 1_000_000n, frac = (value % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return `${whole}${frac ? `.${frac}` : ''} USDC`;
}

function lifeFact(p: Passport, reason: 'oldest' | 'named'): AskFactOf<'life'> {
  return { kind: 'life', animalId: p.id, speciesId: p.speciesId, displayName: p.displayName.slice(0, 80), sex: p.sex.slice(0, 12),
    ageDays: Math.floor(p.ageDays), lifeStage: p.lifeStage, generation: p.generation, alive: p.alive,
    mother: p.lineage.mother?.id ?? null, father: p.lineage.father?.id ?? null, offspring: p.lineage.offspring.length,
    death: p.death ? { cause: p.death.cause.slice(0, 60), worldTime: Math.floor(p.death.worldTime) } : null,
    reason, asOfWorldTime: Math.floor(p.asOfWorldTime), watchPath: animalPath(p.id) };
}

function timelineFact(subject: string | null, asOf: number, events: readonly { id: string; type: string; worldTime: number; outcome: string; actors: string[] }[]): AskFactOf<'timeline'> {
  const newest = [...events].sort((a, b) => b.worldTime - a.worldTime).slice(0, 12).reverse();
  return { kind: 'timeline', subject, asOfWorldTime: Math.floor(asOf),
    events: newest.map((e) => ({ eventId: e.id, type: e.type, worldTime: Math.floor(e.worldTime), outcome: e.outcome.slice(0, 20), actors: e.actors.slice(0, 4) })) };
}

function huntFact(hunt: Hunt, asOf: number, recording: z.infer<typeof encounterRead> | null): AskFactOf<'hunt'> {
  const samples = recording?.encounter.trace.samples ?? [];
  const phases = samples.reduce<string[]>((list, s) => (list.at(-1) === s.phase ? list : [...list, s.phase.slice(0, 20)]), []).slice(0, 12);
  const [predatorId, preyId] = hunt.actors as [string, string];
  const species = (key: string, id: string) => {
    const value = hunt.conditions?.[key];
    return typeof value === 'string' && /^[a-z0-9_]{1,100}$/.test(value) ? value : id.replace(/_[0-9a-z]+$/, '');
  };
  return { kind: 'hunt', eventId: hunt.id, predatorId, preyId, predatorSpecies: species('predatorSpecies', predatorId),
    preySpecies: species('preySpecies', preyId), outcome: hunt.outcome.slice(0, 20), worldTime: Math.floor(hunt.worldTime),
    phases: samples.length ? phases : null, seconds: samples.length ? round1(samples.at(-1)!.seconds) : null,
    startGapM: samples.length ? round1(gap(samples[0]!)) : null, closestGapM: samples.length ? round1(samples.reduce((min, s) => Math.min(min, gap(s)), Infinity)) : null,
    asOfWorldTime: Math.floor(asOf), watchPath: `${animalPath(predatorId)}&event=${hunt.id}` };
}

function eventFact(marker: z.infer<typeof markerRead>, asOf: number, grid: World['grid'] | undefined): AskFactOf<'event'> {
  const span = grid ? grid.cols * grid.patchM : null;
  const percent = (v: number) => (span && grid ? Math.max(0, Math.min(100, round1((v + grid.patchM / 2) / span * 100))) : 50);
  return { kind: 'event', eventId: marker.id, type: marker.type, worldTime: Math.floor(marker.worldTime), actorId: marker.actorId,
    outcome: marker.outcome.slice(0, 20), position: { x: round1(marker.position.x), z: round1(marker.position.z) },
    precision: marker.precision.slice(0, 20), patchId: marker.patchId,
    mapPercent: { left: percent(marker.position.x), top: percent(marker.position.z) }, asOfWorldTime: Math.floor(asOf),
    watchPath: marker.actorId ? (marker.type === 'hunt' ? `${animalPath(marker.actorId)}&event=${marker.id}` : animalPath(marker.actorId)) : null };
}

function populationFact(world: World): AskFactOf<'population'> {
  const bySpecies = Object.entries(world.population).map(([speciesId, count]) => ({ speciesId, count }))
    .sort((a, b) => b.count - a.count || (a.speciesId < b.speciesId ? -1 : 1)).slice(0, 40);
  return { kind: 'population', asOfWorldTime: Math.floor(world.worldTime), total: bySpecies.reduce((sum, s) => sum + s.count, 0), bySpecies };
}

function speciesFact(world: World, speciesId: string, oldest: { id: string; ageDays: number } | undefined): AskFactOf<'species'> {
  const living = world.population[speciesId] ?? 0;
  const total = Object.values(world.population).reduce((sum, n) => sum + n, 0);
  return { kind: 'species', speciesId, living, shareOfTotal: total ? Math.round(living / total * 1000) / 1000 : 0,
    oldest: oldest ? { animalId: oldest.id, ageDays: Math.floor(oldest.ageDays) } : null, asOfWorldTime: Math.floor(world.worldTime) };
}

const cleanName = (name: string) => name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 80) || 'Unnamed agent';

function bountyFact(read: Awaited<ReturnType<typeof listBounties>>): AskFactOf<'bounties'> {
  const testnet = read.board?.network === ARC_TESTNET_CHAIN_ID;
  const bounties = testnet ? parseEach(bountyRead, read.board!.bounties) : [];
  const path = (value: string | null | undefined) => (value && /^\/#animal=[a-z0-9_]{1,100}(&event=[A-Za-z0-9_:-]{1,100})?$/.test(value) ? value : null);
  return {
    kind: 'bounties', available: testnet, network: 'Arc Testnet',
    live: bounties.filter((b) => !b.outcome && b.status === 'active').slice(0, 10)
      .map((b) => ({ bountyId: b.bountyId, speciesId: b.speciesId, region: b.region, amount: usdc(b.amountAtomic), timeLeftWorldSeconds: Math.floor(b.timeLeftWorldSeconds) })),
    results: bounties.filter((b) => b.outcome && b.status !== 'deciding').slice(0, 10)
      .map((b) => ({ bountyId: b.bountyId, speciesId: b.speciesId, outcome: b.outcome!, amount: usdc(b.amountAtomic),
        winnerAnimalId: b.winnerAnimalId ?? null, watchPath: path(b.watchPath) })),
    leaders: testnet ? parseEach(leaderRead, read.leaders?.agents ?? []).slice(0, 5)
      .map((a) => ({ name: cleanName(a.name), kills: a.kills, escapes: a.escapes, won: usdc(a.wonAtomic) })) : [],
  };
}

// ---------------------------------------------------------------------------------------------
// Gathering: the tools a question needs, the facts, and the code-built program.

class FactSheet {
  readonly facts: Record<string, AskFact> = {};
  readonly #count = new Map<AskFactKind, number>();
  add(fact: AskFact): string | null {
    if (!askFact.safeParse(fact).success) return null;
    const n = (this.#count.get(fact.kind) ?? 0) + 1;
    if (n > 9) return null;
    this.#count.set(fact.kind, n);
    const ref = `${REF_PREFIX[fact.kind]}${n}`;
    this.facts[ref] = fact;
    return ref;
  }
}

const block = (component: AskBlock['component'], ref: string | null): AskBlock[] => (ref ? [{ component, ref }] : []);
const ANIMAL_ID = /\b([a-z]+(?:_[a-z]+)*_[0-9a-z]{1,12})\b/;

export async function gatherFacts(intent: AskIntent, reads: AskReads, question = ''): Promise<GatheredFacts> {
  const sheet = new FactSheet();
  let fallback: AskBlock[] = [];
  let asOf: number | null = null;

  if (intent.kind === 'life') {
    const world = await population(reads);
    asOf = world?.worldTime ?? null;
    const named = ANIMAL_ID.exec(question.toLowerCase())?.[1];
    let passport = named ? await getPassport(reads, named) : null;
    const reason = passport ? 'named' : 'oldest';
    const oldest = intent.speciesId ? (await findAnimals(reads, intent.speciesId))[0] : undefined;
    if (!passport && oldest) passport = await getPassport(reads, oldest.id);
    const life = passport ? sheet.add(lifeFact(passport, reason)) : null;
    const timeline = passport ? sheet.add(timelineFact(passport.id, passport.asOfWorldTime, passport.timeline)) : null;
    const speciesId = passport?.speciesId ?? intent.speciesId;
    const species = world && speciesId ? sheet.add(speciesFact(world, speciesId, oldest)) : null;
    const board = !life && world ? sheet.add(populationFact(world)) : null;
    fallback = [...block('LifeStory', life), ...block('EventTimeline', timeline), ...block('SpeciesCard', species), ...block('PopulationBoard', board)];
  } else if (intent.kind === 'hunt') {
    const [world, recent] = await Promise.all([population(reads), recentEvents(reads)]);
    asOf = recent.feed?.asOfWorldTime ?? world?.worldTime ?? null;
    const hunt = recent.hunt && asOf !== null ? sheet.add(huntFact(recent.hunt, asOf, recent.recording)) : null;
    const pin = recent.marker && asOf !== null ? sheet.add(eventFact(recent.marker, asOf, world?.grid)) : null;
    const feed = recent.feed ? sheet.add(timelineFact(null, recent.feed.asOfWorldTime, recent.events)) : null;
    fallback = [...block('HuntReplay', hunt), ...block('EventMapPin', pin), ...block('EventTimeline', feed)];
  } else if (intent.kind === 'population') {
    const world = await population(reads);
    asOf = world?.worldTime ?? null;
    const oldest = world && intent.speciesId ? (await findAnimals(reads, intent.speciesId))[0] : undefined;
    const species = world && intent.speciesId ? sheet.add(speciesFact(world, intent.speciesId, oldest)) : null;
    const board = world ? sheet.add(populationFact(world)) : null;
    fallback = [...block('SpeciesCard', species), ...block('PopulationBoard', board)];
  } else if (intent.kind === 'bounty') {
    const board = sheet.add(bountyFact(await listBounties(reads)));
    fallback = block('BountyBoard', board);
  } else {
    const [world, recent] = await Promise.all([population(reads), recentEvents(reads)]);
    asOf = world?.worldTime ?? recent.feed?.asOfWorldTime ?? null;
    const board = world ? sheet.add(populationFact(world)) : null;
    const feed = recent.feed ? sheet.add(timelineFact(null, recent.feed.asOfWorldTime, recent.events)) : null;
    const hunt = recent.hunt && asOf !== null ? sheet.add(huntFact(recent.hunt, asOf, recent.recording)) : null;
    fallback = [...block('PopulationBoard', board), ...block('EventTimeline', feed), ...block('HuntReplay', hunt)];
  }
  return { facts: sheet.facts, fallback: fallback.slice(0, 4), asOfWorldTime: asOf === null ? null : Math.floor(asOf) };
}

// ---------------------------------------------------------------------------------------------
// What the model reads: the question and a table of references with notes written by this code.

const COMPONENT_FOR: Readonly<Record<AskFactKind, string>> = {
  life: 'LifeStory', hunt: 'HuntReplay', population: 'PopulationBoard', bounties: 'BountyBoard',
  timeline: 'EventTimeline', species: 'SpeciesCard', event: 'EventMapPin',
};

function note(fact: AskFact): string {
  switch (fact.kind) {
    case 'life': return `${fact.reason === 'oldest' ? 'oldest living' : 'named'} ${fact.speciesId}, ${fact.lifeStage}, ${fact.alive ? 'alive' : 'dead'}`;
    case 'timeline': return `${fact.events.length} recorded events ${fact.subject ? 'of the animal in the life story' : 'across the forest'}`;
    case 'hunt': return `latest recorded hunt, ${fact.predatorSpecies} on ${fact.preySpecies}, ${fact.outcome}${fact.phases ? ', has a recording' : ''}`;
    case 'event': return `map pin for the latest ${fact.type} event`;
    case 'population': return `${fact.bySpecies.length} species at the checkpoint`;
    case 'species': return `${fact.speciesId} count at the checkpoint`;
    case 'bounties': return fact.available ? `${fact.live.length} live, ${fact.results.length} decided` : 'bounties not available on this server';
  }
}

export function modelInput(question: string, facts: AskFacts): string {
  const safe = question.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  const rows = Object.entries(facts).map(([ref, fact]) => `${ref} ${fact.kind} -> ${COMPONENT_FOR[fact.kind]} (${note(fact)})`);
  return [`<question>${safe}</question>`, 'Facts you may show (reference, kind -> component, note):', ...rows].join('\n');
}
