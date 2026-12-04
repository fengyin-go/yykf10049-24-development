<template>
  <section class="review-panel" data-testid="specimen-review-panel">
    <header class="continuation-head">
      <div>
        <h3>样品登记复核</h3>
        <p class="page-desc">
          复核结果写回原接件待办；凭原接件续办凭证提交，并带着核对结果返回流转链条。
        </p>
      </div>
      <span class="legend-item">{{ orderInput || '未选择接件单' }}</span>
    </header>

    <div class="continuation-bar">
      <label class="filter-item">
        <span>接件单号</span>
        <input v-model="orderInput" data-testid="review-order" placeholder="原接件的流转编号" @change="loadOrder" />
      </label>
      <label class="filter-item">
        <span>复核新样品号</span>
        <input v-model="newSpecimenNo" data-testid="review-new-no" placeholder="本次采用的新号码" @input="saveReviewDraft" />
      </label>
      <button class="btn primary" data-testid="review-submit" type="button" :disabled="!orderInput" @click="submit">
        复核并写回原接件
      </button>
    </div>

    <p class="continuation-hint" data-testid="review-hint">{{ hint }}</p>

    <dl v-if="outcome" class="continuation-detail">
      <dt>曾核对旧号</dt>
      <dd data-testid="review-old-no">{{ previousNo || '—' }}</dd>
      <dt>本次采用新号</dt>
      <dd data-testid="review-adopted-no">{{ adoptedNo || '—' }}</dd>
      <dt>复核后号码</dt>
      <dd data-testid="review-verified-no">{{ outcome.verifiedSpecimenNo || '—' }}</dd>
      <dt>交接时间</dt>
      <dd data-testid="review-handover-time">{{ outcome.handoverTime || confirmation?.handoverTime || '—' }}</dd>
      <dt>待处理差异</dt>
      <dd data-testid="review-diff">{{ outcome.pendingDiff || '—' }}</dd>
      <dt>接管结果</dt>
      <dd data-testid="review-takeover">{{ outcome.takeover.state }}</dd>
    </dl>
    <p v-if="outcome" class="continuation-hint" data-testid="review-back-link">
      复核结果已返回原接件待办：旧号 {{ previousNo || '—' }}，本次采用 {{ adoptedNo || '—' }}。
      可回流转换链条凭接件续办凭证提交。
    </p>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { findContinuationForSpecimen, moduleMeta, reloadContinuationTakeover, resumeContinuationTicket, reviewSpecimenAndWriteBack } from '@/api/local-service'
import type { ContinuationRecord, HandoverConfirmation } from '@/data/types'
import { readFormDraft, readReviewDraft, saveReviewDraft as persistReviewDraft } from '@/data/form-drafts'

const props = defineProps<{ orderNo?: string }>()

const orderInput = ref('')
const newSpecimenNo = ref('')
const hint = ref('')
const outcome = ref<ContinuationRecord>()
const confirmation = ref<HandoverConfirmation>()
const previousNo = ref('')
const adoptedNo = ref('')

function loadOrder() {
  const orderNo = orderInput.value.trim()
  if (!orderNo) {
    outcome.value = undefined
    return
  }
  const savedDraft = readReviewDraft(orderNo)
  newSpecimenNo.value = savedDraft?.['新样品号'] ?? ''
  // 先按接件单号找原接件，再按样品号（可能是复核前旧号）找回同一张接件。
  const found =
    resumeContinuationTicket(orderNo) ??
    findContinuationForSpecimen(orderNo) ??
    (savedDraft?.['旧样品号'] ? findContinuationForSpecimen(savedDraft['旧样品号']) : undefined)
  if (found) {
    orderInput.value = found.orderNo
    showOutcome(found)
    newSpecimenNo.value = found.verifiedSpecimenNo || newSpecimenNo.value
    return
  }
  outcome.value = undefined
  hint.value = `没有找到接件单 ${orderNo} 的接件续办凭证`
}

function showOutcome(record: ContinuationRecord) {
  outcome.value = record
  const latest = reloadContinuationTakeover(record.orderNo)
  confirmation.value = latest.confirmation
  previousNo.value = latest.confirmation?.previousSpecimenNo || record.originalSpecimenNo
  adoptedNo.value = latest.confirmation?.adoptedSpecimenNo || record.verifiedSpecimenNo
}

function saveReviewDraft() {
  const orderNo = orderInput.value.trim()
  if (!orderNo) return
  persistReviewDraft(orderNo, {
    新样品号: newSpecimenNo.value,
    旧样品号: outcome.value?.originalSpecimenNo ?? '',
  })
}

function submit() {
  const orderNo = orderInput.value.trim()
  if (!orderNo) {
    hint.value = '请先输入接件单号'
    return
  }
  const result = reviewSpecimenAndWriteBack(orderNo, newSpecimenNo.value)
  hint.value = result.message
  if (!result.ok || !result.record) return
  showOutcome(result.record)
  hint.value = `复核结果已写回原接件待办：曾核对旧号 ${previousNo.value || '—'}，本次采用 ${adoptedNo.value || '—'}`
  saveReviewDraft()
}

onMounted(() => {
  // 表单草稿按接件单号隔离恢复，J8 的复核号码不会出现在 J9。
  const preferred = props.orderNo || readFormDraft('specimen-review')?.['接件单号'] || ''
  if (preferred) {
    orderInput.value = preferred
    loadOrder()
  }
  void moduleMeta('specimen').fields
})
</script>
