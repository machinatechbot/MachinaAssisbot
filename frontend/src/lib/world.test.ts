import { describe, expect, it } from 'vitest';
import { scatter } from './world';

describe('scatter', () => {
  it.each([
    [20, 1900, 950],
    [5, 1900, 950],
    [1, 800, 600],
  ])('%i janelas ficam na tela, cada uma no seu lugar', (n, w, h) => {
    const spots = scatter(n, w, h);
    expect(spots).toHaveLength(n);
    for (const s of spots) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x + 250).toBeLessThanOrEqual(w);
      expect(s.y + 150).toBeLessThanOrEqual(h);
    }
    const overlaps = spots.some((a, i) =>
      spots.slice(i + 1).some((b) => Math.abs(a.x - b.x) < 250 && Math.abs(a.y - b.y) < 150),
    );
    expect(overlaps).toBe(false);
  });
});
