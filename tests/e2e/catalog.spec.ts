import { test, expect } from '@playwright/test'
import tools from '../../apps/web/src/tools.json'
const byEngine=Map.groupBy(tools,t=>t.engine)
for(const [engine,entries] of byEngine){
  test(`${engine}: all ${entries.length} registered workspaces mount controls`, async ({page})=>{
    test.setTimeout(50_000)
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    for(const t of entries){
      const result=await page.goto(`/tools/${t.id}`)
      expect(result?.ok(),t.id).toBeTruthy()
      await expect(page.getByRole('heading',{level:1,name:t.name,exact:true})).toBeVisible()
      await expect(page.locator('.tool-panel').locator('input,textarea,button,select,canvas').first()).toBeAttached()
      await expect(page.getByText(/this (formatter|tool|workspace) is unavailable/i)).toHaveCount(0)
    }
    expect(errors).toEqual([])
  })
}
