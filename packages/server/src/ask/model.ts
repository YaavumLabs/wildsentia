import { askSpec } from '@vana/shared/askSpec';

/*
 * The model behind "Ask the forest" is the Wildlife Director's: an OpenAI-compatible streaming
 * chat endpoint on loopback, configured with the same BURN_* settings (WILDLIFE-DIRECTOR.md).
 * Without them the route answers from the code-built program and says so.
 */

/** Streams the model's OpenUI Lang text in pieces. Throws when the provider fails. */
export type AskModel = (request: { system: string; user: string; signal: AbortSignal }) => AsyncIterable<string>;

export interface AskModelConfig { endpoint: string; model: string; key: string | null }

const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1):\d+\//;
const MAX_TOKENS = 220;
const MAX_PENDING = 32_768;

/** BURN_ENDPOINT (loopback only), BURN_MODEL and the optional BURN_KEY; null when Ask has no model. */
export function askModelConfig(env: NodeJS.ProcessEnv): AskModelConfig | null {
  const endpoint = env.BURN_ENDPOINT?.trim(), model = env.BURN_MODEL?.trim();
  if (!endpoint || !model) return null;
  if (!LOOPBACK.test(endpoint)) throw new Error('BURN_ENDPOINT must be a loopback HTTP URL with a port and path');
  return { endpoint, model, key: env.BURN_KEY?.trim() || null };
}

/** The local model, streamed: redirects refused, the pending buffer bounded, nothing logged. */
export function loopbackModel(config: AskModelConfig, fetcher: typeof fetch = fetch): AskModel {
  return async function* ({ system, user, signal }) {
    const answer = await fetcher(config.endpoint, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}) },
      body: JSON.stringify({ model: config.model, stream: true, temperature: 0, max_tokens: MAX_TOKENS,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!answer.ok || !answer.body) throw new Error('model unavailable');
    let pending = '';
    for await (const part of answer.body.pipeThrough(new TextDecoderStream())) {
      pending += part;
      if (pending.length > MAX_PENDING) throw new Error('model stream too large');
      const lines = pending.split('\n');
      pending = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const value = line.slice(5).trim();
        if (value === '[DONE]') return;
        const delta: unknown = JSON.parse(value).choices?.[0]?.delta?.content ?? '';
        if (typeof delta !== 'string') throw new Error('model stream malformed');
        if (delta) yield delta;
      }
    }
  };
}

const PREAMBLE = 'You arrange the answer screen for a spectator of Wildsentia, a simulated forest. You do not write text or figures: '
  + 'you choose which fact panels to show and in what order. Every panel shows one fact reference from the request.';

/** Library sections written for chat UIs that this read-only library cannot use. */
const GENERIC_CHOICE_RULE = /^- Choose components that best represent the content.*$/m;

let prompt: string | null = null;

/** The system prompt, generated from the shared OpenUI spec so the model and the validator agree. */
export function askSystemPrompt(): string {
  prompt ??= askSpec.prompt({
    preamble: PREAMBLE,
    additionalRules: [
      'Write one Answer with one to four blocks, the block that answers the question most directly first.',
      'Each block is a component call with exactly one argument: a reference copied from the request, such as LifeStory("L1").',
      'Use a reference only with the component listed next to it in the request. Never invent a reference.',
      'Never write text, numbers, names, links or actions. Never use @ToAssistant, @OpenUrl or any other action.',
      'Output only OpenUI Lang statements. No markdown, no code fences, no commentary.',
    ],
  }).replace(GENERIC_CHOICE_RULE, '- Choose the panels that best answer this question.');
  return prompt;
}
