import type { EntryRow } from '@/data/types'

export const MODULE = 'chain'
export const ENTITY = '流转'
export const NAME = '流转链条'
export const OPERATION_TERM = "流转确认"
export const FIELDS = ["流转编号", "样品编号", "交接人员", "交接时间", "复核前样品号", "复核后样品号", "负责人", "附注"]
export const REQUIRED_FIELDS = ["流转编号", "样品编号", "交接人员"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ORDER_FIELD = "流转编号"
export const ACTION_RULES: Record<string, string> = {"流转确认": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}
export const CONTINUATION_ACTIONS = ["接件续办", "复核签收"]

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 接件续办凭证以流转编号作为接件单号，同一份 J8 的两个标签页共用一张凭证。 */
export function continuationOrderNo(row: EntryRow): string {
  return String(row[ORDER_FIELD] ?? '').trim()
}

export function supportsContinuation(action: string): boolean {
  return CONTINUATION_ACTIONS.includes(action)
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
