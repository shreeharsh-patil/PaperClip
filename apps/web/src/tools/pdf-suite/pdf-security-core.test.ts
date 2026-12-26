import { beforeAll, describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { createPdfToolkit, type PdfToolkit } from 'pdfstudio'
import { processPdfSecurity, type PdfSecurityOptions } from './pdf-security-core'

let toolkit: PdfToolkit
let documentBytes: Uint8Array

beforeAll(async () => {
  toolkit = await createPdfToolkit()
  const doc = await PDFDocument.create()
  doc.addPage([200, 300])
  documentBytes = await doc.save()
})

const options = (overrides: Partial<PdfSecurityOptions>): PdfSecurityOptions => ({
  mode: 'pdf-protect', currentPassword: '', newPassword: '', ownerPassword: '',
  allowPrinting: false, allowCopying: false, allowChanges: false, ...overrides,
})

describe('PDF protection operations', () => {
  it('encrypts, rejects the wrong password, and unlocks into a readable PDF', async () => {
    const protectedPdf = await processPdfSecurity(toolkit, documentBytes, options({ mode: 'pdf-protect', newPassword: 'viewer' }))
    expect(await toolkit.isEncrypted(protectedPdf)).toBe(true)
    expect(await toolkit.requiresPassword(protectedPdf)).toBe(true)
    await expect(processPdfSecurity(toolkit, protectedPdf, options({ mode: 'pdf-unlock', currentPassword: 'wrong' }))).rejects.toThrow()
    const unlocked = await processPdfSecurity(toolkit, protectedPdf, options({ mode: 'pdf-unlock', currentPassword: 'viewer' }))
    expect(await toolkit.isEncrypted(unlocked)).toBe(false)
    expect((await PDFDocument.load(unlocked)).getPageCount()).toBe(1)
  })

  it('sets and validates restrictions with a separate owner password', async () => {
    await expect(processPdfSecurity(toolkit, documentBytes, options({ mode: 'pdf-restrict', newPassword: 'same', ownerPassword: 'same' }))).rejects.toThrow('different')
    const restricted = await processPdfSecurity(toolkit, documentBytes, options({ mode: 'pdf-restrict', newPassword: 'viewer', ownerPassword: 'owner' }))
    const info = await toolkit.getInfo(restricted, { password: 'viewer' })
    expect(info.encryption?.bits).toBe(256)
    expect(info.encryption?.permissions.print).toBe(false)
    expect(info.encryption?.permissions.extract).toBe(false)
    expect(info.encryption?.permissions.modify).toBe(false)
  })

  it('changes the password and rejects the old one', async () => {
    const oldPdf = await processPdfSecurity(toolkit, documentBytes, options({ mode: 'pdf-protect', newPassword: 'old' }))
    const rekeyed = await processPdfSecurity(toolkit, oldPdf, options({ mode: 'pdf-change-password', currentPassword: 'old', newPassword: 'new' }))
    await expect(toolkit.unlock(rekeyed, { password: 'old' })).rejects.toThrow()
    const unlocked = await toolkit.unlock(rekeyed, { password: 'new' })
    expect((await PDFDocument.load(unlocked)).getPageCount()).toBe(1)
  })

  it('reports invalid operations and produces a readable compressed PDF', async () => {
    await expect(processPdfSecurity(toolkit, documentBytes, options({ mode: 'pdf-protect' }))).rejects.toThrow('Enter a password')
    await expect(processPdfSecurity(toolkit, documentBytes, options({ mode: 'pdf-unlock' }))).rejects.toThrow('already unlocked')
    const compressed = await processPdfSecurity(toolkit, documentBytes, options({ mode: 'pdf-compress' }))
    expect((await PDFDocument.load(compressed)).getPageCount()).toBe(1)
  })
})
