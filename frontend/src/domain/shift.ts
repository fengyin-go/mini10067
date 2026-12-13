import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  onDuty,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'shift'
export const ENTITY = '交接单'
export const NAME = '交接班'
export const OPERATION_TERM = '确认接班'
export const FIELDS = ['交接单号', '班次名称', '交班人', '接班人', '交接时间', '遗留事项', '备注']
export const REQUIRED_FIELDS = ['交接单号', '班次名称', '交班人', '接班人', '交接时间']
export const STATUS_ORDER = ['待交接', '已交接', '已确认', '已撤回']
export const ACTION_RULES: Record<string, string> = { 发起交接: '已交接', 确认接班: '已确认', 撤回交接: '已撤回' }
export const ARTIFACT = '已确认交接单'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 登记交接单：交班人与接班人都必须在岗，且不能是同一个人。 */
export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['交接单号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('交接单号须形如 SHIF-0001')
  if (code && findBy(ctx.rows('shift'), '交接单号', code)) errors.push(`交接单号 ${code} 已存在，不能重复登记`)
  const from = String(values['交班人'] ?? '').trim()
  const to = String(values['接班人'] ?? '').trim()
  if (from && !onDuty(ctx, from)) errors.push(`交班人 ${from} 当前不在岗`)
  if (to && !onDuty(ctx, to)) errors.push(`接班人 ${to} 当前不在岗`)
  if (from && to && from === to) errors.push('交班人与接班人不能是同一个人')
  const stamp = String(values['交接时间'] ?? '').trim()
  if (stamp && parseDateTime(stamp) === null) errors.push('交接时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '交接单号')
  const from = cell(row, '交班人')
  const to = cell(row, '接班人')
  if (action === '发起交接') {
    if (!onDuty(ctx, from)) return `交班人 ${from} 已不在岗，交接单不能发起`
    if (!onDuty(ctx, to)) return `接班人 ${to} 已不在岗，交接单不能发起`
    const open = ctx
      .rows('shift')
      .filter((item) => cell(item, '交班人') === from && cell(item, 'status') === '已交接')
    if (open.length) return `交班人 ${from} 还有在途交接单 ${cell(open[0], '交接单号')}，不能同时发起第二张`
    return ''
  }
  if (action === '确认接班') {
    if (ctx.actor !== to) return `只有接班人 ${to} 可以确认接班，当前操作人为 ${ctx.actor}`
    return ''
  }
  if (action === '撤回交接') {
    if (ctx.actor !== from && !isSupervisor(ctx, ctx.actor)) {
      return `只有交班人 ${from} 或片区负责人可以撤回交接`
    }
    if (!cell(row, '移交草稿')) return `交接单 ${code} 没有登记移交草稿，无需撤回`
    return ''
  }
  return ''
}

function isSupervisor(ctx: DomainContext, name: string): boolean {
  return ctx
    .rows('member')
    .some((item) => cell(item, '队员姓名') === name && cell(item, '岗位角色') === '片区负责人')
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const from = cell(row, '交班人')
  const to = cell(row, '接班人')
  if (action === '发起交接') {
    const waiting = ctx
      .rows('draft')
      .filter((item) => cell(item, '保存人') === from && ['待补传', '补传中'].includes(cell(item, 'status')))
    outcome.self['移交草稿'] = waiting.map((item) => cell(item, '草稿编号')).join('、')
    outcome.notes.push(`交接单已发起，待移交草稿 ${waiting.length} 份`)
    return outcome
  }
  if (action === '确认接班') {
    const codes = cell(row, '移交草稿').split('、').filter(Boolean)
    if (codes.length) {
      outcome.patches.push({
        module: 'draft',
        match: { 保存人: from },
        matchIn: { field: '草稿编号', values: codes },
        changes: { 保存人: to, 原保存人: from },
        reason: '未补传的草稿随交接转给接班人继续补传',
      })
    }
    outcome.self['确认时间'] = ctx.now
    outcome.notes.push(`已把 ${codes.length} 份草稿转给接班人 ${to}`)
    return outcome
  }
  if (action === '撤回交接') {
    const codes = cell(row, '移交草稿').split('、').filter(Boolean)
    if (codes.length) {
      outcome.patches.push({
        module: 'draft',
        match: { 保存人: to },
        matchIn: { field: '草稿编号', values: codes },
        changes: { 保存人: from },
        reason: '交接撤回后草稿回到交班人名下',
      })
    }
    outcome.notes.push(`已把 ${codes.length} 份草稿退回交班人 ${from}`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['移交草稿'] = ''
  row['确认时间'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const codes = cell(row, '移交草稿').split('、').filter(Boolean)
  const pending = countWhere(
    ctx.rows('draft'),
    (item) => codes.includes(cell(item, '草稿编号')) && ['待补传', '补传中'].includes(cell(item, 'status')),
  )
  return `交班 ${cell(row, '交班人')} → 接班 ${cell(row, '接班人')} · 移交草稿 ${codes.length} 份（未补传 ${pending} 份）`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    inFlight: countWhere(rows, (row) => cell(row, 'status') === '已交接'),
    transferredDrafts: rows.reduce((sum, row) => sum + cell(row, '移交草稿').split('、').filter(Boolean).length, 0),
  }
}
