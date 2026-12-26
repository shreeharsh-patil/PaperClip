import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_SOURCE, runTextTool, textToolIds } from './text-core';
import inventory from './tools.json';

const file = (name: string) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
describe('Paperclip text batch', () => {
  it('keeps one real processor for each unique recorded inventory path', () => {
    expect(inventory.map(t => t.id)).toEqual(textToolIds);
    expect(inventory.every(t => t.reference === `/tools/${t.id}/`)).toBe(true);
    expect(new Set(inventory.map(t => t.id)).size).toBe(12);
  });
  it('reverses logical lines without altering Unicode, blanks or CRLF', () => {
    expect(runTextTool('reverse-lines', file('lines.txt')).output).toBe('Last page\r\nCafé ☕\r\n\r\n第一頁\r\n');
    expect(runTextTool('reverse-lines', 'a\r\nb\rc').output).toBe('c\r\nb\ra');
    expect(runTextTool('reverse-lines', 'a\n').output).toBe('a\n');
  });
  it('finds only the literal string, supports case/first options, and treats replacement tokens literally', () => {
    expect(runTextTool('find-replace', 'a.b A.B aab', { find: 'a.b', replace: '$&', caseSensitive: false }).output).toBe('$& $& aab');
    expect(runTextTool('find-replace', 'test TEST test', { find: 'test', replace: 'OK', caseSensitive: false, firstOnly: true })).toEqual({ output: 'OK TEST test', summary: '1 replacement' });
    expect(() => runTextTool('find-replace', 'aaa', { find: '' })).toThrow('Enter text to find');
    expect(() => runTextTool('find-replace', 'x'.repeat(500_000), { find: 'x', replace: 'y'.repeat(5) })).toThrow('more than 2 MiB');
  });
  it('compares additions/removals, includes a trailing blank, and caps quadratic work', () => {
    expect(runTextTool('text-diff', 'keep\nold\nend', { other: 'keep\nnew\nend\n' }).output)
      .toBe('  keep\n- old\n+ new\n  end\n+ ');
    expect(runTextTool('text-diff', '', { other: 'new' }).rows).toEqual([{ type: 'added', value: 'new' }]);
    expect(() => runTextTool('text-diff', 'a\n'.repeat(1100), { other: 'b\n'.repeat(1100) })).toThrow('too large');
  });
  it('numbers content including blank lines and reverses the generated prefixes', () => {
    const numbered = runTextTool('line-numbers', file('lines.txt'), { start: 9 }).output;
    expect(numbered).toBe('9. 第一頁\r\n10. \r\n11. Café ☕\r\n12. Last page\r\n');
    expect(runTextTool('line-numbers', numbered, { removeNumbers: true }).output).toBe(file('lines.txt'));
    expect(() => runTextTool('line-numbers', 'x', { start: -1 })).toThrow('whole number');
  });
  it('estimates silent reading and speaking separately, including numbers in the count', () => {
    const result = runTextTool('reading-time', 'Hello, library. 12 books.', { readingSpeed: 240, speakingSpeed: 60 });
    expect(result.measures).toEqual([{ label: 'Words', value: '4' }, { label: 'Reading', value: '1 sec' }, { label: 'Speaking', value: '4 sec' }]);
    expect(() => runTextTool('reading-time', 'x', { readingSpeed: 0 })).toThrow('speeds');
  });
  it('makes clean Unicode or folded-ASCII slugs without erasing combining marks in Unicode mode', () => {
    expect(runTextTool('slug-generator', '  Crème Brûlée — Cook’s Notes!  ').output).toBe('crème-brûlée-cooks-notes');
    expect(runTextTool('slug-generator', 'Crème, Straße & 東京', { ascii: true }).output).toBe('creme-strasse');
    expect(runTextTool('slug-generator', 'नमस्ते दुनिया!').output).toBe('नमस्ते-दुनिया');
  });
  it('extracts web links while retaining real parentheses and omitting credential-bearing URLs', () => {
    expect(runTextTool('extract-urls', file('extraction.txt')).output).toBe('https://example.com/A_(B)\nwww.example.org/x?y=1');
  });
  it('extracts plausible email addresses and lets the caller keep exact duplicates', () => {
    expect(runTextTool('extract-emails', file('extraction.txt')).output).toBe('notes+review@example.com');
    expect(runTextTool('extract-emails', file('extraction.txt'), { unique: false }).output).toBe('notes+review@example.com\nnotes+review@example.com');
  });
  it('extracts international hashtags without treating embedded marks as tags', () => {
    expect(runTextTool('extract-hashtags', file('extraction.txt')).output).toBe('#SãoPaulo\n#मराठी');
  });
  it('extracts international mentions without returning email domains', () => {
    expect(runTextTool('extract-mentions', file('extraction.txt')).output).toBe('@editor\n@संपादक');
  });
  it('makes spaces, tabs, CRLF, non-breaking and zero-width spacing visible', () => {
    expect(runTextTool('whitespace-visualizer', 'a b\t\r\n\u00a0\u200b\u200d').output).toBe('a·b⇥␍↵\n⍽[ZWSP][ZWJ]');
  });
  it('labels every other invisible character, including bidi controls used to disguise text', () => {
    expect(runTextTool('whitespace-visualizer', 'a\u00adb\u202ec\u2060\u3000').output).toBe('a[SHY]b[U+202E]c[WJ][IDSP]');
  });
  it('ignores URL fragments when collecting hashtags and folds more Latin letters in slugs', () => {
    expect(runTextTool('extract-hashtags', 'https://a.example/x#part #real').output).toBe('#real');
    expect(runTextTool('slug-generator', 'Œuvre Đà Nẵng Þór', { ascii: true }).output).toBe('oeuvre-da-nang-thor');
  });
  it('distinguishes code points, graphemes and exact UTF-8 bytes', () => {
    const result = runTextTool('unicode-inspector', 'e\u0301😺');
    expect(result.measures?.map(x => x.value)).toEqual(['3', '2', '7']);
    expect(result.output).toBe('1\tU+0065\t"e"\t65\n2\tU+0301\t"́"\tCC 81\n3\tU+1F63A\t"😺"\tF0 9F 98 BA');
    expect(() => runTextTool('unicode-inspector', 'x'.repeat(2001))).toThrow('code points');
  });
  it('enforces the actual UTF-8 byte limit on pasted text', () => {
    expect(() => runTextTool('reverse-lines', '😺'.repeat(MAX_SOURCE / 3))).toThrow('512 KiB');
  });
});
