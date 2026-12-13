import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  activePermit,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isNumberText,
  numberOf,
  onDuty,
  round1,
} from './shared.ts'

export const MODULE = 'point'
export const ENTITY = '点位'
export const NAME = '观察点位'
export const OPERATION_TERM = '确认点位'
export const FIELDS = ['点位编号', '点位名称', '所属路线', '经纬度', '海拔数值', '记录人', '备注']
export const REQUIRED_FIELDS = ['点位编号', '点位名称', '所属路线', '经纬度', '海拔数值', '记录人']
export const STATUS_ORDER = ['待确认', '已确认', '已复测', '已废弃']
export const ACTION_RULES: Record<string, string> = { 确认点位: '已确认', 发起复测: '已复测', 废弃点位: '已废弃' }
export const ARTIFACT = '已确认观察点位'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

const COORDINATE_RE = /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/

/** 登记一个点位：必须挂在已启用路线上，经纬度与海拔要在可核对的范围内。 */
export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['点位编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('点位编号须形如 POIN-0001')
  if (code && findBy(ctx.rows('point'), '点位编号', code)) errors.push(`点位编号 ${code} 已存在，不能重复登记`)
  const route = String(values['所属路线'] ?? '').trim()
  if (route) {
    const target = findBy(ctx.rows('route'), '路线编号', route)
    if (!target) errors.push(`所属路线 ${route} 不存在`)
    else if (cell(target, 'status') !== '已启用') errors.push(`所属路线 ${route} 当前不是已启用状态`)
  }
  const coordinate = String(values['经纬度'] ?? '').trim()
  if (coordinate && !COORDINATE_RE.test(coordinate)) {
    errors.push('经纬度须写成「纬度,经度」，例如 30.12345,102.54321')
  } else if (coordinate) {
    const [lat, lon] = coordinate.split(',').map((part) => Number(part.trim()))
    if (lat < -90 || lat > 90) errors.push('纬度须在 -90 到 90 之间')
    if (lon < -180 || lon > 180) errors.push('经度须在 -180 到 180 之间')
  }
  const altitude = String(values['海拔数值'] ?? '').trim()
  if (altitude && !isNumberText(altitude)) errors.push('海拔数值须填写数字')
  else if (altitude && (Number(altitude) < -500 || Number(altitude) > 9000)) errors.push('海拔数值须在 -500 到 9000 米之间')
  const recorder = String(values['记录人'] ?? '').trim()
  if (recorder && !onDuty(ctx, recorder)) errors.push(`记录人 ${recorder} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '点位编号')
  const route = cell(row, '所属路线')
  if (action === '确认点位') {
    const target = findBy(ctx.rows('route'), '路线编号', route)
    if (!target || cell(target, 'status') !== '已启用') return `所属路线 ${route} 当前不可进入`
    if (!activePermit(ctx, route)) return `路线 ${route} 当前没有有效通行许可，不能确认点位`
    return ''
  }
  if (action === '发起复测') {
    if (cell(row, '备注').length < 4) return '发起复测必须写明复测原因'
    return ''
  }
  if (action === '废弃点位') {
    const running = ctx
      .rows('camera')
      .filter((camera) => cell(camera, '点位编号') === code && cell(camera, 'status') === '运行中')
    if (running.length) return `点位 ${code} 仍有 ${running.length} 台运行中相机，回收后才能废弃`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '点位编号')
  if (action === '确认点位') {
    const permit = activePermit(ctx, cell(row, '所属路线'))
    outcome.self['确认依据'] = permit ? `许可 ${cell(permit, '许可编号')}` : ''
    outcome.notes.push(`点位 ${code} 已按许可 ${permit ? cell(permit, '许可编号') : '未知'} 确认为观察基准`)
    return outcome
  }
  if (action === '发起复测') {
    const next = (numberOf(row, '复测次数') || 0) + 1
    outcome.self['复测次数'] = String(next)
    outcome.notes.push(`点位 ${code} 进入复测，累计 ${next} 次`)
    return outcome
  }
  if (action === '废弃点位') {
    const waiting = ctx
      .rows('camera')
      .filter((camera) => cell(camera, '点位编号') === code && cell(camera, 'status') === '待安装')
    if (waiting.length) {
      outcome.patches.push({
        module: 'camera',
        match: { 点位编号: code, status: '待安装' },
        changes: { status: '已回收', 备注: `点位 ${code} 废弃，待安装相机撤回` },
        reason: '点位废弃后不再安排新相机安装',
      })
      outcome.notes.push(`已撤回 ${waiting.length} 台待安装相机`)
    }
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['确认依据'] = ''
  row['复测次数'] = '0'
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '点位编号')
  const observations = countWhere(
    ctx.rows('species'),
    (item) => cell(item, '点位编号') === code && cell(item, 'status') !== '已撤销',
  )
  const plots = countWhere(ctx.rows('plot'), (item) => cell(item, '点位编号') === code)
  return `路线 ${cell(row, '所属路线')} · 物种观察 ${observations} 条 · 样方 ${plots} 个`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const waiting = rows.filter((row) => cell(row, 'status') === '待确认')
  const blocked = waiting.filter((row) => !activePermit(ctx, cell(row, '所属路线'))).length
  const altitudes = rows.map((row) => numberOf(row, '海拔数值')).filter((value) => Number.isFinite(value))
  const mean = altitudes.length ? altitudes.reduce((sum, value) => sum + value, 0) / altitudes.length : 0
  return {
    ...base,
    waitingWithoutPermit: blocked,
    meanAltitude: round1(mean),
  }
}
