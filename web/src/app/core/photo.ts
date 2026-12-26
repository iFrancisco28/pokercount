/** Lo que admite el servidor, con algo de margen. */
const MAX_BYTES = 115 * 1024;

/**
 * Reduce la foto de un tique para que ocupe poco y se siga leyendo. Al volver a dibujarla se pierden también los datos que mete la
 * cámara, como el sitio donde se hizo.
 */
export async function shrink(file: Blob): Promise<Blob | null> {
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return null;
  for (const [side, quality] of [[1400, 0.6], [1200, 0.5], [1000, 0.45], [800, 0.4], [600, 0.35]]) {
    const scale = Math.min(1, side / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#fff'; // lo transparente saldría negro
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
    if (small && small.size <= MAX_BYTES) return small;
  }
  return null;
}

/** Para enseñarla sin abrir más la política de seguridad de la página. */
export const dataUrl = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
