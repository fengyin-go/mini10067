import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  nextCode,
  pointExists,
} from './shared.ts'

export const MODULE = 'water'
export const ENTITY = '水源'
export const NAME = '水源记录'
export const OPERATION_TERM = '标记污染'
export const FIELDS = ['水源编号', '点位编号', '水源类型', '水量描述', '水质状况', '记录人', '备注']
export const REQUIRED_FIELDS = ['水源编号', '点位编号', '水源类型', '水量描述', '水质状况', '记录人']
export const STATUS_ORDER = ['待确认', '已确认', '已干涸', '已污染']
export const ACTION_RULES: Record<string, string> = { 确认水源: '已确认', 标记干涸: '已干涸', 标记污染: '已污染' }
export const ARTIFACT = '水源水质结论'
export const WATER_TYPES = ['溪流', '泉眼', '池塘', '雨水坑', '沼泽']
export const VOLUME_STATES = ['丰沛', '正常', '偏少', '干涸']
export const QUALITY_STATES = ['清澈', '浑浊', '异味', '油膜']
export const POLLUTED_QUALITY = ['异味', '油膜']
export const DRY_VOLUME = ['干涸', '偏少']

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['水源编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('水源编号须形如 WATE-0001')
  if (code && findBy(ctx.rows('water'), '水源编号', code)) errors.push(`水源编号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointExists(ctx, point)) errors.push(`点位 ${point} 不存在`)
  const kind = String(values['水源类型'] ?? '').trim()
  if (kind && !WATER_TYPES.includes(kind)) errors.push(`水源类型须为 ${WATER_TYPES.join('、')} 之一`)
  const volume = String(values['水量描述'] ?? '').trim()
  if (volume && !VOLUME_STATES.includes(volume)) errors.push(`水量描述须为 ${VOLUME_STATES.join('、')} 之一`)
  const quality = String(values['水质状况'] ?? '').trim()
  if (quality && !QUALITY_STATES.includes(quality)) errors.push(`水质状况须为 ${QUALITY_STATES.join('、')} 之一`)
  return errors
}

export function guard(row: EntryRow, action: string, _ctx: DomainContext): string {
  const quality = cell(row, '水质状况')
  const volume = cell(row, '水量描述')
  if (action === '确认水源') {
    if (POLLUTED_QUALITY.includes(quality)) return `水质状况为${quality}，必须走标记污染并上报`
    if (volume === '干涸') return '水量描述为干涸，必须走标记干涸'
    return ''
  }
  if (action === '标记干涸') {
    if (!DRY_VOLUME.includes(volume)) return `水量描述为${volume}，不能标记干涸`
    return ''
  }
  if (action === '标记污染') {
    if (!POLLUTED_QUALITY.includes(quality)) return `水质状况为${quality}，不能标记污染`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '水源编号')
  if (action === '确认水源') {
    outcome.notes.push(`水源 ${code} 已确认`)
    return outcome
  }
  if (action === '标记干涸') {
    const incidentCode = nextCode(ctx.rows('incident'), '异常编号', 'INCI')
    outcome.creates.push({
      module: 'incident',
      values: {
        异常编号: incidentCode,
        点位编号: cell(row, '点位编号'),
        异常类型: '水源干涸',
        严重程度: '一般',
        上报人: cell(row, '记录人'),
        上报时间: ctx.now,
        备注: `水源 ${code} 水量为${cell(row, '水量描述')}，需重新踏勘`,
        来源记录: code,
      },
      dedupe: ['来源记录'],
      reason: '水源干涸会改变动物活动范围，需要一条踏勘异常',
    })
    outcome.notes.push(`已生成水源干涸异常 ${incidentCode}`)
    return outcome
  }
  if (action === '标记污染') {
    const quality = cell(row, '水质状况')
    const incidentCode = nextCode(ctx.rows('incident'), '异常编号', 'INCI')
    outcome.creates.push({
      module: 'incident',
      values: {
        异常编号: incidentCode,
        点位编号: cell(row, '点位编号'),
        异常类型: '水源污染',
        严重程度: quality === '油膜' ? '紧急' : '关注',
        上报人: cell(row, '记录人'),
        上报时间: ctx.now,
        备注: `水源 ${code} 水质为${quality}，立即上报`,
        来源记录: code,
      },
      dedupe: ['来源记录'],
      reason: '污染水源必须立即形成异常单，否则下游取水会继续使用',
    })
    outcome.notes.push(`已生成${quality === '油膜' ? '紧急' : '关注'}级污染异常 ${incidentCode}`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['上报异常'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '水源编号')
  const incident = ctx.rows('incident').find((item) => cell(item, '来源记录') === code)
  const tail = incident ? `关联异常 ${cell(incident, '异常编号')}（${cell(incident, 'status')}）` : '无关联异常'
  return `点位 ${cell(row, '点位编号')} · 水质 ${cell(row, '水质状况')} · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    pollutedRate: rows.length ? Math.round((countWhere(rows, (row) => cell(row, 'status') === '已污染') / rows.length) * 100) : 0,
    dryRate: rows.length ? Math.round((countWhere(rows, (row) => cell(row, 'status') === '已干涸') / rows.length) * 100) : 0,
    waitingConfirm: countWhere(rows, (row) => cell(row, 'status') === '待确认'),
  }
}
