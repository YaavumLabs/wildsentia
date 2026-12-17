import { describe, expect, it } from 'vitest';
import { sampleStories } from './directorSample.js';
import { program } from '../src/directorStream.js';
import { signals, Film } from '../src/directorData.js';

describe('Director viewer boundaries', () => {
  it('clamps a whole-frame jump and manual seek before the terminal phase', () => {
    const f = sampleStories()[0]!.film!;
    f.clock.play();
    f.clock.tick(90000);
    f.advance();
    expect(f.seconds).toBeLessThan(15);
    expect(f.clock.paused).toBe(true);
    f.seek(900);
    expect(f.seconds).toBe(f.cut);
    f.reveal('No');
    f.clock.tick(90000);
    f.advance();
    expect(f.seconds).toBe(16);
    expect(f.e.outcome).toBe('failure');
  });
  it('rejects broken recordings and never sends the result or actor names', () => {
    const s = sampleStories()[0]!,
      f = s.film!;
    expect(
      () => new Film(f.life, { ...f.e, trace: { ...f.e.trace, preyId: f.e.trace.predatorId } }),
    ).toThrow();
    expect(JSON.stringify(signals(s))).not.toMatch(/duiker|failure|leopard|H-017/);
  });
  it('allows a single integer reference, never a nested model action', () => {
    for (const line of [
      'root = Chapters(-1)',
      'root = Chapters(0)\nother = Button(1)',
      'root = Chapters(@Action(0))',
      'root = Tracks("0")',
    ])
      expect(() => program(line)).toThrow();
  });
});
