import type { EntryRow } from '@/data/types'

export const MODULE = 'specimen'
export const ENTITY = '样品'
export const NAME = '样品登记'
export const OPERATION_TERM = "样品确认"
export const FIELDS = ["样品编号", "样品类型", "采集深度", "采集重量", "复核前样品号", "复核后样品号", "负责人", "附注"]
export const REQUIRED_FIELDS = ["样品编号", "样品类型", "采集深度"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"样品确认": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 复核结果回写样品主表：保留复核前旧号，记录本次采用的新号。 */
export function withReview(values: EntryRow, newSpecimenNo: string): EntryRow {
  const previous = String(values['样品编号'] ?? '').trim()
  const adopted = newSpecimenNo.trim() || previous
  return {
    ...values,
    样品编号: adopted,
    复核前样品号: previous,
    复核后样品号: adopted,
  }
}

/** 接件单号与流转编号同源：样品登记按此找到原接件待办。 */
export function linkedOrderNo(values: EntryRow): string {
  return String(values['接件单号'] ?? '').trim()
}

/** 网络断开时，把「样品登记复核写回」排入本地队列等回网重放。 */
export function queuePreview(row: EntryRow): Record<string, string> {
  return {
    样品编号: String(row['样品编号'] ?? ''),
    复核前样品号: String(row['复核前样品号'] ?? ''),
    复核后样品号: String(row['复核后样品号'] ?? ''),
  }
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
