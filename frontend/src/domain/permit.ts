import type { EntryRow } from '@/data/types'

export const MODULE = 'permit'
export const ENTITY = '许可'
export const NAME = '通行许可'
export const OPERATION_TERM = "批准许可"
export const FIELDS = ["许可编号", "路线编号", "许可人", "有效期限", "通行人数", "审批人", "备注"]
export const REQUIRED_FIELDS = ["许可编号", "路线编号", "许可人"]
export const STATUS_ORDER = ["待审批", "已批准", "已过期", "已撤销"]
export const ACTION_RULES: Record<string, string> = {"批准许可": "已批准", "标记过期": "已过期", "撤销许可": "已撤销"}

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
