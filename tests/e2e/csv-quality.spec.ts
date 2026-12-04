import { test, expect, type Download } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseCsv } from '../../apps/web/src/tools/data/data-core'

const uploaded={name:'sales.tsv',mimeType:'text/tab-separated-values',buffer:Buffer.from('Dept\tRevenue\nEast\t10\nEast\t20\nWest\t30\nWest\t40\nWest\t200')}
const rows=async(download:Download)=>parseCsv(await readFile((await download.path())!,'utf8'))

test('profiles a staged TSV and exports verified statistics',async({page})=>{
  await page.goto('/tools/csv-analyzer')
  const skip = page.getByRole('link',{name:'Skip to content'})
  await expect(skip).toHaveCSS('opacity','0')
  await page.keyboard.press('Tab')
  await expect(skip).toBeFocused()
  await expect(skip).toHaveCSS('opacity','1')
  await page.getByRole('region',{name:'CSV input'}).locator('input[type=file]').setInputFiles(uploaded)
  await page.getByRole('button',{name:'Analyze columns'}).click()
  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByRole('cell',{name:'Number',exact:true})).toBeVisible()
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download CSV report'}).click()])
  const result=await rows(download)
  expect(result[2].slice(1,9)).toEqual(['Revenue','Number','0','5','10','200','60','30'])
  expect(result[2][10]).toBe('1')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth))
  await page.getByRole('checkbox',{name:'First row contains headings'}).uncheck()
  await expect(page.getByRole('button',{name:'Download CSV report'})).toHaveCount(0)
})

test('reports missing markers and absent fields independently',async({page})=>{
  await page.goto('/tools/csv-missing')
  await page.getByLabel('CSV source').fill('Name,Date,Units\nA,N/A,4\nB,,\nC')
  await page.getByLabel('Count as missing').selectOption('markers')
  await page.getByRole('button',{name:'Find missing values'}).click()
  await expect(page.getByText('Missing cells',{exact:true})).toBeVisible()
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download CSV report'}).click()])
  expect((await rows(download)).slice(2)).toEqual([
    ['2','Date','3','100','0','1','1','1'],
    ['3','Units','2','66.666666666667','1','1','1','0'],
  ])
})

test('rejects malformed CSV, then exports exact deduplicated rows and stages the result',async({page})=>{
  await page.goto('/tools/csv-duplicates')
  const input=page.getByLabel('CSV source')
  await input.fill('Name,Units\n"no closing quote')
  await page.getByRole('button',{name:'Find duplicates'}).click()
  await expect(page.getByRole('alert')).toContainText('Unclosed quoted field')
  await input.fill('Name,Units\nA,4\nB,7\nA,4\n"a, z",8')
  await page.getByRole('combobox',{name:'Keep',exact:true}).selectOption('last')
  await page.getByRole('button',{name:'Find duplicates'}).click()
  await expect(page.getByRole('cell',{name:'a, z',exact:true})).toBeVisible()
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download cleaned CSV'}).click()])
  expect(await rows(download)).toEqual([['Name','Units'],['B','7'],['A','4'],['a, z','8']])
  await page.getByRole('button',{name:'Open result in another tool'}).click()
  const staged = page.locator('.staging-panel')
  await expect(staged).toContainText('paperclip-unique-rows.csv')
  await expect(page.getByRole('button',{name:'Download cleaned CSV'})).toBeVisible()
  await staged.getByRole('link',{name:'CSV Studio',exact:true}).click()
  await expect(page.getByRole('cell',{name:'a, z',exact:true})).toBeVisible()
})
