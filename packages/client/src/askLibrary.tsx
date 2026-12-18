import './privateRenderer.js';
import { createContext, useContext, type ReactNode } from 'react';
import { createLibrary, defineComponent, Renderer } from '@openuidev/react-lang';
import { formatWorldTime } from '@vana/shared';
import { ASK_COMPONENTS, ASK_DESCRIPTIONS, ASK_PROPS, answerProps, type AskComponent } from '@vana/shared/askSpec';
import type { AskFact, AskFactOf, AskFacts } from '@vana/shared/askFacts';
import type { AskState } from './askStream.js';

/*
 * The React side of the "Ask the forest" library: the same names and props as the shared spec,
 * each wrapping the observer's own facts and wording. Components look figures up by reference;
 * the model's program can only choose which of them appear and in what order. The only links
 * are observer hashes (#animal=…), which follow an animal or open its saved recording.
 */

const Facts = createContext<AskFacts>({});
const label = (id: string) => id.replaceAll('_', ' ');
/** "blue duiker #2011": how the forest names one animal, as the journal and the bounty board do. */
const animalName = (id: string) => { const tag = /_([0-9a-z]+)$/.exec(id)?.[1]; return tag ? `${label(id.replace(/_[0-9a-z]+$/, ''))} #${tag}` : label(id); };
const when = (t: number) => formatWorldTime(t);
const watch = (path: string | null, text: string) => (path ? <a className="ask-watch" href={path.slice(1)}>{text}</a> : null);

function useFact<K extends AskFact['kind']>(ref: string, kind: K): AskFactOf<K> | null {
  const fact = useContext(Facts)[ref];
  return fact && fact.kind === kind ? (fact as AskFactOf<K>) : null;
}

function Block({ name, title, children }: { name: AskComponent; title: string; children: ReactNode }) {
  return <section className="ask-block" data-ask={name}><small>{title}</small>{children}</section>;
}

function LifeStory({ refId }: { refId: string }) {
  const f = useFact(refId, 'life');
  if (!f) return null;
  return (
    <Block name="LifeStory" title={`Passport · checkpoint ${when(f.asOfWorldTime)}`}>
      <h2>{animalName(f.animalId)}</h2>
      {f.reason === 'oldest' && <p>The oldest living {label(f.speciesId)} at the checkpoint.</p>}
      <p>{f.displayName} · {f.sex} · {label(f.lifeStage)} · {f.ageDays.toLocaleString('en-US')} days old · generation {f.generation}</p>
      <p>{f.death ? `Died (${label(f.death.cause)}) at ${when(f.death.worldTime)}.` : 'Alive at the checkpoint.'}</p>
      <p>Mother {f.mother ? animalName(f.mother) : 'unknown'} · father {f.father ? animalName(f.father) : 'unknown'} · {f.offspring} recorded offspring</p>
      {watch(f.watchPath, 'Follow in the forest')}
    </Block>
  );
}

function HuntReplay({ refId }: { refId: string }) {
  const f = useFact(refId, 'hunt');
  if (!f) return null;
  return (
    <Block name="HuntReplay" title={`Recorded hunt · ${when(f.worldTime)}`}>
      <h2>{label(f.predatorSpecies)} <i>×</i> {label(f.preySpecies)}</h2>
      <p>{animalName(f.predatorId)} hunted {animalName(f.preyId)}. Recorded outcome: {f.outcome}.</p>
      {f.phases ? (
        <>
          <div className="wd-row">{f.phases.map((p, i) => <span className="ask-chip" key={i}>{p}</span>)}</div>
          <p>They started {f.startGapM} m apart and came within {f.closestGapM} m over {f.seconds} recorded seconds.</p>
        </>
      ) : <p>Only the event is retained here; open it in the forest to look for its recording.</p>}
      {watch(f.watchPath, 'Watch the recording')}
    </Block>
  );
}

function PopulationBoard({ refId }: { refId: string }) {
  const f = useFact(refId, 'population');
  if (!f) return null;
  const top = f.bySpecies.slice(0, 8), most = Math.max(1, ...top.map((s) => s.count));
  return (
    <Block name="PopulationBoard" title={`Population · checkpoint ${when(f.asOfWorldTime)}`}>
      <h2>{f.total.toLocaleString('en-US')} animals</h2>
      {top.map((s) => (
        <div className="ask-bar" key={s.speciesId}>
          <span>{label(s.speciesId)}</span><b>{s.count.toLocaleString('en-US')}</b>
          <i style={{ width: `${Math.round(s.count / most * 100)}%` }} />
        </div>
      ))}
    </Block>
  );
}

function BountyBoard({ refId }: { refId: string }) {
  const f = useFact(refId, 'bounties');
  if (!f) return null;
  return (
    <Block name="BountyBoard" title="Bounties as last recorded · testnet USDC on Arc Testnet">
      {!f.available ? <p>Bounties are not running on this server.</p> : (
        <>
          <h2>{f.live.length ? `${f.live.length} open` : 'No open bounty recorded'}</h2>
          {f.live.map((b) => <p key={b.bountyId}>{b.amount} on a {label(b.speciesId)} in region {b.region}, with about {Math.ceil(b.timeLeftWorldSeconds / 3600)} world hours to go when recorded.</p>)}
          {f.live.length > 0 && <p>The board never says which animal carries an open bounty, so any predator agent in that region may have been chasing it.</p>}
          {f.results.map((r) => (
            <p key={r.bountyId}>
              {r.outcome === 'predator' ? `Hunter won ${r.amount}${r.winnerAnimalId ? ` with ${animalName(r.winnerAnimalId)}` : ''}.`
                : r.outcome === 'survived' ? `The ${label(r.speciesId)} survived; its agent won ${r.amount}.` : `Nobody claimed ${r.amount}.`}{' '}
              {watch(r.watchPath, 'Watch')}
            </p>
          ))}
          {f.leaders.length > 0 && <p>Top agents: {f.leaders.map((a) => `${a.name} (${a.kills} kills, ${a.escapes} escapes, ${a.won})`).join(' · ')}</p>}
        </>
      )}
    </Block>
  );
}

function EventTimeline({ refId }: { refId: string }) {
  const f = useFact(refId, 'timeline');
  if (!f) return null;
  return (
    <Block name="EventTimeline" title={`${f.subject ? `Life of ${animalName(f.subject)}` : 'Forest journal'} · checkpoint ${when(f.asOfWorldTime)}`}>
      {f.events.length === 0 ? <p>No retained events.</p> : (
        <ol className="ask-timeline">
          {f.events.map((e) => (
            <li key={e.eventId}>{when(e.worldTime)} · {label(e.type)} · {e.actors.slice(0, 2).map(animalName).join(' and ')}{e.outcome !== 'success' ? ` · ${e.outcome}` : ''}</li>
          ))}
        </ol>
      )}
    </Block>
  );
}

function SpeciesCard({ refId }: { refId: string }) {
  const f = useFact(refId, 'species');
  if (!f) return null;
  return (
    <Block name="SpeciesCard" title={`Species · checkpoint ${when(f.asOfWorldTime)}`}>
      <h2>{f.living.toLocaleString('en-US')} {label(f.speciesId)}{f.living === 1 ? '' : 's'} alive</h2>
      <p>{(f.shareOfTotal * 100).toFixed(1)}% of the animals at the checkpoint.</p>
      {f.oldest && <p>Oldest: {animalName(f.oldest.animalId)}, {f.oldest.ageDays.toLocaleString('en-US')} days. {watch(`/#animal=${f.oldest.animalId}`, 'Follow')}</p>}
    </Block>
  );
}

function EventMapPin({ refId }: { refId: string }) {
  const f = useFact(refId, 'event');
  if (!f) return null;
  return (
    <Block name="EventMapPin" title={`Event map · ${when(f.worldTime)}`}>
      <div className="ask-map" role="img" aria-label={`${label(f.type)} at ${Math.round(f.position.x)}, ${Math.round(f.position.z)} metres`}>
        <span className="ask-pin" style={{ left: `${f.mapPercent.left}%`, top: `${f.mapPercent.top}%` }} />
      </div>
      <p>{label(f.type)} in patch {f.patchId} ({f.precision} position){f.actorId ? ` · ${animalName(f.actorId)}` : ''}.</p>
      {watch(f.watchPath, 'Go there')}
    </Block>
  );
}

const RENDERERS: Readonly<Record<AskComponent, (p: { refId: string }) => ReactNode>> = {
  LifeStory, HuntReplay, PopulationBoard, BountyBoard, EventTimeline, SpeciesCard, EventMapPin,
};

const blocks = ASK_COMPONENTS.map((name) => {
  const View = RENDERERS[name];
  return defineComponent({ name, description: ASK_DESCRIPTIONS[name], props: ASK_PROPS[name], component: ({ props }) => <View refId={props.ref} /> });
});

export const askLibrary = createLibrary({
  root: 'Answer',
  components: [
    defineComponent({ name: 'Answer', description: ASK_DESCRIPTIONS.Answer, props: answerProps,
      component: ({ props, renderNode }) => <div className="ask-blocks">{renderNode(props.blocks)}</div> }),
    ...blocks,
  ],
});

/** While text streams, only whole statements in the strict Ask grammar are rendered. */
const STATEMENT = new RegExp(`^[a-z][A-Za-z0-9_]{0,15} = (Answer\\(\\[[a-z0-9_, ]*\\]\\)|(${ASK_COMPONENTS.join('|')})\\("[A-Z][1-9]"\\))$`);
export const safePartial = (text: string) => text.split('\n').map((l) => l.trim()).filter((l) => STATEMENT.test(l)).join('\n');

const REASONS: Readonly<Record<string, string>> = {
  model_not_configured: 'no local model on this server', replay_requested: 'replay requested',
  provider_unavailable: 'model unavailable', invalid_output: 'model answer failed validation', busy: 'model busy',
};

export function AskAnswer({ state }: { state: AskState }) {
  if (state.status === 'idle') return null;
  if (state.status === 'error') return <p role="status" className="ask-error">{state.error}</p>;
  const response = state.program || safePartial(state.streaming);
  const badge = state.mode === 'live' ? 'Model · OpenUI' : state.mode === 'replay'
    ? `Replay · code-built OpenUI${state.reason ? ` (${REASONS[state.reason] ?? state.reason})` : ''}` : 'Composing…';
  return (
    <div className="ask-answer">
      <small role="status">{badge}</small>
      <Facts.Provider value={state.facts}>
        {response ? <Renderer library={askLibrary} response={response} isStreaming={!state.program} /> : <p>Reading the forest records…</p>}
      </Facts.Provider>
      <p className="ask-notice">{state.notice}</p>
    </div>
  );
}
