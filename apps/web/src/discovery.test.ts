import {expect,it} from 'vitest'
import registry from './tools.json'
import {makeIndex,rank,recommend} from './discovery'
const index=makeIndex(registry)
it('ranks exact names, synonyms and common typos',()=>{
 expect(rank(index,'pdf viewer')[0]?.id).toBe('pdf-viewer')
 expect(rank(index,'merge pfd')[0]?.id).toBe('merge-pdf')
 expect(rank(index,'word coutner')[0]?.id).toBe('word-counter')
 expect(rank(index,'unzip')[0]?.id).toBe('zip-extract')
 expect(rank(index,'zzzzzzzzzzz')).toEqual([])
})
it('scopes tools to the selected category',()=>{
 expect(rank(index,'', 'PDF').length).toBeGreaterThan(3)
 expect(rank(index,'','PDF').every(x=>x.category==='PDF'||('categories' in x&&Array.isArray(x.categories)&&x.categories.includes('PDF')))).toBe(true)
})
it('prioritizes real compatible operations and the detected signature',()=>{
 const pdf={signature:'pdf',extension:'png'}
 expect(recommend(registry,[pdf])[0]?.id).toBe('pdf-viewer')
 expect(recommend(registry,[pdf,pdf])[0]?.id).toBe('merge-pdf')
 expect(recommend(registry,[{signature:null,extension:'csv'}])[0]?.id).toBe('csv-studio')
 expect(recommend(registry,[pdf,{signature:'png',extension:'png'}])).toEqual([])
})
