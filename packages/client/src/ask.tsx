import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ASK_QUESTION_MAX } from '@vana/shared/askSpec';
import { AskAnswer } from './askLibrary.js';
import { askUrl, initialAsk, reduceAsk, type AskState } from './askStream.js';
import './ask.css';

/*
 * "Ask the forest": an ask bar over the observer. A question goes to GET /api/ask as an
 * EventSource; the answer is OpenUI rendered from the server's facts. Nothing here writes,
 * signs or pays. The only links follow an animal or open a saved recording in this page.
 */

export const DEMO_QUESTIONS = [
  'Tell me the life story of the oldest leopard',
  'Show me the last hunt',
  'How many forest elephants are left?',
  'Who is chasing the bounty?',
] as const;

const EVENTS = ['facts', 'chunk', 'program', 'done'] as const;

function Ask({ close }: { close: () => void }) {
  const [question, setQuestion] = useState('');
  const [state, setState] = useState<AskState>(initialAsk);
  const source = useRef<EventSource | null>(null);
  useEffect(() => () => source.current?.close(), []);

  function ask(text: string) {
    const url = askUrl(text);
    if (!url) return;
    source.current?.close();
    let current: AskState = { ...initialAsk(), status: 'asking' };
    setState(current);
    const events = new EventSource(url);
    source.current = events;
    for (const name of EVENTS) {
      events.addEventListener(name, (e) => {
        current = reduceAsk(current, name, (e as MessageEvent<string>).data);
        setState(current);
        if (current.status === 'done' || current.status === 'error') events.close();
      });
    }
    // A refused request (rate limit, bad question) or a dropped connection arrives here.
    events.onerror = () => {
      events.close();
      if (current.status === 'done' || current.status === 'error') return;
      current = { ...current, status: 'error', program: '', streaming: '',
        error: 'The forest did not answer. It may be busy for a minute, or the connection dropped.' };
      setState(current);
    };
  }
  const submit = (e: FormEvent) => { e.preventDefault(); ask(question); };

  return (
    <aside
      aria-label="Ask the forest"
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); }}
      // Following a link to an animal or recording hands the screen back to the observer.
      onClick={(e) => { if ((e.target as Element).closest('a.ask-watch')) close(); }}
    >
      <div className="wd-line">
        <strong>Ask the forest</strong>
        <button type="button" onClick={close}>Close</button>
      </div>
      <form className="ask-bar-form" onSubmit={submit}>
        <input autoFocus aria-label="Your question" maxLength={ASK_QUESTION_MAX} value={question}
          placeholder="Ask about an animal, a hunt, a species or the bounties" onChange={(e) => setQuestion(e.target.value)} />
        <button type="submit" className="wd-gold" disabled={!question.trim()}>Ask</button>
      </form>
      <div className="wd-row">
        {DEMO_QUESTIONS.map((q) => (
          <button key={q} type="button" onClick={() => { setQuestion(q); ask(q); }}>{q}</button>
        ))}
      </div>
      <AskAnswer state={state} />
      <small>Answers are read-only screens built from saved forest records. The model only arranges them.</small>
    </aside>
  );
}

export function mount(host: { close: () => void }) {
  const el = document.createElement('div');
  el.id = 'wild-ask';
  document.body.append(el);
  const root = createRoot(el);
  root.render(<Ask close={host.close} />);
  return () => { root.unmount(); el.remove(); };
}
