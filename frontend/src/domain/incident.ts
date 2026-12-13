import type { EntryRow } from '@/data/types'

export const MODULE = 'incident'
export const ENTITY = '异常单'
export const NAME = '异常上报'
export const OPERATION_TERM = "接手处理"
export const FIELDS = ["异常编号", "点位编号", "异常类型", "严重程度", "上报人", "上报时间", "备注"]
export const REQUIRED_FIELDS = ["异常编号", "点位编号", "异常类型"]
export const STATUS_ORDER = ["待处理", "处理中", "已闭环", "已升级"]
export const ACTION_RULES: Record<string, string> = {"接手处理": "处理中", "闭环异常": "已闭环", "升级异常": "已升级"}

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
