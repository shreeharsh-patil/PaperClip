import { expect,it } from 'vitest'
import { codeLines,contactLayout,fit,focalSquare,normalizeMemeText,tokenize,wrap } from './engine'
it('moves the avatar crop to the requested edge but never beyond',()=>{
  expect(focalSquare(80,40,100,0)).toEqual([40,0,40,40])
  expect(focalSquare(40,80,5,75)).toEqual([0,30,40,40])
  expect(()=>focalSquare(80,40,-1,50)).toThrow()
})
it('keeps image proportions when fitting a cell',()=>{
  expect(fit(500,1000,200,150)).toEqual([75,150])
  expect(fit(500,100,200,150)).toEqual([200,40])
})
it('wraps captions on break boundaries and splits oversized words',()=>{
  expect(wrap('red green blue\nlonger',5,s=>s.length,5)).toEqual(['red','green','blue','longe','r'])
  expect(()=>wrap('red green blue',5,s=>s.length,2)).toThrow()
})
it('normalizes meme text without removing explicit line breaks',()=>{
  expect(normalizeMemeText('  too loud\n to fail  ')).toBe('TOO LOUD\n TO FAIL')
})
it('allocates spaced rows and optional labels for every photo',()=>{
  expect(contactLayout(5,3,true)).toMatchObject({cols:3,rows:2,width:904,height:508})
  expect(contactLayout(2,4,false)).toMatchObject({cols:2,rows:1,height:232})
  expect(()=>contactLayout(1,3,true)).toThrow()
})
it('classifies code text without losing characters or mistaking strings for comments',()=>{
  const line='const x = "// data" + 12.5; // comment'
  const tokens=tokenize(line)
  expect(tokens.map(x=>x.text).join('')).toBe(line)
  expect(tokens.filter(x=>x.kind!=='plain').map(x=>x.kind)).toEqual(['keyword','string','number','comment'])
})
it('normalizes tabs and CRLF, and bounds code layouts',()=>{
  expect(codeLines('a\r\n\tb')).toEqual(['a','  b'])
  expect(()=>codeLines('x'.repeat(101))).toThrow()
})
