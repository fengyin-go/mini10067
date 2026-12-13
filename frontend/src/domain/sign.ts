import type { EntryRow } from '@/data/types'

export const MODULE = 'sign'
export const ENTITY = '痕迹'
export const NAME = '痕迹记录'
export const OPERATION_TERM = "核对痕迹"
export const FIELDS = ["痕迹编号", "点位编号", "痕迹类型", "尺寸描述", "发现时间", "记录人", "备注"]
export const REQUIRED_FIELDS = ["痕迹编号", "点位编号", "痕迹类型"]
export const STATUS_ORDER = ["待核对", "已核对", "已关联", "已作废"]
export const ACTION_RULES: Record<string, string> = {"核对痕迹": "已核对", "关联物种": "已关联", "作废痕迹": "已作废"}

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
