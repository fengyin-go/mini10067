import type { EntryRow } from '@/data/types'

export const MODULE = 'member'
export const ENTITY = '队员'
export const NAME = '巡护队员'
export const OPERATION_TERM = "确认在岗"
export const FIELDS = ["队员编号", "队员姓名", "所属片区", "岗位角色", "联系方式", "在岗状态", "备注"]
export const REQUIRED_FIELDS = ["队员编号", "队员姓名", "所属片区"]
export const STATUS_ORDER = ["待确认", "在岗", "离岗", "已调出"]
export const ACTION_RULES: Record<string, string> = {"确认在岗": "在岗", "登记离岗": "离岗", "调出队员": "已调出"}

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
