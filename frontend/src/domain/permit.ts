import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isIntegerText,
  numberOf,
  onDuty,
  parseDate,
  parseSpan,
} from './shared.ts'

export const MODULE = 'permit'
export const ENTITY = '许可'
export const NAME = '通行许可'
export const OPERATION_TERM = '批准许可'
export const FIELDS = ['许可编号', '路线编号', '许可人', '有效期限', '通行人数', '审批人', '备注']
export const REQUIRED_FIELDS = ['许可编号', '路线编号', '许可人', '有效期限', '通行人数']
export const STATUS_ORDER = ['待审批', '已批准', '已过期', '已撤销']
export const ACTION_RULES: Record<string, string> = { 批准许可: '已批准', 标记过期: '已过期', 撤销许可: '已撤销' }
export const ARTIFACT = '已批准通行许可'
/** 单条路线在同一时期可批准的通行人数上限。 */
export const ROUTE_CAPACITY = 20

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['许可编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('许可编号须形如 PERM-0001')
  if (code && findBy(ctx.rows('permit'), '许可编号', code)) errors.push(`许可编号 ${code} 已存在，不能重复登记`)
  const route = String(values['路线编号'] ?? '').trim()
  if (route && !findBy(ctx.rows('route'), '路线编号', route)) errors.push(`路线 ${route} 不存在`)
  const holder = String(values['许可人'] ?? '').trim()
  if (holder && !onDuty(ctx, holder)) errors.push(`许可人 ${holder} 当前不在岗`)
  const span = String(values['有效期限'] ?? '').trim()
  if (span && parseSpan(span) === null) errors.push('有效期限须写成「2026-12-01 至 2026-12-31」')
  const people = String(values['通行人数'] ?? '').trim()
  if (people && !isIntegerText(people)) errors.push('通行人数须填写整数')
  else if (people && (Number(people) < 1 || Number(people) > ROUTE_CAPACITY)) {
    errors.push(`通行人数须在 1 到 ${ROUTE_CAPACITY} 之间`)
  }
  const approver = String(values['审批人'] ?? '').trim()
  if (approver && !isSupervisor(ctx, approver)) errors.push(`审批人 ${approver} 不是片区负责人`)
  return errors
}

function isSupervisor(ctx: DomainContext, name: string): boolean {
  return ctx
    .rows('member')
    .some((item) => cell(item, '队员姓名') === name && cell(item, '岗位角色') === '片区负责人')
}

/** 该路线上已批准的通行人数合计。 */
export function approvedHeadcount(ctx: DomainContext, route: string): number {
  return ctx
    .rows('permit')
    .filter((item) => cell(item, '路线编号') === route && cell(item, 'status') === '已批准')
    .reduce((sum, item) => sum + (numberOf(item, '通行人数') || 0), 0)
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '许可编号')
  const route = cell(row, '路线编号')
  if (action === '批准许可') {
    const holder = cell(row, '许可人')
    const approver = cell(row, '审批人') || ctx.actor
    if (approver === holder) return '许可人不能审批自己的通行许可'
    if (!isSupervisor(ctx, approver)) return `审批人 ${approver} 不是片区负责人`
    const used = approvedHeadcount(ctx, route)
    const people = numberOf(row, '通行人数') || 0
    if (used + people > ROUTE_CAPACITY) {
      return `路线 ${route} 已批准 ${used} 人，本次 ${people} 人将超过 ${ROUTE_CAPACITY} 人上限`
    }
    return ''
  }
  if (action === '标记过期') {
    const span = parseSpan(cell(row, '有效期限'))
    const today = parseDate(ctx.today)
    if (!span || today === null) return '有效期限无法解析，不能标记过期'
    if (today <= span[1]) return `有效期限到 ${cell(row, '有效期限').split(' 至 ')[1]} 尚未结束，不能标记过期`
    return ''
  }
  if (action === '撤销许可') {
    const used = ctx
      .rows('track')
      .filter((item) => cell(item, '路线编号') === route && ['已上传', '已校验'].includes(cell(item, 'status')))
    if (used.length) return `路线 ${route} 已有 ${used.length} 条轨迹上传或校验，许可 ${code} 不能撤销`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '许可编号')
  const route = cell(row, '路线编号')
  if (action === '批准许可') {
    outcome.self['审批人'] = cell(row, '审批人') || ctx.actor
    outcome.self['批准日期'] = ctx.today
    outcome.notes.push(`许可 ${code} 已批准，路线 ${route} 可通行 ${cell(row, '通行人数')} 人`)
    return outcome
  }
  if (action === '标记过期') {
    outcome.self['过期日期'] = ctx.today
    outcome.notes.push(`许可 ${code} 已过期，路线 ${route} 不再可进入`)
    return outcome
  }
  if (action === '撤销许可') {
    const waiting = ctx
      .rows('point')
      .filter((item) => cell(item, '所属路线') === route && cell(item, 'status') === '待确认')
    if (waiting.length) {
      outcome.patches.push({
        module: 'point',
        match: { 所属路线: route, status: '待确认' },
        changes: { status: '已废弃', 备注: `许可 ${code} 撤销，路线不再可进入` },
        reason: '许可撤销后，该路线上尚未确认的点位不能再作为观察基准',
      })
      outcome.notes.push(`已连带废弃 ${waiting.length} 个未确认点位`)
    }
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['批准日期'] = ''
  row['过期日期'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const span = parseSpan(cell(row, '有效期限'))
  const today = parseDate(ctx.today)
  const covered = span !== null && today !== null && span[0] <= today && today <= span[1]
  return `路线 ${cell(row, '路线编号')} · 通行 ${cell(row, '通行人数')} 人 · ${covered ? '今天在有效期内' : '今天不在有效期内'}`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const routes = new Set(rows.map((row) => cell(row, '路线编号')))
  let over = 0
  for (const route of routes) {
    if (approvedHeadcount(ctx, route) > ROUTE_CAPACITY) over += 1
  }
  const today = parseDate(ctx.today)
  const effective = rows.filter((row) => {
    if (cell(row, 'status') !== '已批准') return false
    const span = parseSpan(cell(row, '有效期限'))
    return span !== null && today !== null && span[0] <= today && today <= span[1]
  }).length
  return {
    ...base,
    effectiveToday: effective,
    overCapacityRoutes: over,
    waitingApprove: countWhere(rows, (row) => cell(row, 'status') === '待审批'),
  }
}
