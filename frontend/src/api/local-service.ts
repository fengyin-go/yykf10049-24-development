import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, ContinuationRecord, EntryRow, HandoverConfirmation, ModuleMeta, OverviewResult, PageResult, TakeoverResult } from '@/data/types'
import { domainFor } from '@/domain'
import { withReview } from '@/domain/specimen'
import {
  applySpecimenReview,
  confirmHandover,
  confirmationFor,
  findContinuationBySpecimen,
  markExitCompleted,
  markPhysicalPlaced,
  markReceiverChecked,
  normalizeOrderNo,
  openBlankContinuation,
  openContinuation,
  persistDraft,
  refreshTakeover,
  resumeContinuation,
  submitContinuation,
} from '@/domain/continuation'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  // 流转链条的提交/签收必须凭接件续办凭证，接管结果未可签收时不能继续。
  if (key === 'chain' && (action === '提交确认' || action === '流转确认')) {
    const orderNo = continuationOrderNoFor(rows[index])
    if (!orderNo) {
      return { ok: false, message: '缺少流转编号，无法凭接件续办凭证提交' }
    }
    openContinuation(rows[index], meta.fields, orderNo)
    const record = refreshTakeover(orderNo, String(rows[index].status)) ?? resumeContinuation(orderNo)
    if (action === '提交确认') {
      const submitted = submitContinuation(orderNo)
      if (!submitted) return { ok: false, message: '接件续办提交失败' }
    } else if (!record?.confirmed) {
      if (!record?.submitted) {
        return { ok: false, message: '接件续办尚未提交，不能签收' }
      }
      if (!record.takeover.canSign) {
        return { ok: false, message: record.takeover.message }
      }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  if (key === 'chain') {
    syncChainAction(rows[index], action, updated)
  }
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

function continuationOrderNoFor(row: EntryRow): string {
  return String(row['流转编号'] ?? '').trim()
}

/** 流转记录落盘后同步凭证：撤回代表前班完成撤出，签收代表交接已确认。 */
function syncChainAction(row: EntryRow, action: string, updated: EntryRow): void {
  const orderNo = continuationOrderNoFor(row)
  if (!orderNo) return
  if (action === '撤回记录') {
    markExitCompleted(orderNo, true)
    return
  }
  if (action === '流转确认') {
    confirmHandover(orderNo)
    return
  }
  refreshTakeover(orderNo, String(updated.status))
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

/** 接件续办凭证：打开 / 恢复原单，按接件单号隔离 J8 与 J9。 */
export function openContinuationTicket(
  rowId: number,
  orderNo?: string,
): { record?: ContinuationRecord; meta: ModuleMeta } {
  const meta = moduleMeta('chain')
  const row = listRows('chain').find((item) => Number(item.id) === rowId)
  if (!row) {
    return { meta }
  }
  const ownOrderNo = continuationOrderNoFor(row)
  const requested = (orderNo ?? ownOrderNo).trim()
  // 请求的接件单号不属于这一行时，只给请求的那张单开空表，不借用这一行的内容。
  if (requested && normalizeOrderNo(requested) !== normalizeOrderNo(ownOrderNo)) {
    const blank = openBlankContinuation(requested, meta.fields)
    return { record: blank, meta }
  }
  const record = openContinuation(row, meta.fields, ownOrderNo)
  return { record: refreshTakeover(record.orderNo, String(row.status)) ?? record, meta }
}

export function resumeContinuationTicket(orderNo: string): ContinuationRecord | undefined {
  return resumeContinuation(orderNo)
}

/** J9 尚未开单时只恢复/建立它自己的内容，空表不带入 J8 的交接时间。 */
export function openOrCreateContinuationTicket(orderNo: string): ContinuationRecord | undefined {
  const meta = moduleMeta('chain')
  const orderNoValue = orderNo.trim()
  if (!orderNoValue) return undefined
  const row = listRows('chain').find(
    (item) => String(item['流转编号'] ?? '').trim() === orderNoValue,
  )
  if (row) {
    return openContinuation(row, meta.fields, orderNoValue)
  }
  return openBlankContinuation(orderNoValue, meta.fields)
}

export function saveContinuationDraft(
  orderNo: string,
  draft: Record<string, string>,
): ContinuationRecord | undefined {
  return persistDraft(orderNo, draft)
}

export function checkContinuationReceiver(orderNo: string): ContinuationRecord | undefined {
  return markReceiverChecked(orderNo)
}

export function placeContinuationPhysical(orderNo: string, placed = true): ContinuationRecord | undefined {
  return markPhysicalPlaced(orderNo, placed)
}

export function completeContinuationExit(orderNo: string, complete = true): ContinuationRecord | undefined {
  return markExitCompleted(orderNo, complete)
}

/** 提交接件续办。同一凭证重复提交只记原接件一次。 */
export function submitContinuationTicket(
  orderNo: string,
): { ok: boolean; message: string; record?: ContinuationRecord; duplicate: boolean } {
  const result = submitContinuation(orderNo)
  if (!result) {
    return { ok: false, message: '接件续办凭证不存在', duplicate: false }
  }
  return {
    ok: true,
    message: result.duplicate
      ? '原接件已提交过，本次只记原接件一次'
      : `接件续办已提交，当前接管结果「${result.record.takeover.state}」`,
    record: result.record,
    duplicate: result.duplicate,
  }
}

/** 重新核对当前已有接管结果：另一标签页的进展、前班是否撤出都从落盘状态读取。 */
export function reloadContinuationTakeover(orderNo: string): {
  record?: ContinuationRecord
  takeover?: TakeoverResult
  confirmation?: HandoverConfirmation
} {
  const record = refreshTakeover(orderNo)
  return {
    record,
    takeover: record?.takeover,
    confirmation: confirmationFor(orderNo),
  }
}

/** 样品登记复核把结果写回原接件待办，凭证仍是原接件，不改成 J9。 */
export function writeBackSpecimenReview(
  orderNo: string,
  newSpecimenNo: string,
  reviewerName = '',
): { ok: boolean; message: string; record?: ContinuationRecord } {
  const outcome = applySpecimenReview(orderNo, newSpecimenNo, reviewerName)
  if (!outcome.continuation) {
    return { ok: false, message: `没有找到接件续办凭证（${orderNo}）` }
  }
  return {
    ok: true,
    message: outcome.continuation.pendingDiff
      ? `复核结果已写回原接件待办：${outcome.continuation.pendingDiff}`
      : '复核结果已写回原接件待办',
    record: outcome.continuation,
  }
}

export function findContinuationForSpecimen(specimenNo: string): ContinuationRecord | undefined {
  return findContinuationBySpecimen(specimenNo)
}

/**
 * 样品登记复核新号：写回原接件待办，同时更新样品主表，
 * 复核前旧号与本次采用的新号都能在核对记录里查出来。
 */
export function reviewSpecimenAndWriteBack(
  orderNo: string,
  newSpecimenNo: string,
  reviewerName = '',
): { ok: boolean; message: string; record?: ContinuationRecord; specimenNo?: string } {
  const result = writeBackSpecimenReview(orderNo, newSpecimenNo, reviewerName)
  if (!result.ok || !result.record) return result
  const targetNo = result.record.originalSpecimenNo || String(result.record.draft['样品编号'] ?? '')
  const rows = listRows('specimen')
  const index = rows.findIndex((row) => String(row['样品编号'] ?? '').trim() === targetNo)
  if (index >= 0) {
    const next = [...rows]
    next[index] = withReview(rows[index], newSpecimenNo)
    saveRows('specimen', next)
  }
  return {
    ...result,
    specimenNo: result.record.verifiedSpecimenNo || newSpecimenNo.trim(),
  }
}

export function confirmContinuationHandover(orderNo: string): {
  ok: boolean
  message: string
  confirmation?: HandoverConfirmation
} {
  const record = refreshTakeover(orderNo)
  if (!record) return { ok: false, message: '接件续办凭证不存在' }
  if (record.confirmed) return { ok: true, message: '交接此前已确认，无需再次确认', confirmation: confirmationFor(orderNo) }
  if (!record.takeover.canSign) return { ok: false, message: record.takeover.message }
  const confirmation = confirmHandover(orderNo)
  return confirmation
    ? { ok: true, message: '交接已确认，浏览器恢复不会再次确认', confirmation }
    : { ok: false, message: '交接确认写入失败' }
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
