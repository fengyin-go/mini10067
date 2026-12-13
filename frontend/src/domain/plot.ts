import type { EntryRow } from '@/data/types'

export const MODULE = 'plot'
export const ENTITY = '样方'
export const NAME = '样方记录'
export const OPERATION_TERM = "提交样方"
export const FIELDS = ["样方编号", "点位编号", "样方面积", "植被盖度", "记录时间", "记录人", "备注"]
export const REQUIRED_FIELDS = ["样方编号", "点位编号", "样方面积"]
export const STATUS_ORDER = ["草稿", "已提交", "已复核", "已退回"]
export const ACTION_RULES: Record<string, string> = {"提交样方": "已提交", "复核样方": "已复核", "退回样方": "已退回"}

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
