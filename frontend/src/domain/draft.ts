import type { EntryRow } from '@/data/types'

export const MODULE = 'draft'
export const ENTITY = '草稿'
export const NAME = '离线草稿'
export const OPERATION_TERM = "开始补传"
export const FIELDS = ["草稿编号", "记录类型", "关联编号", "保存时间", "补传状态", "保存人", "备注"]
export const REQUIRED_FIELDS = ["草稿编号", "记录类型", "关联编号"]
export const STATUS_ORDER = ["待补传", "补传中", "已补传", "已丢弃"]
export const ACTION_RULES: Record<string, string> = {"开始补传": "补传中", "完成补传": "已补传", "丢弃草稿": "已丢弃"}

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
