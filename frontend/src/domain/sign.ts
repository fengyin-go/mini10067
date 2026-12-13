import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  parseDateTime,
  pointExists,
} from './shared.ts'

export const MODULE = 'sign'
export const ENTITY = '痕迹'
export const NAME = '痕迹记录'
export const OPERATION_TERM = '关联物种'
export const FIELDS = ['痕迹编号', '点位编号', '痕迹类型', '尺寸描述', '发现时间', '记录人', '备注']
export const REQUIRED_FIELDS = ['痕迹编号', '点位编号', '痕迹类型', '尺寸描述', '发现时间', '记录人']
export const STATUS_ORDER = ['待核对', '已核对', '已关联', '已作废']
export const ACTION_RULES: Record<string, string> = { 核对痕迹: '已核对', 关联物种: '已关联', 作废痕迹: '已作废' }
export const ARTIFACT = '痕迹物种关联'
export const SIGN_TYPES = ['足迹', '粪便', '啃食', '毛发', '爪痕', '卧痕']

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['痕迹编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('痕迹编号须形如 SIGN-0001')
  if (code && findBy(ctx.rows('sign'), '痕迹编号', code)) errors.push(`痕迹编号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointExists(ctx, point)) errors.push(`点位 ${point} 不存在`)
  const kind = String(values['痕迹类型'] ?? '').trim()
  if (kind && !SIGN_TYPES.includes(kind)) errors.push(`痕迹类型须为 ${SIGN_TYPES.join('、')} 之一`)
  const size = String(values['尺寸描述'] ?? '').trim()
  if (size && size.length < 4) errors.push('尺寸描述至少写 4 个字，便于后续比对')
  const stamp = String(values['发现时间'] ?? '').trim()
  if (stamp && parseDateTime(stamp) === null) errors.push('发现时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '痕迹编号')
  const point = cell(row, '点位编号')
  if (action === '核对痕迹') {
    return ''
  }
  if (action === '关联物种') {
    const link = cell(row, '关联物种')
    if (!link) return '关联物种必须先写明物种记录编号'
    const species = findBy(ctx.rows('species'), '记录编号', link)
    if (!species) return `物种记录 ${link} 不存在`
    if (cell(species, 'status') !== '已鉴定') return `物种记录 ${link} 当前不是已鉴定状态，不能作为关联依据`
    if (cell(species, '点位编号') !== point) {
      return `物种记录 ${link} 属于点位 ${cell(species, '点位编号')}，不能跨点位关联到痕迹 ${code}`
    }
    return ''
  }
  if (action === '作废痕迹') {
    if (cell(row, '备注').length < 4) return '作废痕迹必须写明原因'
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '痕迹编号')
  if (action === '核对痕迹') {
    outcome.self['核对人'] = ctx.actor
    outcome.notes.push(`痕迹 ${code} 已核对`)
    return outcome
  }
  if (action === '关联物种') {
    const link = cell(row, '关联物种')
    const species = findBy(ctx.rows('species'), '记录编号', link)
    outcome.notes.push(`痕迹 ${code} 已关联到物种 ${species ? cell(species, '物种名称') : link}`)
    return outcome
  }
  if (action === '作废痕迹') {
    outcome.notes.push(`痕迹 ${code} 已作废`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['关联物种'] = cell(row, '关联物种') || ''
  row['核对人'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const link = cell(row, '关联物种')
  const species = link ? findBy(ctx.rows('species'), '记录编号', link) : undefined
  if (!link) return `点位 ${cell(row, '点位编号')} · 尚未关联物种`
  return `点位 ${cell(row, '点位编号')} · 关联物种 ${link}（${species ? cell(species, 'status') : '记录缺失'}）`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    linked: countWhere(rows, (row) => cell(row, 'status') === '已关联'),
    orphanLink: countWhere(rows, (row) => cell(row, '关联物种') !== '' && cell(row, 'status') !== '已关联'),
    waitingCheck: countWhere(rows, (row) => cell(row, 'status') === '待核对'),
  }
}
