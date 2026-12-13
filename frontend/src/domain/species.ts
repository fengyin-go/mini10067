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
  pointUsable,
} from './shared.ts'

export const MODULE = 'species'
export const ENTITY = '物种'
export const NAME = '物种记录'
export const OPERATION_TERM = '提交鉴定'
export const FIELDS = ['记录编号', '点位编号', '物种名称', '个体数量', '观察方式', '记录人', '备注']
export const REQUIRED_FIELDS = ['记录编号', '点位编号', '物种名称', '个体数量', '观察方式', '记录人']
export const STATUS_ORDER = ['待鉴定', '已鉴定', '存疑', '已撤销']
export const ACTION_RULES: Record<string, string> = { 提交鉴定: '已鉴定', 标记存疑: '存疑', 撤销记录: '已撤销' }
export const ARTIFACT = '已鉴定物种记录'
export const OBSERVATION_WAYS = ['目击', '鸣声', '影像', '痕迹', '巢穴']

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['记录编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('记录编号须形如 SPEC-0001')
  if (code && findBy(ctx.rows('species'), '记录编号', code)) errors.push(`记录编号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointUsable(ctx, point)) errors.push(`点位 ${point} 尚未确认或已废弃，不能登记物种`)
  const count = String(values['个体数量'] ?? '').trim()
  if (count && !isIntegerText(count)) errors.push('个体数量须填写整数')
  else if (count && (Number(count) < 1 || Number(count) > 9999)) errors.push('个体数量须在 1 到 9999 之间')
  const way = String(values['观察方式'] ?? '').trim()
  if (way && !OBSERVATION_WAYS.includes(way)) errors.push(`观察方式须为 ${OBSERVATION_WAYS.join('、')} 之一`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '记录编号')
  if (action === '提交鉴定') {
    if (cell(row, '备注').length < 6) return '提交鉴定必须写明鉴定依据'
    return ''
  }
  if (action === '标记存疑') {
    if (cell(row, '备注').length < 6) return '标记存疑必须写明存疑原因'
    return ''
  }
  if (action === '撤销记录') {
    const linked = ctx.rows('sign').filter((item) => cell(item, '关联物种') === code && cell(item, 'status') === '已关联')
    if (linked.length) {
      return `记录 ${code} 仍被 ${linked.length} 条痕迹引用，先解除关联再撤销`
    }
    if (cell(row, '备注').length < 4) return '撤销记录必须写明撤销原因'
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '记录编号')
  if (action === '提交鉴定') {
    outcome.self['鉴定人'] = ctx.actor
    const waiting = ctx
      .rows('sign')
      .filter((item) => cell(item, '关联物种') === code && cell(item, 'status') === '待核对')
    if (waiting.length) {
      outcome.patches.push({
        module: 'sign',
        match: { 关联物种: code, status: '待核对' },
        changes: { status: '已核对', 备注: `物种 ${code} 已鉴定，痕迹同步核对` },
        reason: '物种鉴定通过后，指向它的痕迹不再需要单独核对',
      })
      outcome.notes.push(`已同步核对 ${waiting.length} 条痕迹`)
    }
    outcome.notes.push(`物种记录 ${code} 已由 ${ctx.actor} 鉴定`)
    return outcome
  }
  if (action === '标记存疑') {
    outcome.notes.push(`物种记录 ${code} 转为存疑，等待专家复核`)
    return outcome
  }
  if (action === '撤销记录') {
    const linked = ctx
      .rows('sign')
      .filter((item) => cell(item, '关联物种') === code && cell(item, 'status') === '已关联')
    if (linked.length) {
      outcome.patches.push({
        module: 'sign',
        match: { 关联物种: code, status: '已关联' },
        changes: { status: '已核对', 关联物种: '', 备注: `物种记录 ${code} 已撤销，关联解除` },
        reason: '物种记录撤销后，引用它的痕迹必须回到待关联状态',
      })
      outcome.notes.push(`已解除 ${linked.length} 条痕迹的物种关联`)
    }
    outcome.notes.push(`物种记录 ${code} 已撤销`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['鉴定人'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '记录编号')
  const signs = countWhere(ctx.rows('sign'), (item) => cell(item, '关联物种') === code)
  const nests = countWhere(
    ctx.rows('nest'),
    (item) => cell(item, '物种名称') === cell(row, '物种名称') && cell(item, 'status') !== '已废弃',
  )
  return `点位 ${cell(row, '点位编号')} · 关联痕迹 ${signs} 条 · 同名巢穴 ${nests} 个`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const identified = rows.filter((row) => cell(row, 'status') === '已鉴定')
  return {
    ...base,
    individuals: identified.reduce((sum, row) => sum + (numberOf(row, '个体数量') || 0), 0),
    waitingIdentify: countWhere(rows, (row) => cell(row, 'status') === '待鉴定'),
    doubted: countWhere(rows, (row) => cell(row, 'status') === '存疑'),
  }
}
