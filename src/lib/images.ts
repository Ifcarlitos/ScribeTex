import { pageSize, type DocumentSettings } from './document';
import { readAsDataUrl } from './platform';

export const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/avif'];
const maxBytes = 5 * 1024 * 1024;
const maxSide = 3000;

/** Browsers rotate photos using EXIF, LaTeX does not. Returns 1 when no rotation is needed. */
export function jpegOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return 1;
  for (let offset = 2; offset + 4 <= view.byteLength;) {
    const marker = view.getUint16(offset);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return 1;
    const size = view.getUint16(offset + 2);
    const tiff = offset + 10;
    if (marker === 0xffe1 && tiff + 8 <= view.byteLength && view.getUint32(offset + 4) === 0x45786966) {
      const little = view.getUint16(tiff) === 0x4949;
      const directory = tiff + view.getUint32(tiff + 4, little);
      if (directory + 2 > view.byteLength) return 1;
      const entries = view.getUint16(directory, little);
      for (let index = 0; index < entries; index++) {
        const entry = directory + 2 + index * 12;
        if (entry + 12 > view.byteLength) return 1;
        if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
      }
    }
    offset += 2 + size;
  }
  return 1;
}

export async function prepareImage(file: File, settings: DocumentSettings): Promise<{ src: string; widthPercent: number }> {
  if (!imageTypes.includes(file.type)) throw Error('Elige una imagen PNG, JPEG, WebP, GIF, BMP o AVIF.');
  if (file.size > 60 * 1024 * 1024) throw Error('La imagen supera 60 MB.');
  const bitmap = await createImageBitmap(file).catch(() => { throw Error(`No se pudo leer la imagen «${file.name}».`); });
  try {
    const contentWidth = pageSize(settings).width - settings.margin * 2;
    const naturalPercent = bitmap.width * 25.4 / 96 / contentWidth * 100;
    const widthPercent = Math.round(Math.min(100, Math.max(5, naturalPercent)));
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const rotated = file.type === 'image/jpeg' && jpegOrientation(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())) !== 1;
    if (['image/png', 'image/jpeg'].includes(file.type) && file.size <= maxBytes && scale === 1 && !rotated) return { src: await readAsDataUrl(file), widthPercent };

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error('No se pudo procesar la imagen.');
    const encode = (type: string, quality?: number) => new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('No se pudo convertir la imagen.')), type, quality));
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let blob = file.type === 'image/jpeg' ? await encode('image/jpeg', 0.92) : await encode('image/png');
    if (blob.size > maxBytes) {
      // JPEG has no transparency: put white paper behind the picture.
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      for (const quality of [0.88, 0.75, 0.6]) { blob = await encode('image/jpeg', quality); if (blob.size <= maxBytes) break; }
    }
    if (blob.size > maxBytes) throw Error('La imagen es demasiado grande incluso después de reducirla.');
    return { src: await readAsDataUrl(blob), widthPercent };
  } finally { bitmap.close(); }
}
