import { expect, test } from '@playwright/test'

for (const { route, title, group, field, values, answer } of [
  { route: 'gpa-calculator', title: 'GPA', group: 'Course', field: 'Grade points', values: ['8', '10'], answer: '9.20 / 10' },
  { route: 'cgpa-calculator', title: 'CGPA', group: 'Semester', field: 'Semester GPA', values: ['7', '9'], answer: '8.20 / 10' },
]) {
  test(`${title} weights grades by credit without uploading a form`, async ({ page }) => {
    const writes: string[] = []
    page.on('request', (request) => { if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url()) })
    await page.goto('/tools/' + route)
    for (const [index, credit] of ['2', '3'].entries()) {
      const row = page.getByRole('group', { name: group + ' ' + (index + 1), exact: true })
      await row.getByLabel(field).fill(values[index])
      await row.getByLabel('Credits').fill(credit)
    }
    await page.getByRole('button', { name: 'Calculate ' + title, exact: true }).click()
    await expect(page.getByRole('region', { name: 'Calculation result' })).toContainText(answer)
    expect(writes).toEqual([])
  })
}
