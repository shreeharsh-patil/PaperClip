// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import TextDesignSocialSuiteTool from './TextDesignSocialSuiteTool'

it('shows a line comparison in the Markdown diff tool', () => {
  const page = new DOMParser().parseFromString(renderToStaticMarkup(<TextDesignSocialSuiteTool toolId="markdown-diff" />), 'text/html')
  const output = page.querySelector('textarea[readonly]')
  expect(output?.textContent).toMatch(/^- ### Privacy$/m)
  expect(output?.textContent).toMatch(/^ {2}# Paperclip$/m)
})
