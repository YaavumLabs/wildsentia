import { describe, expect, it } from 'vitest';
import {
  ASK_COMPONENTS, ASK_PROPS, FACT_KIND_OF, askProgram, askSpec, validateAskProgram, type AskFactKinds,
} from '../src/askSpec.js';

const kinds: AskFactKinds = { L1: 'life', H1: 'hunt', P1: 'population', B1: 'bounties', T1: 'timeline', S1: 'species', E1: 'event' };

describe('Ask the forest spec', () => {
  it('defines exactly the seven read-only components under one Answer root', () => {
    expect([...ASK_COMPONENTS].sort()).toEqual(
      ['BountyBoard', 'EventMapPin', 'EventTimeline', 'HuntReplay', 'LifeStory', 'PopulationBoard', 'SpeciesCard']);
    expect(askSpec.root).toBe('Answer');
    expect(Object.keys(askSpec.components).sort()).toEqual(['Answer', ...ASK_COMPONENTS].sort());
    // No action is offered: generated UI never writes, spends or opens a link.
    expect(Object.keys(askSpec.actions ?? {})).toEqual([]);
  });

  it('accepts one fact reference per component and rejects anything else', () => {
    for (const name of ASK_COMPONENTS) {
      const props = ASK_PROPS[name];
      expect(props.safeParse({ ref: 'L1' }).success).toBe(true);
      expect(props.safeParse({ ref: 'leopard_1' }).success).toBe(false);
      expect(props.safeParse({ ref: 'L1', title: 'The oldest leopard' }).success).toBe(false);
      expect(props.safeParse({}).success).toBe(false);
    }
  });

  it('pairs every component with the kind of fact it shows', () => {
    expect(FACT_KIND_OF).toEqual({ LifeStory: 'life', HuntReplay: 'hunt', PopulationBoard: 'population',
      BountyBoard: 'bounties', EventTimeline: 'timeline', SpeciesCard: 'species', EventMapPin: 'event' });
  });

  it('builds programs the validator accepts', () => {
    const program = askProgram([{ component: 'LifeStory', ref: 'L1' }, { component: 'EventTimeline', ref: 'T1' }]);
    expect(program.split('\n')[0]).toBe('root = Answer([b1, b2])');
    const result = validateAskProgram(program, kinds);
    expect(result).toEqual({ ok: true, errors: [], blocks: [{ component: 'LifeStory', ref: 'L1' }, { component: 'EventTimeline', ref: 'T1' }] });
  });
});

describe('Ask program validator', () => {
  const bad = (program: string) => validateAskProgram(program, kinds);
  it('rejects a reference that is not in the facts', () => {
    expect(bad('root = Answer([a])\na = LifeStory("L9")').ok).toBe(false);
  });
  it('rejects a reference of the wrong kind for its component', () => {
    expect(bad('root = Answer([a])\na = LifeStory("H1")').errors.join()).toMatch(/kind/);
  });
  it('rejects unknown components and any action', () => {
    for (const program of [
      'root = Answer([a])\na = BuyAnimal("L1")',
      'root = Answer([a])\na = LifeStory("L1", @ToAssistant("hi"))',
      'root = Answer([a])\na = LifeStory(@OpenUrl("https://example.com"))',
      'root = Answer([a])\na = LifeStory(@Approve("L1"))',
    ]) expect(bad(program).ok, program).toBe(false);
  });
  it('rejects unused or missing statements, a wrong root and oversize programs', () => {
    expect(bad('root = Answer([a])\na = LifeStory("L1")\nx = SpeciesCard("S1")').ok).toBe(false);
    expect(bad('root = Answer([a, b])\na = LifeStory("L1")').ok).toBe(false);
    expect(bad('root = LifeStory("L1")').ok).toBe(false);
    expect(bad('').ok).toBe(false);
    expect(bad('root = Answer([a])\na = LifeStory("L1")' + ' '.repeat(3000)).ok).toBe(false);
  });
  it('allows one to four distinct blocks', () => {
    expect(bad('root = Answer([])').ok).toBe(false);
    expect(bad('root = Answer([a, a])\na = LifeStory("L1")').ok).toBe(false);
    const five = askProgram([
      { component: 'LifeStory', ref: 'L1' }, { component: 'HuntReplay', ref: 'H1' }, { component: 'SpeciesCard', ref: 'S1' },
      { component: 'EventMapPin', ref: 'E1' }, { component: 'PopulationBoard', ref: 'P1' }]);
    expect(bad(five).ok).toBe(false);
  });
});
