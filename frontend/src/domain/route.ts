import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  activePermit,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findAll,
  findBy,
  isNumberText,
  numberOf,
  onDuty,
  round1,
} from './shared.ts'

export const MODULE = 'route'
export const ENTITY = '路线'
export const NAME = '巡护路线'
export const OPERATION_TERM = '启用路线'
export const FIELDS = ['路线编号', '路线名称', '所属片区', '里程公里', '预计时长', '维护人', '备注']
export const REQUIRED_FIELDS = ['路线编号', '路线名称', '所属片区', '里程公里', '预计时长', '维护人']
export const STATUS_ORDER = ['待启用', '已启用', '已停用', '已替代']
export const ACTION_RULES: Record<string, string> = { 启用路线: '已启用', 停用路线: '已停用', 替代路线: '已替代' }
export const ARTIFACT = '已启用路线台账'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 登记一条路线：编号唯一、里程与时长落在山地巡护可执行范围内、维护人必须在岗。 */
export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  const code = String(values['路线编号'] ?? '').trim()
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  if (code && !CODE_RE.test(code)) errors.push('路线编号须形如 ROUT-0001')
  if (code && findBy(ctx.rows('route'), '路线编号', code)) errors.push(`路线编号 ${code} 已存在，不能重复登记`)
  const mileage = String(values['里程公里'] ?? '').trim()
  if (mileage && !isNumberText(mileage)) errors.push('里程公里须填写数字')
  else if (mileage && (Number(mileage) < 0.5 || Number(mileage) > 80)) errors.push('里程公里须在 0.5 到 80 之间')
  const hours = String(values['预计时长'] ?? '').trim()
  if (hours && !isNumberText(hours)) errors.push('预计时长须填写数字')
  else if (hours && (Number(hours) < 0.5 || Number(hours) > 24)) errors.push('预计时长须在 0.5 到 24 小时之间')
  const keeper = String(values['维护人'] ?? '').trim()
  if (keeper && !onDuty(ctx, keeper)) errors.push(`维护人 ${keeper} 当前不在岗，路线无人可维护`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '路线编号')
  if (action === '启用路线') {
    if (!(numberOf(row, '里程公里') > 0)) return '路线里程为零，不能启用'
    if (!onDuty(ctx, cell(row, '维护人'))) return `维护人 ${cell(row, '维护人')} 已不在岗，不能启用`
    return ''
  }
  if (action === '停用路线') {
    const points = findAll(ctx.rows('point'), '所属路线', code)
    const running = ctx
      .rows('camera')
      .filter((camera) => cell(camera, 'status') === '运行中' && points.some((p) => cell(p, '点位编号') === cell(camera, '点位编号')))
    if (running.length) {
      return `该路线仍有 ${running.length} 台运行中相机，回收后才能停用`
    }
    return ''
  }
  if (action === '替代路线') {
    const target = cell(row, '替代目标')
    if (!target) return '替代路线必须先写明被替代的路线编号'
    if (target === code) return '路线不能替代自己'
    const replaced = findBy(ctx.rows('route'), '路线编号', target)
    if (!replaced) return `被替代路线 ${target} 不存在`
    if (cell(replaced, 'status') !== '已启用') return `被替代路线 ${target} 当前不是已启用状态`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '路线编号')
  if (action === '启用路线') {
    outcome.self['启用日期'] = ctx.today
    outcome.notes.push(`路线 ${code} 已启用，可用许可 ${ctx.rows('permit').filter((p) => cell(p, '路线编号') === code && cell(p, 'status') === '已批准').length} 份`)
    return outcome
  }
  if (action === '停用路线') {
    const pending = findAll(ctx.rows('point'), '所属路线', code).filter((p) => cell(p, 'status') === '待确认')
    if (pending.length) {
      outcome.patches.push({
        module: 'point',
        match: { 所属路线: code, status: '待确认' },
        changes: { status: '已废弃', 备注: `随路线 ${code} 停用而废弃` },
        reason: `路线停用后该路线下未确认的点位不再作为观察基准`,
      })
      outcome.notes.push(`已连带废弃 ${pending.length} 个未确认点位`)
    }
    return outcome
  }
  if (action === '替代路线') {
    const target = cell(row, '替代目标')
    outcome.patches.push({
      module: 'route',
      match: { 路线编号: target },
      changes: { status: '已替代', 备注: `已被 ${code} 替代` },
      reason: `被替代的旧路线不再允许启用`,
    })
    outcome.notes.push(`旧路线 ${target} 已置为已替代`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, ctx: DomainContext): void {
  row['替代目标'] = ''
  row['启用日期'] = cell(row, 'status') === '已启用' ? ctx.today : ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '路线编号')
  const points = countWhere(ctx.rows('point'), (p) => cell(p, '所属路线') === code)
  const permit = activePermit(ctx, code)
  const permitText = permit ? `有效许可 ${cell(permit, '许可编号')}` : '当前无有效许可'
  return `里程 ${cell(row, '里程公里')} 公里 · 点位 ${points} 个 · ${permitText}`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const enabled = rows.filter((row) => cell(row, 'status') === '已启用')
  const mileage = enabled.reduce((sum, row) => sum + (numberOf(row, '里程公里') || 0), 0)
  const blocked = enabled.filter((row) => !activePermit(ctx, cell(row, '路线编号'))).length
  return {
    ...base,
    enabledMileage: round1(mileage),
    enabledWithoutPermit: blocked,
  }
}
