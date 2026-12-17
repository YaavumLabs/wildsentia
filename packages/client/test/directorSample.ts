import { Film, type Story } from '../src/directorData.js';
import type { RecordedEncounter } from '../src/encounterReplay.js';
const predatorId = 'african_leopard_17',
  preyId = 'blue_duiker_08';
export function sampleStories(): Story[] {
  const e: RecordedEncounter = {
    eventId: 'H-017',
    predatorSpecies: 'african_leopard',
    preySpecies: 'blue_duiker',
    outcome: 'failure',
    trace: {
      version: 1,
      startWorldTime: 35980,
      patchId: 210,
      contactRadiusM: 1,
      predatorId,
      preyId,
      samples: Array.from({ length: 17 }, (_, seconds) => ({
        seconds,
        phase: seconds < 3 ? 'approach' : seconds < 7 ? 'stalk' : seconds < 15 ? 'chase' : 'escape',
        predator: {
          x: 2989 + Math.min(seconds, 7) * 0.42 + Math.max(0, Math.min(seconds, 14) - 7) * 2.7,
          z: 3000,
          heading: 1.57,
        },
        prey: {
          x: 2996 + Math.max(0, seconds - 7) * 2.35 + Math.max(0, seconds - 13) * 2,
          z: 3001 + Math.max(0, seconds - 12),
          heading: 1.57,
        },
      })),
    },
  };
  return [
    {
      id: e.eventId,
      type: 'hunt',
      actors: [predatorId, preyId],
      worldTime: 35996,
      film: new Film(
        {
          id: predatorId,
          speciesId: e.predatorSpecies,
          track: [],
          moments: [],
          alive: true,
          bornAt: 900,
          departedAt: null,
        },
        e,
      ),
    },
    { id: 'B-008', type: 'born', actors: [preyId, 'blue_duiker_03'], worldTime: 1200 },
  ];
}
