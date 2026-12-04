import { describe, expect, it } from 'vitest'
import { FORMATTER_MAX_BYTES, formatSource } from './format'

describe('Paperclip syntax-formatters', () => {
  it('formats strict JSON and preserves numeric literals in the source', async () => {
    const result = await formatSource('{"items":[1,2],"id":9007199254740993}', 'json', 2)
    expect(result).toMatch(/"items": \[1, 2\]/)
    expect(result).toContain('9007199254740993')
    expect(JSON.parse(result).items).toEqual([1, 2])
  })
  it('rejects malformed JSON including trailing commas', async () => {
    await expect(formatSource('{"hi":1,}', 'json', 2)).rejects.toThrow()
  })
  it('formats nested HTML without running script text', async () => {
    const result = await formatSource('<main><h1>Hi</h1><script>throw 1</script></main>', 'html', 2)
    expect(result).toContain('\n  <h1>Hi</h1>')
    expect(result).toContain('throw 1')
    await expect(formatSource('<div></span>', 'html', 2)).rejects.toThrow()
  })
  it('formats CSS declarations and reports unclosed blocks', async () => {
    const result = await formatSource('body{color:red;margin:0}', 'css', 4)
    expect(result).toContain('\n    color: red;')
    await expect(formatSource('body{color:red', 'css', 2)).rejects.toThrow()
  })
  it('formats JavaScript as text or returns parser errors', async () => {
    const result = await formatSource('const value={foo(){return 2}}', 'javascript', 2)
    expect(result).toContain('return 2;')
    await expect(formatSource('const broken = {', 'javascript', 2)).rejects.toThrow()
  })
  it('rejects blank and oversized inputs', async () => {
    await expect(formatSource(' ', 'json', 2)).rejects.toThrow(/enter some source/i)
    await expect(formatSource('é'.repeat(FORMATTER_MAX_BYTES), 'json', 2)).rejects.toThrow(/512 KB/)
  })
})
