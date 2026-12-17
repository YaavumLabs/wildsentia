import './privateRenderer.js';
import { createRoot } from 'react-dom/client';
import { createContext, useContext, useEffect, useState } from 'react';
import { createLibrary, defineComponent, Renderer } from '@openuidev/react-lang';
import { z } from 'zod/v4';
import { encounterAt } from './encounterReplay.js';
import { readForest, signals, passport, type Film, type Story } from './directorData.js';
import { program, useProgram, type Part } from './directorStream.js';
import './director.css';

type Host = { now: () => number | null; show: (f: Film | null) => void; close: () => void };
type State = Host & {
  list: Story[];
  film: Film | undefined;
  select: (s: Story, keepProgram?: boolean) => void;
};
const Context = createContext<State>(null!);
const label = (id: string) => id.replaceAll('_', ' ');
function Controls({ f }: { f: Film }) {
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => refresh((v) => v + 1), 150);
    return () => clearInterval(timer);
  }, []);
  const [started] = useState(() => Date.now());
  const p = encounterAt(f.e.trace, f.seconds);
  const last = f.e.trace.samples.at(-1)!;
  const change = encounterAt(f.e.trace, Math.max(0, f.seconds - 1));
  const changeM =
    Math.hypot(change.predator.x - change.prey.x, change.predator.z - change.prey.z) -
    Math.hypot(p.predator.x - p.prey.x, p.predator.z - p.prey.z);
  const waiting = !f.revealed && f.seconds >= f.cut - 0.0001;
  const gap = Math.hypot(p.predator.x - p.prey.x, p.predator.z - p.prey.z);
  return (
    <>
      {!f.modelsReady && (
        <p role="status">
          {Date.now() - started > 15000
            ? 'Still loading the recorded location or animals. Check your connection or end replay.'
            : !f.terrainReady
              ? 'Loading the recorded location…'
              : 'Loading both animals before playback…'}
        </p>
      )}
      <div className="wd-line">
        <b>{waiting ? 'Hold the frame' : p.phase}</b>
        <span>
          +{f.seconds.toFixed(1)}s　/　{gap.toFixed(1)} m apart
        </span>
      </div>
      {f.seconds >= 1 && !waiting && (
        <p>
          {Math.abs(changeM) < 0.05
            ? 'The gap held steady'
            : 'The gap ' +
              (changeM > 0 ? 'closed' : 'widened') +
              ' by ' +
              Math.abs(changeM).toFixed(1) +
              ' m'}{' '}
          in the last second.
        </p>
      )}
      {waiting && (
        <div role="status">
          <strong>Will the hunt succeed?</strong>
          <div className="wd-row">
            {['Yes', 'No', 'Skip'].map((c) => (
              <button key={c} onClick={() => f.reveal(c)}>
                {c}
              </button>
            ))}
          </div>
        </div>
      )}
      <input
        aria-label="Recording time"
        type="range"
        min={0}
        max={f.revealed ? f.clock.durationMs / 1000 : f.cut}
        step=".01"
        value={f.seconds}
        onChange={(e) => f.seek(+e.target.value)}
      />
      <div className="wd-row">
        {f.chapters
          .filter((c) => f.revealed || c.seconds < f.cut)
          .slice(0, 12)
          .map((c, i) => (
            <button key={i} aria-pressed={!waiting && p.phase === c.phase} onClick={() => f.seek(c.seconds)}>
              {c.phase}
            </button>
          ))}
      </div>
      <div className="wd-row">
        <button
          className="wd-gold"
          onClick={() => {
            if (waiting) f.seek(0);
            if (f.clock.paused) f.clock.play();
            else f.clock.paused = true;
          }}
        >
          {waiting ? 'Restart' : f.clock.paused ? 'Play' : 'Pause'}
        </button>
        {(['Predator', 'Prey', 'Both'] as const).map((l) => (
          <button
            key={l}
            aria-pressed={f.lens === l && !f.automatic}
            onClick={() => {
              f.automatic = false;
              f.lens = l;
            }}
          >
            {l}
          </button>
        ))}
        {f.cut > 60 && (
          <button
            aria-label="Replay speed"
            onClick={() => {
              f.clock.speed = f.clock.speed === 1 ? Math.min(60, Math.ceil(f.cut / 24)) : 1;
            }}
          >
            {f.clock.speed}×
          </button>
        )}
        <button aria-pressed={f.automatic} onClick={() => (f.automatic = !f.automatic)}>
          Auto
        </button>
      </div>
      {waiting ? null : f.revealed ? (
        <div role="status">
          <h3>Recorded result · {f.e.outcome}</h3>
          <p>
            Final sample +{last.seconds.toFixed(1)}s · {last.phase} ·{' '}
            {Math.hypot(last.predator.x - last.prey.x, last.predator.z - last.prey.z).toFixed(1)} m apart
          </p>
          {f.choice !== 'Skip' && 'Your pick · ' + f.choice + ' '}
          <button
            onClick={() => {
              f.seek(Math.max(0, f.cut - 2));
              f.clock.play();
            }}
          >
            Replay finish
          </button>
        </div>
      ) : (
        <p>
          Playback pauses for your prediction. <button onClick={() => f.seek(f.cut)}>Jump there</button>
        </p>
      )}
    </>
  );
}
function Bio({ id }: { id: string }) {
  const [text, set] = useState('Checking passport…');
  useEffect(() => {
    const stop = new AbortController();
    fetch('/api/animals/' + encodeURIComponent(id) + '/passport', {
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(6000)]),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((raw) => {
        const p = passport.parse(raw);
        if (p.id !== id) throw Error();
        const l = p.lineage;
        if (!stop.signal.aborted)
          set(
            [
              label(p.speciesId),
              p.lifeStage,
              Math.floor(p.ageDays) + ' days',
              l.mother && 'Mother ' + l.mother.id,
              l.father && 'Father ' + l.father.id,
              ...l.offspring.slice(0, 4).map((c) => 'Offspring ' + c.id),
              'World second ' + (p.asOfWorldTime ?? 'unknown'),
            ]
              .filter(Boolean)
              .join(' · '),
          );
      })
      .catch(() => {
        if (!stop.signal.aborted) set('Passport unavailable. Family unknown.');
      });
    return () => stop.abort();
  }, [id]);
  return (
    <p>
      {label(id)} — {text}
    </p>
  );
}
function Panel({ name, index }: { name: string; index: number }) {
  const { list, film, select } = useContext(Context);
  const s = list[index]!;
  const f = s.film;
  const [actor, pick] = useState(0);
  const [, update] = useState(0);
  const masked = !!film && !film.revealed;
  useEffect(() => {
    if (!masked) return;
    const timer = setInterval(() => {
      if (film?.revealed) update((v) => v + 1);
    }, 250);
    return () => clearInterval(timer);
  }, [masked, film]);
  if (masked && (['Survey', 'Biography'].includes(name) || s.film !== film)) return null;
  if (name === 'Chapters' && f)
    return (
      <section>
        <small>Paired recording　/　{s.id}</small>
        <h2>
          {label(f.e.predatorSpecies)} <i>×</i> {label(f.e.preySpecies)}
        </h2>
        {film === f ? (
          <Controls f={f} />
        ) : (
          <button className="wd-gold" onClick={() => select(s, true)}>
            Watch recording
          </button>
        )}
      </section>
    );
  if (name === 'Survey')
    return (
      <details>
        <summary>Forest journal · {list.length} events</summary>
        {Array.from(new Set(list.map((a) => a.type))).map((k) => (
          <p key={k}>
            {k} × {list.filter((a) => a.type === k).length}
          </p>
        ))}
        {list.map((a) => (
          <p key={a.id}>
            <button onClick={() => select(a)}>
              {a.type} · {a.id}
            </button>{' '}
            {label(a.actors[0]!)} · world {a.worldTime}
            {a.type === 'hunt' && !a.film ? ' · footage unavailable here' : ''}
          </p>
        ))}
      </details>
    );
  if (name === 'Biography')
    return (
      <details open={!film}>
        <summary>Life & family</summary>
        {s.actors.slice(0, 2).map((a, i) => (
          <button key={a} aria-pressed={actor === i} onClick={() => pick(i)}>
            {label(a)}
          </button>
        ))}
        <Bio key={s.actors[actor] ?? s.actors[0]} id={s.actors[actor] ?? s.actors[0]!} />
      </details>
    );
  if (name === 'FieldNotes')
    return (
      <details>
        <summary>Species notes · {s.type}</summary>
        {s.actors.slice(0, 2).map((a) => {
          const species = list
            .flatMap((r) => (r.film ? [r.film.e] : []))
            .find((r) => r.trace.predatorId === a || r.trace.preyId === a);
          const kind = species?.trace.predatorId === a ? species.predatorSpecies : species?.preySpecies;
          return (
            <p key={a}>
              {kind ? label(kind) : 'Species unconfirmed'} · {list.filter((r) => r.actors.includes(a)).length}{' '}
              events involving this animal. {s.id} lists {label(a)} at world second {s.worldTime}.
            </p>
          );
        })}
      </details>
    );
  if (!f) return null;
  const first = f.e.trace.samples[0]!;
  const visible = f.e.trace.samples.filter((p) => p.seconds < f.cut);
  return (
    <details open>
      <summary>{name === 'Lens' ? 'Opening shot' : 'Tracking notes'}</summary>
      {name === 'Lens' ? (
        <p>
          The two tracks begin{' '}
          {Math.hypot(first.predator.x - first.prey.x, first.predator.z - first.prey.z).toFixed(1)} m apart.
          Watch the gap from either side.
        </p>
      ) : (
        <p>
          {visible.length} paired samples before the pause · patch {f.e.trace.patchId}.{' '}
          {visible.some((p) => p.phase === 'chase') ? 'The track enters a chase.' : ''} Positions between
          samples are interpolated.
        </p>
      )}
      {film === f && name === 'Tracks' && visible.length > 1 && (
        <div className="wd-row">
          {[visible[0]!, visible[Math.floor(visible.length / 2)]!, visible.at(-1)!].map((p, i) => (
            <button key={i} onClick={() => f.seek(p.seconds)}>
              +{p.seconds.toFixed(1)}s ·{' '}
              {Math.hypot(p.predator.x - p.prey.x, p.predator.z - p.prey.z).toFixed(1)}m
            </button>
          ))}
        </div>
      )}
      {film === f && name === 'Lens' && (
        <button
          onClick={() => {
            f.seek(0);
            f.automatic = true;
            f.clock.play();
          }}
        >
          Play directed sequence
        </button>
      )}
    </details>
  );
}
const names = ['Chapters', 'Lens', 'Tracks', 'Biography', 'FieldNotes', 'Survey'];
const library = createLibrary({
  root: 'Chapters',
  components: names.map((name) =>
    defineComponent({
      name,
      description: name + ' for a verified forest event',
      props: z.object({ index: z.number().int() }),
      component: ({ props }) => <Panel name={name} index={props.index} />,
    }),
  ),
});
export function validShot(list: Story[], p: Part, prior: Part[]) {
  const s = list[p.index];
  if (!s || !names.includes(p.name)) return false;
  if (!prior.length && list.some((a) => a.film)) return p.name === 'Chapters' && !!s.film;
  if (['Lens', 'Tracks', 'Chapters'].includes(p.name)) return !!s.film && prior[0]?.index === p.index;
  return p.name !== 'Survey' || p.index === 0;
}
function Cut({ state, index }: { state: State; index: number }) {
  const [rev, ask] = useState(0);
  const s = state.list[index]!;
  const local = [
    ...(s.film ? ['Chapters', s.film.chapters.some((c) => c.phase === 'chase') ? 'Tracks' : 'Lens'] : []),
    'Biography',
    'FieldNotes',
    'Survey',
  ].map((n) => 'root = ' + n + '(' + (n === 'Survey' ? 0 : index) + ')');
  const { status, parts, configured } = useProgram(
    local,
    state.list.slice(0, 6).map(signals),
    (p, prior) => validShot(state.list.slice(0, 6), p, prior),
    rev,
  );
  return (
    <Context.Provider value={state}>
      <small role="status">{status}</small>

      {(state.film && !parts.some((p) => p.name === 'Chapters' && p.index === index)
        ? local.map((line) => program(line))
        : parts
      ).map((p) => (
        <Renderer
          key={p.line}
          library={library}
          response={p.line}
          isStreaming={status.startsWith('Streaming')}
        />
      ))}
      {!state.film && parts.length > 0 && !parts.some((p) => p.name === 'Survey') && (
        <Renderer library={library} response="root = Survey(0)" isStreaming={false} />
      )}
      <div className="wd-row">
        {!state.film &&
          (configured ? (
            <button onClick={() => ask(rev + 1)}>Direct with local AI</button>
          ) : (
            <small>Local AI not configured</small>
          ))}
        {state.film && <button onClick={() => state.show(null)}>End replay</button>}
        {!state.film && state.list.some((r) => r.film) && (
          <button
            onClick={() =>
              state.select(
                state.list
                  .filter((r) => r.film)
                  .sort((a, b) => b.film!.chapters.length - a.film!.chapters.length)[0]!,
              )
            }
          >
            Auto highlight
          </button>
        )}
      </div>
    </Context.Provider>
  );
}
function Director(host: Host) {
  const [list, set] = useState<Story[]>([]),
    [index, pick] = useState(0),
    [edition, resetProgram] = useState(0),
    [message, say] = useState('Finding recordings…'),
    [retry, again] = useState(0),
    [film, play] = useState<Film>();
  const [clock, tick] = useState(host.now);
  const [captured, asOf] = useState<number | null>(null);
  useEffect(() => {
    const timer = setInterval(() => tick(host.now()), 2000);
    return () => clearInterval(timer);
  }, []);
  function show(f: Film | null) {
    if (film) film.clock.paused = true;
    if (f && f !== film) {
      f.modelsReady = false;
      f.revealed = false;
      f.choice = '';
      f.seek(0);
    }
    host.show(f);
    play(f ?? undefined);
  }
  function select(s: Story, keepProgram = false) {
    // Keep the model's optional controls when watching its chosen recording.
    // A journal selection always returns to the selected record's own controls.
    if (!keepProgram) resetProgram((n) => n + 1);
    pick(list.indexOf(s));
    show(s.film ?? null);
    document.querySelector('#wild-director aside')?.scrollTo(0, 0);
  }
  useEffect(() => {
    const stop = new AbortController();
    async function load() {
      say('Finding recordings…');
      set([]);
      resetProgram((v) => v + 1);
      const now = host.now();
      const result =
        now === null ? [] : await readForest(now, AbortSignal.any([stop.signal, AbortSignal.timeout(40000)]));
      if (stop.signal.aborted) return;
      set(result);
      pick(
        Math.max(
          0,
          result.findIndex((s) => s.film),
        ),
      );
      say(now === null ? 'Offline or stale connection.' : 'No supported activity in the current checkpoint.');
      asOf(now);
    }
    void load().catch(() => {
      if (!stop.signal.aborted) say('Forest records unavailable or stale.');
    });
    return () => stop.abort();
  }, [retry]);
  return (
    <aside
      aria-label="Wildlife director"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') host.close();
      }}
    >
      <div className="wd-line">
        <strong>◉　Wildlife Director</strong>
        {!film && list.length > 0 && (
          <button onClick={() => again(retry + 1)}>
            {clock !== null && captured !== null && clock - captured >= 3600
              ? 'New hour · refresh'
              : 'Refresh'}
          </button>
        )}
        <button autoFocus onClick={host.close}>
          Close
        </button>
      </div>
      <small>
        {film ? 'Saved record' : clock === null ? 'Disconnected · snapshot' : 'Live forest · retained'}
        　/　{film ? 'Replay' : 'Journal'}
      </small>
      {!list.length ? (
        <p role="status">
          {message} <button onClick={() => again(retry + 1)}>Retry</button>
        </p>
      ) : (
        <Cut key={edition} state={{ ...host, list, film, select, show }} index={index} />
      )}
      {!film && list.length > 0 && <p>Through world second {Math.floor(captured ?? 0)} · feed + event map</p>}
    </aside>
  );
}
export function mount(host: Host) {
  const el = document.createElement('div');
  el.id = 'wild-director';
  document.body.append(el);
  const marks = ['Predator', 'Prey'].map((name) => {
    const mark = document.createElement('span');
    mark.textContent = name;
    mark.className = 'wd-mark';
    mark.hidden = true;
    mark.id = 'wd-' + name;
    document.body.append(mark);
    return mark;
  });
  const root = createRoot(el);
  root.render(<Director {...host} />);
  return () => {
    root.unmount();
    el.remove();
    marks.forEach((m) => m.remove());
  };
}
