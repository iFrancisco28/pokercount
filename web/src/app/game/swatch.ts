const SWATCH: Record<string, string> = {
  blanco: '#f4f4f4', blanca: '#f4f4f4', rojo: '#d33', roja: '#d33', verde: '#2a9d4b', negro: '#222', negra: '#222', azul: '#2563eb', amarillo: '#facc15', rosa: '#ec4899',
  morado: '#7c3aed', naranja: '#f97316', gris: '#9ca3af', white: '#f4f4f4', red: '#d33', green: '#2a9d4b', black: '#222', blue: '#2563eb',
};

/** Color de muestra para el nombre de una ficha ("roja" → rojo); si no lo conoce, usa el texto como color CSS. */
export function swatchOf(color: string) {
  return SWATCH[color.trim().toLowerCase()] ?? color;
}

const MARKS: Record<string, string> = { blanco: '#1a1a1a', blanca: '#1a1a1a', white: '#1a1a1a', negro: '#a3a3a3', negra: '#a3a3a3', black: '#a3a3a3' };

/** Las rayas de la ficha: blancas, salvo en la blanca (negras) y la negra (grises), que si no se confunden. Null = las normales. */
export function marksOf(color: string): string | null {
  return MARKS[color.trim().toLowerCase()] ?? null;
}
