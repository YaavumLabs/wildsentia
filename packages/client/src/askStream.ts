import { askFactsEvent, askProgramEvent, type AskFacts } from '@vana/shared/askFacts';
import { ASK_PROGRAM_MAX, ASK_QUESTION_MAX, validateAskProgram, type AskFactKinds } from '@vana/shared/askSpec';

/*
 * The browser side of "Ask the forest": the read URL, and a reducer over the server's events.
 * The final program is validated again here against the facts it arrived with; one that names
 * an unknown reference or carries any action is never rendered.
 */

export type AskStatus = 'idle' | 'asking' | 'done' | 'error';
export interface AskState {
  status: AskStatus;
  facts: AskFacts;
  notice: string;
  asOfWorldTime: number | null;
  /** The model's text so far, rendered while it streams. Components still show only facts. */
  streaming: string;
  /** The validated final program, or '' until it arrives. */
  program: string;
  mode: 'live' | 'replay' | null;
  reason: string | null;
  error: string | null;
}

export const initialAsk = (): AskState => ({ status: 'idle', facts: {}, notice: '', asOfWorldTime: null, streaming: '', program: '',
  mode: null, reason: null, error: null });

/** The same-origin read route; null for an empty question. Questions are cut to the server's bound. */
export function askUrl(question: string, replay = false): string | null {
  const q = question.trim().slice(0, ASK_QUESTION_MAX).trim();
  if (!q) return null;
  return `/api/ask?q=${encodeURIComponent(q)}${replay ? '&mode=replay' : ''}`;
}

const fail = (state: AskState, error: string): AskState => ({ ...state, status: 'error', program: '', streaming: '', error });
const json = (data: string): unknown => { try { return JSON.parse(data); } catch { return undefined; } };
export const kindsOf = (facts: AskFacts): AskFactKinds => Object.fromEntries(Object.entries(facts).map(([ref, f]) => [ref, f.kind]));

export function reduceAsk(state: AskState, event: string, data: string): AskState {
  if (state.status === 'error' || state.status === 'done') return state;
  const value = json(data);
  switch (event) {
    case 'facts': {
      const parsed = askFactsEvent.safeParse(value);
      if (!parsed.success) return fail(state, 'The forest sent facts this page cannot read.');
      return { ...state, status: 'asking', facts: parsed.data.facts, notice: parsed.data.notice, asOfWorldTime: parsed.data.asOfWorldTime };
    }
    case 'chunk':
      if (typeof value !== 'string') return state;
      return { ...state, streaming: (state.streaming + value).slice(0, ASK_PROGRAM_MAX) };
    case 'program': {
      const parsed = askProgramEvent.safeParse(value);
      if (!parsed.success || !validateAskProgram(parsed.data.program, kindsOf(state.facts)).ok)
        return fail(state, 'The answer did not match the forest records, so it is not shown.');
      return { ...state, program: parsed.data.program, mode: parsed.data.mode, reason: parsed.data.reason ?? null, streaming: '' };
    }
    case 'done':
      return state.program ? { ...state, status: 'done' } : fail(state, 'No answer arrived.');
    default:
      return state;
  }
}
