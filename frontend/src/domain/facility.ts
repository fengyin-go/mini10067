import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  nextCode,
  onDuty,
  parseDateTime,
  pointExists,
} from './shared.ts'

export const MODULE = 'facility'
export const ENTITY = '维护单'
export const NAME = '设施维护'
export const OPERATION_TERM = '完成维护'
export const FIELDS = ['维护单号', '点位编号', '设施名称', '维护内容', '维护时间', '维护人', '备注']
export const REQUIRED_FIELDS = ['维护单号', '点位编号', '设施名称', '维护内容', '维护时间', '维护人']
export const STATUS_ORDER = ['待维护', '维护中', '已完成', '已转出']
export const ACTION_RULES: Record<string, string> = { 开始维护: '维护中', 完成维护: '已完成', 转出维护: '已转出' }
export const ARTIFACT = '设施维护结论'
/** 单个维护人同时在手的维护单上限。 */
export const WORK_LIMIT = 3

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['维护单号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('维护单号须形如 FACI-0001')
  if (code && findBy(ctx.rows('facility'), '维护单号', code)) errors.push(`维护单号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointExists(ctx, point)) errors.push(`点位 ${point} 不存在`)
  const content = String(values['维护内容'] ?? '').trim()
  if (content && content.length < 4) errors.push('维护内容至少写 4 个字')
  const stamp = String(values['维护时间'] ?? '').trim()
  if (stamp && parseDateTime(stamp) === null) errors.push('维护时间须写成 2026-12-13 09:30')
  const keeper = String(values['维护人'] ?? '').trim()
  if (keeper && !onDuty(ctx, keeper)) errors.push(`维护人 ${keeper} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '维护单号')
  const keeper = cell(row, '维护人')
  if (action === '开始维护') {
    if (!onDuty(ctx, keeper)) return `维护人 ${keeper} 已不在岗，维护单不能开工`
    const active = countWhere(
      ctx.rows('facility'),
      (item) => cell(item, '维护人') === keeper && cell(item, 'status') === '维护中',
    )
    if (active >= WORK_LIMIT) return `${keeper} 已有 ${active} 张维护单在手上，超过 ${WORK_LIMIT} 张的上限`
    return ''
  }
  if (action === '完成维护') {
    if (cell(row, '备注').length < 6) return `维护单 ${code} 完成必须写明完成结论`
    return ''
  }
  if (action === '转出维护') {
    if (!cell(row, '转出对象')) return '转出维护必须先写明转出对象'
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '维护单号')
  const point = cell(row, '点位编号')
  if (action === '开始维护') {
    outcome.notes.push(`维护单 ${code} 已开工`)
    return outcome
  }
  if (action === '完成维护') {
    outcome.self['完成时间'] = ctx.now
    const weak = ctx
      .rows('camera')
      .filter((item) => cell(item, '点位编号') === point && ['偏低', '耗尽'].includes(cell(item, '电池状态')))
    if (weak.length) {
      outcome.patches.push({
        module: 'camera',
        match: { 点位编号: point },
        matchIn: { field: '电池状态', values: ['偏低', '耗尽'] },
        changes: { 电池状态: '正常', 备注: `随维护单 ${code} 完成更换电池` },
        reason: '现场维护完成后同一点位的相机电池应恢复可用',
      })
      outcome.notes.push(`已恢复 ${weak.length} 台相机的电池状态`)
    }
    return outcome
  }
  if (action === '转出维护') {
    const hazardCode = nextCode(ctx.rows('hazard'), '隐患编号', 'HAZA')
    outcome.creates.push({
      module: 'hazard',
      values: {
        隐患编号: hazardCode,
        点位编号: point,
        隐患类型: '设施损坏',
        影响范围: `${cell(row, '设施名称')}所在区域`,
        发现时间: cell(row, '维护时间'),
        记录人: cell(row, '维护人'),
        备注: `维护单 ${code} 转出给${cell(row, '转出对象')}`,
        来源记录: code,
      },
      dedupe: ['来源记录'],
      reason: '本片区无法处理的设施损坏必须进入隐患台账，由外部力量排除',
    })
    outcome.self['转出隐患'] = hazardCode
    outcome.notes.push(`已生成隐患 ${hazardCode}`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['转出对象'] = cell(row, '转出对象') || ''
  row['完成时间'] = ''
  row['转出隐患'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '维护单号')
  const hazard = ctx.rows('hazard').find((item) => cell(item, '来源记录') === code)
  const tail = hazard ? `转出隐患 ${cell(hazard, '隐患编号')}（${cell(hazard, 'status')}）` : '未转出'
  return `点位 ${cell(row, '点位编号')} · 维护人 ${cell(row, '维护人')} · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    waiting: countWhere(rows, (row) => cell(row, 'status') === '待维护'),
    transferredRate: rows.length
      ? Math.round((countWhere(rows, (row) => cell(row, 'status') === '已转出') / rows.length) * 100)
      : 0,
  }
}
