import type { PdfToolkit } from 'pdfstudio'

export type PdfSecurityMode = 'pdf-protect' | 'pdf-unlock' | 'pdf-change-password' | 'pdf-restrict' | 'pdf-compress'
export type PdfSecurityOptions = {
  mode: PdfSecurityMode
  currentPassword: string
  newPassword: string
  ownerPassword: string
  allowPrinting: boolean
  allowCopying: boolean
  allowChanges: boolean
  /** Compress only: how far photos may be reduced. */
  images?: 'keep' | 'screen' | 'small'
}

/** Runs against a local qpdf instance. The PDF and passwords never leave this process. */
export async function processPdfSecurity(pdf: PdfToolkit, bytes: Uint8Array, options: PdfSecurityOptions): Promise<Uint8Array> {
  const { mode, currentPassword, newPassword, ownerPassword } = options
  if (!bytes.length) throw new Error('Choose a PDF file first.')

  if (mode === 'pdf-compress') {
    const packed = await pdf.compress(bytes, { password: currentPassword || undefined })
    if (!options.images || options.images === 'keep') return packed
    if (await pdf.isEncrypted(packed)) throw new Error('Remove the password with Unlock PDF first, then reduce the pictures.')
    const { canvasEncoder, shrinkPdfImages } = await import('./shrink-images')
    const shrunk = await shrinkPdfImages(packed, options.images === 'small' ? canvasEncoder(1000, .5) : canvasEncoder(1800, .7))
    return shrunk.changed ? pdf.compress(shrunk.bytes) : packed
  }

  const encrypted = await pdf.isEncrypted(bytes)
  if (mode === 'pdf-unlock') {
    if (!encrypted) throw new Error('This PDF is already unlocked.')
    const result = await pdf.unlock(bytes, { password: currentPassword })
    if (await pdf.isEncrypted(result)) throw new Error('The PDF could not be unlocked.')
    return result
  }

  if (mode === 'pdf-change-password') {
    if (!encrypted) throw new Error('This PDF has no password to change. Use Protect PDF to add one.')
    if (!newPassword) throw new Error('Enter a new password.')
    const result = await pdf.changePassword(bytes, { currentPassword, newPassword, keyLength: 256 })
    if (!(await pdf.isEncrypted(result)) || !(await pdf.requiresPassword(result))) throw new Error('The PDF password could not be changed.')
    return result
  }

  if (mode === 'pdf-protect' && !newPassword) throw new Error('Enter a password to protect the PDF.')
  if (mode === 'pdf-restrict') {
    if (!ownerPassword) throw new Error('Enter an owner password to protect the permissions.')
    if (ownerPassword === newPassword) throw new Error('The owner password must be different from the open password.')
  }

  // qpdf requires the current password to decrypt an already-protected source.
  const source = encrypted ? await pdf.unlock(bytes, { password: currentPassword }) : bytes
  const result = await pdf.lock(source, {
    userPassword: newPassword,
    ownerPassword: mode === 'pdf-restrict' ? ownerPassword : newPassword,
    keyLength: 256,
    permissions: mode === 'pdf-restrict' ? {
      print: options.allowPrinting ? 'full' : 'none',
      extract: options.allowCopying,
      modify: options.allowChanges ? 'all' : 'none',
    } : undefined,
  })
  if (!(await pdf.isEncrypted(result)) || (newPassword && !(await pdf.requiresPassword(result)))) {
    throw new Error('The PDF could not be protected.')
  }
  return result
}
