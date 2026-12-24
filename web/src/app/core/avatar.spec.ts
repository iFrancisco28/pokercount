import { assignColors } from './avatar';

describe('colores de las fichas', () => {
  it('no repite color en un grupo mientras queden', () => {
    const colors = assignColors(['Fran', 'Marta', 'Javi', 'Lucía', 'Pablo', 'Nerea', 'Álex']);
    expect(new Set(colors.values()).size).toBe(7);
  });

  it('no depende del orden y aguanta grupos grandes', () => {
    expect([...assignColors(['Ana', 'Luis'])]).toEqual([...assignColors(['Luis', 'Ana'])]);
    expect(assignColors(Array.from({ length: 25 }, (_, i) => `P${i}`)).size).toBe(25);
  });
});
