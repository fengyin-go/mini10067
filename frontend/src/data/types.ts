/** 工作台记录、领域上下文、跨模块写入与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

/** 领域模块在判断时能读到的全部业务事实。 */
export type DomainContext = {
  /** 读取任意模块当前的记录集合。 */
  rows: (key: string) => EntryRow[]
  /** 当前时间，形如 2026-12-13 09:30。 */
  now: string
  /** 当前日期，形如 2026-12-13。 */
  today: string
  /** 当前操作人姓名。 */
  actor: string
}

/** 由一次动作派生出的新建记录。 */
export type DomainCreate = {
  module: string
  values: Record<string, string>
  /** 这些字段全部相等时视为同一份记录，已经存在就不再写第二遍。 */
  dedupe: string[]
  reason: string
}

/** 由一次动作派生出的改写。 */
export type DomainPatch = {
  module: string
  match: Record<string, string>
  /** 追加的「字段取值落在集合内」条件，用于按清单回滚。 */
  matchIn?: { field: string; values: string[] }
  changes: Record<string, string>
  reason: string
}

/** 一次动作对外的全部影响：本行字段、跨模块新建、跨模块改写与说明。 */
export type DomainOutcome = {
  self: Record<string, string>
  creates: DomainCreate[]
  patches: DomainPatch[]
  notes: string[]
}

export type ModuleInput = {
  field: string
  label: string
  placeholder?: string
  required?: boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
  /** 状态机：当前状态允许执行哪些动作。 */
  transitions: Record<string, string[]>
  /** 生命周期终点，用于判断是否仍需跟进。 */
  terminal: string[]
  /** 会把记录标成异常态的动作。 */
  negativeActions: string[]
  /** 业务编号字段，创建时据此判重。 */
  primaryField: string
  /** 登记表单里除业务字段之外的补充输入。 */
  inputs: ModuleInput[]
  /** 「业务关联」列的标题。 */
  traceLabel: string
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
  effects?: string[]
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
