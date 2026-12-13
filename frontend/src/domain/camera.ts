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
  pointExists,
  pointUsable,
} from './shared.ts'

export const MODULE = 'camera'
export const ENTITY = '相机'
export const NAME = '相机陷阱'
export const OPERATION_TERM = '确认回收'
export const FIELDS = ['相机编号', '点位编号', '安装时间', '存储容量', '电池状态', '维护人', '备注']
export const REQUIRED_FIELDS = ['相机编号', '点位编号', '安装时间', '存储容量', '电池状态', '维护人']
export const STATUS_ORDER = ['待安装', '运行中', '待回收', '已回收']
export const ACTION_RULES: Record<string, string> = { 安装相机: '运行中', 标记回收: '待回收', 确认回收: '已回收' }
export const ARTIFACT = '相机回收影像清单'
export const BATTERY_STATES = ['满电', '正常', '偏低', '耗尽']

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 登记相机：必须挂在存在的点位上，电池与容量要能支撑一次完整布设周期。 */
export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['相机编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('相机编号须形如 CAME-0001')
  if (code && findBy(ctx.rows('camera'), '相机编号', code)) errors.push(`相机编号 ${code} 已存在，不能重复登记`)
  const point = String(values['点位编号'] ?? '').trim()
  if (point && !pointExists(ctx, point)) errors.push(`点位 ${point} 不存在`)
  const capacity = String(values['存储容量'] ?? '').trim()
  if (capacity && !isNumberText(capacity)) errors.push('存储容量须填写数字')
  else if (capacity && (Number(capacity) < 8 || Number(capacity) > 512)) errors.push('存储容量须在 8 到 512 GB 之间')
  const battery = String(values['电池状态'] ?? '').trim()
  if (battery && !BATTERY_STATES.includes(battery)) errors.push(`电池状态须为 ${BATTERY_STATES.join('、')} 之一`)
  const installed = String(values['安装时间'] ?? '').trim()
  if (installed && parseDateTime(installed) === null) errors.push('安装时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '相机编号')
  const point = cell(row, '点位编号')
  if (action === '安装相机') {
    const target = findBy(ctx.rows('point'), '点位编号', point)
    if (!target || cell(target, 'status') === '已废弃') return `点位 ${point} 已废弃，不能安装相机`
    if (!pointUsable(ctx, point)) return `点位 ${point} 尚未确认，不能安装相机`
    const running = countWhere(
      ctx.rows('camera'),
      (item) => cell(item, '点位编号') === point && cell(item, 'status') === '运行中',
    )
    if (running >= 2) return `点位 ${point} 已有 ${running} 台运行中相机，超过同点位两台的上限`
    return ''
  }
  if (action === '标记回收') {
    const battery = cell(row, '电池状态')
    if ((battery === '偏低' || battery === '耗尽') && cell(row, '备注').length < 4) {
      return `电池状态为${battery}时必须写明回收原因`
    }
    return ''
  }
  if (action === '确认回收') {
    const pending = ctx
      .rows('export')
      .filter((item) => cell(item, '导出范围') === `相机影像:${code}` && cell(item, 'status') !== '已作废')
    if (pending.length) return `相机 ${code} 已有未作废的影像导出单 ${cell(pending[0], '导出编号')}`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '相机编号')
  if (action === '安装相机') {
    outcome.self['安装日期'] = ctx.today
    outcome.notes.push(`相机 ${code} 已在点位 ${cell(row, '点位编号')} 布设`)
    return outcome
  }
  if (action === '标记回收') {
    outcome.self['回收标记时间'] = ctx.now
    return outcome
  }
  if (action === '确认回收') {
    const exportCode = nextCode(ctx.rows('export'), '导出编号', 'EXPT')
    outcome.self['影像导出'] = exportCode
    outcome.creates.push({
      module: 'export',
      values: {
        导出编号: exportCode,
        导出范围: `相机影像:${code}`,
        导出格式: 'JSON',
        导出时间: '',
        导出人: cell(row, '维护人'),
        接收对象: cell(row, '维护人'),
        备注: `相机 ${code} 回收影像待导出`,
      },
      dedupe: ['导出范围'],
      reason: '相机回收后必须生成一份影像导出单，否则影像无法交接',
    })
    outcome.notes.push(`已生成影像导出单 ${exportCode}`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['安装日期'] = ''
  row['回收标记时间'] = ''
  row['影像导出'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '相机编号')
  const exported = ctx.rows('export').find((item) => cell(item, '导出范围') === `相机影像:${code}`)
  const tail = exported ? `影像导出 ${cell(exported, '导出编号')}（${cell(exported, 'status')}）` : '尚无影像导出单'
  return `点位 ${cell(row, '点位编号')} · 容量 ${cell(row, '存储容量')} GB · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    lowBattery: countWhere(rows, (row) => ['偏低', '耗尽'].includes(cell(row, '电池状态'))),
    pendingImage: countWhere(rows, (row) => cell(row, 'status') === '已回收' && !cell(row, '影像导出')),
    capacityTotal: rows.reduce((sum, row) => sum + (numberOf(row, '存储容量') || 0), 0),
  }
}
