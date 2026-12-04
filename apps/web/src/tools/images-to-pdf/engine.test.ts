import { describe, expect, it } from 'vitest'
import { defaultImagePdf, imagePage, makeImagePdf } from './engine'

describe('images-to-PDF page layout',()=>{
  it('auto-rotates each page without stretching or cropping and honors margins',()=>{
    const wide=imagePage(800,400,defaultImagePdf)
    expect([wide.pageW,wide.pageH]).toEqual([841.89,595.28])
    expect(wide.width/wide.height).toBe(2)
    expect(wide.x).toBeCloseTo(18)
    expect(wide.y).toBeGreaterThan(18)
    const tall=imagePage(200,400,{size:'Letter',orientation:'auto',margin:36})
    expect([tall.pageW,tall.pageH,tall.y]).toEqual([612,792,36])
    expect(tall.height/tall.width).toBe(2)
  })
  it('supports forced orientation and rejects invalid geometry',()=>{
    const page=imagePage(800,400,{size:'Letter',orientation:'portrait',margin:0})
    expect([page.pageW,page.pageH,page.width,page.height]).toEqual([612,792,612,306])
    expect(()=>imagePage(0,1,defaultImagePdf)).toThrow(/invalid dimensions/)
  })
  it('rejects empty input before decoding or loading the PDF engine',async()=>{
    await expect(makeImagePdf([],defaultImagePdf,new AbortController().signal,()=>{})).rejects.toThrow(/between 1 and 12/)
  })
})
