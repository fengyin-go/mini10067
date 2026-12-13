import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import * as camera from './camera.ts'
import * as draft from './draft.ts'
import * as exportModule from './export.ts'
import * as facility from './facility.ts'
import * as gear from './gear.ts'
import * as hazard from './hazard.ts'
import * as incident from './incident.ts'
import * as member from './member.ts'
import * as nest from './nest.ts'
import * as permit from './permit.ts'
import * as plot from './plot.ts'
import * as point from './point.ts'
import * as reading from './reading.ts'
import * as route from './route.ts'
import * as shift from './shift.ts'
import * as sign from './sign.ts'
import * as species from './species.ts'
import * as summary from './summary.ts'
import * as track from './track.ts'
import * as water from './water.ts'

/** 领域快照的公共部分；各模块再追加自己的派生指标。 */
export type DomainSnapshot = {
  module: string
  entity: string
  artifact: string
  count: number
  abnormal: number
  byStatus: Record<string, number>
}

/** 每个业务模块领域文件对外的统一契约。 */
export type DomainModule = {
  MODULE: string
  ENTITY: string
  NAME: string
  OPERATION_TERM: string
  FIELDS: string[]
  REQUIRED_FIELDS: string[]
  STATUS_ORDER: string[]
  ACTION_RULES: Record<string, string>
  ARTIFACT: string
  actionTarget(action: string): string | undefined
  validate(values: Record<string, string>, ctx: DomainContext): string[]
  guard(row: EntryRow, action: string, ctx: DomainContext): string
  effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome
  seed(row: EntryRow, ctx: DomainContext): void
  trace(row: EntryRow, ctx: DomainContext): string
  domainSnapshot(rows: EntryRow[], ctx: DomainContext): DomainSnapshot
}

const DOMAINS: Record<string, DomainModule> = {
  route,
  point,
  plot,
  camera,
  track,
  draft,
  shift,
  incident,
  gear,
  reading,
  species,
  sign,
  nest,
  water,
  hazard,
  facility,
  permit,
  member,
  summary,
  export: exportModule,
}

export function domainFor(key: string): DomainModule {
  const domain = DOMAINS[key]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}

export function domainKeys(): string[] {
  return Object.keys(DOMAINS)
}
