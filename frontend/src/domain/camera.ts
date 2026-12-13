import type { EntryRow } from '@/data/types'

export const MODULE = 'camera'
export const ENTITY = '相机'
export const NAME = '相机陷阱'
export const OPERATION_TERM = "安装相机"
export const FIELDS = ["相机编号", "点位编号", "安装时间", "存储容量", "电池状态", "维护人", "备注"]
export const REQUIRED_FIELDS = ["相机编号", "点位编号", "安装时间"]
export const STATUS_ORDER = ["待安装", "运行中", "待回收", "已回收"]
export const ACTION_RULES: Record<string, string> = {"安装相机": "运行中", "标记回收": "待回收", "确认回收": "已回收"}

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
