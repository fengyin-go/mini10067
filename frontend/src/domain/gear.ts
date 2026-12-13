import type { EntryRow } from '@/data/types'

export const MODULE = 'gear'
export const ENTITY = '物资'
export const NAME = '物资携带'
export const OPERATION_TERM = "领用物资"
export const FIELDS = ["物资编号", "物资名称", "携带数量", "领用时间", "归还时间", "领用人", "备注"]
export const REQUIRED_FIELDS = ["物资编号", "物资名称", "携带数量"]
export const STATUS_ORDER = ["待领用", "已领用", "已归还", "已损耗"]
export const ACTION_RULES: Record<string, string> = {"领用物资": "已领用", "归还物资": "已归还", "登记损耗": "已损耗"}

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
