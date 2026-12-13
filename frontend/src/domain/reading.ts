import type { EntryRow } from '@/data/types'

export const MODULE = 'reading'
export const ENTITY = '环境读数'
export const NAME = '环境读数'
export const OPERATION_TERM = "确认读数"
export const FIELDS = ["读数编号", "点位编号", "气温数值", "湿度数值", "采集时间", "记录人", "备注"]
export const REQUIRED_FIELDS = ["读数编号", "点位编号", "气温数值"]
export const STATUS_ORDER = ["待确认", "已确认", "已超限", "已丢弃"]
export const ACTION_RULES: Record<string, string> = {"确认读数": "已确认", "标记超限": "已超限", "丢弃读数": "已丢弃"}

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
