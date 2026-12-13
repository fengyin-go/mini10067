import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  digestOf,
  emptyOutcome,
  findBy,
  onDuty,
} from './shared.ts'

export const MODULE = 'export'
export const ENTITY = '导出记录'
export const NAME = '导出记录'
export const OPERATION_TERM = '执行导出'
export const FIELDS = ['导出编号', '导出范围', '导出格式', '导出时间', '导出人', '接收对象', '备注']
export const REQUIRED_FIELDS = ['导出编号', '导出范围', '导出格式', '导出人', '接收对象']
export const STATUS_ORDER = ['待导出', '已导出', '已送达', '已作废']
export const ACTION_RULES: Record<string, string> = { 执行导出: '已导出', 确认送达: '已送达', 作废导出: '已作废' }
export const ARTIFACT = '冻结导出快照'
export const FORMATS = ['CSV', 'JSON']

/** 导出范围到落地模块与编号字段的对应关系。 */
export const SCOPE_TARGETS: Record<string, { module: string; codeField: string; ready: string[] }> = {
  点位: { module: 'point', codeField: '点位编号', ready: ['已确认', '已复测'] },
  样方: { module: 'plot', codeField: '样方编号', ready: ['已复核'] },
  物种: { module: 'species', codeField: '记录编号', ready: ['已鉴定'] },
  痕迹: { module: 'sign', codeField: '痕迹编号', ready: ['已核对', '已关联'] },
  水源: { module: 'water', codeField: '水源编号', ready: ['已确认'] },
  隐患: { module: 'hazard', codeField: '隐患编号', ready: ['已排除'] },
  环境读数: { module: 'reading', codeField: '读数编号', ready: ['已确认'] },
  轨迹: { module: 'track', codeField: '轨迹编号', ready: ['已校验'] },
  相机影像: { module: 'camera', codeField: '相机编号', ready: ['已回收'] },
  巡护小结: { module: 'summary', codeField: '小结编号', ready: ['已审阅'] },
}

const SCOPE_RE = new RegExp(`^(${Object.keys(SCOPE_TARGETS).join('|')}):([A-Z]{4}-\\d{4})$`)

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 解析导出范围；不合法返回 null。 */
export function parseScope(scope: string): { kind: string; code: string } | null {
  const match = SCOPE_RE.exec(String(scope ?? '').trim())
  return match ? { kind: match[1], code: match[2] } : null
}

/** 目标记录的快照文本，剔除每次写入都会变的元字段。 */
export function snapshotOf(row: EntryRow): string[] {
  return Object.keys(row)
    .filter((key) => !['id', '修订版本', '最后写入时间'].includes(key))
    .sort()
    .map((key) => `${key}=${row[key]}`)
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['导出编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('导出编号须形如 EXPT-0001')
  if (code && findBy(ctx.rows('export'), '导出编号', code)) errors.push(`导出编号 ${code} 已存在，不能重复登记`)
  const scope = String(values['导出范围'] ?? '').trim()
  if (scope && !parseScope(scope)) errors.push(`导出范围须写成「样方:PLOT-0001」这类形式，可选类型：${Object.keys(SCOPE_TARGETS).join('、')}`)
  const format = String(values['导出格式'] ?? '').trim()
  if (format && !FORMATS.includes(format)) errors.push(`导出格式须为 ${FORMATS.join('、')} 之一`)
  const owner = String(values['导出人'] ?? '').trim()
  if (owner && !onDuty(ctx, owner)) errors.push(`导出人 ${owner} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const scope = parseScope(cell(row, '导出范围'))
  if (action === '执行导出') {
    if (!scope) return '导出范围无法解析，不能执行导出'
    const target = SCOPE_TARGETS[scope.kind]
    const record = findBy(ctx.rows(target.module), target.codeField, scope.code)
    if (!record) return `${scope.kind} ${scope.code} 不存在，无可导出的内容`
    if (!target.ready.includes(cell(record, 'status'))) {
      return `${scope.kind} ${scope.code} 当前为${cell(record, 'status')}，未达到可导出的状态`
    }
    if (!onDuty(ctx, cell(row, '导出人'))) return `导出人 ${cell(row, '导出人')} 已不在岗，不能执行导出`
    return ''
  }
  if (action === '确认送达') {
    if (!cell(row, '快照摘要')) return '导出单尚未生成快照，不能确认送达'
    return ''
  }
  if (action === '作废导出') {
    if (cell(row, '备注').length < 4) return '作废导出必须写明原因'
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const scope = parseScope(cell(row, '导出范围'))
  if (action === '执行导出' && scope) {
    const target = SCOPE_TARGETS[scope.kind]
    const record = findBy(ctx.rows(target.module), target.codeField, scope.code)
    const values = record ? snapshotOf(record) : []
    outcome.self['导出时间'] = ctx.now
    outcome.self['快照行数'] = String(values.length)
    outcome.self['快照摘要'] = digestOf(values)
    outcome.self['冻结'] = '是'
    outcome.notes.push(`已冻结 ${scope.kind} ${scope.code} 的 ${values.length} 个字段`)
    return outcome
  }
  if (action === '确认送达') {
    outcome.self['送达时间'] = ctx.now
    outcome.notes.push(`导出单 ${cell(row, '导出编号')} 已送达 ${cell(row, '接收对象')}`)
    return outcome
  }
  if (action === '作废导出' && scope && scope.kind === '相机影像') {
    outcome.patches.push({
      module: 'camera',
      match: { 相机编号: scope.code },
      matchIn: { field: 'status', values: ['已回收'] },
      changes: { status: '待回收', 影像导出: '', 备注: `导出单 ${cell(row, '导出编号')} 作废，影像需重新导出` },
      reason: '影像导出作废后，相机必须回到待回收等待重新导出',
    })
    outcome.notes.push(`相机 ${scope.code} 已回到待回收`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['快照行数'] = ''
  row['快照摘要'] = ''
  row['冻结'] = '否'
  row['送达时间'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const scope = parseScope(cell(row, '导出范围'))
  if (!scope) return '导出范围无法解析'
  const target = SCOPE_TARGETS[scope.kind]
  const record = findBy(ctx.rows(target.module), target.codeField, scope.code)
  const current = record ? digestOf(snapshotOf(record)) : ''
  const frozen = cell(row, '快照摘要')
  const tail = frozen ? (frozen === current ? '快照与台账一致' : '快照与台账已不一致') : '尚未生成快照'
  return `范围 ${cell(row, '导出范围')} · ${cell(row, '快照行数') || 0} 个字段 · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    waitingExport: countWhere(rows, (row) => cell(row, 'status') === '待导出'),
    frozen: countWhere(rows, (row) => cell(row, '冻结') === '是'),
    delivered: countWhere(rows, (row) => cell(row, 'status') === '已送达'),
  }
}
