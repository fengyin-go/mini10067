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

export const MODULE = 'nest'
export const ENTITY = '巢穴'
export const NAME = '巢穴记录'
export const OPERATION_TERM = '开始监测'
export const FIELDS = ['巢穴编号', '点位编号', '物种名称', '巢穴位置', '发现时间', '记录人', '备注']
export const REQUIRED_FIELDS = ['巢穴编号', '点位编号', '物种名称', '巢穴位置', '发现时间', '记录人']
export const STATUS_ORDER = ['待确认', '已确认', '已监测', '已废弃']
export const ACTION_RULES: Record<string, string> = { 确认巢穴: '已确认', 开始监测: '已监测', 标记废弃: '已废弃' }
export const ARTIFACT = '在监测巢穴清单'
/** 同一物种在同一路线上可同时监测的巢穴上限。 */
export const MONITOR_LIMIT = 3

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['巢穴编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('巢穴编号须形如 NEST-0001')
  if (code && findBy(ctx.rows('nest'), '巢穴编号', code)) errors.push(`巢穴编号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointExists(ctx, point)) errors.push(`点位 ${point} 不存在`)
  const place = String(values['巢穴位置'] ?? '').trim()
  if (place && place.length < 4) errors.push('巢穴位置至少写 4 个字')
  const stamp = String(values['发现时间'] ?? '').trim()
  if (stamp && parseDateTime(stamp) === null) errors.push('发现时间须写成 2026-12-13 09:30')
  return errors
}

/** 同一条路线上指定物种正在监测的巢穴数量。 */
function monitoredOnRoute(ctx: DomainContext, route: string, species: string): number {
  return ctx.rows('nest').filter((item) => {
    if (cell(item, '物种名称') !== species || cell(item, 'status') !== '已监测') return false
    const point = findBy(ctx.rows('point'), '点位编号', cell(item, '点位编号'))
    return point ? cell(point, '所属路线') === route : false
  }).length
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '巢穴编号')
  const point = cell(row, '点位编号')
  const species = cell(row, '物种名称')
  if (action === '确认巢穴') {
    const identified = ctx
      .rows('species')
      .some((item) => cell(item, '物种名称') === species && cell(item, 'status') === '已鉴定')
    if (!identified) return `还没有任何已鉴定的${species}记录，巢穴不能确认`
    return ''
  }
  if (action === '开始监测') {
    const pointRow = findBy(ctx.rows('point'), '点位编号', point)
    const route = pointRow ? cell(pointRow, '所属路线') : ''
    const current = monitoredOnRoute(ctx, route, species)
    if (current >= MONITOR_LIMIT) {
      return `路线 ${route} 上已有 ${current} 个${species}巢穴在监测，超过 ${MONITOR_LIMIT} 个的上限`
    }
    return ''
  }
  if (action === '标记废弃') {
    if (cell(row, '备注').length < 4) return `巢穴 ${code} 标记废弃必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '巢穴编号')
  const point = cell(row, '点位编号')
  if (action === '确认巢穴') {
    outcome.notes.push(`巢穴 ${code} 已确认`)
    return outcome
  }
  if (action === '开始监测') {
    outcome.self['监测开始'] = ctx.today
    outcome.patches.push({
      module: 'point',
      match: { 点位编号: point },
      matchIn: { field: 'status', values: ['待确认', '已确认'] },
      changes: { status: '已复测', 备注: `巢穴 ${code} 纳入监测，点位转入复测观察` },
      reason: '有巢穴进入监测的点位需要按复测频次继续观察',
    })
    outcome.notes.push(`点位 ${point} 已转入复测观察`)
    return outcome
  }
  if (action === '标记废弃') {
    const stillMonitored = ctx
      .rows('nest')
      .filter((item) => cell(item, '点位编号') === point && cell(item, 'status') === '已监测')
    const pointRow = findBy(ctx.rows('point'), '点位编号', point)
    if (!stillMonitored.length && pointRow && cell(pointRow, 'status') === '已复测') {
      outcome.patches.push({
        module: 'point',
        match: { 点位编号: point },
        matchIn: { field: 'status', values: ['已复测'] },
        changes: { status: '已确认', 备注: '点位已无在监测巢穴，回到常规观察' },
        reason: '点位上最后一个监测巢穴废弃后，不再需要复测频次',
      })
      outcome.notes.push(`点位 ${point} 已回到常规观察`)
    }
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['监测开始'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '巢穴编号')
  const sameSpecies = countWhere(
    ctx.rows('species'),
    (item) => cell(item, '物种名称') === cell(row, '物种名称') && cell(item, 'status') === '已鉴定',
  )
  return `点位 ${cell(row, '点位编号')} · 巢穴 ${code} · 已鉴定同种记录 ${sameSpecies} 条`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    monitoring: countWhere(rows, (row) => cell(row, 'status') === '已监测'),
    waitingConfirm: countWhere(rows, (row) => cell(row, 'status') === '待确认'),
  }
}
