import { zip } from 'fflate';
import type { Zippable } from 'fflate';

const MiB = 1024 * 1024;
export const archiveLimits = Object.freeze({
  inputBytes: 64 * MiB,
  expandedBytes: 64 * MiB,
  createBytes: 60 * MiB,
  fileBytes: 24 * MiB,
  entries: 250,
  ratio: 100,
});

const centralSig = 0x02014b50, localSig = 0x04034b50, endSig = 0x06054b50;
const descriptorSig = 0x08074b50;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const fields = new Uint32Array(256);
for (let byte = 0; byte < 256; byte++) {
  let c = byte;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  fields[byte] = c >>> 0;
}
function crcChunk(state: number, bytes: Uint8Array): number {
  for (const byte of bytes) state = fields[(state ^ byte) & 255]! ^ (state >>> 8);
  return state;
}
function requireZip(condition: unknown, detail: string): asserts condition {
  if (!condition) throw new Error(detail);
}
function corrupt(condition: unknown): asserts condition {
  requireZip(condition, 'This ZIP is invalid or incomplete.');
}

function checkPath(path: string, directory: boolean): string {
  const base = directory ? path.slice(0, -1) : path;
  const parts = base.split('/');
  requireZip(
    base.length > 0 && base.length <= 512 && parts.length <= 32 &&
      parts.every(part => part.length > 0 && part.length <= 128 &&
        part !== '.' && part !== '..' && !/[. ]$/.test(part) &&
        !/[\\:<>|"\u002a?\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(part) &&
        !/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(part)),
    `This ZIP contains an unsafe or unsupported entry path: “${path.slice(0, 120).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '�')}”.`,
  );
  return base.normalize('NFC').toLowerCase();
}

function checkTree(paths: { path: string; directory: boolean }[]) {
  const exact = new Map<string, boolean>();
  for (const entry of paths) {
    const key = checkPath(entry.path, entry.directory);
    requireZip(!exact.has(key), 'This ZIP contains conflicting entry paths.');
    exact.set(key, entry.directory);
  }
  for (const key of exact.keys()) {
    const parts = key.split('/');
    for (let n = 1; n < parts.length; n++) {
      requireZip(exact.get(parts.slice(0, n).join('/')) !== false, 'This ZIP contains conflicting entry paths.');
    }
  }
}

export type ArchiveEntry = Readonly<{
  path: string;
  directory: boolean;
  compressedBytes: number;
  expandedBytes: number;
  method: 'Stored' | 'Deflate';
}>;
export type InspectedArchive = {
  entries: ReadonlyArray<ArchiveEntry>;
  expandedBytes: number;
  extract: (entry: ArchiveEntry) => Promise<Uint8Array<ArrayBuffer>>;
};

type InternalEntry = { given: ArchiveEntry; dataStart: number; crc: number };

export function inspectZip(input: Uint8Array<ArrayBuffer>): InspectedArchive {
  requireZip(input.byteLength <= archiveLimits.inputBytes, 'ZIP archives must be 64 MiB or smaller.');
  // Own the bytes so subsequent caller mutations cannot bypass metadata validation.
  const bytes = input.slice();
  const view = new DataView(bytes.buffer);
  const length = bytes.length;
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  let end = -1;
  for (let p = length - 22; p >= Math.max(0, length - 22 - 65535); p--) {
    if (u32(p) === endSig && p + 22 + u16(p + 20) === length) { end = p; break; }
  }
  corrupt(end >= 0);
  requireZip(u16(end + 4) === 0 && u16(end + 6) === 0 && u16(end + 8) === u16(end + 10),
    'Multi-volume ZIP archives are not supported.');
  const count = u16(end + 10), center = u32(end + 16), centralSize = u32(end + 12);
  requireZip(count !== 0xffff && center !== 0xffffffff && centralSize !== 0xffffffff,
    'ZIP64 archives are not supported.');
  requireZip(count <= archiveLimits.entries, 'ZIP archives may contain at most 250 entries.');
  corrupt(center + centralSize === end);
  const checkExtra = (from: number, size: number) => {
    const to = from + size;
    while (from < to) {
      corrupt(from + 4 <= to);
      const kind = u16(from), segment = u16(from + 2);
      requireZip(kind !== 0x0001, 'ZIP64 archives are not supported.');
      requireZip(kind !== 0x9901, 'Encrypted ZIP archives are not supported.');
      from += 4 + segment;
      corrupt(from <= to);
    }
  };
  const records = new Map<ArchiveEntry, InternalEntry>();
  const ranges: [number, number][] = [];
  let expandedBytes = 0, at = center;
  for (let i = 0; i < count; i++) {
    corrupt(at + 46 <= end && u32(at) === centralSig);
    const flags = u16(at + 8), method = u16(at + 10), crc = u32(at + 16);
    const packed = u32(at + 20), expanded = u32(at + 24);
    const nameLength = u16(at + 28), extraLength = u16(at + 30), commentLength = u16(at + 32);
    const diskStart = u16(at + 34), attrs = u32(at + 38), local = u32(at + 42);
    const nameStart = at + 46, nameEnd = nameStart + nameLength;
    corrupt(nameLength > 0 && nameLength <= 2048 && nameEnd + extraLength + commentLength <= end);
    requireZip(diskStart === 0 && local !== 0xffffffff && packed !== 0xffffffff && expanded !== 0xffffffff, 'Extended or multi-volume ZIP archives are not supported.');
    requireZip((flags & 0x2041) === 0, 'Encrypted ZIP archives are not supported.');
    requireZip((flags & ~0x080e) === 0, 'This ZIP uses unsupported record flags.');
    requireZip(method === 0 || method === 8, 'Only stored and deflate-compressed ZIP files are supported.');
    const nameBytes = bytes.subarray(nameStart, nameEnd);
    // macOS and some other tools write UTF-8 names without setting the UTF-8 flag. Strict decoding tells them apart from legacy code pages.
    let path: string;
    try { path = decoder.decode(nameBytes); }
    catch {
      throw new Error(flags & 0x0800 ? 'This ZIP has an invalid UTF-8 filename.'
        : 'This ZIP uses a legacy filename encoding. Re-create it using UTF-8.');
    }
    const directory = path.endsWith('/');
    const unixType = (attrs >>> 16) & 0xf000;
    requireZip(
      (unixType === 0 || unixType === (directory ? 0x4000 : 0x8000)) &&
      (attrs & 0x0408) === 0 && ((attrs & 0x10) === 0 || directory),
      'ZIP archives with links or special filesystem entries are not supported.',
    );
    checkPath(path, directory);
    requireZip(expanded <= archiveLimits.fileBytes, 'A ZIP entry exceeds the 24 MiB expanded limit.');
    requireZip(expanded <= packed * archiveLimits.ratio, 'A ZIP entry exceeds the 100× expansion limit.');
    if (method === 0) corrupt(packed === expanded);
    if (directory) corrupt(expanded === 0 && crc === 0);
    expandedBytes += expanded;
    requireZip(expandedBytes <= archiveLimits.expandedBytes, 'This ZIP exceeds the 64 MiB expanded limit.');
    checkExtra(nameEnd, extraLength);

    corrupt(local + 30 <= center && u32(local) === localSig);
    corrupt(u16(local + 6) === flags && u16(local + 8) === method);
    const localName = u16(local + 26), localExtra = u16(local + 28);
    const localCrc = u32(local + 14), localPacked = u32(local + 18), localExpanded = u32(local + 22);
    const dataStart = local + 30 + localName + localExtra, dataEnd = dataStart + packed;
    corrupt(localName === nameLength && dataEnd <= center &&
      nameBytes.every((byte, index) => byte === bytes[local + 30 + index]));
    checkExtra(local + 30 + localName, localExtra);
    let next = dataEnd;
    if (flags & 8) {
      corrupt((localCrc === 0 || localCrc === crc) &&
        (localPacked === 0 || localPacked === packed) &&
        (localExpanded === 0 || localExpanded === expanded));
      const matches = (start: number) => start + 12 <= center &&
        u32(start) === crc && u32(start + 4) === packed && u32(start + 8) === expanded;
      if (dataEnd + 16 <= center && u32(dataEnd) === descriptorSig && matches(dataEnd + 4)) next += 16;
      else if (matches(dataEnd)) next += 12;
      else corrupt(false);
    } else {
      corrupt(localCrc === crc && localPacked === packed && localExpanded === expanded);
    }
    ranges.push([local, next]);
    const entry: ArchiveEntry = Object.freeze({
      path, directory, compressedBytes: packed, expandedBytes: expanded, method: method === 0 ? 'Stored' : 'Deflate',
    });
    records.set(entry, { given: entry, dataStart, crc });
    at = nameEnd + extraLength + commentLength;
  }
  corrupt(at === end);
  // Reject appended/overlapping local entries, and unusual prefixed or padded containers.
  let boundary = 0;
  for (const [start, finish] of ranges.sort((a, b) => a[0] - b[0])) {
    corrupt(start === boundary);
    boundary = finish;
  }
  corrupt(boundary === center);
  const entries = Object.freeze([...records.keys()]);
  checkTree([...entries]);
  return {
    entries,
    expandedBytes,
    extract: (entry) => {
      const record = records.get(entry);
      requireZip(record && !entry.directory, 'Select a file from this ZIP to extract.');
      return extractRecord(bytes, record);
    },
  };
}

async function extractRecord(bytes: Uint8Array<ArrayBuffer>, record: InternalEntry) {
  const { given, dataStart, crc } = record;
  const source = bytes.subarray(dataStart, dataStart + given.compressedBytes);
  if (given.method === 'Stored') {
    requireZip((crcChunk(-1, source) ^ -1) >>> 0 === crc, 'ZIP entry integrity check failed.');
    return source.slice();
  }
  let stream: DecompressionStream;
  try { stream = new DecompressionStream('deflate-raw'); }
  catch { throw new Error('This browser cannot safely extract deflated ZIP files. Try a recent Chrome, Firefox, or Safari.'); }
  // Bound each compressed write as well as actual decoded output. A decoder
  // can produce thousands of bytes while processing even a small input chunk.
  let position = 0;
  const compressed = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (position === source.length) { controller.close(); return; }
      const end = Math.min(position + 4096, source.length);
      controller.enqueue(source.subarray(position, end));
      position = end;
    },
  });
  const reader = compressed.pipeThrough(stream).getReader();
  const output = new Uint8Array(given.expandedBytes);
  let total = 0, checksum = -1;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      const value = next.value;
      if (total + value.length > output.length) {
        await reader.cancel().catch(() => {});
        throw new Error('ZIP entry expanded beyond its declared size.');
      }
      output.set(value, total);
      checksum = crcChunk(checksum, value);
      total += value.length;
    }
  } catch {
    throw new Error('ZIP entry decompression or size validation failed.');
  } finally {
    reader.releaseLock();
  }
  requireZip(total === output.length && ((checksum ^ -1) >>> 0) === crc, 'ZIP entry integrity check failed.');
  return output;
}

export async function createZip(files: readonly File[]): Promise<Uint8Array<ArrayBuffer>> {
  requireZip(files.length > 0 && files.length <= archiveLimits.entries, 'Choose between 1 and 250 files.');
  const paths = files.map(file => ({ path: file.name, directory: false }));
  const seen = new Set<string>();
  for (const { path } of paths) {
    let key = '';
    try { key = path.includes('/') ? '' : checkPath(path, false); } catch { /* reported below in terms of the chosen file */ }
    requireZip(key, `“${path}” cannot be stored safely in a ZIP. Rename it without special characters or a trailing dot, then try again.`);
    requireZip(!seen.has(key), `Two selected files have conflicting names: “${path}”. Rename one and try again.`);
    seen.add(key);
  }
  let total = 0;
  for (const file of files) {
    requireZip(file.size <= archiveLimits.fileBytes, 'Each selected file must be 24 MiB or smaller.');
    total += file.size;
    requireZip(total <= archiveLimits.createBytes, 'Selected files must total 60 MiB or less.');
  }
  const inputs: Zippable = Object.create(null);
  for (const file of files) {
    // ZIP dates only cover 1980 to 2099.
    const year = new Date(file.lastModified).getFullYear();
    inputs[file.name] = [new Uint8Array(await file.arrayBuffer()), year >= 1980 && year <= 2099 ? { mtime: file.lastModified } : {}];
  }
  // Stored ZIP avoids wasted CPU and creates archives that pass the extraction ratio limits.
  return new Promise((resolve, reject) => {
    zip(inputs, { level: 0 }, (error, data) => {
      if (error) reject(new Error('Could not create the ZIP archive.'));
      else resolve(new Uint8Array(data));
    });
  });
}
