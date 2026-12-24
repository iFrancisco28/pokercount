// Genera los iconos de la app (public/icons/*.png): una pica blanca sobre verde tapete, sin dependencias.
// Uso: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, c]);
};

/** ¿El punto (x, y) en [-1, 1] cae dentro de la pica? */
function inSpade(x, y) {
  // corazón invertido: dos círculos abajo y un triángulo arriba
  const r = 0.3;
  if ((x + 0.27) ** 2 + (y - 0.12) ** 2 < r * r) return true;
  if ((x - 0.27) ** 2 + (y - 0.12) ** 2 < r * r) return true;
  if (y <= 0.2 && y >= -0.62 && Math.abs(x) <= ((y + 0.62) / 0.82) * 0.56) return true;
  // tallo
  if (y >= 0.2 && y <= 0.62 && Math.abs(x) <= 0.05 + (y - 0.2) * 0.45) return true;
  return false;
}

/** badge: solo la silueta sobre transparente, para la barra de estado de Android (con un icono lleno sale un cuadrado blanco). */
function png(size, badge = false) {
  const rows = [];
  const ss = 4; // supermuestreo para suavizar bordes
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let px = 0; px < size; px++) {
      let inside = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const x = ((px + (sx + 0.5) / ss) / size) * 2 - 1;
          const y = ((py + (sy + 0.5) / ss) / size) * 2 - 1;
          const zoom = badge ? 1.25 : 0.62;
          if (inSpade(x / zoom, y / zoom)) inside++;
        }
      const a = inside / (ss * ss);
      const bg = [31, 122, 77];
      const o = 1 + px * 4;
      for (let i = 0; i < 3; i++) row[o + i] = badge ? 255 : Math.round(bg[i] * (1 - a) + 255 * a);
      row[o + 3] = badge ? Math.round(a * 255) : 255;
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bits
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
for (const size of [192, 512]) writeFileSync(`public/icons/icon-${size}x${size}.png`, png(size));
writeFileSync('public/icons/badge-96x96.png', png(96, true));
console.log('Iconos generados');
