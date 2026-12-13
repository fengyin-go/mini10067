import { MODULE_BY_KEY, moduleMeta as metaOf } from '../data/modules.ts'
import { allRows, commitRows, listRows, resetRows } from '../data/local-store.ts'
import type {
  ActionResult,
  DomainContext,
  DomainCreate,
  DomainOutcome,
  DomainPatch,
  EntryRow,
  ModuleMeta,
  OverviewResult,
  PageResult,
} from '../data/types.ts'
import { domainFor } from '../domain/index.ts'
import { cell, revisionOf } from '../domain/shared.ts'

/** 本地数据服务：列表、筛选、登记、状态流转、跨模块写入与导出。 */

export type Session = { actor: string; now: string }

const session: Session = { actor: '值班巡护员', now: '' }

/** 设置当前操作人与时间；时间为空时取本机时间。 */
export function setSession(next: Partial<Session>): void {
  if (typeof next.actor === 'string') session.actor = next.actor
  if (typeof next.now === 'string') session.now = next.now
}

export function currentSession(): Session {
  return { ...session }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatNow(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function nowText(): string {
  return session.now || formatNow(new Date())
}

export function moduleMeta(key: string): ModuleMeta {
  return metaOf(key)
}

/** 打开一次事务：所有读写都落在工作副本上，全部成功才一次性落盘。 */
type Working = {
  ctx: DomainContext
  rowsOf: (key: string) => EntryRow[]
  touched: () => Record<string, EntryRow[]>
}

function openWorking(): Working {
  const base = allRows()
  const working: Record<string, EntryRow[]> = {}
  const rowsOf = (key: string): EntryRow[] => {
    if (!working[key]) working[key] = (base[key] ?? []).map((row) => ({ ...row }))
    return working[key]
  }
  const ctx: DomainContext = {
    rows: rowsOf,
    get now() {
      return nowText()
    },
    get today() {
      return nowText().slice(0, 10)
    },
    get actor() {
      return session.actor
    },
  }
  return { ctx, rowsOf, touched: () => working }
}

function commit(working: Working): void {
  commitRows({ ...allRows(), ...working.touched() })
}

function nextId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

function normalizeValues(meta: ModuleMeta, values: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {}
  for (const [field, value] of Object.entries(values ?? {})) {
    clean[field] = String(value ?? '').trim()
  }
  for (const field of [...meta.fields, ...meta.inputs.map((item) => item.field)]) {
    if (!(field in clean)) clean[field] = ''
  }
  return clean
}

function buildRow(meta: ModuleMeta, id: number, clean: Record<string, string>, status: string): EntryRow {
  const row: EntryRow = {
    id,
    status,
    pending: !meta.terminal.includes(status),
    abnormal: false,
    修订版本: 1,
    最后写入时间: nowText(),
  }
  for (const [field, value] of Object.entries(clean)) row[field] = value
  return row
}

/** 判定一条改写是否命中。 */
function matches(row: EntryRow, patch: DomainPatch): boolean {
  for (const [field, value] of Object.entries(patch.match)) {
    if (cell(row, field) !== String(value ?? '').trim()) return false
  }
  if (patch.matchIn && !patch.matchIn.values.includes(cell(row, patch.matchIn.field))) return false
  return true
}

function statusIsNegative(meta: ModuleMeta, status: string): boolean {
  return meta.actions.some((action) => meta.negativeActions.includes(action) && meta.actionTargets[action] === status)
}

function applyPatch(working: Working, patch: DomainPatch): number {
  const meta = moduleMeta(patch.module)
  const rows = working.rowsOf(patch.module)
  let hits = 0
  rows.forEach((row, index) => {
    if (!matches(row, patch)) return
    hits += 1
    const nextStatus = patch.changes.status ?? String(row.status)
    rows[index] = {
      ...row,
      ...patch.changes,
      status: nextStatus,
      pending: !meta.terminal.includes(nextStatus),
      abnormal: statusIsNegative(meta, nextStatus),
      修订版本: revisionOf(row) + 1,
      最后写入时间: nowText(),
    }
  })
  return hits
}

function applyCreate(working: Working, create: DomainCreate): { ok: boolean; message: string } {
  const meta = moduleMeta(create.module)
  const domain = domainFor(create.module)
  const rows = working.rowsOf(create.module)
  const clean = normalizeValues(meta, create.values)
  if (create.dedupe.length) {
    const exists = rows.some((row) => create.dedupe.every((field) => cell(row, field) === (clean[field] ?? '')))
    if (exists) return { ok: true, message: `${meta.entity}已有同来源记录，未重复写入` }
  }
  const errors = domain.validate(clean, working.ctx)
  if (errors.length) return { ok: false, message: `${meta.entity}内容不合法：${errors.join('；')}` }
  const row = buildRow(meta, nextId(rows), clean, meta.statuses[0])
  domain.seed(row, working.ctx)
  rows.push(row)
  return { ok: true, message: create.reason }
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => String(value ?? '').trim() !== '')
  if (pairs.length === 0) return rows
  return rows.filter((row) =>
    pairs.every(([field, value]) => {
      const text = field === '状态' ? String(row.status) : cell(row, field)
      return text.includes(String(value).trim())
    }),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const domain = domainFor(key)
  const working = openWorking()
  const clean = normalizeValues(meta, values)
  const errors = domain.validate(clean, working.ctx)
  if (errors.length) return { ok: false, message: errors.join('；') }
  const rows = working.rowsOf(key)
  const row = buildRow(meta, nextId(rows), clean, meta.statuses[0])
  domain.seed(row, working.ctx)
  rows.push(row)
  commit(working)
  return { ok: true, message: `${meta.entity} ${clean[meta.primaryField] || row.id} 已登记` }
}

export function runAction(
  key: string,
  id: number,
  action: string,
  expectedRevision?: number,
): ActionResult {
  const meta = moduleMeta(key)
  const domain = domainFor(key)
  const target = domain.actionTarget(action)
  if (!target) return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  const working = openWorking()
  const rows = working.rowsOf(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  const row = rows[index]
  if (expectedRevision !== undefined && revisionOf(row) !== expectedRevision) {
    return {
      ok: false,
      message: `${meta.entity}已被他人更新（当前修订版本 ${revisionOf(row)}），请重新载入后再操作`,
    }
  }
  const allowed = meta.transitions[String(row.status)] ?? []
  if (!allowed.includes(action)) {
    return { ok: false, message: `当前状态「${row.status}」不能执行「${action}」` }
  }
  const blocked = domain.guard(row, action, working.ctx)
  if (blocked) return { ok: false, message: blocked }
  const outcome: DomainOutcome = domain.effects(row, action, working.ctx)
  rows[index] = {
    ...row,
    ...outcome.self,
    status: target,
    pending: !meta.terminal.includes(target),
    abnormal: meta.negativeActions.includes(action),
    修订版本: revisionOf(row) + 1,
    最后写入时间: nowText(),
  }
  const effects: string[] = [...outcome.notes]
  for (const patch of outcome.patches) {
    const hits = applyPatch(working, patch)
    effects.push(`${patch.reason}（命中 ${hits} 条）`)
  }
  for (const create of outcome.creates) {
    const result = applyCreate(working, create)
    if (!result.ok) return { ok: false, message: result.message }
    effects.push(result.message)
  }
  commit(working)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」`, effects }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

/** 读出单条记录的业务关联说明，供列表与详情直接展示。 */
export function traceEntry(key: string, id: number): string {
  const row = listRows(key).find((item) => Number(item.id) === id)
  if (!row) return ''
  return domainFor(key).trace(row, openWorking().ctx)
}

export function moduleSnapshot(key: string) {
  const working = openWorking()
  return domainFor(key).domainSnapshot(working.rowsOf(key), working.ctx)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const domain = domainFor(key)
  const working = openWorking()
  const header = ['id', ...meta.fields, 'status', '业务关联']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(working.rowsOf(key), filters)) {
    const cells = [
      row.id,
      ...meta.fields.map((field) => row[field] ?? ''),
      row.status,
      domain.trace(row, working.ctx),
    ]
    lines.push(cells.map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
