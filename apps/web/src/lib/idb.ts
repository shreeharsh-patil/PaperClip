/**
 * Typed IndexedDB persistence for local drafts, processing presets, and opt-in
 * recent file metadata. All data stays strictly in the user's browser.
 */

const DB_NAME = 'paperclip-local-v1'
const DB_VERSION = 1

export type LocalDraft = {
  id: string
  toolId: string
  title: string
  content: string
  updatedAt: number
}

export type LocalPreset = {
  id: string
  toolId: string
  name: string
  settings: Record<string, unknown>
  updatedAt: number
}

const memoryFallback = {
  drafts: new Map<string, LocalDraft>(),
  presets: new Map<string, LocalPreset>(),
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (!dbPromise) {
    dbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains('drafts')) {
            db.createObjectStore('drafts', { keyPath: 'id' })
          }
          if (!db.objectStoreNames.contains('presets')) {
            const store = db.createObjectStore('presets', { keyPath: 'id' })
            store.createIndex('byTool', 'toolId', { unique: false })
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
        req.onblocked = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }
  return dbPromise
}

async function runTx<T>(
  storeName: 'drafts' | 'presets',
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  const db = await openDb()
  if (!db) return null
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, mode)
      const req = fn(tx.objectStore(storeName))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function saveLocalDraft(draft: Omit<LocalDraft, 'updatedAt'>): Promise<void> {
  const record: LocalDraft = { ...draft, updatedAt: Date.now() }
  memoryFallback.drafts.set(record.id, record)
  await runTx('drafts', 'readwrite', store => store.put(record))
}

export async function loadLocalDraft(id: string): Promise<LocalDraft | null> {
  const res = await runTx('drafts', 'readonly', store => store.get(id))
  return (res as LocalDraft | undefined) ?? memoryFallback.drafts.get(id) ?? null
}

export async function listLocalDrafts(): Promise<LocalDraft[]> {
  const res = await runTx('drafts', 'readonly', store => store.getAll())
  if (Array.isArray(res)) return (res as LocalDraft[]).sort((a, b) => b.updatedAt - a.updatedAt)
  return [...memoryFallback.drafts.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveLocalPreset(preset: Omit<LocalPreset, 'updatedAt'>): Promise<void> {
  const record: LocalPreset = { ...preset, updatedAt: Date.now() }
  memoryFallback.presets.set(record.id, record)
  await runTx('presets', 'readwrite', store => store.put(record))
}

export async function listLocalPresets(toolId?: string): Promise<LocalPreset[]> {
  const res = await runTx('presets', 'readonly', store => store.getAll())
  const list = Array.isArray(res) ? (res as LocalPreset[]) : [...memoryFallback.presets.values()]
  return (toolId ? list.filter(p => p.toolId === toolId) : list).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function deleteLocalPreset(id: string): Promise<void> {
  memoryFallback.presets.delete(id)
  await runTx('presets', 'readwrite', store => store.delete(id))
}

export async function clearAllLocalDb(): Promise<void> {
  memoryFallback.drafts.clear()
  memoryFallback.presets.clear()
  const db = await openDb()
  if (!db) return
  await Promise.all([
    runTx('drafts', 'readwrite', store => store.clear()),
    runTx('presets', 'readwrite', store => store.clear()),
  ])
}
