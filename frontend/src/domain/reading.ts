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

export const MODULE = 'reading'
export const ENTITY = '环境读数'
export const NAME = '环境读数'
export const OPERATION_TERM = '标记超限'
export const FIELDS = ['读数编号', '点位编号', '气温数值', '湿度数值', '采集时间', '记录人', '备注']
export const REQUIRED_FIELDS = ['读数编号', '点位编号', '气温数值', '湿度数值', '采集时间', '记录人']
export const STATUS_ORDER = ['待确认', '已确认', '已超限', '已丢弃']
export const ACTION_RULES: Record<string, string> = { 确认读数: '已确认', 标记超限: '已超限', 丢弃读数: '已丢弃' }
export const ARTIFACT = '超限读数复测清单'
/** 读数可接受区间；落在区间外必须走标记超限并触发复测。 */
export const TEMPERATURE_RANGE: [number, number] = [-20, 38]
export const HUMIDITY_RANGE: [number, number] = [10, 95]
/** 越界幅度达到该值时按紧急上报。 */
export const URGENT_TEMPERATURE_GAP = 10
export const URGENT_HUMIDITY_GAP = 20

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['读数编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('读数编号须形如 READ-0001')
  if (code && findBy(ctx.rows('reading'), '读数编号', code)) errors.push(`读数编号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointUsable(ctx, point)) errors.push(`点位 ${point} 尚未确认或已废弃，不能挂读数`)
  const temperature = String(values['气温数值'] ?? '').trim()
  if (temperature && !isNumberText(temperature)) errors.push('气温数值须填写数字')
  else if (temperature && (Number(temperature) < -40 || Number(temperature) > 50)) errors.push('气温数值须在 -40 到 50 度之间')
  const humidity = String(values['湿度数值'] ?? '').trim()
  if (humidity && !isNumberText(humidity)) errors.push('湿度数值须填写数字')
  else if (humidity && (Number(humidity) < 0 || Number(humidity) > 100)) errors.push('湿度数值须在 0 到 100 之间')
  const stamp = String(values['采集时间'] ?? '').trim()
  if (stamp && parseDateTime(stamp) === null) errors.push('采集时间须写成 2026-12-13 09:30')
  return errors
}

/** 读数越界项；没有越界返回空数组。 */
export function breaches(row: EntryRow): string[] {
  const items: string[] = []
  const temperature = numberOf(row, '气温数值')
  const humidity = numberOf(row, '湿度数值')
  if (Number.isFinite(temperature) && (temperature < TEMPERATURE_RANGE[0] || temperature > TEMPERATURE_RANGE[1])) {
    items.push('气温')
  }
  if (Number.isFinite(humidity) && (humidity < HUMIDITY_RANGE[0] || humidity > HUMIDITY_RANGE[1])) {
    items.push('湿度')
  }
  return items
}

export function guard(row: EntryRow, action: string, _ctx: DomainContext): string {
  if (action === '确认读数') {
    const items = breaches(row)
    if (items.length) return `${items.join('、')}越界，不能直接确认，必须标记超限`
    return ''
  }
  if (action === '标记超限') {
    if (!breaches(row).length) return '读数在可接受区间内，不能标记超限'
    return ''
  }
  if (action === '丢弃读数') {
    if (cell(row, '备注').length < 4) return '丢弃读数必须写明原因'
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '读数编号')
  if (action === '确认读数') {
    outcome.notes.push(`读数 ${code} 已确认`)
    return outcome
  }
  if (action === '标记超限') {
    const items = breaches(row)
    const temperature = numberOf(row, '气温数值')
    const humidity = numberOf(row, '湿度数值')
    const gap = Math.max(
      TEMPERATURE_RANGE[0] - temperature,
      temperature - TEMPERATURE_RANGE[1],
      HUMIDITY_RANGE[0] - humidity,
      humidity - HUMIDITY_RANGE[1],
      0,
    )
    const urgent = gap >= URGENT_TEMPERATURE_GAP || (items.includes('湿度') && gap >= URGENT_HUMIDITY_GAP)
    const incidentCode = nextCode(ctx.rows('incident'), '异常编号', 'INCI')
    outcome.self['越界项'] = items.join('、')
    outcome.creates.push({
      module: 'incident',
      values: {
        异常编号: incidentCode,
        点位编号: cell(row, '点位编号'),
        异常类型: '读数超限',
        严重程度: urgent ? '紧急' : '关注',
        上报人: cell(row, '记录人'),
        上报时间: cell(row, '采集时间'),
        备注: `读数 ${code} 的${items.join('、')}越界，需复测`,
        来源记录: code,
      },
      dedupe: ['来源记录'],
      reason: '越界读数必须生成复测异常，否则现场不会有人回头补测',
    })
    outcome.notes.push(`已生成${urgent ? '紧急' : '关注'}级异常 ${incidentCode}`)
    return outcome
  }
  if (action === '丢弃读数') {
    outcome.notes.push(`读数 ${code} 已丢弃`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['越界项'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '读数编号')
  const incident = ctx.rows('incident').find((item) => cell(item, '来源记录') === code)
  const tail = incident ? `关联异常 ${cell(incident, '异常编号')}（${cell(incident, 'status')}）` : '无关联异常'
  return `点位 ${cell(row, '点位编号')} · 越界项 ${cell(row, '越界项') || '无'} · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const over = countWhere(rows, (row) => cell(row, 'status') === '已超限')
  const confirmed = rows.filter((row) => cell(row, 'status') === '已确认')
  const temperatures = confirmed.map((row) => numberOf(row, '气温数值')).filter((value) => Number.isFinite(value))
  const mean = temperatures.length ? temperatures.reduce((sum, value) => sum + value, 0) / temperatures.length : 0
  return {
    ...base,
    overRate: rows.length ? round1((over / rows.length) * 100) : 0,
    meanTemperature: round1(mean),
    waitingConfirm: countWhere(rows, (row) => cell(row, 'status') === '待确认'),
  }
}
