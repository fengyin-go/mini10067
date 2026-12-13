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
  pointExists,
} from './shared.ts'

export const MODULE = 'hazard'
export const ENTITY = '隐患'
export const NAME = '隐患记录'
export const OPERATION_TERM = '排除隐患'
export const FIELDS = ['隐患编号', '点位编号', '隐患类型', '影响范围', '发现时间', '记录人', '备注']
export const REQUIRED_FIELDS = ['隐患编号', '点位编号', '隐患类型', '影响范围', '发现时间', '记录人']
export const STATUS_ORDER = ['待处置', '处置中', '已排除', '已升级']
export const ACTION_RULES: Record<string, string> = { 开始处置: '处置中', 排除隐患: '已排除', 升级隐患: '已升级' }
export const ARTIFACT = '隐患处置结果'
export const HAZARD_TYPES = ['倒木', '滑坡', '钢丝套', '盗伐', '火险', '设施损坏']
/** 涉及人身与资源安全、允许升级的隐患类型。 */
export const ESCALATABLE = ['钢丝套', '盗伐', '火险']
/** 同一路线同一类型同时处置中的隐患上限。 */
export const DISPOSE_LIMIT = 2

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['隐患编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('隐患编号须形如 HAZA-0001')
  if (code && findBy(ctx.rows('hazard'), '隐患编号', code)) errors.push(`隐患编号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointExists(ctx, point)) errors.push(`点位 ${point} 不存在`)
  const kind = String(values['隐患类型'] ?? '').trim()
  if (kind && !HAZARD_TYPES.includes(kind)) errors.push(`隐患类型须为 ${HAZARD_TYPES.join('、')} 之一`)
  const scope = String(values['影响范围'] ?? '').trim()
  if (scope && scope.length < 4) errors.push('影响范围至少写 4 个字')
  const stamp = String(values['发现时间'] ?? '').trim()
  if (stamp && parseDateTime(stamp) === null) errors.push('发现时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '隐患编号')
  const kind = cell(row, '隐患类型')
  if (action === '开始处置') {
    const point = findBy(ctx.rows('point'), '点位编号', cell(row, '点位编号'))
    const route = point ? cell(point, '所属路线') : ''
    const active = ctx.rows('hazard').filter((item) => {
      if (cell(item, '隐患类型') !== kind || cell(item, 'status') !== '处置中') return false
      const itemPoint = findBy(ctx.rows('point'), '点位编号', cell(item, '点位编号'))
      return itemPoint ? cell(itemPoint, '所属路线') === route : false
    }).length
    if (active >= DISPOSE_LIMIT) {
      return `路线 ${route} 上已有 ${active} 条${kind}在处置中，超过 ${DISPOSE_LIMIT} 条的上限`
    }
    return ''
  }
  if (action === '排除隐患') {
    if (cell(row, '备注').length < 6) return `隐患 ${code} 排除必须写明排除方式`
    return ''
  }
  if (action === '升级隐患') {
    if (!ESCALATABLE.includes(kind)) return `${kind}类隐患不属于可升级范围`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '隐患编号')
  if (action === '开始处置') {
    outcome.self['处置人'] = ctx.actor
    outcome.notes.push(`隐患 ${code} 已由 ${ctx.actor} 开始处置`)
    return outcome
  }
  if (action === '排除隐患') {
    outcome.self['排除时间'] = ctx.now
    const open = ctx
      .rows('incident')
      .filter((item) => cell(item, '来源记录') === code && cell(item, 'status') !== '已闭环')
    if (open.length) {
      outcome.patches.push({
        module: 'incident',
        match: { 来源记录: code },
        matchIn: { field: 'status', values: ['待处理', '处理中', '已升级'] },
        changes: { status: '已闭环', 闭环时间: ctx.now, 备注: `随隐患 ${code} 排除一并闭环` },
        reason: '隐患排除后，由它升级出来的异常不应继续挂着',
      })
      outcome.notes.push(`已连带闭环 ${open.length} 条关联异常`)
    }
    return outcome
  }
  if (action === '升级隐患') {
    const incidentCode = nextCode(ctx.rows('incident'), '异常编号', 'INCI')
    outcome.creates.push({
      module: 'incident',
      values: {
        异常编号: incidentCode,
        点位编号: cell(row, '点位编号'),
        异常类型: '隐患升级',
        严重程度: '紧急',
        上报人: cell(row, '记录人'),
        上报时间: ctx.now,
        备注: `隐患 ${code}（${cell(row, '隐患类型')}）升级上报`,
        来源记录: code,
      },
      dedupe: ['来源记录'],
      reason: '人身与资源安全类隐患必须有一条紧急异常驱动外部处置',
    })
    outcome.self['关联异常'] = incidentCode
    outcome.notes.push(`已生成紧急异常 ${incidentCode}`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['来源记录'] = cell(row, '来源记录') || ''
  row['处置人'] = ''
  row['排除时间'] = ''
  row['关联异常'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '隐患编号')
  const incident = ctx.rows('incident').find((item) => cell(item, '来源记录') === code)
  const tail = incident ? `关联异常 ${cell(incident, '异常编号')}（${cell(incident, 'status')}）` : '无关联异常'
  return `来源 ${cell(row, '来源记录') || '现场发现'} · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    highRiskWaiting: countWhere(
      rows,
      (row) => ESCALATABLE.includes(cell(row, '隐患类型')) && ['待处置', '处置中'].includes(cell(row, 'status')),
    ),
    waiting: countWhere(rows, (row) => cell(row, 'status') === '待处置'),
  }
}
