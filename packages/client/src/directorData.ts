import { z } from 'zod/v4';
import { isRecordedEncounter, ReplayClock, type RecordedEncounter } from './encounterReplay.js';
import { huntReplaySeconds } from './huntActs.js';
import { loadSelectedEncounter } from './lifeHistory.js';
import type { Life } from './replay.js';
const id = z.string().regex(/^[a-zA-Z0-9_:-]{1,100}$/);
const activity = z.object({
  id,
  type: z
    .enum(['hunt', 'born', 'died', 'climb', 'tree_climbed', 'parent_lost'])
    .transform((kind) => (kind === 'tree_climbed' ? ('climb' as const) : kind)),
  worldTime: z.number().nonnegative(),
  actors: z.array(id).min(1).max(20),
});
export type Story = z.infer<typeof activity> & { film?: Film };
export function stories(value: unknown, now: number): Story[] {
  if (!Array.isArray(value) || !Number.isFinite(now) || now < 0) throw Error('Invalid event page');
  const unique = new Map<string, Story>();
  for (const item of value.slice(0, 40)) {
    const result = activity.safeParse(item);
    if (!result.success || result.data.worldTime > now || unique.has(result.data.id)) continue;
    unique.set(result.data.id, result.data);
  }
  return [...unique.values()];
}
export async function readForest(now: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!Number.isFinite(now) || now < 0) throw Error('Invalid observer time');
  // The server only applies the notable filter to the time-bounded feed.
  // The newest saved checkpoint can be ahead of what the viewer is watching.
  const until = Math.floor(now);
  const res = await fetch(`/api/events?limit=40&until=${until}&notable=1`, { signal, cache: 'no-store' });
  if (!res.ok) throw Error('Event feed unavailable');
  const page = await res.json();
  signal.throwIfAborted();
  if (
    page.source !== 'checkpoint' ||
    page.until !== until ||
    !Number.isFinite(page.asOfWorldTime) ||
    page.asOfWorldTime < until
  )
    throw Error('Stale checkpoint');
  const latest = stories(page.events, until);
  // In the Congo, a single burst of climbs can fill the entire feed.
  // Read the server's separate, bounded map of recorded life events as well.
  let retained: Story[] = [];
  try {
    const response = await fetch('/api/event-map', { signal, cache: 'no-store' });
    if (response.ok) {
      const map = await response.json();
      if (Number.isFinite(map.worldTime) && map.worldTime >= until && Array.isArray(map.markers)) {
        retained = stories(
          map.markers
            .slice(0, 100)
            .filter((m: unknown) => activity.safeParse(m).success && (m as Story).worldTime <= until),
          until,
        );
      }
    }
  } catch {
    signal.throwIfAborted();
  }
  const unique = new Map<string, Story>();
  for (const row of [...retained, ...latest]) unique.set(row.id, row);
  const values = [...unique.values()];
  const feature = values.filter((v) => v.type === 'hunt').slice(0, 4);
  // A full event map must not crowd recent climbs out of the journal, or vice versa.
  const representatives = Array.from(new Set(values.map((row) => row.type))).map((kind) =>
    values.find((row) => row.type === kind)!,
  );
  const list = [...new Set([...feature, ...representatives, ...latest.slice(0, 12), ...values])].slice(0, 40);

  await Promise.all(
    list
      .filter((s) => s.type === 'hunt' && s.actors.length >= 2)
      .slice(0, 4)
      .map(async (s) => {
        try {
          const life = await loadSelectedEncounter(s.actors[0]!, s.id, signal);
          const e = life.encounters?.[0];
          if (!isRecordedEncounter(e) || e.trace.predatorId !== s.actors[0] || e.trace.preyId !== s.actors[1])
            return;
          if (e.trace.startWorldTime + e.trace.samples.at(-1)!.seconds <= now + 1) s.film = new Film(life, e);
        } catch {
          // The event may outlive its recording. Keep the journal entry without playback.
          signal.throwIfAborted();
        }
      }),
  );
  signal.throwIfAborted();
  return list;
}
export class Film {
  clock: ReplayClock;
  lens: 'Predator' | 'Prey' | 'Both' = 'Both';
  automatic = false;
  modelsReady = false;
  terrainReady = false;
  revealed = false;
  choice = '';
  cut: number;
  chapters;
  peak = 0;
  constructor(
    readonly life: Life,
    readonly e: RecordedEncounter,
  ) {
    const samples = e.trace.samples;
    const end = samples.at(-1)!.seconds;
    if (!isRecordedEncounter(e) || end <= 0) throw Error();
    this.clock = new ReplayClock(huntReplaySeconds(e.trace, e.outcome) * 1000);
    this.chapters = samples.filter((p, i) => samples[i - 1]?.phase !== p.phase);
    const terminal =
      samples.find((s) => ['contact', 'subdue', 'escape', 'abandon'].includes(s.phase))?.seconds ?? end;
    if (terminal <= 0) throw Error('No pre-outcome samples');
    this.cut = Math.max(0, terminal - Math.min(1.4, terminal * 0.25));
    for (const s of samples)
      this.peak = Math.max(this.peak, Math.hypot(s.predator.x - s.prey.x, s.predator.z - s.prey.z));
    // A real forest approach can be several hundred metres long.
    if (this.peak > 20) this.lens = 'Predator';
    if (this.cut > 60) this.clock.speed = Math.min(60, Math.ceil(this.cut / 24));
  }
  get seconds() {
    return this.clock.elapsedMs / 1000;
  }
  seek(time: number) {
    this.clock.seek((Math.min(this.revealed ? Infinity : this.cut, time) * 1000) / this.clock.durationMs);
  }
  advance() {
    if (!this.revealed && this.seconds >= this.cut) this.seek(this.cut);
    if (this.automatic)
      this.lens = this.seconds >= this.cut ? 'Both' : this.seconds < this.cut * 0.45 ? 'Predator' : 'Prey';
  }
  reveal(choice: string) {
    this.clock.speed = 1;
    this.choice = choice;
    this.revealed = true;
    this.clock.play();
  }
}
export const passport = z.object({
  id,
  speciesId: id,
  ageDays: z.number().nonnegative(),
  lifeStage: id,
  asOfWorldTime: z.number().nonnegative().optional(),
  lineage: z.object({
    mother: z.object({ id }).nullable(),
    father: z.object({ id }).nullable(),
    offspring: z.array(z.object({ id })),
  }),
});
export function signals(s: Story) {
  const f = s.film;
  return [
    s.type,
    s.actors.length,
    f?.chapters.length ?? 0,
    Math.round(f?.peak ?? 0),
    !!f?.chapters.some((c) => c.phase === 'chase'),
  ];
}
