import type { EntryRow } from '@/data/types'

export const MODULE = 'point'
export const ENTITY = '点位'
export const NAME = '观察点位'
export const OPERATION_TERM = "确认点位"
export const FIELDS = ["点位编号", "点位名称", "所属路线", "经纬度", "海拔数值", "记录人", "备注"]
export const REQUIRED_FIELDS = ["点位编号", "点位名称", "所属路线"]
export const STATUS_ORDER = ["待确认", "已确认", "已复测", "已废弃"]
export const ACTION_RULES: Record<string, string> = {"确认点位": "已确认", "发起复测": "已复测", "废弃点位": "已废弃"}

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
