import type { EntryRow } from '@/data/types'

export const MODULE = 'water'
export const ENTITY = '水源'
export const NAME = '水源记录'
export const OPERATION_TERM = "确认水源"
export const FIELDS = ["水源编号", "点位编号", "水源类型", "水量描述", "水质状况", "记录人", "备注"]
export const REQUIRED_FIELDS = ["水源编号", "点位编号", "水源类型"]
export const STATUS_ORDER = ["待确认", "已确认", "已干涸", "已污染"]
export const ACTION_RULES: Record<string, string> = {"确认水源": "已确认", "标记干涸": "已干涸", "标记污染": "已污染"}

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
