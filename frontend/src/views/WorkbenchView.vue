<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <p class="derived-line">
      <span v-for="item in derivedMetrics" :key="item.label" class="derived-item">
        {{ item.label }}：{{ item.value }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <label class="filter-item">
        <span>状态</span>
        <input v-model="filters['状态']" data-testid="filter-status" placeholder="按状态检索" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>{{ meta.traceLabel }}</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>
            {{ row.status }}
            <span v-if="row.abnormal" class="flag">异常</span>
          </td>
          <td class="trace-cell">{{ traces[String(row.id)] || '—' }}</td>
          <td class="row-actions">
            <button
              v-for="action in allowedActions(row)"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
            <span v-if="!allowedActions(row).length" class="muted">已到终点</span>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 3" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input
            v-model="createValues[field]"
            :data-testid="`create-${field}`"
            :required="domainRequired.includes(field)"
          />
        </label>
        <label v-for="input in meta.inputs" :key="input.field" class="create-field">
          <span>{{ input.label }}</span>
          <input
            v-model="createValues[input.field]"
            :data-testid="`create-${input.field}`"
            :placeholder="input.placeholder"
            :required="input.required"
          />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="effectMessages.length" class="effect-text">{{ effectMessages.join('；') }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  moduleSnapshot,
  runAction as applyAction,
  traceEntry,
} from '@/api/local-service'
import { domainFor } from '@/domain'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const domain = domainFor(props.moduleKey)

// 各模块领域快照里派生指标的中文名；没有登记的键不展示。
const DERIVED_LABELS: Record<string, string> = {
  enabledMileage: '已启用里程合计',
  enabledWithoutPermit: '无有效许可的已启用路线',
  waitingWithoutPermit: '缺许可的待确认点位',
  meanAltitude: '平均海拔',
  reviewedCover: '已复核盖度均值',
  waitingReview: '待复核',
  lowBattery: '电池偏低相机',
  pendingImage: '待导出影像',
  capacityTotal: '容量合计',
  verifiedMileage: '已校验里程',
  overspeedWaiting: '超速待校验',
  verifiedCount: '已校验条数',
  waitingByKind: '待补传分布',
  waitingTotal: '待补传合计',
  transferred: '已移交草稿',
  inFlight: '在途交接单',
  transferredDrafts: '移交草稿合计',
  urgent: '未闭环紧急异常',
  waiting: '待处理',
  fromReading: '读数超限来源',
  carriedPieces: '在外件数',
  lostPieces: '损耗件数',
  overRate: '超限占比',
  meanTemperature: '确认读数平均气温',
  waitingConfirm: '待确认',
  individuals: '已鉴定个体合计',
  waitingIdentify: '待鉴定',
  doubted: '存疑',
  linked: '已关联痕迹',
  orphanLink: '关联未生效',
  waitingCheck: '待核对',
  monitoring: '监测中',
  pollutedRate: '污染占比',
  dryRate: '干涸占比',
  highRiskWaiting: '高危未升级',
  waitingApprove: '待审批',
  effectiveToday: '今日有效许可',
  overCapacityRoutes: '超员路线',
  onDutyRate: '在岗占比',
  supervisors: '在岗负责人',
  reviewedMileage: '已审阅里程',
  driftedSummaries: '口径漂移小结',
  waitingExport: '待导出',
  frozen: '已冻结',
  delivered: '已送达',
}
const rows = ref<EntryRow[]>([])
const traces = ref<Record<string, string>>({})
const total = ref(0)
const errorMessage = ref('')
const effectMessages = ref<string[]>([])
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const domainRequired = domain.REQUIRED_FIELDS
const snapshot = ref(moduleSnapshot(meta.key))
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  {
    label: meta.metrics[1],
    value: rows.value.filter((row) => row.status === meta.statuses[1]).length,
  },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === meta.statuses[meta.statuses.length - 1]).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)
const derivedMetrics = computed(() =>
  Object.entries(snapshot.value as Record<string, unknown>)
    .filter(([key]) => DERIVED_LABELS[key])
    .map(([key, value]) => ({
      label: DERIVED_LABELS[key],
      value: typeof value === 'object' ? JSON.stringify(value) : String(value),
    })),
)

function allowedActions(row: EntryRow): string[] {
  return meta.transitions[String(row.status)] ?? []
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(
    [...meta.fields, ...meta.inputs.map((item) => item.field)].map((field) => [field, '']),
  )
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  effectMessages.value = []
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    effectMessages.value = [result.message]
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  effectMessages.value = []
  try {
    const result = await applyAction(meta.key, Number(row.id), action, Number(row['修订版本']) || 1)
    if (!result.ok) throw new Error(result.message)
    effectMessages.value = [result.message, ...(result.effects ?? [])]
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    const next: Record<string, string> = {}
    for (const row of payload.items) next[String(row.id)] = traceEntry(meta.key, Number(row.id))
    traces.value = next
    snapshot.value = moduleSnapshot(meta.key)
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>
