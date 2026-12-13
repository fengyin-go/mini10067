import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isNumberText,
  nextCode,
  numberOf,
  parseDateTime,
  pointUsable,
  round1,
} from './shared.ts'

export const MODULE = 'plot'
export const ENTITY = '样方'
export const NAME = '样方记录'
export const OPERATION_TERM = '提交样方'
export const FIELDS = ['样方编号', '点位编号', '样方面积', '植被盖度', '记录时间', '记录人', '备注']
export const REQUIRED_FIELDS = ['样方编号', '点位编号', '样方面积', '植被盖度', '记录时间', '记录人']
export const STATUS_ORDER = ['草稿', '已提交', '已复核', '已退回']
export const ACTION_RULES: Record<string, string> = { 提交样方: '已提交', 复核样方: '已复核', 退回样方: '已退回' }
export const ARTIFACT = '已复核样方数据'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 登记样方：面积与盖度必须是可统计的数值，样方只能挂在可用的点位上。 */
export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['样方编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('样方编号须形如 PLOT-0001')
  if (code && findBy(ctx.rows('plot'), '样方编号', code)) errors.push(`样方编号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointUsable(ctx, point)) errors.push(`点位 ${point} 尚未确认或已废弃，不能挂样方`)
  const area = String(values['样方面积'] ?? '').trim()
  if (area && !isNumberText(area)) errors.push('样方面积须填写数字')
  else if (area && (Number(area) < 1 || Number(area) > 100)) errors.push('样方面积须在 1 到 100 平方米之间')
  const cover = String(values['植被盖度'] ?? '').trim()
  if (cover && !isNumberText(cover)) errors.push('植被盖度须填写数字')
  else if (cover && (Number(cover) < 0 || Number(cover) > 100)) errors.push('植被盖度须在 0 到 100 之间')
  const stamp = String(values['记录时间'] ?? '').trim()
  if (stamp && parseDateTime(stamp) === null) errors.push('记录时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '样方编号')
  const point = cell(row, '点位编号')
  if (action === '提交样方') {
    if (!pointUsable(ctx, point)) return `点位 ${point} 尚未确认或已废弃，样方不能提交`
    const stamp = parseDateTime(cell(row, '记录时间'))
    const now = parseDateTime(ctx.now)
    if (stamp !== null && now !== null && stamp > now) return '记录时间晚于当前时间，样方不能提交'
    const twin = ctx
      .rows('plot')
      .filter((item) => cell(item, '样方编号') === code && ['已提交', '已复核'].includes(cell(item, 'status')))
    if (twin.length) return `样方 ${code} 已在流转中，重复提交不会产生第二份`
    return ''
  }
  if (action === '复核样方') {
    if (cell(row, '记录人') === ctx.actor) return '记录人不能复核自己登记的样方'
    return ''
  }
  if (action === '退回样方') {
    if (cell(row, '备注').length < 6) return '退回样方必须写明退回原因'
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '样方编号')
  const point = cell(row, '点位编号')
  if (action === '提交样方') {
    outcome.self['提交批次'] = `B-${ctx.today}`
    outcome.notes.push(`样方 ${code} 已进入复核队列`)
    return outcome
  }
  if (action === '复核样方') {
    outcome.self['复核人'] = ctx.actor
    const siblings = ctx.rows('plot').filter((item) => cell(item, '点位编号') === point)
    const open = siblings.filter(
      (item) => cell(item, '样方编号') !== code && ['草稿', '已提交', '已退回'].includes(cell(item, 'status')),
    )
    if (open.length === 0) {
      outcome.patches.push({
        module: 'point',
        match: { 点位编号: point },
        changes: { status: '已复测', 备注: `点位样方全部复核完成（${siblings.length} 个）` },
        reason: '点位下全部样方复核通过后，该点位进入复测观察',
      })
      outcome.notes.push(`点位 ${point} 的样方全部复核完成，已转为已复测`)
    }
    return outcome
  }
  if (action === '退回样方') {
    outcome.creates.push({
      module: 'draft',
      values: {
        草稿编号: nextCode(ctx.rows('draft'), '草稿编号', 'DRAF'),
        记录类型: '样方',
        关联编号: code,
        保存时间: ctx.now,
        补传状态: '待补传',
        保存人: cell(row, '记录人'),
        备注: `样方 ${code} 被退回：${cell(row, '备注')}`,
        补传内容: `样方编号=${code}；点位编号=${point}；样方面积=${cell(row, '样方面积')}；植被盖度=${cell(row, '植被盖度')}`,
      },
      dedupe: ['关联编号', '记录类型'],
      reason: '被退回的样方需要记录人离线修订后重新补传',
    })
    outcome.notes.push(`已为记录人 ${cell(row, '记录人')} 生成待补传草稿`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['复核人'] = ''
  row['提交批次'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const point = cell(row, '点位编号')
  const route = findBy(ctx.rows('point'), '点位编号', point)
  const reviewed = countWhere(
    ctx.rows('plot'),
    (item) => cell(item, '点位编号') === point && cell(item, 'status') === '已复核',
  )
  return `点位 ${point}（路线 ${route ? cell(route, '所属路线') : '未知'}）· 该点位已复核样方 ${reviewed} 个`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const reviewed = rows.filter((row) => cell(row, 'status') === '已复核')
  const covers = reviewed.map((row) => numberOf(row, '植被盖度')).filter((value) => Number.isFinite(value))
  const mean = covers.length ? covers.reduce((sum, value) => sum + value, 0) / covers.length : 0
  return {
    ...base,
    reviewedCover: round1(mean),
    waitingReview: countWhere(rows, (row) => cell(row, 'status') === '已提交'),
  }
}
