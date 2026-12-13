import type { EntryRow } from '@/data/types'

export const MODULE = 'nest'
export const ENTITY = '巢穴'
export const NAME = '巢穴记录'
export const OPERATION_TERM = "确认巢穴"
export const FIELDS = ["巢穴编号", "点位编号", "物种名称", "巢穴位置", "发现时间", "记录人", "备注"]
export const REQUIRED_FIELDS = ["巢穴编号", "点位编号", "物种名称"]
export const STATUS_ORDER = ["待确认", "已确认", "已监测", "已废弃"]
export const ACTION_RULES: Record<string, string> = {"确认巢穴": "已确认", "开始监测": "已监测", "标记废弃": "已废弃"}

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
