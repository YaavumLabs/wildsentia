import { z } from 'zod/v4';

/*
 * The facts behind an "Ask the forest" answer. The server builds every one of them from the
 * public read routes (/world, /animals/*, /events, /event-map, /congo/arc-bounties). The model
 * never writes a fact; it only picks components that show them by reference.
 */

const id = z.string().regex(/^[A-Za-z0-9_:-]{1,100}$/);
const time = z.number().int().nonnegative();
/** A path inside the observer page: follow an animal, or open one of its recordings. */
export const watchPath = z.string().regex(/^\/#animal=[a-z0-9_]{1,100}(&event=[A-Za-z0-9_:-]{1,100})?$/);

const timelineEntry = z.object({ eventId: id, type: id, worldTime: time, outcome: z.string().max(20), actors: z.array(id).max(4) });

export const lifeFact = z.object({
  kind: z.literal('life'), animalId: id, speciesId: id, displayName: z.string().max(80), sex: z.string().max(12),
  ageDays: z.number().int().nonnegative(), lifeStage: id, generation: z.number().int().nonnegative(), alive: z.boolean(),
  mother: id.nullable(), father: id.nullable(), offspring: z.number().int().nonnegative(),
  death: z.object({ cause: z.string().max(60), worldTime: time }).nullable(),
  /** Why this animal: the oldest living one of its species, or the one named in the question. */
  reason: z.enum(['oldest', 'named']), asOfWorldTime: time, watchPath,
});

export const timelineFact = z.object({
  kind: z.literal('timeline'), subject: id.nullable(), asOfWorldTime: time, events: z.array(timelineEntry).max(12),
});

export const huntFact = z.object({
  kind: z.literal('hunt'), eventId: id, predatorId: id, preyId: id, predatorSpecies: id, preySpecies: id,
  outcome: z.string().max(20), worldTime: time,
  /** Measured from the saved recording when it has one; null when only the event is retained. */
  phases: z.array(z.string().max(20)).max(12).nullable(), seconds: z.number().nonnegative().nullable(),
  startGapM: z.number().nonnegative().nullable(), closestGapM: z.number().nonnegative().nullable(),
  asOfWorldTime: time, watchPath,
});

export const eventFact = z.object({
  kind: z.literal('event'), eventId: id, type: id, worldTime: time, actorId: id.nullable(), outcome: z.string().max(20),
  position: z.object({ x: z.number(), z: z.number() }), precision: z.string().max(20), patchId: z.number().int(),
  /** The marker's place on the event map, in percent of the world's width and depth. */
  mapPercent: z.object({ left: z.number().min(0).max(100), top: z.number().min(0).max(100) }),
  asOfWorldTime: time, watchPath: watchPath.nullable(),
});

export const populationFact = z.object({
  kind: z.literal('population'), asOfWorldTime: time, total: z.number().int().nonnegative(),
  bySpecies: z.array(z.object({ speciesId: id, count: z.number().int().nonnegative() })).max(40),
});

export const speciesFact = z.object({
  kind: z.literal('species'), speciesId: id, living: z.number().int().nonnegative(), shareOfTotal: z.number().min(0).max(1),
  oldest: z.object({ animalId: id, ageDays: z.number().int().nonnegative() }).nullable(), asOfWorldTime: time,
});

const usdcText = z.string().regex(/^\d{1,12}(\.\d{1,6})? USDC$/);
export const bountyFact = z.object({
  kind: z.literal('bounties'),
  /** False when this server runs without the Arc bounty routes. */
  available: z.boolean(), network: z.literal('Arc Testnet'),
  live: z.array(z.object({ bountyId: id, speciesId: id, region: id, amount: usdcText, timeLeftWorldSeconds: time })).max(10),
  results: z.array(z.object({ bountyId: id, speciesId: id, outcome: z.enum(['predator', 'survived', 'void']), amount: usdcText,
    winnerAnimalId: id.nullable(), watchPath: watchPath.nullable() })).max(10),
  /** Agent names are chosen by other people: shown as plain text, never sent to the model. */
  leaders: z.array(z.object({ name: z.string().max(80), kills: z.number().int().nonnegative(), escapes: z.number().int().nonnegative(),
    won: usdcText })).max(5),
});

export const askFact = z.discriminatedUnion('kind', [lifeFact, timelineFact, huntFact, eventFact, populationFact, speciesFact, bountyFact]);
export type AskFact = z.infer<typeof askFact>;
export type AskFactOf<K extends AskFact['kind']> = Extract<AskFact, { kind: K }>;
export const askFacts = z.record(z.string().regex(/^[A-Z][1-9]$/), askFact);
export type AskFacts = z.infer<typeof askFacts>;

/** What the facts event carries: the facts, the checkpoint they come from and the attempted mode. */
export const askFactsEvent = z.object({
  mode: z.enum(['live', 'replay']), asOfWorldTime: time.nullable(), digest: z.string().regex(/^[0-9a-f]{16}$/),
  notice: z.string().max(300), facts: askFacts,
});
export type AskFactsEvent = z.infer<typeof askFactsEvent>;

export const askProgramEvent = z.object({
  program: z.string().max(2000), mode: z.enum(['live', 'replay']),
  reason: z.enum(['model_not_configured', 'replay_requested', 'provider_unavailable', 'invalid_output', 'busy']).optional(),
});
export type AskProgramEvent = z.infer<typeof askProgramEvent>;

export const ASK_NOTICE = 'Read from the latest saved checkpoint, which can lag the forest on screen. Bounties are testnet USDC on Arc Testnet.';
