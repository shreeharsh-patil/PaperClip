import { describe,it,expect } from 'vitest'
import { rasterDimensions,selectedPages,joinText,fileStem } from './core'
describe('PDF reader boundaries and capture',()=>{
 it('bounds raster dimensions before allocating a canvas',()=>{expect(rasterDimensions(612,792,1.5)).toEqual({w:918,h:1188});expect(()=>rasterDimensions(5000,5000,2)).toThrow();expect(()=>rasterDimensions(20,20,Infinity)).toThrow()})
 it('forms a bounded unique list of selected pages',()=>{expect(selectedPages('4,1-2,4',10,4)).toEqual([4,1,2]);expect(selectedPages('',3,4)).toEqual([1,2,3]);expect(()=>selectedPages('1-5',8,3)).toThrow();expect(()=>selectedPages('9',8,3)).toThrow()})
 it('keeps text sequence and newlines without executing content',()=>expect(joinText([{str:'hello',hasEOL:true},{type:'beginMarkedContent'},{str:'<world>'}])).toBe('hello\n<world>'))
 it('does not split words that arrive in pieces',()=>expect(joinText([{str:'red'},{str:'act'},{str:' '},{str:'this'}])).toBe('redact this'))
 it('creates a safe download filename',()=>expect(fileStem('../CV 2026.PDF')).toBe('CV-2026'))
})
