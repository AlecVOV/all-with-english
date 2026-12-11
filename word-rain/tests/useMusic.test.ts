import { describe, expect, it } from 'vitest';
import { BARS, eventsAt, LOOP_STEPS, STEPS_PER_BAR, TRACKS } from '../app/composables/useMusic';

describe('music tracks', () => {
  for (const [name, track] of Object.entries(TRACKS)) {
    it(`${name}: every pattern is one bar long and every bar has a chord`, () => {
      expect(track.lead).toHaveLength(BARS);
      for (const line of track.lead) expect(line).toHaveLength(STEPS_PER_BAR);
      for (const p of [track.bass, track.arp, track.kick, track.snare, track.hat]) expect(p).toHaveLength(STEPS_PER_BAR);
      expect(track.bassRoots).toHaveLength(BARS);
      expect(track.chords).toHaveLength(BARS);
      expect(track.scale).toHaveLength(7);
    });

    it(`${name}: only uses known symbols and plays real notes`, () => {
      for (const line of track.lead) expect(line).toMatch(/^[1-9ab.-]+$/);
      expect(track.bass).toMatch(/^[xof.]+$/);
      expect(track.arp).toMatch(/^[0-3.]+$/);
      let notes = 0;
      for (let s = 0; s < LOOP_STEPS; s++) {
        for (const ev of eventsAt(track, s)) {
          if (ev.voice === 'kick' || ev.voice === 'snare' || ev.voice === 'hat') continue;
          notes++;
          expect(ev.note).toBeGreaterThanOrEqual(28);
          expect(ev.note).toBeLessThanOrEqual(100);
        }
      }
      expect(notes).toBeGreaterThan(20);
    });
  }

  it('a held lead note lasts for its dashes', () => {
    // game, bar 1: "1.3.5.8-7-5.3.5." → the 8th degree at step 6 is held 2 steps
    const lead = eventsAt(TRACKS.game, 6).find((e) => e.voice === 'lead');
    expect(lead).toEqual({ voice: 'lead', note: 69 + 12, steps: 2 });
  });

  it('degree 1 of the menu tune is its base note', () => {
    // menu, bar 1 step 8: "1"
    expect(eventsAt(TRACKS.menu, 8).find((e) => e.voice === 'lead')?.note).toBe(TRACKS.menu.leadBase);
  });
});
