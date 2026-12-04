import type { ContinuationRecord, HandoverConfirmation } from './types'

// 接件续办凭证与交接核对记录都落在本机浏览器里：
// 刷新、关标签、换页面回来都能接着原单办，已确认的结果也不会被恢复动作重置。
const CONTINUATION_KEY = 'field-sampler:continuations'
const CONFIRMATION_KEY = 'field-sampler:handover-confirmations'

function hasStorage(): boolean {
  return typeof window !== 'undefined' && Boolean(window.localStorage)
}

function readList<T>(key: string): T[] {
  if (!hasStorage()) return []
  const raw = window.localStorage.getItem(key)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

function writeList<T>(key: string, list: T[]): void {
  if (hasStorage()) {
    window.localStorage.setItem(key, JSON.stringify(list))
  }
}

export function listContinuations(): ContinuationRecord[] {
  return readList<ContinuationRecord>(CONTINUATION_KEY)
}

export function getContinuation(orderNo: string): ContinuationRecord | undefined {
  return listContinuations().find((item) => item.orderNo === orderNo)
}

export function saveContinuation(record: ContinuationRecord): void {
  const list = listContinuations()
  const index = list.findIndex((item) => item.orderNo === record.orderNo)
  if (index >= 0) {
    list[index] = record
  } else {
    list.push(record)
  }
  writeList(CONTINUATION_KEY, list)
}

export function removeContinuation(orderNo: string): void {
  writeList(
    CONTINUATION_KEY,
    listContinuations().filter((item) => item.orderNo !== orderNo),
  )
}

export function listConfirmations(): HandoverConfirmation[] {
  return readList<HandoverConfirmation>(CONFIRMATION_KEY)
}

export function getConfirmation(orderNo: string): HandoverConfirmation | undefined {
  return listConfirmations().find((item) => item.orderNo === orderNo)
}

export function saveConfirmation(record: HandoverConfirmation): void {
  const list = listConfirmations()
  const index = list.findIndex((item) => item.orderNo === record.orderNo)
  if (index >= 0) {
    list[index] = record
  } else {
    list.push(record)
  }
  writeList(CONFIRMATION_KEY, list)
}

export function continuationStorageKeys(): string[] {
  return [CONTINUATION_KEY, CONFIRMATION_KEY]
}
