<script setup lang="ts">
import { finishingApi } from '~/services/api'
import { FINISHING_BULK_LIMIT, type FinishingBulkResult } from '~/services/api/finishing'
import { useConfirm } from '~/composables/useConfirm'
import { useToastStore } from '~/stores/toast'
import type { FinishingBoard, FinishingScanResult } from '~/types'
import { useAuthStore } from '~/stores/auth'
import { ApiError, errorMessage } from '~/utils/api-error'
import { formatDateTime } from '~/utils/format'
import { productionSiteFilterOptions } from '~/utils/productionSite'

// Chuyển sang hoàn thiện — anh Kiên 21/12/2026: "anh đang cần thêm một khâu quét khi
// mà lấy hàng từ khu vực cắt sang khu vực hoàn thiện".
//
//   - Người bê hàng quét tem sản phẩm (cùng QR mã item mà trạm QC quét). Hệ thống ghi
//     ai chuyển, lúc nào. Trạng thái sản xuất không đổi: QC vẫn quét như cũ.
//   - Quét trùng → báo đã chuyển lúc nào, ai chuyển. Chưa cắt xong / đã QC / đã huỷ /
//     khác xưởng → báo đỏ, nói rõ vì sao.
//   - Bảng "Còn ở khu cắt": đã cắt xong mà chưa ai quét chuyển, nằm lâu nhất lên đầu.
//     Bảng "Vừa chuyển hôm nay": ai chuyển gì, lúc nào.
useHead({ title: 'Chuyển sang hoàn thiện' })
const auth = useAuthStore()

const canScan = computed(() => auth.can('production.manage') || auth.can('qc.manage'))
// Tài khoản bị giới hạn xưởng luôn chỉ thấy xưởng mình: không hiện ô lọc.
const siteLocked = computed(() => !!auth.user?.production_site)
const site = ref('')
const siteOptions = productionSiteFilterOptions()

// ---- Danh sách -------------------------------------------------------------
const board = ref<FinishingBoard | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
async function load() {
  loading.value = true
  loadError.value = null
  try {
    const { data } = await finishingApi.board(siteLocked.value ? '' : site.value)
    board.value = data
  } catch (e) {
    loadError.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
watch(site, () => void load())

const waiting = computed(() => board.value?.waiting_at_cut ?? [])
const today = computed(() => board.value?.transferred_today ?? [])

// ---- Chọn nhiều rồi chuyển hàng loạt (anh Kiên 22/12: dồn hơn trăm tem ở khu cắt) ----
// Danh sách "Còn ở khu cắt" tải trọn (tối đa 500, theo ô lọc xưởng) nên "chọn tất cả"
// là mọi dòng đang hiện. Làm mới định kỳ: bỏ khỏi lựa chọn dòng không còn trong danh sách.
const toast = useToastStore()
const selected = ref<Set<number>>(new Set())
const selectedCount = computed(() => waiting.value.filter((r) => selected.value.has(r.item_id)).length)
const allSelected = computed(() => waiting.value.length > 0 && selectedCount.value === waiting.value.length)
watch(waiting, (rows) => {
  const live = new Set(rows.map((r) => r.item_id))
  const next = new Set([...selected.value].filter((id) => live.has(id)))
  if (next.size !== selected.value.size) selected.value = next
})
watch(site, () => (selected.value = new Set()))
function toggleRow(id: number) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}
function toggleAll() {
  selected.value = allSelected.value ? new Set() : new Set(waiting.value.map((r) => r.item_id))
}
const bulkBusy = ref(false)
const bulkResult = ref<FinishingBulkResult | null>(null)
async function bulkTransfer() {
  const rows = waiting.value.filter((r) => selected.value.has(r.item_id))
  if (!rows.length || bulkBusy.value) return
  if (rows.length > FINISHING_BULK_LIMIT) {
    toast.error(`Mỗi lần chuyển tối đa ${FINISHING_BULK_LIMIT} tem, đang chọn ${rows.length}`)
    return
  }
  const ok = await useConfirm().confirm({
    title: 'Chuyển sang hoàn thiện',
    message: `Chuyển ${rows.length} tem sang khu hoàn thiện? Hệ thống ghi bạn là người chuyển, lúc này. Tem nào không hợp lệ sẽ bị bỏ qua và báo lý do.`,
    confirmText: `Chuyển ${rows.length} tem`,
    items: rows.map((r) => `${r.item_code} · đơn ${r.order_code} · ${r.sku_code}`),
  })
  if (!ok) return
  bulkBusy.value = true
  try {
    const { data } = await finishingApi.bulk(rows.map((r) => r.item_id))
    bulkResult.value = data
    selected.value = new Set()
    if (data.failed.length) toast.error(`Đã chuyển ${data.transferred}/${data.requested} tem, ${data.failed.length} tem lỗi`)
    else toast.success(`Đã chuyển ${data.transferred} tem sang hoàn thiện`)
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    bulkBusy.value = false
    void load()
  }
}

function ago(iso?: string | null): string {
  if (!iso) return '—'
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (mins < 60) return `${mins} phút`
  const h = Math.floor(mins / 60)
  if (h < 48) return `${h} giờ`
  return `${Math.floor(h / 24)} ngày`
}
// Nằm ở khu cắt quá 4 giờ thì tô đỏ cho dễ thấy món bị bỏ quên.
const stale = (iso?: string | null) => !!iso && Date.now() - new Date(iso).getTime() > 4 * 3600_000
const timeOnly = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—'

// ---- Quét ------------------------------------------------------------------
const code = ref('')
const scanInput = ref<HTMLInputElement | null>(null)
const scanning = ref(false)
const last = ref<FinishingScanResult | null>(null)
// Lỗi quét: 'warn' = đã chuyển rồi (không sao, chỉ báo), 'error' = không chuyển được.
const scanError = ref<{ kind: 'warn' | 'error'; text: string } | null>(null)

function focusScan() {
  nextTick(() => scanInput.value?.focus())
}

async function scan() {
  const value = code.value.trim()
  if (!value || scanning.value) return
  primeAudio()
  scanning.value = true
  scanError.value = null
  try {
    const { data } = await finishingApi.scan(value)
    last.value = data
    beep('ok')
    void load()
  } catch (e) {
    last.value = null
    const already = e instanceof ApiError && e.code === 'FINISHING_ALREADY'
    scanError.value = { kind: already ? 'warn' : 'error', text: errorMessage(e) }
    beep(already ? 'warn' : 'error')
  } finally {
    scanning.value = false
    code.value = ''
    focusScan()
  }
}

// Bíp bằng Web Audio API như ô quét in label (components/ship/LabelScanBox.vue):
// một tiếng cao = đã ghi; hai tiếng trầm = lỗi; một tiếng trầm = đã chuyển từ trước.
let audioCtx: AudioContext | null = null
function primeAudio() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    audioCtx ??= new Ctx()
    if (audioCtx.state === 'suspended') void audioCtx.resume()
  } catch {
    audioCtx = null
  }
}
function beep(kind: 'ok' | 'warn' | 'error') {
  const ctx = audioCtx
  if (!ctx) return
  try {
    const tones: Array<[number, number]> = kind === 'ok' ? [[880, 0]] : kind === 'warn' ? [[440, 0]] : [[330, 0], [330, 0.22]]
    for (const [freq, at] of tones) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = kind === 'error' ? 'square' : 'sine'
      osc.frequency.value = freq
      const t0 = ctx.currentTime + at
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + 0.18)
    }
  } catch {
    /* âm thanh chỉ là phụ */
  }
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(async () => {
  await load()
  focusScan()
  // Khu cắt chuyển chặng liên tục: làm mới định kỳ cho bảng khỏi cũ.
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') void load()
  }, 30000)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div>
    <PageHeader
      title="Chuyển sang hoàn thiện"
      subtitle="Bê hàng đã cắt từ khu cắt sang khu hoàn thiện thì quét tem từng sản phẩm. Hệ thống ghi ai chuyển, lúc nào; bảng dưới cho biết món nào còn nằm ở khu cắt."
    >
      <template #actions>
        <select v-if="!siteLocked" v-model="site" class="input w-auto" aria-label="Xưởng">
          <option v-for="o in siteOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
        <button class="btn-secondary whitespace-nowrap" :disabled="loading" @click="load">
          <UiSpinner v-if="loading" :size="14" /><UiIcon v-else name="refresh" :size="16" /> Làm mới
        </button>
      </template>
    </PageHeader>

    <!-- Ô quét -->
    <div v-if="canScan" class="card mb-5 p-4">
      <form class="flex flex-col gap-3 sm:flex-row sm:items-end" @submit.prevent="scan">
        <div class="flex-1">
          <label class="label" for="finishing-scan">Tem sản phẩm</label>
          <input
            id="finishing-scan"
            ref="scanInput"
            v-model="code"
            class="input font-mono text-base"
            placeholder="Quét hoặc nhập mã tem rồi Enter… (vd 102431_1/2)"
            autocomplete="off"
            spellcheck="false"
          />
        </div>
        <button type="submit" class="btn-primary sm:w-48" :disabled="scanning || !code.trim()">
          <UiSpinner v-if="scanning" :size="16" /><UiIcon v-else name="chevron-right" :size="16" /> Chuyển
        </button>
      </form>

      <div
        v-if="last"
        class="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-4 dark:border-emerald-500/60 dark:bg-emerald-500/10"
      >
        <UiIcon name="check" :size="32" class="text-emerald-600 dark:text-emerald-400" />
        <div class="min-w-0 flex-1">
          <p class="text-lg font-bold text-emerald-900 dark:text-emerald-100">
            Đã chuyển <span class="font-mono">{{ last.item_code }}</span> sang hoàn thiện
          </p>
          <p class="text-sm text-emerald-800 dark:text-emerald-200">
            Đơn <NuxtLink :to="`/orders/${last.order_id}`" class="font-mono font-semibold hover:underline">{{ last.order_code }}</NuxtLink>
            · {{ last.sku_code }} · SL {{ last.quantity }}<template v-if="last.production_site"> · xưởng {{ last.production_site }}</template>
            · {{ timeOnly(last.transferred_at) }}<template v-if="last.transferred_by"> · {{ last.transferred_by }}</template>
          </p>
        </div>
      </div>
      <p
        v-else-if="scanError"
        class="mt-4 rounded-xl border-2 px-4 py-3 text-base font-semibold"
        :class="
          scanError.kind === 'warn'
            ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-500/60 dark:bg-amber-500/10 dark:text-amber-100'
            : 'border-rose-400 bg-rose-50 text-rose-800 dark:border-rose-500/60 dark:bg-rose-500/10 dark:text-rose-200'
        "
      >
        {{ scanError.text }}
      </p>
    </div>

    <p v-if="loadError" class="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-rose-500/10 dark:text-rose-300">
      {{ loadError }}
    </p>

    <div
      v-if="bulkResult"
      class="mb-4 rounded-xl border-2 px-4 py-3"
      :class="
        bulkResult.failed.length
          ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-500/60 dark:bg-amber-500/10 dark:text-amber-100'
          : 'border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-500/60 dark:bg-emerald-500/10 dark:text-emerald-100'
      "
    >
      <div class="flex items-start justify-between gap-3">
        <p class="text-base font-semibold">
          Đã chuyển {{ bulkResult.transferred }}/{{ bulkResult.requested }} tem sang hoàn thiện<template v-if="bulkResult.failed.length">, {{ bulkResult.failed.length }} tem không chuyển được:</template>
        </p>
        <button class="btn-secondary px-2 py-1 text-xs" @click="bulkResult = null">Đóng</button>
      </div>
      <ul v-if="bulkResult.failed.length" class="mt-2 max-h-48 space-y-1 overflow-y-auto text-sm">
        <li v-for="f in bulkResult.failed" :key="f.item_id">
          <span class="font-mono font-semibold">{{ f.item_code || `#${f.item_id}` }}</span>: {{ f.message }}
        </li>
      </ul>
    </div>

    <div class="grid gap-5 2xl:grid-cols-2">
      <!-- Còn ở khu cắt -->
      <div class="card overflow-hidden">
        <div class="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 class="text-base font-semibold text-foreground">
            Còn ở khu cắt <span class="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">{{ waiting.length }}</span>
          </h2>
          <span class="text-xs text-muted-foreground">đã cắt xong, chưa quét chuyển · nằm lâu nhất lên đầu</span>
        </div>
        <div class="overflow-x-auto">
          <table class="min-w-full divide-y divide-border">
            <thead class="bg-muted">
              <tr>
                <th v-if="canScan" class="table-th w-12">
                  <label class="flex h-11 w-11 cursor-pointer items-center justify-center" :title="`Chọn tất cả ${waiting.length} tem`">
                    <input
                      type="checkbox"
                      class="h-6 w-6 cursor-pointer rounded accent-primary"
                      :checked="allSelected"
                      :indeterminate.prop="selectedCount > 0 && !allSelected"
                      :disabled="!waiting.length || bulkBusy"
                      aria-label="Chọn tất cả tem còn ở khu cắt"
                      @change="toggleAll"
                    />
                  </label>
                </th>
                <th class="table-th">Mã tem</th>
                <th class="table-th">Đơn</th>
                <th class="table-th">SKU</th>
                <th class="table-th">SL</th>
                <th class="table-th">Xưởng</th>
                <th class="table-th">Cắt xong</th>
                <th class="table-th">Đã nằm</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr v-for="r in waiting" :key="r.item_id" :class="selected.has(r.item_id) ? 'bg-primary/5' : ''">
                <td v-if="canScan" class="table-td py-0">
                  <label class="flex h-11 w-11 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      class="h-6 w-6 cursor-pointer rounded accent-primary"
                      :checked="selected.has(r.item_id)"
                      :disabled="bulkBusy"
                      :aria-label="`Chọn tem ${r.item_code}`"
                      @change="toggleRow(r.item_id)"
                    />
                  </label>
                </td>
                <td class="table-td font-mono font-semibold">{{ r.item_code }}</td>
                <td class="table-td">
                  <NuxtLink :to="`/orders/${r.order_id}`" class="font-mono text-primary hover:underline">{{ r.order_code }}</NuxtLink>
                </td>
                <td class="table-td">{{ r.sku_code }}</td>
                <td class="table-td tabular-nums">{{ r.quantity }}</td>
                <td class="table-td">{{ r.production_site || '—' }}</td>
                <td class="table-td whitespace-nowrap">{{ r.cut_at ? formatDateTime(r.cut_at) : '—' }}</td>
                <td class="table-td whitespace-nowrap" :class="stale(r.cut_at) ? 'font-semibold text-rose-600 dark:text-rose-400' : ''">
                  {{ ago(r.cut_at) }}
                </td>
              </tr>
              <tr v-if="!waiting.length && !loading">
                <td :colspan="canScan ? 8 : 7" class="table-td py-8 text-center text-muted-foreground">Khu cắt không còn món nào chờ chuyển.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="board?.truncated" class="border-t border-border px-4 py-2 text-xs text-muted-foreground">Chỉ hiện 500 món đầu.</p>
      </div>

      <!-- Vừa chuyển hôm nay -->
      <div class="card overflow-hidden">
        <div class="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 class="text-base font-semibold text-foreground">
            Vừa chuyển hôm nay <span class="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-sm text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">{{ today.length }}</span>
          </h2>
          <span class="text-xs text-muted-foreground">mới nhất lên đầu</span>
        </div>
        <div class="overflow-x-auto">
          <table class="min-w-full divide-y divide-border">
            <thead class="bg-muted">
              <tr>
                <th class="table-th">Giờ</th>
                <th class="table-th">Mã tem</th>
                <th class="table-th">Đơn</th>
                <th class="table-th">SKU</th>
                <th class="table-th">SL</th>
                <th class="table-th">Người chuyển</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr v-for="r in today" :key="`${r.item_id}-${r.transferred_at}`">
                <td class="table-td whitespace-nowrap tabular-nums">{{ timeOnly(r.transferred_at) }}</td>
                <td class="table-td font-mono font-semibold">{{ r.item_code }}</td>
                <td class="table-td">
                  <NuxtLink :to="`/orders/${r.order_id}`" class="font-mono text-primary hover:underline">{{ r.order_code }}</NuxtLink>
                </td>
                <td class="table-td">{{ r.sku_code }}</td>
                <td class="table-td tabular-nums">{{ r.quantity }}</td>
                <td class="table-td">{{ r.transferred_by || '—' }}</td>
              </tr>
              <tr v-if="!today.length && !loading">
                <td colspan="6" class="table-td py-8 text-center text-muted-foreground">Hôm nay chưa chuyển món nào.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
    <!-- Thanh hành động dính đáy (điện thoại anh Kiên dùng một tay) -->
    <div v-if="canScan && selectedCount > 0" class="h-24" aria-hidden="true" />
    <div
      v-if="canScan && selectedCount > 0"
      class="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-3 pt-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur"
      style="padding-bottom: max(0.75rem, env(safe-area-inset-bottom))"
    >
      <div class="mx-auto flex max-w-3xl items-center gap-2">
        <button class="btn-secondary h-12 shrink-0 px-3" :disabled="bulkBusy" @click="selected = new Set()">Bỏ chọn</button>
        <button class="btn-primary h-12 flex-1 text-base font-semibold" :disabled="bulkBusy" @click="bulkTransfer">
          <UiSpinner v-if="bulkBusy" :size="16" /><UiIcon v-else name="chevron-right" :size="18" />
          Chuyển {{ selectedCount }} tem sang hoàn thiện
        </button>
      </div>
    </div>
  </div>
</template>
