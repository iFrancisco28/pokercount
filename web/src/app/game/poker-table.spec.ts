import { seatAt } from './poker-table';

describe('sitios de la mesa', () => {
  it('empieza abajo en el centro y da la vuelta entera sin saltos', () => {
    expect(seatAt(0).x).toBeCloseTo(50);
    expect(seatAt(0).y).toBeGreaterThan(seatAt(0.5).y);
    expect(seatAt(0.5).x).toBeCloseTo(50);
    for (let i = 0; i < 200; i++) {
      const [a, b] = [seatAt(i / 200), seatAt((i + 1) / 200)];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1.6);
    }
  });

  it('es simétrica: nadie se sienta torcido', () => {
    for (const t of [0.1, 0.25, 0.4]) {
      expect(seatAt(t).x + seatAt(1 - t).x).toBeCloseTo(100);
      expect(seatAt(t).y).toBeCloseTo(seatAt(1 - t).y);
    }
  });
});
