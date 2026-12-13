import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  nextCode,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'incident'
export const ENTITY = '异常单'
export const NAME = '异常上报'
export const OPERATION_TERM = '闭环异常'
export const FIELDS = ['异常编号', '点位编号', '异常类型', '严重程度', '上报人', '上报时间', '备注']
export const REQUIRED_FIELDS = ['异常编号', '异常类型', '严重程度', '上报人', '上报时间']
export const STATUS_ORDER = ['待处理', '处理中', '已闭环', '已升级']
export const ACTION_RULES: Record<string, string> = { 接手处理: '处理中', 闭环异常: '已闭环', 升级异常: '已升级' }
export const ARTIFACT = '异常处置结论'
export const INCIDENT_TYPES = ['读数超限', '水源污染', '水源干涸', '设施损坏', '隐患升级', '轨迹异常', '设备故障']
export const SEVERITIES = ['一般', '关注', '紧急']

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 登记异常单：设备类异常没有点位，必须写明来源记录才能追责。 */
export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['异常编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('异常编号须形如 INCI-0001')
  if (code && findBy(ctx.rows('incident'), '异常编号', code)) errors.push(`异常编号 ${code} 已存在，不能重复登记`)
  const kind = String(values['异常类型'] ?? '').trim()
  if (kind && !INCIDENT_TYPES.includes(kind)) errors.push(`异常类型须为 ${INCIDENT_TYPES.join('、')} 之一`)
  const severity = String(values['严重程度'] ?? '').trim()
  if (severity && !SEVERITIES.includes(severity)) errors.push(`严重程度须为 ${SEVERITIES.join('、')} 之一`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !findBy(ctx.rows('point'), '点位编号', point)) errors.push(`点位 ${point} 不存在`)
  if (!point && kind !== '设备故障') errors.push('只有设备故障类异常可以不填点位编号')
  const source = String(values['来源记录'] ?? '').trim()
  if (!point && !source) errors.push('无点位的异常必须写明来源记录编号')
  const stamp = String(values['上报时间'] ?? '').trim()
  if (stamp && parseDateTime(stamp) === null) errors.push('上报时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, _ctx: DomainContext): string {
  if (action === '接手处理') {
    if (cell(row, '备注').length < 4) return '接手处理必须写明处理安排'
    return ''
  }
  if (action === '闭环异常') {
    if (cell(row, '备注').length < 6) return '闭环异常必须写明处置结论'
    return ''
  }
  if (action === '升级异常') {
    const severity = cell(row, '严重程度')
    if (severity !== '关注' && severity !== '紧急') {
      return `严重程度为${severity}的异常不能升级`
    }
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '异常编号')
  if (action === '接手处理') {
    outcome.self['处理人'] = ctx.actor
    outcome.notes.push(`异常 ${code} 已由 ${ctx.actor} 接手`)
    return outcome
  }
  if (action === '闭环异常') {
    outcome.self['闭环时间'] = ctx.now
    outcome.self['处理人'] = cell(row, '处理人') || ctx.actor
    outcome.notes.push(`异常 ${code} 已闭环`)
    return outcome
  }
  if (action === '升级异常') {
    const hazardCode = nextCode(ctx.rows('hazard'), '隐患编号', 'HAZA')
    const point = cell(row, '点位编号')
    const pointRow = findBy(ctx.rows('point'), '点位编号', point)
    outcome.creates.push({
      module: 'hazard',
      values: {
        隐患编号: hazardCode,
        点位编号: point,
        隐患类型: cell(row, '异常类型') === '设施损坏' ? '设施损坏' : '倒木',
        影响范围: pointRow ? `${cell(pointRow, '点位名称')}周边` : '待现场确认',
        发现时间: cell(row, '上报时间'),
        记录人: cell(row, '上报人'),
        备注: `由异常 ${code} 升级生成`,
        来源记录: code,
      },
      dedupe: ['来源记录'],
      reason: '升级后的异常必须落到隐患台账，由处置力量统一排除',
    })
    outcome.self['关联隐患'] = hazardCode
    outcome.notes.push(`已生成隐患 ${hazardCode}`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['来源记录'] = cell(row, '来源记录') || ''
  row['处理人'] = ''
  row['闭环时间'] = ''
  row['关联隐患'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '异常编号')
  const hazard = ctx.rows('hazard').find((item) => cell(item, '来源记录') === code)
  const tail = hazard ? `关联隐患 ${cell(hazard, '隐患编号')}（${cell(hazard, 'status')}）` : '尚无关联隐患'
  return `来源 ${cell(row, '来源记录') || '人工上报'} · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    urgent: countWhere(rows, (row) => cell(row, '严重程度') === '紧急' && cell(row, 'status') !== '已闭环'),
    waiting: countWhere(rows, (row) => cell(row, 'status') === '待处理'),
    fromReading: countWhere(rows, (row) => cell(row, '异常类型') === '读数超限'),
  }
}
