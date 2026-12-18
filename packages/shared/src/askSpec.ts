import { createLibrary, createParser, defineComponent } from '@openuidev/lang-core';
import { z } from 'zod/v4';

/*
 * "Ask the forest": the OpenUI vocabulary without renderers. The server builds the prompt and
 * validates the model's program with it; the browser renders the same names with React. Every
 * component takes one fact reference and shows figures the server computed. There are no
 * actions: generated UI never writes, spends, signs or opens a link.
 */

export const ASK_QUESTION_MAX = 200;
export const ASK_PROGRAM_MAX = 2000;
export const ASK_MAX_BLOCKS = 4;

export const ASK_COMPONENTS = ['LifeStory', 'HuntReplay', 'PopulationBoard', 'BountyBoard', 'EventTimeline', 'SpeciesCard', 'EventMapPin'] as const;
export type AskComponent = (typeof ASK_COMPONENTS)[number];
export type AskFactKind = 'life' | 'hunt' | 'population' | 'bounties' | 'timeline' | 'species' | 'event';
export type AskFactKinds = Readonly<Record<string, AskFactKind>>;
export interface AskBlock { component: AskComponent; ref: string }

/** The kind of fact each component shows; a reference of another kind is rejected. */
export const FACT_KIND_OF: Readonly<Record<AskComponent, AskFactKind>> = {
  LifeStory: 'life', HuntReplay: 'hunt', PopulationBoard: 'population', BountyBoard: 'bounties',
  EventTimeline: 'timeline', SpeciesCard: 'species', EventMapPin: 'event',
};

/** The letter that starts every reference of a kind: L1 is a life, H1 a hunt and so on. */
export const REF_PREFIX: Readonly<Record<AskFactKind, string>> = {
  life: 'L', hunt: 'H', population: 'P', bounties: 'B', timeline: 'T', species: 'S', event: 'E',
};

export const ASK_DESCRIPTIONS: Readonly<Record<AskComponent | 'Answer', string>> = {
  Answer: 'The single root of an answer. Holds one to four blocks in reading order, the most direct answer first.',
  LifeStory: 'One animal\'s life from its passport: age, stage, family and how it died if it did.',
  HuntReplay: 'One recorded hunt: predator, prey, outcome and how the gap changed, with a link to replay it in the forest.',
  PopulationBoard: 'Living animals by species at the checkpoint, largest first.',
  BountyBoard: 'Testnet USDC bounties: what is wanted, what was won and the agents that won most.',
  EventTimeline: 'Recorded events in time order, for one animal or for the whole forest.',
  SpeciesCard: 'How many of one species are alive at the checkpoint, and its oldest animal.',
  EventMapPin: 'Where one recorded event happened, pinned on the forest map.',
};

const refProp = (component: AskComponent) =>
  z.object({ ref: z.string().regex(/^[A-Z][1-9]$/).describe(`A ${FACT_KIND_OF[component]} reference from the request`) }).strict();

/** One props schema per component: the parser tells components apart by their schema. */
export const ASK_PROPS: Readonly<Record<AskComponent, ReturnType<typeof refProp>>> = {
  LifeStory: refProp('LifeStory'), HuntReplay: refProp('HuntReplay'), PopulationBoard: refProp('PopulationBoard'),
  BountyBoard: refProp('BountyBoard'), EventTimeline: refProp('EventTimeline'), SpeciesCard: refProp('SpeciesCard'),
  EventMapPin: refProp('EventMapPin'),
};

const spec = (name: AskComponent) => defineComponent({ name, description: ASK_DESCRIPTIONS[name], props: ASK_PROPS[name], component: null });
const LifeStorySpec = spec('LifeStory'), HuntReplaySpec = spec('HuntReplay'), PopulationBoardSpec = spec('PopulationBoard');
const BountyBoardSpec = spec('BountyBoard'), EventTimelineSpec = spec('EventTimeline'), SpeciesCardSpec = spec('SpeciesCard');
const EventMapPinSpec = spec('EventMapPin');

export const answerProps = z.object({
  blocks: z.array(z.union([LifeStorySpec.ref, HuntReplaySpec.ref, PopulationBoardSpec.ref, BountyBoardSpec.ref,
    EventTimelineSpec.ref, SpeciesCardSpec.ref, EventMapPinSpec.ref])).describe('One to four blocks, the most direct answer first'),
});
const AnswerSpec = defineComponent({ name: 'Answer', description: ASK_DESCRIPTIONS.Answer, props: answerProps, component: null });

/** Renderer-free library: prompt generation and the JSON schema the parser checks against. */
export const askSpec = createLibrary({
  root: 'Answer',
  components: [AnswerSpec, LifeStorySpec, HuntReplaySpec, PopulationBoardSpec, BountyBoardSpec, EventTimelineSpec, SpeciesCardSpec, EventMapPinSpec],
});

/** The OpenUI Lang program for a list of blocks, as the code-built fallback writes it. */
export function askProgram(blocks: readonly AskBlock[]): string {
  const names = blocks.map((_, i) => `b${i + 1}`);
  return [`root = Answer([${names.join(', ')}])`, ...blocks.map((b, i) => `${names[i]} = ${b.component}(${JSON.stringify(b.ref)})`)].join('\n');
}

type Node = { type?: unknown; typeName?: unknown; props?: Record<string, unknown> };
const isElement = (value: unknown): value is Node & { typeName: string } =>
  typeof value === 'object' && value !== null && (value as Node).type === 'element' && typeof (value as Node).typeName === 'string';

let parser: ReturnType<typeof createParser> | null = null;

export type AskValidation = { ok: true; errors: []; blocks: AskBlock[] } | { ok: false; errors: string[]; blocks: [] };

/**
 * Parses with the OpenUI SDK and fails closed: one Answer root, one to four distinct blocks,
 * each a known component whose only prop is a reference to a fact of its own kind. No action,
 * no text, no unknown or unused statement, no reference the facts do not hold.
 */
export function validateAskProgram(program: string, facts: AskFactKinds): AskValidation {
  const fail = (...errors: string[]): AskValidation => ({ ok: false, errors, blocks: [] });
  if (program.length > ASK_PROGRAM_MAX) return fail('program exceeds the size bound');
  if (program.trim() === '') return fail('empty program');
  parser ??= createParser(askSpec.toJSONSchema(), 'Answer');
  const parsed = parser.parse(program);
  const errors: string[] = [];
  if (parsed.meta.incomplete) errors.push('program is incomplete');
  for (const error of parsed.meta.errors) errors.push(`parse: ${error.code}`);
  if (parsed.meta.unresolved.length > 0) errors.push('program has unresolved references');
  if (parsed.meta.orphaned.length > 0) errors.push('program has unused statements');
  const root = parsed.root as Node | null;
  if (!root || !isElement(root) || root.typeName !== 'Answer') return fail(...errors, 'root must be one Answer');
  const raw = root.props?.blocks;
  const items = Array.isArray(raw) ? raw : [];
  if (items.length < 1 || items.length > ASK_MAX_BLOCKS) errors.push(`an answer holds one to ${ASK_MAX_BLOCKS} blocks`);
  if (Object.keys(root.props ?? {}).some((key) => key !== 'blocks')) errors.push('Answer takes only blocks');
  const blocks: AskBlock[] = [];
  for (const item of items) {
    if (!isElement(item) || !(ASK_COMPONENTS as readonly string[]).includes(item.typeName)) { errors.push('unknown component'); continue; }
    const component = item.typeName as AskComponent;
    const props = item.props ?? {};
    const ref = props.ref;
    if (Object.keys(props).some((key) => key !== 'ref') || typeof ref !== 'string') { errors.push(`${component} takes one reference`); continue; }
    if (!Object.hasOwn(facts, ref)) { errors.push(`${component} references an unknown id`); continue; }
    if (facts[ref] !== FACT_KIND_OF[component]) { errors.push(`${component} needs a ${FACT_KIND_OF[component]} reference, not that kind`); continue; }
    if (blocks.some((b) => b.component === component && b.ref === ref)) { errors.push('a block appears twice'); continue; }
    blocks.push({ component, ref });
  }
  return errors.length === 0 ? { ok: true, errors: [], blocks } : fail(...errors);
}
