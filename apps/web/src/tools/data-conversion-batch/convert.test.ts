import {expect,it} from 'vitest'
import {convert,MAX_CONVERSION_BYTES} from './convert'

it('round-trips YAML and JSON core scalars without inventing dates, directives or precision',()=>{
 const yaml='project: Paperclip\nvalues: [1, true, null, 0.125, 1.2e-2]\ndate: 2026-01-02\n'
 const json=convert('yaml-json',yaml).output
 expect(JSON.parse(json)).toEqual({project:'Paperclip',values:[1,true,null,.125,.012],date:'2026-01-02'})
 expect(convert('yaml-json',convert('yaml-json',json,{reverse:true}).output).output).toBe(json)
 expect(convert('yaml-json','hex: 0x10').output).toContain('16')
})
it('keeps key order for integer-like keys and quotes ambiguous strings',()=>{
 const json='{\n  "b": "yes",\n  "10": "0x1F",\n  "2": "null",\n  "a": "- x: #y"\n}\n'
 const yaml=convert('yaml-json',json,{reverse:true}).output
 expect(yaml.split('\n').map(line=>line.split(':')[0].replaceAll('"',''))).toEqual(['b','10','2','a',''])
 expect(convert('yaml-json',yaml).output).toBe(json)
})
it('rejects aliases, tags, multiple YAML docs, duplicates, non-string keys, and unsafe values',()=>{
 for(const bad of ['a: &b [1]\nc: *b','a: !!str 1','---\na: 1\n---\nb: 2','x: 1\nx: 2','1: value','x: .inf','x: 9007199254740993','x: 0.1234567890123456789'])expect(()=>convert('yaml-json',bad),bad).toThrow()
 expect(()=>convert('yaml-json','{"id":9007199254740993}',{reverse:true})).toThrow(/precision/)
 expect(()=>convert('yaml-json','{"tiny":1e-400}',{reverse:true})).toThrow(/precision/)
})
it('converts CSV to TSV and preserves quotes, embedded newlines and empty values',()=>{
 const input='name,notes\r\n"Mina, A","line 1\nline 2"\r\nA,""'
 expect(convert('csv-to-tsv',input).output).toBe('name\tnotes\r\nMina, A\t"line 1\nline 2"\r\nA\t""')
 expect(()=>convert('csv-to-tsv','a,"never closed')).toThrow(/unclosed/i)
})
it('converts TSV to CSV with optional spreadsheet protection',()=>{
 const input='name\tnotes\nMina\t"one,two"\nCalc\t=2+2'
 expect(convert('tsv-to-csv',input,{protect:true}).output).toBe("name,notes\r\nMina,\"one,two\"\r\nCalc,'=2+2")
 expect(convert('tsv-to-csv',input).output).toContain('Calc,=2+2')
})
it('infers TypeScript field and union types while rejecting declaration injection',()=>{
 expect(convert('json-to-typescript','{"bad key":[1,false,null]}',{name:'Sample'}).output).toBe('export type Sample = {\n  "bad key": Array<boolean | null | number>;\n};\n')
 expect(()=>convert('json-to-typescript','42',{name:'X = void;'})).toThrow()
})
it('converts JSON Lines both ways, preserving large numeric lexemes and reporting line errors',()=>{
 const lines='{"id":9007199254740993}\nfalse\n'
 const json=convert('json-lines-converter',lines).output
 expect(json).toContain('9007199254740993')
 expect(convert('json-lines-converter',json,{reverse:true}).output).toBe(lines)
 expect(()=>convert('json-lines-converter','true\n\nfalse')).toThrow(/line 2/i)
 expect(()=>convert('json-lines-converter','true\n{')).toThrow(/line 2/i)
})
it('caps input bytes independently of UTF-16 units',()=>{
 expect(()=>convert('csv-to-tsv','é'.repeat(MAX_CONVERSION_BYTES))).toThrow(/256 KB/)
})
