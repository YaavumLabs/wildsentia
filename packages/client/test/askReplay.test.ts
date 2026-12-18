import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { askUrl, initialAsk, reduceAsk, type AskState } from '../src/askStream.js';
import { AskAnswer } from '../src/askLibrary.js';
import { REPLAYS } from './askReplay.fixture.js';

const run = (events: [string, unknown][]): AskState =>
  events.reduce((state, [event, data]) => reduceAsk(state, event, JSON.stringify(data)), initialAsk());

describe('Ask the forest client', () => {
  it('asks the same-origin read route with a bounded question', () => {
    expect(askUrl('  How many forest elephants are left?  ')).toBe('/api/ask?q=How%20many%20forest%20elephants%20are%20left%3F');
    expect(askUrl('x'.repeat(250))).toBe('/api/ask?q=' + 'x'.repeat(200));
    expect(askUrl('   ')).toBeNull();
    expect(askUrl('hunt', true)).toBe('/api/ask?q=hunt&mode=replay');
  });

  it('renders each recorded answer with its own main component, from facts only', () => {
    const shown = new Set<string>();
    for (const replay of REPLAYS) {
      const state = run([['facts', replay.facts], ['program', replay.program], ['done', {}]]);
      expect(state.status, replay.question).toBe('done');
      const html = renderToStaticMarkup(createElement(AskAnswer, { state }));
      expect(html, replay.question).toContain(`data-ask="${replay.main}"`);
      expect(html).toContain('checkpoint');
      expect(html).not.toMatch(/\blive (truth|now)\b/i);
      shown.add(replay.main);
    }
    expect(shown.size).toBe(REPLAYS.length);
  });

  it('labels replay and model answers honestly', () => {
    const [first] = REPLAYS;
    const replay = renderToStaticMarkup(createElement(AskAnswer, { state: run([['facts', first!.facts], ['program', first!.program], ['done', {}]]) }));
    expect(replay).toContain('Replay');
    const live = run([['facts', first!.facts], ['program', { ...first!.program, mode: 'live' }], ['done', {}]]);
    expect(renderToStaticMarkup(createElement(AskAnswer, { state: live }))).toContain('Model');
  });

  it('refuses a program that names an unknown fact, and any action', () => {
    const [first] = REPLAYS;
    for (const program of ['root = Answer([a])\na = LifeStory("L9")', 'root = Answer([a])\na = LifeStory(@OpenUrl("https://example.com"))']) {
      const state = run([['facts', first!.facts], ['program', { program, mode: 'live' }], ['done', {}]]);
      expect(state.status).toBe('error');
      expect(state.program).toBe('');
    }
  });

  it('shows bounties as recorded testnet figures, never as live', () => {
    const bounty = REPLAYS.find((r) => r.main === 'BountyBoard')!;
    const html = renderToStaticMarkup(createElement(AskAnswer, { state: run([['facts', bounty.facts], ['program', bounty.program], ['done', {}]]) }));
    expect(html).toContain('as last recorded');
    expect(html).toContain('testnet USDC on Arc Testnet');
    expect(html).not.toMatch(/\bis live\b|hours left/i);
  });

  it('only navigates inside the observer', () => {
    const hunt = REPLAYS.find((r) => r.main === 'HuntReplay')!;
    const html = renderToStaticMarkup(createElement(AskAnswer, { state: run([['facts', hunt.facts], ['program', hunt.program], ['done', {}]]) }));
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toMatch(/^#animal=[a-z0-9_]+(&amp;event=[A-Za-z0-9_:-]+)?$/);
    expect(html).not.toMatch(/<form|method="post"|https?:\/\//i);
  });

  it('ignores chunks past the size bound and malformed events', () => {
    let state = initialAsk();
    state = reduceAsk(state, 'chunk', JSON.stringify('x'.repeat(5000)));
    expect(state.streaming.length).toBeLessThanOrEqual(2000);
    state = reduceAsk(state, 'facts', '{not json');
    expect(state.status).toBe('error');
  });
});
