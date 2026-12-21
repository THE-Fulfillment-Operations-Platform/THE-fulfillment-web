<script setup lang="ts">
import { finishingApi } from '~/services/api'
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
              <tr v-for="r in waiting" :key="r.item_id">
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
                <td colspan="7" class="table-td py-8 text-center text-muted-foreground">Khu cắt không còn món nào chờ chuyển.</td>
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
  </div>
</template>
