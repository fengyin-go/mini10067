import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'draft'
export const ENTITY = '草稿'
export const NAME = '离线草稿'
export const OPERATION_TERM = '完成补传'
export const FIELDS = ['草稿编号', '记录类型', '关联编号', '保存时间', '补传状态', '保存人', '备注']
export const REQUIRED_FIELDS = ['草稿编号', '记录类型', '关联编号', '保存时间', '保存人']
export const STATUS_ORDER = ['待补传', '补传中', '已补传', '已丢弃']
export const ACTION_RULES: Record<string, string> = { 开始补传: '补传中', 完成补传: '已补传', 丢弃草稿: '已丢弃' }
export const ARTIFACT = '离线补传记录'

/** 草稿类型到落地模块、编号字段与编号前缀的对应关系。 */
export const DRAFT_TARGETS: Record<string, { module: string; codeField: string; prefix: string }> = {
  点位: { module: 'point', codeField: '点位编号', prefix: 'POIN' },
  样方: { module: 'plot', codeField: '样方编号', prefix: 'PLOT' },
  物种: { module: 'species', codeField: '记录编号', prefix: 'SPEC' },
  痕迹: { module: 'sign', codeField: '痕迹编号', prefix: 'SIGN' },
  巢穴: { module: 'nest', codeField: '巢穴编号', prefix: 'NEST' },
  水源: { module: 'water', codeField: '水源编号', prefix: 'WATE' },
  隐患: { module: 'hazard', codeField: '隐患编号', prefix: 'HAZA' },
  环境读数: { module: 'reading', codeField: '读数编号', prefix: 'READ' },
  轨迹: { module: 'track', codeField: '轨迹编号', prefix: 'TRAC' },
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 把「字段名=值；字段名=值」解析成补传内容。 */
export function parsePayload(text: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const part of String(text ?? '').split(/[；;]/)) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    values[part.slice(0, index).trim()] = part.slice(index + 1).trim()
  }
  return values
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['草稿编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('草稿编号须形如 DRAF-0001')
  if (code && findBy(ctx.rows('draft'), '草稿编号', code)) errors.push(`草稿编号 ${code} 已存在，不能重复登记`)
  const kind = String(values['记录类型'] ?? '').trim()
  if (kind && !DRAFT_TARGETS[kind]) errors.push(`记录类型须为 ${Object.keys(DRAFT_TARGETS).join('、')} 之一`)
  const link = String(values['关联编号'] ?? '').trim()
  if (kind && link && !CODE_RE.test(link)) errors.push('关联编号须形如 PLOT-0001')
  if (kind && link && DRAFT_TARGETS[kind] && !link.startsWith(`${DRAFT_TARGETS[kind].prefix}-`)) {
    errors.push(`${kind}类草稿的关联编号须以 ${DRAFT_TARGETS[kind].prefix}- 开头`)
  }
  const saved = String(values['保存时间'] ?? '').trim()
  if (saved && parseDateTime(saved) === null) errors.push('保存时间须写成 2026-12-13 09:30')
  const payload = String(values['补传内容'] ?? '').trim()
  if (!payload) errors.push('缺少必填字段：补传内容')
  else if (kind && DRAFT_TARGETS[kind] && !parsePayload(payload)[DRAFT_TARGETS[kind].codeField]) {
    errors.push(`补传内容必须包含 ${DRAFT_TARGETS[kind].codeField}`)
  }
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const kind = cell(row, '记录类型')
  const target = DRAFT_TARGETS[kind]
  if (action === '开始补传') {
    if (!target) return `记录类型 ${kind || '空'} 无法对应到任何业务模块`
    const payload = parsePayload(cell(row, '补传内容'))
    if (!payload[target.codeField]) return `补传内容缺少 ${target.codeField}，无法定位落地记录`
    if (cell(row, '保存人') !== ctx.actor && !isSupervisor(ctx, ctx.actor)) {
      return `草稿由 ${cell(row, '保存人')} 保存，只有本人或片区负责人可以开始补传`
    }
    return ''
  }
  if (action === '完成补传') {
    if (!target) return `记录类型 ${kind || '空'} 无法对应到任何业务模块`
    const payload = parsePayload(cell(row, '补传内容'))
    if (!payload[target.codeField]) return `补传内容缺少 ${target.codeField}，无法定位落地记录`
    return ''
  }
  if (action === '丢弃草稿') {
    if (cell(row, '备注').length < 4) return '丢弃草稿必须写明原因'
    return ''
  }
  return ''
}

function isSupervisor(ctx: DomainContext, name: string): boolean {
  return ctx
    .rows('member')
    .some((item) => cell(item, '队员姓名') === name && cell(item, '岗位角色') === '片区负责人')
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const kind = cell(row, '记录类型')
  const target = DRAFT_TARGETS[kind]
  const code = cell(row, '草稿编号')
  if (action === '开始补传') {
    outcome.self['补传状态'] = '补传中'
    outcome.self['补传批次'] = `B-${ctx.today}`
    outcome.notes.push(`草稿 ${code} 进入补传队列，批次 B-${ctx.today}`)
    return outcome
  }
  if (action === '完成补传' && target) {
    outcome.self['补传状态'] = '已补传'
    outcome.self['补传时间'] = ctx.now
    const payload = parsePayload(cell(row, '补传内容'))
    const linkCode = payload[target.codeField]
    const existing = findBy(ctx.rows(target.module), target.codeField, linkCode)
    if (existing) {
      outcome.self['冲突标记'] = '无'
      outcome.notes.push(`目标记录 ${linkCode} 已存在，未重复写入`)
      return outcome
    }
    outcome.creates.push({
      module: target.module,
      values: { ...payload, [target.codeField]: linkCode },
      dedupe: [],
      reason: `草稿 ${code} 补传后落地为${kind}记录`,
    })
    outcome.self['冲突标记'] = '无'
    outcome.notes.push(`草稿 ${code} 已落地为${kind} ${linkCode}`)
    return outcome
  }
  if (action === '丢弃草稿') {
    outcome.self['补传状态'] = '已丢弃'
    outcome.notes.push(`草稿 ${code} 已作废`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['补传状态'] = cell(row, 'status') || '待补传'
  row['补传批次'] = ''
  row['补传时间'] = ''
  row['冲突标记'] = '无'
  row['原保存人'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const kind = cell(row, '记录类型')
  const target = DRAFT_TARGETS[kind]
  const link = cell(row, '关联编号')
  const landed = target ? findBy(ctx.rows(target.module), target.codeField, link) : undefined
  const tail = landed ? `已落地（${cell(landed, 'status')}）` : '尚未落地'
  return `类型 ${kind || '未知'} · 目标 ${link || '未知'} · ${tail}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const waiting = rows.filter((row) => ['待补传', '补传中'].includes(cell(row, 'status')))
  const byKind: Record<string, number> = {}
  for (const row of waiting) {
    const kind = cell(row, '记录类型')
    byKind[kind] = (byKind[kind] ?? 0) + 1
  }
  return {
    ...base,
    waitingByKind: byKind,
    waitingTotal: waiting.length,
    transferred: countWhere(rows, (row) => cell(row, '原保存人') !== ''),
  }
}
