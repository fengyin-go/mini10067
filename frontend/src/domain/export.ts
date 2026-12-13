import type { EntryRow } from '@/data/types'

export const MODULE = 'export'
export const ENTITY = '导出记录'
export const NAME = '导出记录'
export const OPERATION_TERM = "执行导出"
export const FIELDS = ["导出编号", "导出范围", "导出格式", "导出时间", "导出人", "接收对象", "备注"]
export const REQUIRED_FIELDS = ["导出编号", "导出范围", "导出格式"]
export const STATUS_ORDER = ["待导出", "已导出", "已送达", "已作废"]
export const ACTION_RULES: Record<string, string> = {"执行导出": "已导出", "确认送达": "已送达", "作废导出": "已作废"}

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
