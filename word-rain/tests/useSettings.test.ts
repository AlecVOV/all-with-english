import { describe, expect, it } from 'vitest';
import { parseVolume } from '../app/composables/useSettings';

describe('parseVolume', () => {
  it('reads a stored 0–1 value, rounded to 5% steps', () => {
    expect(parseVolume('0.5')).toBe(0.5);
    expect(parseVolume('0')).toBe(0);
    expect(parseVolume('1')).toBe(1);
    expect(parseVolume('0.33')).toBe(0.35);
  });

  it('clamps out-of-range values', () => {
    expect(parseVolume('3')).toBe(1);
    expect(parseVolume('-1')).toBe(0);
  });

  it('defaults to full volume when missing or unreadable', () => {
    expect(parseVolume(null)).toBe(1);
    expect(parseVolume('')).toBe(1);
    expect(parseVolume('loud')).toBe(1);
  });
});
