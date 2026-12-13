import type { EntryRow } from '@/data/types'

export const MODULE = 'facility'
export const ENTITY = '维护单'
export const NAME = '设施维护'
export const OPERATION_TERM = "开始维护"
export const FIELDS = ["维护单号", "点位编号", "设施名称", "维护内容", "维护时间", "维护人", "备注"]
export const REQUIRED_FIELDS = ["维护单号", "点位编号", "设施名称"]
export const STATUS_ORDER = ["待维护", "维护中", "已完成", "已转出"]
export const ACTION_RULES: Record<string, string> = {"开始维护": "维护中", "完成维护": "已完成", "转出维护": "已转出"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
