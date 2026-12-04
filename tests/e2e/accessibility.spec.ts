import { test,expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
const rules=['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']
const routes=['/','/directory','/tools/merge-pdf','/tools/markdown-editor','/tools/csv-studio','/tools/discount-calculator','/tools/image-rotate','/tools/remove-background']
for(const route of routes){
  test(`representative accessibility rules: ${route}`,async({page,isMobile})=>{
    if(isMobile)await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
    await page.goto(route)
    await expect(page.getByRole('heading',{level:1})).toBeVisible()
    if(route.startsWith('/tools/'))await expect(page.locator('.tool-panel').locator('input,button,textarea,select').first()).toBeAttached()
    await page.evaluate(()=>document.fonts.ready)
    const results=await new AxeBuilder({page}).withTags(rules).analyze()
    expect(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([])
  })
}
test('command palette exposes a keyboard-selectable list to assistive tech',async({page})=>{
  await page.goto('/')
  await page.getByRole('button',{name:/Search tools/}).click()
  const search=page.getByRole('combobox',{name:'Search tools'})
  await expect(search).toBeFocused()
  await search.fill('pdf')
  await search.press('ArrowDown')
  const selected=await search.getAttribute('aria-activedescendant')
  expect(selected).toMatch(/^search-option-/)
  await expect(page.getByRole('option',{selected:true})).toHaveAttribute('id',selected!)
  const result=await new AxeBuilder({page}).withTags(rules).analyze()
  expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([])
  await search.press('Escape')
  await expect(page.getByRole('button',{name:/Search tools/})).toBeFocused()
})
