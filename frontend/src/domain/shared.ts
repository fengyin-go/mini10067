import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'

/** 领域模块共用的取值、解析与统计工具；具体业务规则留在各模块文件里。 */

export const CODE_RE = /^[A-Z]{4}-\d{4}$/
const DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const SPAN_RE = /^(\d{4}-\d{2}-\d{2}) 至 (\d{4}-\d{2}-\d{2})$/

/** 读出单元格文本；数字、布尔都会转成可比较的字符串。 */
export function cell(row: EntryRow, field: string): string {
  const value = row[field]
  if (value === undefined || value === null) return ''
  return String(value).trim()
}

/** 读出数值；不是数字时返回 NaN，交给调用方判断。 */
export function numberOf(row: EntryRow, field: string): number {
  const text = cell(row, field)
  if (!/^-?\d+(\.\d+)?$/.test(text)) return Number.NaN
  return Number(text)
}

export function findBy(rows: EntryRow[], field: string, value: string): EntryRow | undefined {
  const target = String(value ?? '').trim()
  return rows.find((row) => cell(row, field) === target)
}

export function findAll(rows: EntryRow[], field: string, value: string): EntryRow[] {
  const target = String(value ?? '').trim()
  return rows.filter((row) => cell(row, field) === target)
}

export function countWhere(rows: EntryRow[], predicate: (row: EntryRow) => boolean): number {
  return rows.reduce((sum, row) => sum + (predicate(row) ? 1 : 0), 0)
}

export function isNumberText(value: string): boolean {
  return /^-?\d+(\.\d+)?$/.test(String(value ?? '').trim())
}

export function isIntegerText(value: string): boolean {
  return /^\d+$/.test(String(value ?? '').trim())
}

/** 解析 2026-12-13 09:30；非法日期（13 月、32 日）返回 null。 */
export function parseDateTime(value: string): number | null {
  const match = DATE_TIME_RE.exec(String(value ?? '').trim())
  if (!match) return null
  const [, year, month, day, hour, minute] = match.map(Number)
  const stamp = Date.UTC(year, month - 1, day, hour, minute)
  const back = new Date(stamp)
  if (
    back.getUTCFullYear() !== year ||
    back.getUTCMonth() !== month - 1 ||
    back.getUTCDate() !== day ||
    back.getUTCHours() !== hour ||
    back.getUTCMinutes() !== minute
  ) {
    return null
  }
  return stamp
}

/** 解析 2026-12-13。 */
export function parseDate(value: string): number | null {
  const match = DATE_RE.exec(String(value ?? '').trim())
  if (!match) return null
  const [, year, month, day] = match.map(Number)
  const stamp = Date.UTC(year, month - 1, day)
  const back = new Date(stamp)
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) {
    return null
  }
  return stamp
}

/** 解析「2026-12-01 至 2026-12-31」形式的有效期限。 */
export function parseSpan(value: string): [number, number] | null {
  const match = SPAN_RE.exec(String(value ?? '').trim())
  if (!match) return null
  const start = parseDate(match[1])
  const end = parseDate(match[2])
  if (start === null || end === null || end < start) return null
  return [start, end]
}

export function hoursBetween(start: string, end: string): number | null {
  const from = parseDateTime(start)
  const to = parseDateTime(end)
  if (from === null || to === null || to <= from) return null
  return (to - from) / 3600000
}

/** 同一日期内的钟点差（小时），用于判断是否跨零点。 */
export function clockHours(start: string, end: string): number | null {
  const from = parseDateTime(start)
  const to = parseDateTime(end)
  if (from === null || to === null) return null
  const fromClock = (from / 60000) % 1440
  const toClock = (to / 60000) % 1440
  return (toClock - fromClock) / 60
}

export function nextCode(rows: EntryRow[], field: string, prefix: string): string {
  const pattern = new RegExp(`^${prefix}-(\\d{4})$`)
  let highest = 0
  for (const row of rows) {
    const match = pattern.exec(cell(row, field))
    if (match) highest = Math.max(highest, Number(match[1]))
  }
  return `${prefix}-${String(highest + 1).padStart(4, '0')}`
}

export function revisionOf(row: EntryRow): number {
  const value = Number(cell(row, '修订版本'))
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 1
}

export function emptyOutcome(): DomainOutcome {
  return { self: {}, creates: [], patches: [], notes: [] }
}

export type SnapshotBase = {
  module: string
  entity: string
  artifact: string
  count: number
  abnormal: number
  byStatus: Record<string, number>
}

export function baseSnapshot(
  module: string,
  entity: string,
  artifact: string,
  rows: EntryRow[],
  statusOrder: string[],
): SnapshotBase {
  return {
    module,
    entity,
    artifact,
    count: rows.length,
    abnormal: countWhere(rows, (row) => row.abnormal === true),
    byStatus: Object.fromEntries(
      statusOrder.map((status) => [status, countWhere(rows, (row) => cell(row, 'status') === status)]),
    ),
  }
}

/** 数值保留一位小数，供里程、盖度这类累计口径统一显示。 */
export function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** 摘要：行数加内容指纹，导出冻结后用于发现目标记录被改写。 */
export function digestOf(values: string[]): string {
  let hash = 2166136261
  for (const value of values) {
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index)
      hash = Math.imul(hash, 16777619) >>> 0
    }
    hash ^= 10
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** 队员是否在岗；巡护员、负责人、专家、后勤都走同一份在岗名册。 */
export function onDuty(ctx: DomainContext, name: string): boolean {
  if (!name.trim()) return false
  return ctx.rows('member').some((row) => cell(row, '队员姓名') === name.trim() && cell(row, 'status') === '在岗')
}

/** 某条路线当前有效的通行许可：已批准且今天落在有效期限内。 */
export function activePermit(ctx: DomainContext, routeCode: string): EntryRow | undefined {
  const today = parseDate(ctx.today)
  return ctx.rows('permit').find((row) => {
    if (cell(row, '路线编号') !== routeCode) return false
    if (cell(row, 'status') !== '已批准') return false
    const span = parseSpan(cell(row, '有效期限'))
    if (!span || today === null) return false
    return span[0] <= today && today <= span[1]
  })
}

/** 点位所属路线的编号（点位只存路线编号，直接返回）。 */
export function routeOfPoint(ctx: DomainContext, pointCode: string): string {
  const point = findBy(ctx.rows('point'), '点位编号', pointCode)
  return point ? cell(point, '所属路线') : ''
}

export function pointExists(ctx: DomainContext, pointCode: string): boolean {
  return Boolean(findBy(ctx.rows('point'), '点位编号', pointCode))
}

/** 点位是否仍可作为观察基准。 */
export function pointUsable(ctx: DomainContext, pointCode: string): boolean {
  const point = findBy(ctx.rows('point'), '点位编号', pointCode)
  if (!point) return false
  const status = cell(point, 'status')
  return status === '已确认' || status === '已复测'
}
