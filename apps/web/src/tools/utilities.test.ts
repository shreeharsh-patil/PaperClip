import { describe,it,expect } from 'vitest'
import { encodeBase64,decodeBase64,textStats,digest,password,convertUnit,contrast,titleCase,isoToMilliseconds } from './utilities'
describe('local utilities',()=>{
 it('roundtrips Unicode and rejects malformed Base64',()=>{const s='Paperclip 📎 गोवा';expect(decodeBase64(encodeBase64(s))).toBe(s);expect(()=>decodeBase64('bad!')).toThrow()})
 it('counts Unicode code points and mixed line endings',()=>expect(textStats('hello 📎\r\nworld')).toEqual({words:2,characters:14,lines:2,reading:1}))
 it('matches the SHA-256 abc vector',async()=>expect(await digest(new TextEncoder().encode('abc'),'SHA-256')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'))
 it('generates requested password sets',()=>{const p=password(32,[true,true,true,false]);expect(p).toMatch(/^[a-zA-Z0-9]{32}$/);expect(p).toMatch(/[a-z]/);expect(p).toMatch(/[A-Z]/);expect(p).toMatch(/[0-9]/)})
 it('converts physical units and enforces absolute zero',()=>{expect(convertUnit('Temperature',32,'°F','°C')).toBe(0);expect(convertUnit('Length',1,'mi','m')).toBe(1609.344);expect(()=>convertUnit('Temperature',-1,'K','°C')).toThrow()})
 it('matches WCAG contrast edge cases',()=>{expect(contrast('#000000','#ffffff')).toBe(21);expect(contrast('#101010','#101010')).toBe(1)})
 it('title-cases words with apostrophes and ordinals',()=>expect(titleCase("DON'T miss the 3RD élan")).toBe("Don't Miss The 3rd Élan"))
 it('rejects dates a browser would roll into the next month',()=>{expect(isoToMilliseconds('2024-02-29T00:00:00Z')).toBe(1709164800000);expect(()=>isoToMilliseconds('2026-02-30T00:00:00Z')).toThrow();expect(()=>isoToMilliseconds('2026-02-03T00:00:00')).toThrow(/timezone/)})
})
