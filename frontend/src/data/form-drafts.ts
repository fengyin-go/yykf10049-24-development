import type { EntryRow } from './types'

// 各模块「登记」表单的浏览器草稿：按模块分别保存，刷新或重新进入仍可恢复。
const DRAFT_KEY = 'field-sampler:form-drafts'
const REVIEW_DRAFT_KEY = 'field-sampler:review-drafts'

type DraftMap = Record<string, Record<string, string>>

function hasStorage(): boolean {
  return typeof window !== 'undefined' && Boolean(window.localStorage)
}

function readMap(key: string): DraftMap {
  if (!hasStorage()) return {}
  const raw = window.localStorage.getItem(key)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    return parsed as DraftMap
  } catch {
    return {}
  }
}

function writeMap(key: string, map: DraftMap): void {
  if (hasStorage()) window.localStorage.setItem(key, JSON.stringify(map))
}

export function readFormDraft(moduleKey: string): Record<string, string> | undefined {
  return readMap(DRAFT_KEY)[moduleKey]
}

export function saveFormDraft(moduleKey: string, values: Record<string, string>): void {
  const map = readMap(DRAFT_KEY)
  map[moduleKey] = { ...values }
  writeMap(DRAFT_KEY, map)
}

export function clearFormDraft(moduleKey: string): void {
  const map = readMap(DRAFT_KEY)
  delete map[moduleKey]
  writeMap(DRAFT_KEY, map)
}

/** 复核输入草稿同样按接件单号隔离：J8 的旧号不会带进 J9。 */
export function readReviewDraft(orderNo: string): Record<string, string> | undefined {
  return readMap(REVIEW_DRAFT_KEY)[orderNo]
}

export function saveReviewDraft(orderNo: string, values: Record<string, string>): void {
  const map = readMap(REVIEW_DRAFT_KEY)
  map[orderNo] = { ...values }
  writeMap(REVIEW_DRAFT_KEY, map)
}

export function clearReviewDraft(orderNo: string): void {
  const map = readMap(REVIEW_DRAFT_KEY)
  delete map[orderNo]
  writeMap(REVIEW_DRAFT_KEY, map)
}

export function draftRowValues(row: EntryRow, fields: string[]): Record<string, string> {
  return Object.fromEntries(fields.map((field) => [field, String(row[field] ?? '')]))
}
