/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

/** 接管结果：另一标签页或前班的最新状态，据此判断能否签收。 */
export type TakeoverState = '待提交' | '等待前班撤出' | '可签收' | '已确认'

export type TakeoverResult = {
  state: TakeoverState
  canSign: boolean
  message: string
  checkedAt: string
  physicalPlaced: boolean
  exitCompleted: boolean
}

/** 接件续办凭证：按接件单号隔离，刷新或重新进入仍可恢复原单表单。 */
export type ContinuationRecord = {
  orderNo: string
  rowId: number
  token: string
  createdAt: string
  updatedAt: string
  draft: Record<string, string>
  handoverTime: string
  /** 接收人核对时的旧样品号，复核更正后仍保留。 */
  originalSpecimenNo: string
  /** 样品登记本次复核采用的新号码。 */
  verifiedSpecimenNo: string
  /** 曾核对号码与当前待处理差异。 */
  pendingDiff: string
  receiverVerified: boolean
  receiverVerifiedAt: string
  reviewerVerified: boolean
  reviewerVerifiedAt: string
  reviewerName: string
  submitted: boolean
  submittedAt: string
  submitCount: number
  exitCompleted: boolean
  exitAt: string
  physicalPlaced: boolean
  takeover: TakeoverResult
  /** 交接一旦确认就持久保留，不随浏览器恢复再次确认。 */
  confirmed: boolean
  confirmedAt: string
}

/** 交接核对记录：同时留存旧样品号和本次采用的新号码。 */
export type HandoverConfirmation = {
  orderNo: string
  rowId: number
  previousSpecimenNo: string
  adoptedSpecimenNo: string
  verifiedSpecimenNo: string
  handoverTime: string
  createdAt: string
  updatedAt: string
  confirmed: boolean
  confirmedAt: string
  note: string
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
