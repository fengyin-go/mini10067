import type { EntryRow } from '@/data/types'

export const MODULE = 'species'
export const ENTITY = '物种'
export const NAME = '物种记录'
export const OPERATION_TERM = "提交鉴定"
export const FIELDS = ["记录编号", "点位编号", "物种名称", "个体数量", "观察方式", "记录人", "备注"]
export const REQUIRED_FIELDS = ["记录编号", "点位编号", "物种名称"]
export const STATUS_ORDER = ["待鉴定", "已鉴定", "存疑", "已撤销"]
export const ACTION_RULES: Record<string, string> = {"提交鉴定": "已鉴定", "标记存疑": "存疑", "撤销记录": "已撤销"}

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
