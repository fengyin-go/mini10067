import { SEED_ROWS } from './seed.ts'
import type { EntryRow } from './types.ts'

// 本地持久化：数据放在浏览器 localStorage 里，刷新、关掉再打开都还在。
// 无浏览器环境（单测、离线脚本）退回内存存储，接口保持一致。
const STORAGE_KEY = 'wild-patrol:entries'

export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>()
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
}

function detectStore(): KeyValueStore {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return memoryStore()
}

let store: KeyValueStore = detectStore()
let cache: Record<string, EntryRow[]> | null = null

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  const raw = store.getItem(STORAGE_KEY)
  if (!raw) {
    store.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('存储内容不是对象')
    return { ...fallback, ...parsed }
  } catch {
    store.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  commitRows({ ...allRows(), [key]: rows })
}

/** 一次性落盘多个模块的改动，避免一次业务动作只写进去一半。 */
export function commitRows(next: Record<string, EntryRow[]>): void {
  cache = next
  store.setItem(STORAGE_KEY, JSON.stringify(next))
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function resetAllRows(): Record<string, EntryRow[]> {
  const fresh = clone(SEED_ROWS)
  commitRows(fresh)
  return fresh
}

/** 换成本机内存存储，并丢弃已缓存的数据；单测用它隔离每个用例。 */
export function useMemoryStore(): void {
  store = memoryStore()
  cache = null
}

/** 换回浏览器 localStorage。 */
export function useBrowserStore(): void {
  store = detectStore()
  cache = null
}

export function storageKey(): string {
  return STORAGE_KEY
}
