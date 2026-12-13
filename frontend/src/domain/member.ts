import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import { CODE_RE, baseSnapshot, cell, countWhere, emptyOutcome, findBy, onDuty } from './shared.ts'

export const MODULE = 'member'
export const ENTITY = '队员'
export const NAME = '巡护队员'
export const OPERATION_TERM = '登记离岗'
export const FIELDS = ['队员编号', '队员姓名', '所属片区', '岗位角色', '联系方式', '在岗状态', '备注']
export const REQUIRED_FIELDS = ['队员编号', '队员姓名', '所属片区', '岗位角色', '联系方式']
export const STATUS_ORDER = ['待确认', '在岗', '离岗', '已调出']
export const ACTION_RULES: Record<string, string> = { 确认在岗: '在岗', 登记离岗: '离岗', 调出队员: '已调出' }
export const ARTIFACT = '在岗巡护名册'
export const ROLES = ['巡护员', '片区负责人', '鉴定专家', '后勤']
const PHONE_RE = /^(1\d{10}|0\d{2,3}-\d{7,8})$/

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['队员编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('队员编号须形如 MEMB-0001')
  if (code && findBy(ctx.rows('member'), '队员编号', code)) errors.push(`队员编号 ${code} 已存在，不能重复登记`)
  const name = String(values['队员姓名'] ?? '').trim()
  if (name && ctx.rows('member').some((item) => cell(item, '队员姓名') === name)) {
    errors.push(`队员姓名 ${name} 已登记，不能重复登记`)
  }
  const role = String(values['岗位角色'] ?? '').trim()
  if (role && !ROLES.includes(role)) errors.push(`岗位角色须为 ${ROLES.join('、')} 之一`)
  const phone = String(values['联系方式'] ?? '').trim()
  if (phone && !PHONE_RE.test(phone)) errors.push('联系方式须为手机号或带区号的固定电话')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const name = cell(row, '队员姓名')
  if (action === '确认在岗') {
    if (cell(row, '联系方式') === '') return '确认在岗前必须补全联系方式'
    return ''
  }
  if (action === '登记离岗') {
    const handover = ctx
      .rows('shift')
      .filter((item) => cell(item, '接班人') === name && cell(item, 'status') === '已交接')
    if (handover.length) return `${name} 还有在途交接单 ${cell(handover[0], '交接单号')}，先确认或撤回再离岗`
    const carried = ctx
      .rows('gear')
      .filter((item) => cell(item, '领用人') === name && cell(item, 'status') === '已领用')
    if (carried.length) return `${name} 还有 ${carried.length} 件物资未归还，先归还再离岗`
    return ''
  }
  if (action === '调出队员') {
    const waiting = ctx
      .rows('draft')
      .filter((item) => cell(item, '保存人') === name && ['待补传', '补传中'].includes(cell(item, 'status')))
    if (waiting.length) return `${name} 还有 ${waiting.length} 份草稿未补传，先补传或丢弃再调出`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const name = cell(row, '队员姓名')
  if (action === '确认在岗') {
    outcome.self['在岗状态'] = '在岗'
    outcome.self['到岗日期'] = ctx.today
    outcome.notes.push(`${name} 已确认在岗`)
    return outcome
  }
  if (action === '登记离岗') {
    outcome.self['在岗状态'] = '离岗'
    const open = ctx
      .rows('facility')
      .filter((item) => cell(item, '维护人') === name && ['待维护', '维护中'].includes(cell(item, 'status')))
    if (open.length) {
      outcome.patches.push({
        module: 'facility',
        match: { 维护人: name },
        matchIn: { field: 'status', values: ['待维护', '维护中'] },
        changes: { status: '待维护', 备注: `原维护人 ${name} 离岗，待重新指派` },
        reason: '维护人离岗后，他名下未完成的维护单必须回到待维护等待重新指派',
      })
      outcome.notes.push(`已把 ${open.length} 张维护单退回待维护`)
    }
    return outcome
  }
  if (action === '调出队员') {
    outcome.self['在岗状态'] = '已调出'
    const pending = ctx
      .rows('permit')
      .filter((item) => cell(item, '许可人') === name && cell(item, 'status') === '待审批')
    if (pending.length) {
      outcome.patches.push({
        module: 'permit',
        match: { 许可人: name, status: '待审批' },
        changes: { status: '已撤销', 备注: `许可人 ${name} 已调出，待审批许可作废` },
        reason: '调出人员名下的待审批许可不应继续流转',
      })
      outcome.notes.push(`已撤销 ${pending.length} 份待审批许可`)
    }
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['在岗状态'] = cell(row, 'status') || '待确认'
  row['到岗日期'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const name = cell(row, '队员姓名')
  const orders = countWhere(ctx.rows('facility'), (item) => cell(item, '维护人') === name && cell(item, 'status') === '维护中')
  const drafts = countWhere(
    ctx.rows('draft'),
    (item) => cell(item, '保存人') === name && ['待补传', '补传中'].includes(cell(item, 'status')),
  )
  const onDutyText = onDuty(ctx, name) ? '在岗' : '不在岗'
  return `片区 ${cell(row, '所属片区')} · ${onDutyText} · 维护中 ${orders} 单 · 未补传草稿 ${drafts} 份`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const onDutyCount = countWhere(rows, (row) => cell(row, 'status') === '在岗')
  return {
    ...base,
    onDutyRate: rows.length ? Math.round((onDutyCount / rows.length) * 100) : 0,
    supervisors: countWhere(rows, (row) => cell(row, '岗位角色') === '片区负责人' && cell(row, 'status') === '在岗'),
    waitingConfirm: countWhere(rows, (row) => cell(row, 'status') === '待确认'),
  }
}
