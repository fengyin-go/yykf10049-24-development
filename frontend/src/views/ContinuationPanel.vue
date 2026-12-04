<template>
  <section class="continuation-panel" data-testid="continuation-panel">
    <header class="continuation-head">
      <div>
        <h3>接件续办凭证</h3>
        <p class="page-desc">
          同一张接件单可跨页面恢复原单草稿；J8 与 J9 按接件单号各自保存，不互相带入交接时间。
        </p>
      </div>
      <span class="legend-item" data-testid="continuation-token">
        {{ record ? record.token : '未打开原单' }}
      </span>
    </header>

    <div class="continuation-bar">
      <label class="filter-item">
        <span>接件单号</span>
        <input v-model="orderInput" data-testid="continuation-order" placeholder="输入 J8 / J9 的流转编号" />
      </label>
      <button class="btn primary" data-testid="continuation-open" type="button" @click="openOrder">
        打开接件续办
      </button>
      <button class="btn" data-testid="continuation-reload" type="button" @click="reloadTakeover">
        核对当前接管结果
      </button>
    </div>

    <p class="continuation-hint" data-testid="continuation-hint">{{ hint }}</p>

    <div v-if="record" class="continuation-body">
      <p class="continuation-state" data-testid="continuation-takeover-state">
        接管结果：{{ record.takeover.state }}<span class="state-message">（{{ record.takeover.message }}）</span>
      </p>

      <div class="continuation-grid">
        <label v-for="field in fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input
            v-model="draft[field]"
            :data-testid="`continuation-draft-${field}`"
            @input="saveDraft"
          />
        </label>
      </div>

      <div class="page-actions continuation-actions">
        <button class="btn" data-testid="continuation-receiver-check" type="button" @click="receiverCheck">
          接收人核对旧号
        </button>
        <button class="btn" data-testid="continuation-physical-placed" type="button" @click="placePhysical">
          实物已放交接位置
        </button>
        <button class="btn" data-testid="continuation-exit" type="button" @click="completeExit">
          前班完成撤出
        </button>
        <button class="btn primary" data-testid="continuation-submit" type="button" @click="submit">
          提交原接件续办
        </button>
        <button
          class="btn primary"
          data-testid="continuation-confirm"
          type="button"
          :disabled="!record.takeover.canSign || record.confirmed"
          @click="confirm"
        >
          {{ record.confirmed ? '交接已确认' : '确认交接' }}
        </button>
      </div>

      <dl class="continuation-detail">
        <dt>曾核对旧号</dt>
        <dd data-testid="continuation-old-no">{{ record.originalSpecimenNo || '—' }}</dd>
        <dt>本次采用新号</dt>
        <dd data-testid="continuation-new-no">{{ record.verifiedSpecimenNo || '—' }}</dd>
        <dt>待处理差异</dt>
        <dd data-testid="continuation-diff">{{ record.pendingDiff || '—' }}</dd>
        <dt>提交次数</dt>
        <dd data-testid="continuation-submit-count">{{ record.submitCount }}</dd>
        <dt>交接时间</dt>
        <dd data-testid="continuation-handover-time">{{ record.handoverTime || '—' }}</dd>
        <dt>复核标记</dt>
        <dd data-testid="continuation-review-marks">
          {{ record.receiverVerified ? '接收人已核对' : '接收人未核对' }} /
          {{ record.reviewerVerified ? '样品登记已复核' : '样品登记未复核' }}
        </dd>
      </dl>

      <p v-if="confirmation" class="confirmation-note" data-testid="continuation-confirmation">
        核对记录：旧号 {{ confirmation.previousSpecimenNo || '—' }}，采用新号
        {{ confirmation.adoptedSpecimenNo || '—' }}，复核号 {{ confirmation.verifiedSpecimenNo || '—' }}，
        交接时间 {{ confirmation.handoverTime || '—' }}，{{ confirmation.confirmed ? '已确认' : '待确认' }}
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

import {
  checkContinuationReceiver,
  completeContinuationExit,
  confirmContinuationHandover,
  listEntries,
  moduleMeta,
  openContinuationTicket,
  openOrCreateContinuationTicket,
  placeContinuationPhysical,
  reloadContinuationTakeover,
  resumeContinuationTicket,
  saveContinuationDraft,
  submitContinuationTicket,
} from '@/api/local-service'
import type { ContinuationRecord, EntryRow, HandoverConfirmation } from '@/data/types'

const props = defineProps<{ orderNo?: string }>()

const fields = moduleMeta('chain').fields
const orderInput = ref('')
const hint = ref('')
const record = ref<ContinuationRecord>()
const draft = ref<Record<string, string>>({})
const confirmation = ref<HandoverConfirmation>()
const rows = ref<EntryRow[]>([])

const ACTIVE_KEY = 'field-sampler:active-continuation'

// 当前标签页正在办哪张接件单放在 sessionStorage：刷新/重开本页仍恢复原单，
// 另开一个标签页办 J9 时不会被这个标签页的 J8 顶掉。
function activeKey(): string {
  try {
    return window.sessionStorage.getItem(ACTIVE_KEY) ?? ''
  } catch {
    return ''
  }
}

function setActiveKey(orderNo: string): void {
  try {
    window.sessionStorage.setItem(ACTIVE_KEY, orderNo)
  } catch {
    /* 隐私模式等无法写入时忽略 */
  }
}

function rowFor(orderNo: string): EntryRow | undefined {
  return rows.value.find((row) => String(row['流转编号'] ?? '').trim() === orderNo)
}

function applyRecord(next: ContinuationRecord | undefined) {
  record.value = next
  draft.value = next ? { ...next.draft } : {}
  // 凭证里的号码可能已被跨页面的复核更正，草稿要回填成最新号码。
  if (next && next.verifiedSpecimenNo) draft.value['样品编号'] = next.verifiedSpecimenNo
  confirmation.value = next ? reloadContinuationTakeover(next.orderNo).confirmation : undefined
  if (next) setActiveKey(next.orderNo)
}

function openOrder() {
  hint.value = ''
  const orderNo = orderInput.value.trim()
  if (!orderNo) {
    hint.value = '请先输入接件单号'
    return
  }
  const row = rowFor(orderNo)
  if (row) {
    // 只为这一张原单开凭证：不会把 J8 的交接时间装进 J9 的空表。
    const opened = openContinuationTicket(Number(row.id), orderNo)
    applyRecord(opened.record)
    hint.value = `已恢复原单 ${orderNo} 的续办草稿`
    return
  }
  const resumed = resumeContinuationTicket(orderNo)
  if (resumed) {
    applyRecord(resumed)
    hint.value = `已恢复接件单 ${orderNo} 的续办草稿`
    return
  }
  // J9 尚未开单：只开当前接件单自己的空表，不带入任何其他接件单的交接时间。
  const blank = openOrCreateContinuationTicket(orderNo)
  if (blank) {
    applyRecord(blank)
    hint.value = `接件单 ${orderNo} 尚未关联原单，已打开本单空表`
    return
  }
  hint.value = `没有找到接件单 ${orderNo} 的原单`
  record.value = undefined
  draft.value = {}
}

function reloadTakeover() {
  const orderNo = orderInput.value.trim() || record.value?.orderNo || ''
  if (!orderNo) {
    hint.value = '请先输入接件单号'
    return
  }
  const latest = reloadContinuationTakeover(orderNo)
  if (!latest.record) {
    hint.value = `没有找到接件单 ${orderNo} 的续办凭证`
    return
  }
  applyRecord(latest.record)
  hint.value = `当前接管结果：${latest.record.takeover.state}`
}

function saveDraft() {
  if (!record.value) return
  const saved = saveContinuationDraft(record.value.orderNo, { ...draft.value })
  if (saved) applyRecord(saved)
}

function receiverCheck() {
  if (!record.value) return
  saveDraft()
  const saved = checkContinuationReceiver(record.value.orderNo)
  if (saved) applyRecord(saved)
}

function placePhysical() {
  if (!record.value) return
  const saved = placeContinuationPhysical(record.value.orderNo, true)
  if (saved) applyRecord(saved)
}

function completeExit() {
  if (!record.value) return
  const saved = completeContinuationExit(record.value.orderNo, true)
  if (saved) applyRecord(saved)
}

function submit() {
  if (!record.value) return
  saveDraft()
  const result = submitContinuationTicket(record.value.orderNo)
  hint.value = result.message
  applyRecord(reloadContinuationTakeover(record.value.orderNo).record)
}

function confirm() {
  if (!record.value) return
  const result = confirmContinuationHandover(record.value.orderNo)
  hint.value = result.message
  applyRecord(reloadContinuationTakeover(record.value.orderNo).record)
}

function openFromProps(orderNo?: string) {
  if (!orderNo) return
  orderInput.value = orderNo
  openOrder()
}

watch(
  () => props.orderNo,
  (value) => openFromProps(value),
)

onMounted(() => {
  rows.value = listEntries('chain').items
  const preferred = props.orderNo || activeKey() || ''
  if (preferred) {
    openFromProps(preferred)
    return
  }
  const first = rows.value[0]
  if (first) openFromProps(String(first['流转编号'] ?? ''))
})
</script>
