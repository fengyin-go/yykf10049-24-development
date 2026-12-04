import type { ContinuationRecord, EntryRow, HandoverConfirmation, TakeoverResult } from '@/data/types'
import {
  getConfirmation,
  getContinuation,
  listConfirmations,
  listContinuations,
  saveConfirmation,
  saveContinuation,
} from '@/data/continuation-store'

export const ORDER_FIELD = '接件单号'
export const OPEN_STATUS = '待提交'
export const WAIT_STATUS = '等待前班撤出'
export const READY_STATUS = '可签收'
export const CONFIRMED_STATUS = '已确认'
export const RECEIPT_DONE = '已确认'

export function normalizeOrderNo(raw: string): string {
  return raw.trim().toUpperCase()
}

function stamp(): string {
  return new Date().toISOString()
}

function rowDraft(row: EntryRow, fields: string[]): Record<string, string> {
  return Object.fromEntries(fields.map((field) => [field, String(row[field] ?? '')]))
}

function hasHandover(draft: Record<string, string>): boolean {
  return Boolean(String(draft['交接时间'] ?? '').trim() && String(draft['交接人员'] ?? '').trim())
}

/** 新开接件续办。按接件单号隔离：J8 已有凭证就恢复 J8，J9 只会得到 J9 自己的空表。 */
export function openContinuation(
  row: EntryRow,
  fields: string[],
  orderNoValue?: string,
): ContinuationRecord {
  const orderNo = normalizeOrderNo(orderNoValue ?? String(row[fields[0]] ?? ''))
  const existing = getContinuation(orderNo)
  if (existing) {
    return refreshTakeover(orderNo) ?? existing
  }
  const now = stamp()
  const record: ContinuationRecord = {
    orderNo,
    rowId: row.id,
    token: `XU-BAN-${orderNo}-${row.id}`,
    createdAt: now,
    updatedAt: now,
    // 只拷本接件单这一行的字段，空表不继承别单的交接时间。
    draft: rowDraft(row, fields),
    handoverTime: String(row['交接时间'] ?? ''),
    originalSpecimenNo: '',
    verifiedSpecimenNo: '',
    pendingDiff: '',
    receiverVerified: false,
    receiverVerifiedAt: '',
    reviewerVerified: false,
    reviewerVerifiedAt: '',
    reviewerName: '',
    submitted: false,
    submittedAt: '',
    submitCount: 0,
    exitCompleted: false,
    exitAt: '',
    physicalPlaced: false,
    takeover: {
      state: OPEN_STATUS,
      canSign: false,
      message: '接件续办尚未提交，提交后才核对接管结果',
      checkedAt: '',
      physicalPlaced: false,
      exitCompleted: false,
    },
    confirmed: false,
    confirmedAt: '',
  }
  record.takeover = recomputeTakeover(record)
  saveContinuation(record)
  return record
}

/**
 * 没有对应原单时只开当前接件单自己的空表：J9 得到空表，
 * 不会把 J8 的交接时间或样品号带进来。
 */
export function openBlankContinuation(orderNoValue: string, fields: string[]): ContinuationRecord {
  const orderNo = normalizeOrderNo(orderNoValue)
  const existing = getContinuation(orderNo)
  if (existing) return refreshTakeover(orderNo) ?? existing
  const now = stamp()
  const record: ContinuationRecord = {
    orderNo,
    rowId: 0,
    token: `XU-BAN-${orderNo}-0`,
    createdAt: now,
    updatedAt: now,
    draft: Object.fromEntries(fields.map((field) => [field, ''])),
    handoverTime: '',
    originalSpecimenNo: '',
    verifiedSpecimenNo: '',
    pendingDiff: '',
    receiverVerified: false,
    receiverVerifiedAt: '',
    reviewerVerified: false,
    reviewerVerifiedAt: '',
    reviewerName: '',
    submitted: false,
    submittedAt: '',
    submitCount: 0,
    exitCompleted: false,
    exitAt: '',
    physicalPlaced: false,
    takeover: {
      state: OPEN_STATUS,
      canSign: false,
      message: '接件续办尚未提交，提交后才核对接管结果',
      checkedAt: '',
      physicalPlaced: false,
      exitCompleted: false,
    },
    confirmed: false,
    confirmedAt: '',
  }
  record.takeover = recomputeTakeover(record)
  saveContinuation(record)
  return record
}

export function resumeContinuation(orderNoValue: string): ContinuationRecord | undefined {
  return getContinuation(normalizeOrderNo(orderNoValue))
}

/** 表单改动即时落盘：刷新、关标签、从别的页面回来仍可接着填原单。 */
export function persistDraft(
  orderNoValue: string,
  draft: Record<string, string>,
): ContinuationRecord | undefined {
  const record = getContinuation(normalizeOrderNo(orderNoValue))
  if (!record) return undefined
  // 已确认的交接不再因表单恢复而重新打开确认。
  if (record.confirmed) return record
  const merged: Record<string, string> = { ...record.draft, ...draft }
  const next: ContinuationRecord = {
    ...record,
    draft: merged,
    handoverTime: String(merged['交接时间'] ?? record.handoverTime),
    updatedAt: stamp(),
  }
  next.takeover = recomputeTakeover(next)
  saveContinuation(next)
  return next
}

/** 接收人核对旧号：把核对时的旧样品号留存下来。 */
export function markReceiverChecked(orderNoValue: string): ContinuationRecord | undefined {
  const record = getContinuation(normalizeOrderNo(orderNoValue))
  if (!record || record.confirmed) return record
  const oldNo = String(record.draft['样品编号'] ?? '').trim()
  const next: ContinuationRecord = {
    ...record,
    originalSpecimenNo: record.originalSpecimenNo || oldNo,
    receiverVerified: true,
    receiverVerifiedAt: stamp(),
    updatedAt: stamp(),
  }
  next.takeover = recomputeTakeover(next)
  saveContinuation(next)
  return next
}

/** 前班把实物放到正常交接位置；是否完成撤出另行核对。 */
export function markPhysicalPlaced(orderNoValue: string, placed = true): ContinuationRecord | undefined {
  const record = getContinuation(normalizeOrderNo(orderNoValue))
  if (!record || record.confirmed) return record
  const next: ContinuationRecord = {
    ...record,
    physicalPlaced: placed,
    updatedAt: stamp(),
  }
  next.takeover = recomputeTakeover(next)
  saveContinuation(next)
  return next
}

/** 前班撤出：接管结果从此不再等待。 */
export function markExitCompleted(orderNoValue: string, complete = true): ContinuationRecord | undefined {
  const record = getContinuation(normalizeOrderNo(orderNoValue))
  if (!record) return undefined
  const next: ContinuationRecord = {
    ...record,
    exitCompleted: complete,
    exitAt: complete ? stamp() : '',
    updatedAt: stamp(),
  }
  next.takeover = recomputeTakeover(next)
  saveContinuation(next)
  return next
}

/** 后班提交原接件续办。重复提交只记原接件一次。 */
export function submitContinuation(orderNoValue: string): {
  record: ContinuationRecord
  duplicate: boolean
} | undefined {
  const record = getContinuation(normalizeOrderNo(orderNoValue))
  if (!record) return undefined
  if (record.submitted) {
    return { record: refreshTakeover(record.orderNo) ?? record, duplicate: true }
  }
  const adopted = record.verifiedSpecimenNo || String(record.draft['样品编号'] ?? '').trim()
  const next: ContinuationRecord = {
    ...record,
    draft: { ...record.draft, 样品编号: adopted },
    submitted: true,
    submittedAt: stamp(),
    submitCount: 1,
    updatedAt: stamp(),
  }
  next.takeover = recomputeTakeover(next)
  saveContinuation(next)
  return { record: next, duplicate: false }
}

/** 按最新落盘状态核对接管结果：另一标签页的提交、前班的撤出都要能查到。 */
export function refreshTakeover(
  orderNoValue: string,
  chainStatus?: string,
): ContinuationRecord | undefined {
  const record = getContinuation(normalizeOrderNo(orderNoValue))
  if (!record) return undefined
  if (record.confirmed) {
    const next: ContinuationRecord = {
      ...record,
      takeover: confirmedTakeover(record.takeover, record.confirmedAt),
    }
    saveContinuation(next)
    return next
  }
  const next: ContinuationRecord = { ...record }
  if (chainStatus === '已撤回' && !next.exitCompleted) {
    next.exitCompleted = true
    next.exitAt = next.exitAt || stamp()
  }
  next.takeover = recomputeTakeover(next)
  saveContinuation(next)
  return next
}

/** 样品登记复核结果写回原接件待办：旧号保留，新号作为本次采用。 */
export function applySpecimenReview(
  orderNoValue: string,
  newSpecimenNo: string,
  reviewerName = '',
): { continuation?: ContinuationRecord; confirmation?: HandoverConfirmation } {
  const orderNo = normalizeOrderNo(orderNoValue)
  const record = getContinuation(orderNo)
  if (!record) return {}
  const draftNo = String(record.draft['样品编号'] ?? '').trim()
  const oldNo = record.originalSpecimenNo || draftNo
  const adopted = newSpecimenNo.trim()
  const diff = oldNo && adopted && oldNo !== adopted
    ? `曾核对旧号 ${oldNo}；本次采用新号 ${adopted}，待按新号签收`
    : ''
  const next: ContinuationRecord = {
    ...record,
    originalSpecimenNo: oldNo,
    verifiedSpecimenNo: adopted,
    reviewerVerified: true,
    reviewerVerifiedAt: stamp(),
    reviewerName: reviewerName.trim(),
    pendingDiff: diff,
    draft: { ...record.draft, 样品编号: adopted || draftNo },
    updatedAt: stamp(),
  }
  next.takeover = recomputeTakeover(next)
  saveContinuation(next)

  const previous = getConfirmation(orderNo)
  const now = stamp()
  const confirmation: HandoverConfirmation = {
    orderNo,
    rowId: record.rowId,
    previousSpecimenNo: previous?.previousSpecimenNo || oldNo,
    adoptedSpecimenNo: adopted || previous?.adoptedSpecimenNo || '',
    verifiedSpecimenNo: adopted || previous?.verifiedSpecimenNo || '',
    handoverTime: next.handoverTime || String(next.draft['交接时间'] ?? ''),
    createdAt: previous?.createdAt || now,
    updatedAt: now,
    confirmed: record.confirmed,
    confirmedAt: record.confirmedAt,
    note: diff || previous?.note || '',
  }
  saveConfirmation(confirmation)
  return { continuation: next, confirmation }
}

/** 确认交接。写入后浏览器恢复时保持已确认，不再要求确认。 */
export function confirmHandover(orderNoValue: string): HandoverConfirmation | undefined {
  const orderNo = normalizeOrderNo(orderNoValue)
  const record = getContinuation(orderNo)
  if (!record) return undefined
  const existing = getConfirmation(orderNo)
  if (record.confirmed) return existing
  if (!record.takeover.canSign) return undefined
  const now = stamp()
  const confirmation: HandoverConfirmation = {
    orderNo,
    rowId: record.rowId,
    previousSpecimenNo: existing?.previousSpecimenNo || record.originalSpecimenNo,
    adoptedSpecimenNo: record.verifiedSpecimenNo || String(record.draft['样品编号'] ?? ''),
    verifiedSpecimenNo: record.verifiedSpecimenNo || existing?.verifiedSpecimenNo || '',
    handoverTime: record.handoverTime || String(record.draft['交接时间'] ?? ''),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    confirmed: true,
    confirmedAt: now,
    note: record.pendingDiff || existing?.note || '',
  }
  saveConfirmation(confirmation)
  const next: ContinuationRecord = {
    ...record,
    confirmed: true,
    confirmedAt: now,
    takeover: confirmedTakeover(record.takeover, now),
  }
  saveContinuation(next)
  return confirmation
}

export function confirmationFor(orderNoValue: string): HandoverConfirmation | undefined {
  return getConfirmation(normalizeOrderNo(orderNoValue))
}

export function allConfirmations(): HandoverConfirmation[] {
  return listConfirmations()
}

/** 样品登记复核时可按旧号、新号或凭证里的当前号找回原接件。 */
export function findContinuationBySpecimen(specimenNo: string): ContinuationRecord | undefined {
  const target = specimenNo.trim()
  if (!target) return undefined
  return listContinuations().find(
    (item) =>
      item.originalSpecimenNo === target ||
      item.verifiedSpecimenNo === target ||
      String(item.draft['样品编号'] ?? '').trim() === target,
  )
}

function recomputeTakeover(record: ContinuationRecord): TakeoverResult {
  const checkedAt = stamp()
  if (record.confirmed) return confirmedTakeover(record.takeover, record.confirmedAt)
  if (!record.submitted) {
    return {
      state: OPEN_STATUS,
      canSign: false,
      message: '接件续办尚未提交，提交后才核对接管结果',
      checkedAt,
      physicalPlaced: record.physicalPlaced,
      exitCompleted: record.exitCompleted,
    }
  }
  if (record.exitCompleted) {
    return {
      state: READY_STATUS,
      canSign: true,
      message: record.pendingDiff
        ? `前班已撤出，可按新号 ${record.verifiedSpecimenNo || String(record.draft['样品编号'] ?? '')} 签收；${record.pendingDiff}`
        : '前班已撤出，后班可以接管并签收',
      checkedAt,
      physicalPlaced: record.physicalPlaced,
      exitCompleted: true,
    }
  }
  return {
    state: WAIT_STATUS,
    canSign: false,
    message: record.physicalPlaced
      ? '实物已到正常交接位置，但前班尚未完成撤出，后班暂不能接管'
      : '前班尚未完成撤出，后班须等待，不能签收',
    checkedAt,
    physicalPlaced: record.physicalPlaced,
    exitCompleted: false,
  }
}

function confirmedTakeover(previous: TakeoverResult, confirmedAt: string): TakeoverResult {
  return {
    ...previous,
    state: CONFIRMED_STATUS,
    canSign: true,
    message: `交接已确认${confirmedAt ? `（${confirmedAt}）` : ''}`,
    checkedAt: previous.checkedAt || confirmedAt || stamp(),
    exitCompleted: true,
  }
}
