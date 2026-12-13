import type { EntryRow } from '@/data/types'

export const MODULE = 'track'
export const ENTITY = '轨迹'
export const NAME = '轨迹上传'
export const OPERATION_TERM = "上传轨迹"
export const FIELDS = ["轨迹编号", "路线编号", "开始时间", "结束时间", "里程公里", "上传人", "备注"]
export const REQUIRED_FIELDS = ["轨迹编号", "路线编号", "开始时间"]
export const STATUS_ORDER = ["待上传", "已上传", "已校验", "已丢弃"]
export const ACTION_RULES: Record<string, string> = {"上传轨迹": "已上传", "校验轨迹": "已校验", "丢弃轨迹": "已丢弃"}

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
