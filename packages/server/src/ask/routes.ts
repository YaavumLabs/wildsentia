import { createHash } from 'node:crypto';
import { PassThrough } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { ASK_PROGRAM_MAX, ASK_QUESTION_MAX, askProgram, validateAskProgram, type AskFactKinds } from '@vana/shared/askSpec';
import { ASK_NOTICE, type AskFacts, type AskProgramEvent } from '@vana/shared/askFacts';
import { WindowRateLimit } from '../limits.js';
import { networkKey } from '../network.js';
import { askSystemPrompt, type AskModel } from './model.js';
import { gatherFacts, intentOf, modelInput, type AskReads } from './plan.js';

/*
 * GET /ask?q= — "Ask the forest". A spectator's question becomes a screen of OpenUI panels.
 * Code reads every fact through the same public read routes the observer uses, the model only
 * picks and orders panels by reference, and a program that names anything unknown is replaced
 * by one built from the same facts. It is a GET that only reads: watch, never control.
 */

export interface AskDeps {
  /** The loopback model (askModelConfig + loopbackModel); absent, every answer is the code-built one. */
  model?: AskModel | null;
  /** Questions per visitor network per minute (VANA_ASK_PER_MINUTE); 0 turns the limit off. */
  perMinute?: number;
}

const MODEL_TIMEOUT_MS = 90_000;
const ID = /^[A-Za-z0-9_:-]{1,100}$/;

/**
 * The query tools' read routes, called in-process so they pass the same hooks (checkpoint
 * pinning, read limits counted against the asker) as a browser's request. GET only, fixed paths.
 */
function injectedReads(app: FastifyInstance, ip: string): AskReads {
  const get = async (url: string): Promise<unknown> => {
    const res = await app.inject({ method: 'GET', url, remoteAddress: ip });
    return res.statusCode === 200 ? res.json() : null;
  };
  let world: Promise<unknown> | null = null;
  const readWorld = () => (world ??= get('/world'));
  const id = (value: string) => (ID.test(value) ? encodeURIComponent(value) : null);
  return {
    world: readWorld,
    animals: (species, offset) => (id(species) ? get(`/animals/list?species=${id(species)}&limit=500&offset=${Math.max(0, Math.floor(offset))}`) : Promise.resolve(null)),
    passport: (animal) => (id(animal) ? get(`/animals/${id(animal)}/passport`) : Promise.resolve(null)),
    events: async () => {
      const now = (await readWorld() as { worldTime?: unknown } | null)?.worldTime;
      return typeof now === 'number' && Number.isFinite(now) ? get(`/events?until=${Math.floor(now)}&notable=1&limit=50`) : null;
    },
    eventMap: () => get('/event-map'),
    encounter: (animal, eventId) => (id(animal) && id(eventId) ? get(`/animals/${id(animal)}/encounters/${id(eventId)}`) : Promise.resolve(null)),
    bounties: () => get('/congo/arc-bounties'),
    leaderboard: () => get('/congo/arc-bounties/leaderboard?season=all'),
  };
}

const kindsOf = (facts: AskFacts): AskFactKinds => Object.fromEntries(Object.entries(facts).map(([ref, f]) => [ref, f.kind]));
const digest = (facts: AskFacts) => createHash('sha256').update(JSON.stringify(facts)).digest('hex').slice(0, 16);
const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

export function installAsk(app: FastifyInstance, deps: AskDeps): void {
  const limiter = deps.perMinute && deps.perMinute > 0 ? new WindowRateLimit(deps.perMinute) : null;
  let busy = false;

  app.get<{ Querystring: { q?: string; mode?: string } }>('/ask', async (request, reply) => {
    const question = typeof request.query.q === 'string' ? request.query.q.trim() : '';
    if (!question || question.length > ASK_QUESTION_MAX) return reply.code(400).send({ error: 'bad_question', max: ASK_QUESTION_MAX });
    if (request.query.mode !== undefined && request.query.mode !== 'replay') return reply.code(400).send({ error: 'bad_mode' });
    if (limiter && !limiter.take(networkKey(request.ip))) return reply.code(429).header('Retry-After', '60').send({ error: 'rate_limited' });

    const reads = injectedReads(app, request.ip);
    const world = await reads.world() as { population?: Record<string, number> } | null;
    if (!world?.population) return reply.code(503).send({ error: 'checkpoint_history_unavailable' });
    const intent = intentOf(question, Object.keys(world.population));
    const { facts, fallback, asOfWorldTime } = await gatherFacts(intent, reads, question);
    // A read failed partway (for example the asker's public read limit): say so rather than send an empty answer.
    if (fallback.length === 0) return reply.code(503).send({ error: 'checkpoint_history_unavailable' });
    const kinds = kindsOf(facts);
    const codeBuilt = askProgram(fallback);

    const replayReason: AskProgramEvent['reason'] | null = request.query.mode === 'replay' ? 'replay_requested'
      : !deps.model ? 'model_not_configured' : null;
    const factsDigest = digest(facts);
    const stream = new PassThrough();
    reply.code(200).headers({
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'X-Accel-Buffering': 'no', 'X-Mode': replayReason ? 'replay' : 'live', 'X-Facts-Digest': factsDigest,
    });
    stream.write(frame('facts', { mode: replayReason ? 'replay' : 'live', asOfWorldTime, digest: factsDigest, notice: ASK_NOTICE, facts }));

    // The request's own 'close' fires once a GET is read; only a response closed before it ended means the asker left.
    const abort = new AbortController();
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) { abort.abort(); stream.destroy(); } });
    const finish = (result: AskProgramEvent) => {
      if (abort.signal.aborted || stream.destroyed) return;
      stream.write(frame('program', result));
      stream.end(frame('done', { mode: result.mode }));
    };
    const answer = async (): Promise<AskProgramEvent> => {
      const replay = (reason: NonNullable<AskProgramEvent['reason']>): AskProgramEvent => ({ program: codeBuilt, mode: 'replay', reason });
      if (replayReason || !deps.model) return replay(replayReason ?? 'model_not_configured');
      if (busy) return replay('busy');
      busy = true;
      let text = '';
      try {
        const pieces = deps.model({ system: askSystemPrompt(), user: modelInput(question, facts),
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(MODEL_TIMEOUT_MS)]) });
        for await (const piece of pieces) {
          text += piece;
          if (text.length > ASK_PROGRAM_MAX) return replay('invalid_output');
          if (!abort.signal.aborted && !stream.destroyed) stream.write(frame('chunk', piece));
        }
      } catch {
        return replay('provider_unavailable');
      } finally {
        busy = false;
      }
      const program = text.replace(/^```\w*\n?|```\s*$/g, '').trim();
      return validateAskProgram(program, kinds).ok ? { program, mode: 'live' } : replay('invalid_output');
    };

    void answer()
      .catch((): AskProgramEvent => ({ program: codeBuilt, mode: 'replay', reason: 'provider_unavailable' }))
      .then(finish)
      .catch(() => stream.destroy());
    return reply.send(stream);
  });
}
