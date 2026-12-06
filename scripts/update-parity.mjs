import {readFile,writeFile} from 'node:fs/promises'
const reference=JSON.parse(await readFile('docs/jellykit-inventory.json','utf8'))
const product=JSON.parse(await readFile('apps/web/src/tools.json','utf8'))
const aliases={
 'merge-pdf':['pdf-merge'],'split-pdf':['pdf-split'],'rotate-pdf':['pdf-rotate'],'extract-pdf-pages':['pdf-extract'],'reorder-pdf':['pdf-reorder'],'crop-pdf':['pdf-crop'],
 'resize-image':['image-resize'],'compress-image':['image-compress'],'convert-image':['image-convert'],'crop-image':['image-crop'],
 'base64':['base64','base64-decode'],'url-encoder':['url-encoder','url-decoder'],
 'pdf-to-images':['pdf-to-images','pdf-to-png','pdf-to-jpg'],'zip-create':['zip-create'],'zip-inspect':['zip-browser'],'zip-extract':['zip-tool'],
}
const fixtureVerified=new Set(['csv-analyzer','csv-missing','csv-duplicates','csv-cleaner','csv-chart','screenshot-studio','image-rotate','remove-background'])
const references=new Set(reference.tools.map(x=>x.slug))
const mapping=new Map()
const separate=[]
for(const t of product){
 const slugs=(aliases[t.id]??[t.id]).filter(slug=>references.has(slug))
 if(!slugs.length)separate.push({route:'/tools/'+t.id,name:t.name,reason:'No exact matching reference slug was established.'})
 for(const slug of slugs){
  if(mapping.has(slug))throw new Error('Ambiguous match for '+slug)
  mapping.set(slug,t)
 }
}
const site=reference.reference||'https://jellykit.site'
const tools=reference.tools.map(r=>{
 const p=mapping.get(r.slug)
 return {
  reference_url:new URL(r.route,typeof site==='string'?site:'https://jellykit.site').href,
  name:r.name,categories:r.categories,
  requirements:r.direct_page_inspection?.observed??(r.advertised_formats.length?'Advertised formats recorded; complete workflows, options and failure states require individual verification.':'Complete formats, options and failure states require individual verification.'),
  supported_formats:{reference_advertised:r.advertised_formats,paperclip:p?.formats??[]},
  reference_test_status:r.direct_page_inspection?.runtime_tested?'reference_preview_verified_not_export':r.direct_page_inspection?'page_opened_not_functionally_verified':'discovered',
  implementation_status:p?'working_analog_not_full_parity':'not_implemented',
  test_status:p?(fixtureVerified.has(p.id)?'product_unit_and_desktop_mobile_fixture_verified':'product_checkpoint_suite_only'):'not_tested',
  ...(p?{paperclip_route:'/tools/'+p.id}:{})
 }
})
const summary={target_distinct_tools:600,remaining_to_target:Math.max(0,600-product.length),reference_tools:tools.length,available_paperclip_routes:product.length,linked_reference_routes:mapping.size,full_equivalence_verified:0}
await writeFile('docs/parity-status.json',JSON.stringify({summary,paperclip_routes_without_exact_match:separate,tools},null,2)+'\n')
console.log(summary)
