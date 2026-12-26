import type { StateStorage } from 'zustand/middleware'

/** Every localStorage key Paperclip writes starts with one of these. Other sites on the same address keep theirs. */
export const isPaperclipKey = (key: string) => key.startsWith('paperclip-') || key.startsWith('paperclip:')

let failed = false
/** True when the browser refused the last save, because storage is full or switched off. */
export const lastSaveFailed = () => failed

/** localStorage that never throws: with full or blocked storage the site keeps working and just can't remember. */
export const safeStorage: StateStorage = {
  getItem: key => { try { return localStorage.getItem(key) } catch { return null } },
  setItem: (key, value) => { try { localStorage.setItem(key, value); failed = false } catch { failed = true } },
  removeItem: key => { try { localStorage.removeItem(key) } catch { /* nothing was saved */ } },
}
