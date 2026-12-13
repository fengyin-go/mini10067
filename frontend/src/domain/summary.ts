import type { EntryRow } from '@/data/types'

export const MODULE = 'summary'
export const ENTITY = '小结'
export const NAME = '巡护小结'
export const OPERATION_TERM = "提交小结"
export const FIELDS = ["小结编号", "路线编号", "巡护日期", "发现数量", "处置数量", "撰写人", "备注"]
export const REQUIRED_FIELDS = ["小结编号", "路线编号", "巡护日期"]
export const STATUS_ORDER = ["草稿", "已提交", "已审阅", "已退回"]
export const ACTION_RULES: Record<string, string> = {"提交小结": "已提交", "审阅小结": "已审阅", "退回小结": "已退回"}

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
