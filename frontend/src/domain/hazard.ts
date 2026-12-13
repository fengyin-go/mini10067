import type { EntryRow } from '@/data/types'

export const MODULE = 'hazard'
export const ENTITY = '隐患'
export const NAME = '隐患记录'
export const OPERATION_TERM = "开始处置"
export const FIELDS = ["隐患编号", "点位编号", "隐患类型", "影响范围", "发现时间", "记录人", "备注"]
export const REQUIRED_FIELDS = ["隐患编号", "点位编号", "隐患类型"]
export const STATUS_ORDER = ["待处置", "处置中", "已排除", "已升级"]
export const ACTION_RULES: Record<string, string> = {"开始处置": "处置中", "排除隐患": "已排除", "升级隐患": "已升级"}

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
