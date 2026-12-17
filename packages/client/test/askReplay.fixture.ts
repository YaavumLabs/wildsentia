import { askProgram, type AskBlock } from '@vana/shared/askSpec';
import { ASK_NOTICE, type AskFacts } from '@vana/shared/askFacts';

/*
 * Recorded "Ask the forest" answers for the four demo questions, as the server sends them in
 * replay mode. All ids and figures are synthetic.
 */

const asOf = 2_592_000;
const event = (facts: AskFacts) => ({ mode: 'replay' as const, asOfWorldTime: asOf, digest: '0123456789abcdef', notice: ASK_NOTICE, facts });
const program = (blocks: AskBlock[]) => ({ program: askProgram(blocks), mode: 'replay' as const, reason: 'model_not_configured' as const });

const population: AskFacts[string] = { kind: 'population', asOfWorldTime: asOf, total: 512,
  bySpecies: [{ speciesId: 'blue_duiker', count: 220 }, { speciesId: 'forest_elephant', count: 41 }, { speciesId: 'african_leopard', count: 6 }] };

export const REPLAYS = [
  {
    question: 'Tell me the life story of the oldest leopard', main: 'LifeStory',
    facts: event({
      L1: { kind: 'life', animalId: 'african_leopard_7k', speciesId: 'african_leopard', displayName: 'African leopard', sex: 'female',
        ageDays: 3650, lifeStage: 'adult', generation: 1, alive: true, mother: null, father: null, offspring: 3, death: null,
        reason: 'oldest', asOfWorldTime: asOf, watchPath: '/#animal=african_leopard_7k' },
      T1: { kind: 'timeline', subject: 'african_leopard_7k', asOfWorldTime: asOf, events: [
        { eventId: 'ev_1', type: 'born', worldTime: 3600, outcome: 'success', actors: ['african_leopard_7k'] },
        { eventId: 'ev_2', type: 'hunt', worldTime: 2_500_000, outcome: 'success', actors: ['african_leopard_7k', 'blue_duiker_2a'] }] },
      S1: { kind: 'species', speciesId: 'african_leopard', living: 6, shareOfTotal: 0.012, oldest: { animalId: 'african_leopard_7k', ageDays: 3650 }, asOfWorldTime: asOf },
    }),
    program: program([{ component: 'LifeStory', ref: 'L1' }, { component: 'EventTimeline', ref: 'T1' }, { component: 'SpeciesCard', ref: 'S1' }]),
  },
  {
    question: 'Show me the last hunt', main: 'HuntReplay',
    facts: event({
      H1: { kind: 'hunt', eventId: 'ev_2', predatorId: 'african_leopard_7k', preyId: 'blue_duiker_2a', predatorSpecies: 'african_leopard',
        preySpecies: 'blue_duiker', outcome: 'success', worldTime: 2_500_000, phases: ['stalk', 'chase', 'contact'], seconds: 14.5,
        startGapM: 31.2, closestGapM: 0.8, asOfWorldTime: asOf, watchPath: '/#animal=african_leopard_7k&event=ev_2' },
      E1: { kind: 'event', eventId: 'ev_2', type: 'hunt', worldTime: 2_500_000, actorId: 'african_leopard_7k', outcome: 'success',
        position: { x: 12000, z: 9000 }, precision: 'recorded', patchId: 4321, mapPercent: { left: 25, top: 18.8 }, asOfWorldTime: asOf,
        watchPath: '/#animal=african_leopard_7k&event=ev_2' },
    }),
    program: program([{ component: 'HuntReplay', ref: 'H1' }, { component: 'EventMapPin', ref: 'E1' }]),
  },
  {
    question: 'How many forest elephants are left?', main: 'SpeciesCard',
    facts: event({
      S1: { kind: 'species', speciesId: 'forest_elephant', living: 41, shareOfTotal: 0.08, oldest: { animalId: 'forest_elephant_1c', ageDays: 15000 }, asOfWorldTime: asOf },
      P1: population,
    }),
    program: program([{ component: 'SpeciesCard', ref: 'S1' }, { component: 'PopulationBoard', ref: 'P1' }]),
  },
  {
    question: 'Who is chasing the bounty?', main: 'BountyBoard',
    facts: event({
      B1: { kind: 'bounties', available: true, network: 'Arc Testnet',
        live: [{ bountyId: 'bty_1', speciesId: 'blue_duiker', region: 'r3_4', amount: '5 USDC', timeLeftWorldSeconds: 7200 }],
        results: [{ bountyId: 'bty_0', speciesId: 'bay_duiker', outcome: 'predator', amount: '2.5 USDC', winnerAnimalId: 'african_golden_cat_9z',
          watchPath: '/#animal=african_golden_cat_9z&event=ev_9' }],
        leaders: [{ name: 'Synthetic hunter', kills: 2, escapes: 0, won: '7.5 USDC' }] },
    }),
    program: program([{ component: 'BountyBoard', ref: 'B1' }]),
  },
];
