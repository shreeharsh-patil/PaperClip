// @vitest-environment node
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { archiveLimits, createZip, inspectZip } from './archive-core';

const bytes = (text: string) => new Uint8Array(strToU8(text));
const asBuffer = (value: Uint8Array) => new Uint8Array(value);
const sample = 'Paperclip checked these bytes locally. '.repeat(20);

describe('ZIP creation and safe extraction', () => {
  it('creates a ZIP understood by a separate reader and its own inspector', async () => {
    const files = [new File(['draft'], 'café.txt'), new File(['index'], 'index.txt')];
    const zip = await createZip(files);
    expect(new TextDecoder().decode(unzipSync(zip)['café.txt'])).toBe('draft');
    const archive = inspectZip(zip);
    expect(archive.entries.map(entry => [entry.path, entry.method])).toEqual([
      ['café.txt', 'Stored'], ['index.txt', 'Stored'],
    ]);
    expect(await archive.extract(archive.entries[0]!)).toEqual(bytes('draft'));
  });

  it('reads and verifies a deflate-compressed nested file', async () => {
    const zip = asBuffer(zipSync({ notes: { 'page.txt': bytes(sample) } }, { level: 6 }));
    const archive = inspectZip(zip);
    const [directory, entry] = archive.entries;
    expect(directory).toMatchObject({ path: 'notes/', directory: true });
    expect(entry).toMatchObject({ path: 'notes/page.txt', method: 'Deflate', expandedBytes: sample.length });
    expect(await archive.extract(entry!)).toEqual(bytes(sample));
    await expect(async () => archive.extract(directory!)).rejects.toThrow(/select a file/i);
  });

  it('rejects invalid, incomplete and conflicting names', async () => {
    expect(() => inspectZip(bytes('not a ZIP'))).toThrow(/invalid/i);
    const zip = asBuffer(zipSync({ 'x.txt': bytes('test') }, { level: 0 }));
    expect(() => inspectZip(zip.subarray(0, zip.length - 1))).toThrow(/invalid/i);
    for (const name of ['../notes.txt', '/notes.txt', 'C:/notes.txt', 'notes\\name.txt', 'CON.txt']) {
      expect(() => inspectZip(asBuffer(zipSync({ [name]: bytes('fixture') })))).toThrow(/unsafe/i);
    }
    await expect(createZip([new File(['a'], 'page.TXT'), new File(['b'], 'page.txt')])).rejects.toThrow(/conflicting/i);
  });

  it('reads UTF-8 names written without the UTF-8 flag, as macOS does, but not legacy code pages', () => {
    const zip = asBuffer(zipSync({ 'café.txt': bytes('fixture') }, { level: 0 }));
    const metadata = new DataView(zip.buffer);
    const central = metadata.getUint32(zip.length - 6, true);
    metadata.setUint16(6, 0, true);
    metadata.setUint16(central + 8, 0, true);
    expect(inspectZip(zip).entries[0]!.path).toBe('café.txt');
    // Break the two-byte é into bytes that only make sense in a legacy code page.
    zip[30 + 3] = 0x82; zip[central + 46 + 3] = 0x82;
    expect(() => inspectZip(zip)).toThrow(/legacy filename encoding/i);
  });

  it('names the file that cannot be packaged and keeps modification dates', async () => {
    await expect(createZip([new File(['a'], 'ok.txt'), new File(['b'], 'what?.txt')])).rejects.toThrow('what?.txt');
    const lastModified = new Date(2020, 4, 6, 7, 8, 10).getTime();
    const zip = await createZip([new File(['a'], 'dated.txt', { lastModified })]);
    const stamp = new DataView(zip.buffer).getUint32(10, true);
    expect([(stamp >>> 25) + 1980, stamp >>> 21 & 15, stamp >>> 16 & 31, stamp >>> 11 & 31, stamp >>> 5 & 63]).toEqual([2020, 5, 6, 7, 8]);
  });

  it('rejects encrypted and special-entry metadata before returning a listing', () => {
    const zip = asBuffer(zipSync({ 'notes.txt': bytes('fixture') }, { level: 0 }));
    const metadata = new DataView(zip.buffer);
    const central = metadata.getUint32(zip.length - 6, true);
    metadata.setUint16(central + 8, 1, true);
    expect(() => inspectZip(zip)).toThrow(/encrypted/i);
    metadata.setUint16(central + 8, 0, true);
    metadata.setUint32(central + 38, 0xa0000000, true);
    expect(() => inspectZip(zip)).toThrow(/links or special/i);
  });

  it('rejects declared expansion over limits before inflation', () => {
    const zip = asBuffer(zipSync({ 'data.txt': bytes('fixture') }, { level: 6 }));
    const metadata = new DataView(zip.buffer);
    const central = metadata.getUint32(zip.length - 6, true);
    metadata.setUint32(central + 24, archiveLimits.fileBytes + 1, true);
    expect(() => inspectZip(zip)).toThrow(/24 MiB/i);
    metadata.setUint32(central + 24, 100_000, true);
    expect(() => inspectZip(zip)).toThrow(/100×/i);
  });

  it('does not return file bytes if data integrity validation fails', async () => {
    const zip = asBuffer(zipSync({ 'x.txt': bytes('test') }, { level: 0 }));
    const dataOffset = 30 + new DataView(zip.buffer).getUint16(26, true);
    zip[dataOffset] ^= 1;
    const archive = inspectZip(zip);
    await expect(archive.extract(archive.entries[0]!)).rejects.toThrow(/integrity/i);
  });
});
