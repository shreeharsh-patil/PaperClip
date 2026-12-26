import {readFile,writeFile} from 'node:fs/promises'
import {createToolRoutes} from '../apps/web/src/tool-routes.ts'
const reference=JSON.parse(await readFile('docs/jellykit-inventory.json','utf8'))
const product=JSON.parse(await readFile('apps/web/src/tools.json','utf8'))
const fixtureVerified=new Set(['csv-analyzer','csv-missing','csv-duplicates'])
const routes=createToolRoutes(product)
const mapping=new Map(reference.tools.flatMap(t=>{
 const tool=routes.find(t.slug)
 return tool?[[t.slug,tool]]:[]
}))
const linkedIds=new Set([...mapping.values()].map(t=>t.id))
const separate=product.filter(t=>!linkedIds.has(t.id)).map(t=>({
 route:'/tools/'+t.id,name:t.name,reason:'No recorded reference route currently resolves to this tool.'
}))
const site=reference.reference||'https://jellykit.site'
const tools=reference.tools.map(r=>{
 const p=mapping.get(r.slug)
 return {
  reference_url:new URL(r.route,typeof site==='string'?site:'https://jellykit.site').href,
  name:r.name,categories:r.categories,
  requirements:r.direct_page_inspection?.observed??(r.advertised_formats.length?'Advertised formats recorded; complete workflows, options and failure states require individual verification.':'Complete formats, options and failure states require individual verification.'),
  supported_formats:{reference_advertised:r.advertised_formats,paperclip:p?.formats??[]},
  reference_test_status:r.direct_page_inspection?'page_opened_not_functionally_verified':'discovered',
  implementation_status:p?'working_analog_not_full_parity':'not_implemented',
  test_status:p?(fixtureVerified.has(p.id)?'product_unit_and_desktop_mobile_fixture_verified':'product_checkpoint_suite_only'):'not_tested',
  ...(p?{paperclip_route:'/tools/'+p.id}:{})
 }
})
const summary={target_distinct_tools:600,remaining_to_target:Math.max(0,600-product.length),reference_tools:tools.length,available_paperclip_routes:product.length,linked_reference_routes:mapping.size,full_equivalence_verified:0}
await writeFile('docs/parity-status.json',JSON.stringify({summary,paperclip_routes_without_exact_match:separate,tools},null,2)+'\n')
console.log(summary)
