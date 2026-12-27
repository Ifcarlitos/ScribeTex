const table = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Uncompressed ZIP: images are already compressed and the LaTeX source is tiny. */
export function createZip(files: { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const fields = new DataView(new ArrayBuffer(26));
    fields.setUint16(0, 20, true); // version needed
    fields.setUint16(2, 0x0800, true); // UTF-8 names
    fields.setUint16(8, 0x21, true); // 1980-01-01, keeps the output reproducible
    fields.setUint32(10, crc32(file.data), true);
    fields.setUint32(14, file.data.length, true);
    fields.setUint32(18, file.data.length, true);
    fields.setUint16(22, name.length, true);
    const common = new Uint8Array(fields.buffer);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, offset, true);
    local.push(Uint8Array.of(0x50, 0x4b, 3, 4), common, name, file.data);
    central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), common, new Uint8Array(tail.buffer), name);
    offset += 30 + name.length + file.data.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const result = new Uint8Array(offset + centralSize + 22);
  let position = 0;
  for (const part of [...local, ...central, new Uint8Array(end.buffer)]) { result.set(part, position); position += part.length; }
  return result;
}
