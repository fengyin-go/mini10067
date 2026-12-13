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
  onDuty,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'gear'
export const ENTITY = '物资'
export const NAME = '物资携带'
export const OPERATION_TERM = '领用物资'
export const FIELDS = ['物资编号', '物资名称', '携带数量', '领用时间', '归还时间', '领用人', '备注']
export const REQUIRED_FIELDS = ['物资编号', '物资名称', '携带数量', '领用人']
export const STATUS_ORDER = ['待领用', '已领用', '已归还', '已损耗']
export const ACTION_RULES: Record<string, string> = { 领用物资: '已领用', 归还物资: '已归还', 登记损耗: '已损耗' }
export const ARTIFACT = '物资领用台账'
/** 单个巡护员同时带在身上的物资件数上限。 */
export const CARRY_LIMIT = 5

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['物资编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('物资编号须形如 GEAR-0001')
  if (code && findBy(ctx.rows('gear'), '物资编号', code)) errors.push(`物资编号 ${code} 已存在，不能重复登记`)
  const amount = String(values['携带数量'] ?? '').trim()
  if (amount && !isIntegerText(amount)) errors.push('携带数量须填写整数')
  else if (amount && (Number(amount) < 1 || Number(amount) > 99)) errors.push('携带数量须在 1 到 99 之间')
  const holder = String(values['领用人'] ?? '').trim()
  if (holder && !onDuty(ctx, holder)) errors.push(`领用人 ${holder} 当前不在岗`)
  const taken = String(values['领用时间'] ?? '').trim()
  if (taken && parseDateTime(taken) === null) errors.push('领用时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '物资编号')
  const holder = cell(row, '领用人')
  if (action === '领用物资') {
    if (!onDuty(ctx, holder)) return `领用人 ${holder} 已不在岗，物资不能领出`
    const handover = ctx
      .rows('shift')
      .filter((item) => (cell(item, '交班人') === holder || cell(item, '接班人') === holder) && cell(item, 'status') === '已交接')
    if (handover.length) return `${holder} 还有在途交接单 ${cell(handover[0], '交接单号')}，交接完成前不能领用物资`
    const carried = ctx
      .rows('gear')
      .filter((item) => cell(item, '领用人') === holder && cell(item, 'status') === '已领用')
      .reduce((sum, item) => sum + (Number(cell(item, '携带数量')) || 0), 0)
    if (carried + (Number(cell(row, '携带数量')) || 0) > CARRY_LIMIT) {
      return `${holder} 已携带 ${carried} 件，加上本次将超过 ${CARRY_LIMIT} 件上限`
    }
    return ''
  }
  if (action === '归还物资') {
    const taken = parseDateTime(cell(row, '领用时间'))
    const now = parseDateTime(ctx.now)
    if (taken !== null && now !== null && now < taken) return '归还时间早于领用时间，物资不能归还'
    return ''
  }
  if (action === '登记损耗') {
    if (cell(row, '备注').length < 4) return `物资 ${code} 登记损耗必须写明损耗原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '物资编号')
  if (action === '领用物资') {
    outcome.self['领用时间'] = cell(row, '领用时间') || ctx.now
    outcome.notes.push(`物资 ${code} 已由 ${cell(row, '领用人')} 领出`)
    return outcome
  }
  if (action === '归还物资') {
    outcome.self['归还时间'] = ctx.now
    outcome.notes.push(`物资 ${code} 已归还`)
    return outcome
  }
  if (action === '登记损耗') {
    const incidentCode = nextCode(ctx.rows('incident'), '异常编号', 'INCI')
    outcome.creates.push({
      module: 'incident',
      values: {
        异常编号: incidentCode,
        点位编号: '',
        异常类型: '设备故障',
        严重程度: '一般',
        上报人: cell(row, '领用人'),
        上报时间: ctx.now,
        备注: `物资 ${code} 损耗：${cell(row, '备注')}`,
        来源记录: code,
      },
      dedupe: ['来源记录'],
      reason: '物资损耗属于设备故障，需要一条可追责的异常记录',
    })
    outcome.self['归还时间'] = ctx.now
    outcome.notes.push(`已生成设备故障异常 ${incidentCode}`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['归还时间'] = cell(row, '归还时间') || ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '物资编号')
  const incident = ctx.rows('incident').find((item) => cell(item, '来源记录') === code)
  const tail = incident ? `关联异常 ${cell(incident, '异常编号')}（${cell(incident, 'status')}）` : '无关联异常'
  return `领用人 ${cell(row, '领用人')} · 携带 ${cell(row, '携带数量')} 件 · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const carried = rows
    .filter((row) => cell(row, 'status') === '已领用')
    .reduce((sum, row) => sum + (Number(cell(row, '携带数量')) || 0), 0)
  return {
    ...base,
    carriedPieces: carried,
    lostPieces: rows
      .filter((row) => cell(row, 'status') === '已损耗')
      .reduce((sum, row) => sum + (Number(cell(row, '携带数量')) || 0), 0),
  }
}
