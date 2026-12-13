import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isIntegerText,
  nextCode,
  numberOf,
  parseDate,
  round1,
} from './shared.ts'

export const MODULE = 'summary'
export const ENTITY = '小结'
export const NAME = '巡护小结'
export const OPERATION_TERM = '提交小结'
export const FIELDS = ['小结编号', '路线编号', '巡护日期', '发现数量', '处置数量', '撰写人', '备注']
export const REQUIRED_FIELDS = ['小结编号', '路线编号', '巡护日期', '撰写人']
export const STATUS_ORDER = ['草稿', '已提交', '已审阅', '已退回']
export const ACTION_RULES: Record<string, string> = { 提交小结: '已提交', 审阅小结: '已审阅', 退回小结: '已退回' }
export const ARTIFACT = '巡护小结口径'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export type DerivedCounts = {
  found: number
  handled: number
  mileage: number
  verifiedTracks: number
}

/** 该路线上的点位编号集合。 */
function routePoints(ctx: DomainContext, route: string): Set<string> {
  return new Set(
    ctx
      .rows('point')
      .filter((item) => cell(item, '所属路线') === route)
      .map((item) => cell(item, '点位编号')),
  )
}

function sameDay(value: string, date: string): boolean {
  return value.slice(0, 10) === date
}

/** 按台账重新推导某条路线某一天的小结口径。 */
export function deriveCounts(ctx: DomainContext, route: string, date: string): DerivedCounts {
  const points = routePoints(ctx, route)
  const found =
    countWhere(ctx.rows('species'), (item) => points.has(cell(item, '点位编号')) && cell(item, 'status') === '已鉴定') +
    countWhere(
      ctx.rows('plot'),
      (item) =>
        points.has(cell(item, '点位编号')) &&
        cell(item, 'status') === '已复核' &&
        sameDay(cell(item, '记录时间'), date),
    ) +
    countWhere(ctx.rows('sign'), (item) => points.has(cell(item, '点位编号')) && cell(item, 'status') === '已关联') +
    countWhere(
      ctx.rows('nest'),
      (item) => points.has(cell(item, '点位编号')) && ['已确认', '已监测'].includes(cell(item, 'status')),
    )
  const handled =
    countWhere(
      ctx.rows('hazard'),
      (item) =>
        points.has(cell(item, '点位编号')) &&
        cell(item, 'status') === '已排除' &&
        sameDay(cell(item, '发现时间'), date),
    ) +
    countWhere(
      ctx.rows('incident'),
      (item) =>
        points.has(cell(item, '点位编号')) &&
        cell(item, 'status') === '已闭环' &&
        sameDay(cell(item, '上报时间'), date),
    ) +
    countWhere(
      ctx.rows('facility'),
      (item) =>
        points.has(cell(item, '点位编号')) &&
        cell(item, 'status') === '已完成' &&
        sameDay(cell(item, '维护时间'), date),
    )
  const verified = ctx
    .rows('track')
    .filter(
      (item) =>
        cell(item, '路线编号') === route &&
        cell(item, 'status') === '已校验' &&
        sameDay(cell(item, '开始时间'), date),
    )
  const mileage = verified.reduce((sum, item) => sum + (numberOf(item, '里程公里') || 0), 0)
  return { found, handled, mileage: round1(mileage), verifiedTracks: verified.length }
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['小结编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('小结编号须形如 SUMM-0001')
  if (code && findBy(ctx.rows('summary'), '小结编号', code)) errors.push(`小结编号 ${code} 已存在，不能重复登记`)
  const route = String(values['路线编号'] ?? '').trim()
  if (route && !findBy(ctx.rows('route'), '路线编号', route)) errors.push(`路线 ${route} 不存在`)
  const date = String(values['巡护日期'] ?? '').trim()
  if (date && parseDate(date) === null) errors.push('巡护日期须写成 2026-12-13')
  const writer = String(values['撰写人'] ?? '').trim()
  if (writer && !ctx.rows('member').some((item) => cell(item, '队员姓名') === writer)) {
    errors.push(`撰写人 ${writer} 不在巡护队员名册中`)
  }
  for (const field of ['发现数量', '处置数量']) {
    const value = String(values[field] ?? '').trim()
    if (value && !isIntegerText(value)) errors.push(`${field}须填写整数`)
  }
  if (route && date) {
    const twin = ctx
      .rows('summary')
      .filter(
        (item) =>
          cell(item, '路线编号') === route &&
          cell(item, '巡护日期') === date &&
          ['已提交', '已审阅'].includes(cell(item, 'status')),
      )
    if (twin.length) errors.push(`路线 ${route} 在 ${date} 已有生效小结 ${cell(twin[0], '小结编号')}`)
  }
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '小结编号')
  const route = cell(row, '路线编号')
  const date = cell(row, '巡护日期')
  if (action === '提交小结') {
    const derived = deriveCounts(ctx, route, date)
    if (derived.verifiedTracks === 0) return `路线 ${route} 在 ${date} 没有已校验轨迹，小结不能提交`
    const found = numberOf(row, '发现数量')
    const handled = numberOf(row, '处置数量')
    if (found !== derived.found) {
      return `发现数量 ${cell(row, '发现数量')} 与台账推导 ${derived.found} 不一致`
    }
    if (handled !== derived.handled) {
      return `处置数量 ${cell(row, '处置数量')} 与台账推导 ${derived.handled} 不一致`
    }
    return ''
  }
  if (action === '审阅小结') {
    const writer = cell(row, '撰写人')
    if (ctx.actor === writer) return '撰写人不能审阅自己的小结'
    const supervisor = ctx
      .rows('member')
      .some((item) => cell(item, '队员姓名') === ctx.actor && cell(item, '岗位角色') === '片区负责人')
    if (!supervisor) return `审阅人 ${ctx.actor} 不是片区负责人`
    return ''
  }
  if (action === '退回小结') {
    if (cell(row, '备注').length < 6) return `小结 ${code} 退回必须写明退回原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '小结编号')
  if (action === '提交小结') {
    const derived = deriveCounts(ctx, cell(row, '路线编号'), cell(row, '巡护日期'))
    outcome.self['推导里程'] = String(derived.mileage)
    outcome.self['口径差异'] = '0'
    outcome.self['提交时间'] = ctx.now
    outcome.notes.push(`小结 ${code} 已提交，里程 ${derived.mileage} 公里`)
    return outcome
  }
  if (action === '审阅小结') {
    const exportCode = nextCode(ctx.rows('export'), '导出编号', 'EXPT')
    outcome.creates.push({
      module: 'export',
      values: {
        导出编号: exportCode,
        导出范围: `巡护小结:${code}`,
        导出格式: 'CSV',
        导出时间: '',
        导出人: cell(row, '撰写人'),
        接收对象: ctx.actor,
        备注: `小结 ${code} 审阅通过后生成`,
      },
      dedupe: ['导出范围'],
      reason: '审阅通过的小结必须生成一份可送达的导出记录',
    })
    outcome.self['审阅人'] = ctx.actor
    outcome.self['审阅时间'] = ctx.now
    outcome.notes.push(`已生成小结导出单 ${exportCode}`)
    return outcome
  }
  if (action === '退回小结') {
    outcome.self['口径差异'] = '待修订'
    outcome.notes.push(`小结 ${code} 已退回，撰写人需按台账重新核对`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, ctx: DomainContext): void {
  const route = cell(row, '路线编号')
  const date = cell(row, '巡护日期')
  if (route && date) {
    const derived = deriveCounts(ctx, route, date)
    if (!cell(row, '发现数量')) row['发现数量'] = String(derived.found)
    if (!cell(row, '处置数量')) row['处置数量'] = String(derived.handled)
    row['推导里程'] = String(derived.mileage)
  } else {
    row['推导里程'] = '0'
  }
  row['口径差异'] = ''
  row['提交时间'] = ''
  row['审阅人'] = ''
  row['审阅时间'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const derived = deriveCounts(ctx, cell(row, '路线编号'), cell(row, '巡护日期'))
  return `路线 ${cell(row, '路线编号')} · 台账推导 发现 ${derived.found} / 处置 ${derived.handled} · 里程 ${derived.mileage} 公里`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  let drift = 0
  let mileage = 0
  for (const row of rows) {
    const derived = deriveCounts(ctx, cell(row, '路线编号'), cell(row, '巡护日期'))
    if (['已提交', '已审阅'].includes(cell(row, 'status'))) {
      mileage += derived.mileage
      if (numberOf(row, '发现数量') !== derived.found || numberOf(row, '处置数量') !== derived.handled) drift += 1
    }
  }
  return {
    ...base,
    reviewedMileage: round1(mileage),
    driftedSummaries: drift,
    waitingReview: countWhere(rows, (row) => cell(row, 'status') === '已提交'),
  }
}
