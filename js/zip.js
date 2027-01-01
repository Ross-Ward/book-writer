/**
 * ZIP reading and writing, from scratch. EPUB and Word files are both ZIPs.
 * Brought over from our own Foundry tools (`_zipcore.js`). Files are written
 * uncompressed, which every reader accepts and EPUB requires for its first entry.
 */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const DATE_1980 = 0x21;
const UTF8 = 0x800;

/** @param {{name: string, data: Uint8Array|string}[]} files */
export function writeZip(files) {
  const enc = new TextEncoder();
  const locals = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const entry = (signature, size, fill) => {
      const bytes = new Uint8Array(size + name.length);
      const v = new DataView(bytes.buffer);
      v.setUint32(0, signature, true);
      fill(v);
      bytes.set(name, size);
      return bytes;
    };
    // The fields both headers share, starting at "version needed".
    const common = (v, at) => {
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, UTF8, true);
      v.setUint16(at + 8, DATE_1980, true);
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, data.length, true);
      v.setUint32(at + 18, data.length, true);
      v.setUint16(at + 22, name.length, true);
    };
    locals.push(entry(0x04034b50, 30, (v) => common(v, 4)), data);
    central.push(entry(0x02014b50, 46, (v) => {
      v.setUint16(4, 20, true);
      common(v, 6);
      v.setUint32(42, offset, true);
    }));
    offset += 30 + name.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  const size = central.reduce((n, c) => n + c.length, 0);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return join([...locals, ...central, new Uint8Array(end.buffer)]);
}

export function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Read one file out of a ZIP, or null if it is not there. */
export async function readZipEntry(data, wanted) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This file is not a valid document.");
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength));
    if (name === wanted) {
      const local = v.getUint32(at + 42, true);
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const packed = data.slice(start, start + size);
      if (method === 0) return packed;
      if (method !== 8) throw new Error("This document uses a compression this app cannot read.");
      const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return null;
}
