import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  hoursBetween,
  isNumberText,
  numberOf,
  onDuty,
  parseDate,
  parseDateTime,
  parseSpan,
  round1,
} from './shared.ts'

export const MODULE = 'track'
export const ENTITY = '轨迹'
export const NAME = '轨迹上传'
export const OPERATION_TERM = '校验轨迹'
export const FIELDS = ['轨迹编号', '路线编号', '开始时间', '结束时间', '里程公里', '上传人', '备注']
export const REQUIRED_FIELDS = ['轨迹编号', '路线编号', '开始时间', '结束时间', '里程公里', '上传人']
export const STATUS_ORDER = ['待上传', '已上传', '已校验', '已丢弃']
export const ACTION_RULES: Record<string, string> = { 上传轨迹: '已上传', 校验轨迹: '已校验', 丢弃轨迹: '已丢弃' }
export const ARTIFACT = '已校验巡护轨迹'
/** 山地徒步的合理均速上限（公里每小时），超出说明轨迹记录有误。 */
export const SPEED_LIMIT = 12
/** 轨迹里程相对路线里程的容许上浮比例。 */
export const MILEAGE_TOLERANCE = 1.2

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 登记轨迹：起止时间必须能算出时长，里程必须是正数。 */
export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['轨迹编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('轨迹编号须形如 TRAC-0001')
  if (code && findBy(ctx.rows('track'), '轨迹编号', code)) errors.push(`轨迹编号 ${code} 已存在，不能重复登记`)
  const route = String(values['路线编号'] ?? '').trim()
  if (route && !findBy(ctx.rows('route'), '路线编号', route)) errors.push(`路线 ${route} 不存在`)
  const start = String(values['开始时间'] ?? '').trim()
  const end = String(values['结束时间'] ?? '').trim()
  if (start && parseDateTime(start) === null) errors.push('开始时间须写成 2026-12-13 09:30')
  if (end && parseDateTime(end) === null) errors.push('结束时间须写成 2026-12-13 09:30')
  if (start && end && hoursBetween(start, end) === null) errors.push('结束时间必须晚于开始时间')
  const mileage = String(values['里程公里'] ?? '').trim()
  if (mileage && !isNumberText(mileage)) errors.push('里程公里须填写数字')
  else if (mileage && Number(mileage) <= 0) errors.push('里程公里必须大于 0')
  const uploader = String(values['上传人'] ?? '').trim()
  if (uploader && !onDuty(ctx, uploader)) errors.push(`上传人 ${uploader} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '轨迹编号')
  const route = cell(row, '路线编号')
  if (action === '上传轨迹') {
    const target = findBy(ctx.rows('route'), '路线编号', route)
    if (!target || cell(target, 'status') !== '已启用') return `路线 ${route} 当前不可进入`
    const endDay = parseDate(cell(row, '结束时间').slice(0, 10))
    const permit = ctx.rows('permit').find((item) => {
      if (cell(item, '路线编号') !== route || cell(item, 'status') !== '已批准') return false
      const span = parseSpan(cell(item, '有效期限'))
      return span !== null && endDay !== null && span[0] <= endDay && endDay <= span[1]
    })
    if (!permit) return `路线 ${route} 在 ${cell(row, '结束时间').slice(0, 10)} 没有覆盖该日的已批准许可`
    return ''
  }
  if (action === '校验轨迹') {
    const target = findBy(ctx.rows('route'), '路线编号', route)
    const routeMileage = target ? numberOf(target, '里程公里') : Number.NaN
    const mileage = numberOf(row, '里程公里')
    if (Number.isFinite(routeMileage) && mileage > routeMileage * MILEAGE_TOLERANCE) {
      return `轨迹里程 ${mileage} 公里超过路线里程 ${routeMileage} 公里的 ${MILEAGE_TOLERANCE} 倍`
    }
    const hours = hoursBetween(cell(row, '开始时间'), cell(row, '结束时间'))
    if (hours === null) return '起止时间无法算出时长，轨迹不能校验'
    if (mileage / hours > SPEED_LIMIT) {
      return `均速 ${round1(mileage / hours)} 公里每小时超过山地徒步上限 ${SPEED_LIMIT}`
    }
    return ''
  }
  if (action === '丢弃轨迹') {
    const reviewed = ctx.rows('summary').some(
      (item) =>
        cell(item, '路线编号') === route &&
        cell(item, '巡护日期') === cell(row, '开始时间').slice(0, 10) &&
        ['已提交', '已审阅'].includes(cell(item, 'status')),
    )
    if (reviewed) return `路线 ${route} 当日小结已提交，轨迹 ${code} 不能再丢弃`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '轨迹编号')
  if (action === '上传轨迹') {
    outcome.self['上传时间'] = ctx.now
    outcome.notes.push(`轨迹 ${code} 已上传，等待里程与速度校验`)
    return outcome
  }
  if (action === '校验轨迹') {
    const hours = hoursBetween(cell(row, '开始时间'), cell(row, '结束时间')) ?? 0
    const mileage = numberOf(row, '里程公里')
    outcome.self['校验里程'] = String(round1(mileage))
    outcome.self['校验均速'] = String(round1(hours > 0 ? mileage / hours : 0))
    outcome.notes.push(`轨迹 ${code} 校验通过，计入巡护里程 ${round1(mileage)} 公里`)
    return outcome
  }
  if (action === '丢弃轨迹') {
    const waiting = ctx
      .rows('draft')
      .filter(
        (item) =>
          cell(item, '关联编号') === code &&
          cell(item, '记录类型') === '轨迹' &&
          ['待补传', '补传中'].includes(cell(item, 'status')),
      )
    if (waiting.length) {
      outcome.patches.push({
        module: 'draft',
        match: { 关联编号: code, 记录类型: '轨迹' },
        matchIn: { field: 'status', values: ['待补传', '补传中'] },
        changes: { status: '已丢弃', 备注: `随轨迹 ${code} 丢弃而作废` },
        reason: '轨迹作废后，来源草稿不应再补传',
      })
      outcome.notes.push(`已连带丢弃 ${waiting.length} 份来源草稿`)
    }
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['上传时间'] = ''
  row['校验里程'] = ''
  row['校验均速'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const hours = hoursBetween(cell(row, '开始时间'), cell(row, '结束时间'))
  const mileage = numberOf(row, '里程公里')
  const speed = hours && hours > 0 ? round1(mileage / hours) : 0
  const route = findBy(ctx.rows('route'), '路线编号', cell(row, '路线编号'))
  return `路线 ${cell(row, '路线编号')}（${route ? cell(route, '路线名称') : '未知'}）· 用时 ${hours === null ? '未知' : round1(hours)} 小时 · 均速 ${speed}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const verified = rows.filter((row) => cell(row, 'status') === '已校验')
  const mileage = verified.reduce((sum, row) => sum + (numberOf(row, '里程公里') || 0), 0)
  const overspeed = rows.filter((row) => {
    if (cell(row, 'status') !== '已上传') return false
    const hours = hoursBetween(cell(row, '开始时间'), cell(row, '结束时间'))
    const value = numberOf(row, '里程公里')
    return hours !== null && hours > 0 && value / hours > SPEED_LIMIT
  }).length
  return {
    ...base,
    verifiedMileage: round1(mileage),
    overspeedWaiting: overspeed,
    verifiedCount: countWhere(rows, (row) => cell(row, 'status') === '已校验'),
  }
}
