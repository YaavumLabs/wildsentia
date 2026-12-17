import { afterEach, expect, it, vi } from 'vitest';
import { readForest, stories } from '../src/directorData.js';

const birth = { id: 'born_8', type: 'born', actors: ['duiker_8'], worldTime: 8 };
afterEach(() => {
  vi.unstubAllGlobals();
});

it('requests notable events up to the observer clock, even when storage is ahead', async () => {
  const fetch = vi.fn(async (_url: string) =>
    Response.json({
      source: 'checkpoint',
      until: 10,
      asOfWorldTime: 300,
      events: [birth],
    }),
  );
  vi.stubGlobal('fetch', fetch);
  expect(await readForest(10.7, new AbortController().signal)).toEqual([birth]);
  const query = new URL(fetch.mock.calls[0]![0], 'http://localhost').searchParams;
  expect(query.get('until')).toBe('10');
  expect(query.get('notable')).toBe('1');
});

it('deduplicates events after validation and maps the real tree climb kind', () => {
  const climb = { ...birth, id: 'tree_climbed_3', type: 'tree_climbed' };
  const events = stories([{ ...birth, worldTime: 11 }, birth, birth, climb], 10);
  expect(events.map((e) => [e.id, e.type])).toEqual([
    ['born_8', 'born'],
    ['tree_climbed_3', 'climb'],
  ]);
});

it('keeps an event in the journal when the paired recording is unavailable', async () => {
  const hunt = { ...birth, id: 'hunt_8', type: 'hunt', actors: ['leopard_1', 'duiker_8'] };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ source: 'checkpoint', until: 10, asOfWorldTime: 10, events: [hunt, hunt] }),
    )
    .mockResolvedValueOnce(Response.json({ worldTime: 10, markers: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  expect(await readForest(10, new AbortController().signal)).toEqual([hunt]);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('does not request a recording after cancellation', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const stop = new AbortController();
  stop.abort();
  await expect(readForest(10, stop.signal)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps live activity alongside a full retained map', async () => {
  const climb = { ...birth, id: 'climb_8', type: 'tree_climbed' };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ source: 'checkpoint', until: 10, asOfWorldTime: 10, events: [climb] }),
      )
      .mockResolvedValueOnce(
        Response.json({
          worldTime: 10,
          markers: Array.from({ length: 40 }, (_, i) => ({ ...birth, id: 'born_' + i })),
        }),
      ),
  );
  const result = await readForest(10, new AbortController().signal);
  expect(result).toHaveLength(40);
  expect(result.some((row) => row.type === 'climb')).toBe(true);
});

it('finds retained hunts behind a full feed and rejects future map markers', async () => {
  const hunt = { ...birth, id: 'hunt_7', type: 'hunt', actors: ['a', 'b'] };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        source: 'checkpoint',
        until: 10,
        asOfWorldTime: 15,
        events: Array.from({ length: 40 }, (_, i) => ({ ...birth, id: 'birth_' + i })),
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ worldTime: 15, markers: [{ ...hunt, worldTime: 12, id: 'future' }, hunt] }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  const result = await readForest(10, new AbortController().signal);
  expect(result).toHaveLength(40);
  expect(result[0]).toEqual(hunt);
  expect(result.some((r) => r.id === 'future')).toBe(false);
});
