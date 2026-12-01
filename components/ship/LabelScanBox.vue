<script setup lang="ts">
import { ordersApi } from '~/services/api'
import type { LabelScanResult } from '~/services/api/orders'
import { errorMessage } from '~/utils/api-error'
import { useToastStore } from '~/stores/toast'
import { useAuthStore } from '~/stores/auth'
import { useShippingChannels } from '~/composables/useShippingChannels'
import { CHANNEL_UNKNOWN_CLASSES, channelColorClasses } from '~/utils/shippingChannels'

// "Quét in label": quét tem QR nội bộ của đơn (hoặc tem sản phẩm) là in ngay label
// của đơn đó. CHỈ ĐỌC — không đổi trạng thái đơn, không bàn giao, không gọi THE
// tạo label. Dùng sau khi QC + đóng hàng xong, khi cần in lại label mua ngoài.
//
// Mỗi lần quét: banner TO, màu của đơn vị gửi ("ĐI GKE", "ĐI THE") + một tiếng bíp,
// đứng yên tới lần quét sau — người đóng hàng nhìn từ xa là biết bỏ kiện vào đống
// nào. Đơn "Chưa rõ đơn vị gửi" (chỉ còn ở đơn cũ có link label mà chưa có đơn vị):
// banner đỏ, bíp hai tiếng trầm, KHÔNG in cho tới khi chọn hãng của label (lưu hẳn
// vào đơn) — rồi mới in. Đơn vị mặc định (THE) không có trong danh sách chọn: đơn
// có link label không đi THE.
//
// Label hiện trong modal dùng chung (useLabelPrint) rồi tự mở hộp in. In xong thì
// modal tự đóng và focus trả về ô quét để quét tiếp. Quét mã mới khi modal còn mở
// thì label mới thay label cũ.

const emit = defineEmits<{ close: [] }>()
const toast = useToastStore()
const auth = useAuthStore()
const { printTHELabels, printExternalLabels } = useLabelPrint()
const channels = useShippingChannels()
onMounted(() => channels.load())
// Chọn đơn vị cho đơn chưa rõ: người đứng trạm (Chờ gửi hàng — Thao tác) hoặc người sửa đơn.
const canPick = computed(() => auth.can('ship_queue.manage') || auth.can('orders.manage'))

// Quét trùng một đơn trong khoảng này thì không in lần hai (máy quét hay bắn đúp,
// hoặc thợ quét lại tờ vừa in).
const DUP_MS = 10_000

type Outcome = 'printed' | 'no_label' | 'load_error' | 'error' | 'recent' | 'unknown_channel'
interface LogEntry {
  key: number
  code: string
  time: string
  outcome: Outcome
  order_id?: number
  internal_code?: string
  store_order_id?: string
  /** Loại label đã in / định in. */
  kind?: 'ext' | 'the'
  /** Đơn chưa QC xong nhưng vẫn in — ghi chú cho người soát. */
  notQc?: string
  reason?: string
  /** Đơn vị gửi lúc quét (để quét trùng vẫn dựng lại được banner). */
  channel?: ChannelInfo
}

/** Đơn vị gửi của đơn vừa quét. unknown = chưa rõ → không in. */
interface ChannelInfo {
  name?: string
  color?: string
  unknown: boolean
}

/** Banner lớn của lần quét gần nhất — đứng yên tới lần quét sau. */
interface Banner {
  order_id: number
  internal_code?: string
  store_order_id?: string
  /** Mã đã quét — dùng để quét lại (in) sau khi chọn đơn vị. */
  code: string
  channel: ChannelInfo
}

const code = ref('')
const input = ref<HTMLInputElement | null>(null)
const log = ref<LogEntry[]>([])
const busy = ref(0)
let logKey = 0
/** Đơn vừa in: order_id → thời điểm. Đặt ngay khi tra xong mã (trước khi tải) để hai lần quét sát nhau không in đúp. */
const recentOrders = new Map<number, number>()
/** Mã gõ vào vừa in: bắt quét trùng ĐỒNG BỘ, trước khi mở cửa sổ. */
const recentCodes = new Map<string, { at: number; entry: LogEntry }>()

const lastEntry = computed(() => log.value[0])
const printedCount = computed(() => log.value.filter((e) => e.outcome === 'printed').length)
const problemCount = computed(
  () => log.value.filter((e) => ['no_label', 'load_error', 'error', 'unknown_channel'].includes(e.outcome)).length,
)

// ---- Banner + bíp -----------------------------------------------------------
const banner = ref<Banner | null>(null)
/** Số thứ tự lần quét: câu trả lời về muộn của lần quét cũ không được đè banner mới. */
let scanSeq = 0
const pick = ref<string>('')
const savingPick = ref(false)
const pickOptions = computed(() =>
  channels.active.value.filter((c) => !c.is_default_no_label).map((c) => ({ value: String(c.id), label: c.name })),
)

function showBanner(seq: number, b: Banner) {
  if (seq !== scanSeq) return
  banner.value = b
  pick.value = ''
  beep(b.channel.unknown)
}

const bannerClasses = computed(() =>
  !banner.value || banner.value.channel.unknown ? CHANNEL_UNKNOWN_CLASSES : channelColorClasses(banner.value.channel.color),
)
const bannerText = computed(() => {
  const b = banner.value
  if (!b) return ''
  if (b.channel.unknown) return 'CHƯA RÕ ĐƠN VỊ GỬI'
  return `ĐI ${(b.channel.name || '?').toUpperCase()}`
})

// Bíp bằng Web Audio API (không cần file âm thanh). AudioContext được tạo / đánh
// thức ngay trong lúc gõ phím Enter của máy quét (thao tác của người dùng) để
// trình duyệt cho phát; tiếng bíp phát sau khi tra mã xong.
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
/** Một tiếng bíp cao = biết đơn vị; hai tiếng trầm = chưa rõ đơn vị, phải chọn. */
function beep(alert: boolean) {
  const ctx = audioCtx
  if (!ctx) return
  try {
    const tones: Array<[number, number]> = alert ? [[330, 0], [330, 0.22]] : [[880, 0]]
    for (const [freq, at] of tones) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = alert ? 'square' : 'sine'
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
    // Không phát được tiếng thì thôi — banner vẫn hiện.
  }
}
onBeforeUnmount(() => {
  void audioCtx?.close()
  audioCtx = null
})

/** Chọn đơn vị cho đơn chưa rõ: lưu hẳn vào đơn, rồi quét lại chính mã đó để in. */
async function savePickAndPrint() {
  const b = banner.value
  if (!b || !b.channel.unknown || !pick.value || savingPick.value) return
  primeAudio()
  savingPick.value = true
  try {
    const { data } = await ordersApi.setShippingChannel(b.order_id, { shipping_channel_id: Number(pick.value) })
    toast.success(`Đơn ${b.internal_code ?? b.code}: đi ${data.shipping_channel_name ?? ''}`)
    start(b.code, true)
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    savingPick.value = false
    focusInput()
  }
}

function focusInput() {
  nextTick(() => input.value?.focus())
}
onMounted(focusInput)

function timeNow() {
  return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
function push(e: Omit<LogEntry, 'key' | 'time'>): LogEntry {
  const entry: LogEntry = { key: ++logKey, time: timeNow(), ...e }
  log.value.unshift(entry)
  if (log.value.length > 50) log.value.splice(50)
  return entry
}

/** Handler phím Enter của máy quét (và nút "In label"). */
function submit() {
  const value = code.value.trim()
  code.value = ''
  focusInput()
  if (!value) return
  primeAudio()
  const seen = recentCodes.get(value)
  if (seen && Date.now() - seen.at < DUP_MS) {
    notifyRecent(value, seen.entry)
    return
  }
  start(value, false)
}

/** Nút "In lại" trong nhật ký. */
function reprint(entry: LogEntry) {
  start(entry.code, true)
}

function start(value: string, force: boolean) {
  void run(value, force)
}

function notifyRecent(value: string, order: Pick<LogEntry, 'order_id' | 'internal_code' | 'store_order_id' | 'kind' | 'channel'>) {
  push({
    code: value, outcome: 'recent', order_id: order.order_id, internal_code: order.internal_code,
    store_order_id: order.store_order_id, kind: order.kind, channel: order.channel,
  })
  // Quét trùng vẫn là một lần quét: banner nói lại đơn này đi đâu.
  if (order.order_id && order.channel) {
    showBanner(++scanSeq, {
      order_id: order.order_id, internal_code: order.internal_code, store_order_id: order.store_order_id,
      code: value, channel: order.channel,
    })
  }
  toast.info(`Đơn ${order.internal_code ?? value} vừa in — không in lần hai`)
}

async function run(value: string, force: boolean) {
  const seq = ++scanSeq
  busy.value++
  try {
    let res: LabelScanResult
    try {
      res = (await ordersApi.labelScan(value)).data
    } catch (e) {
      push({ code: value, outcome: 'error', reason: errorMessage(e) })
      toast.error(`${value}: ${errorMessage(e)}`)
      if (seq === scanSeq) banner.value = null
      return
    }
    const now = Date.now()
    const channel: ChannelInfo = {
      name: res.shipping_channel_name,
      color: res.shipping_channel_color,
      unknown: !!res.channel_unknown,
    }
    const base = {
      code: value, order_id: res.order_id, internal_code: res.internal_code, store_order_id: res.store_order_id, channel,
    }

    const last = recentOrders.get(res.order_id)
    if (!force && last !== undefined && now - last < DUP_MS) {
      notifyRecent(value, base)
      return
    }
    showBanner(seq, { order_id: res.order_id, internal_code: res.internal_code, store_order_id: res.store_order_id, code: value, channel })

    const notQc = res.qc_done
      ? undefined
      : `đơn chưa QC xong${res.total_items ? ` (còn ${res.unfinished_items ?? '?'}/${res.total_items} sản phẩm chưa đạt)` : ''}`

    const kind: 'ext' | 'the' | undefined = res.has_external_label ? 'ext' : res.the_tracking ? 'the' : undefined
    // Chưa rõ đơn vị gửi: không in — chọn đơn vị ở banner trước (lưu hẳn vào đơn).
    if (channel.unknown) {
      push({ ...base, outcome: 'unknown_channel', kind, notQc })
      toast.error(`Đơn ${res.internal_code}: chưa rõ đơn vị gửi — chọn đơn vị rồi mới in`)
      return
    }
    if (!kind) {
      push({ ...base, outcome: 'no_label', notQc })
      toast.error(`Đơn ${res.internal_code} chưa có label ngoài`)
      return
    }

    recentOrders.set(res.order_id, now)
    const target = [{ id: res.order_id, code: res.internal_code }]
    let failure: string | undefined
    try {
      const opts = { autoClose: true, onClosed: focusInput }
      const r = kind === 'ext' ? await printExternalLabels(target, opts) : await printTHELabels(target, opts)
      if (r.failed.length || !r.printed) failure = r.failed[0]?.reason ?? 'Không tải được label'
    } catch (e) {
      failure = errorMessage(e)
    }
    if (failure) {
      recentOrders.delete(res.order_id) // lỗi tải thì cho quét lại ngay
      push({ ...base, outcome: 'load_error', kind, notQc, reason: failure })
      toast.error(`Đơn ${res.internal_code}: không tải được label — ${failure}`)
      return
    }
    const entry = push({ ...base, outcome: 'printed', kind, notQc })
    recentCodes.set(value, { at: now, entry })
    if (notQc) toast.info(`Đã in label đơn ${res.internal_code} — ${notQc}`)
  } finally {
    busy.value--
    focusInput()
  }
}

const OUTCOME_TEXT: Record<Outcome, string> = {
  printed: 'đã in',
  no_label: 'chưa có label',
  load_error: 'lỗi tải label',
  error: 'lỗi',
  recent: 'vừa in — không in lần hai',
  unknown_channel: 'chưa in — chưa rõ đơn vị gửi',
}
function lineClass(o: Outcome) {
  if (o === 'printed') return 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200'
  if (o === 'recent') return 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200'
  return 'bg-red-50 text-red-700 dark:bg-rose-500/10 dark:text-rose-300'
}
</script>

<template>
  <div class="card mb-4 border-primary/40 p-4 ring-1 ring-primary/30" data-testid="label-scan-box">
    <div class="mb-3 flex items-start justify-between gap-3">
      <p class="text-xs text-muted-foreground">
        <b class="text-foreground">Quét in label:</b> quét tem QR nội bộ của đơn (hoặc tem sản phẩm) là in ngay label mua ngoài của đơn đó,
        kèm banner to <b class="text-foreground">"ĐI THE" / "ĐI GKE"…</b> và một tiếng bíp. Banner đỏ <b class="text-foreground">"Chưa rõ đơn vị gửi"</b>:
        chưa in — chọn đơn vị gửi ngay trên banner rồi mới in.
        Không đổi trạng thái đơn, không bàn giao, không gọi THE. Quét trùng một đơn trong 10 giây thì không in lần hai.
      </p>
    </div>

    <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div class="flex-1">
        <label class="label" for="label-scan">Quét QR trên đơn (mã nội bộ) hoặc tem sản phẩm</label>
        <input
          id="label-scan"
          ref="input"
          v-model="code"
          class="input font-mono text-base"
          placeholder="Quét hoặc nhập mã rồi Enter — label của đơn được in ngay…"
          autocomplete="off"
          spellcheck="false"
          @keydown.enter.prevent="submit"
        />
      </div>
      <button type="button" class="btn-primary sm:w-44" :disabled="!code.trim()" @click="submit">
        <UiIcon name="print" :size="16" /> In label
      </button>
      <button type="button" class="btn-secondary sm:w-32" @click="emit('close')">
        <UiIcon name="close" :size="16" /> Dừng quét
      </button>
    </div>

    <p v-if="busy" class="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
      <UiSpinner :size="14" /> Đang tra mã và tải label…
    </p>

    <!-- Đơn vị gửi của lần quét gần nhất: banner rất to, màu của đơn vị, đứng yên tới lần quét sau. -->
    <div
      v-if="banner"
      class="mt-3 rounded-xl px-5 py-4 text-center shadow-soft"
      :class="bannerClasses"
      role="status"
      aria-live="assertive"
      data-testid="channel-banner"
    >
      <p class="text-4xl font-black uppercase tracking-wide sm:text-6xl">{{ bannerText }}</p>
      <p class="mt-1 text-sm font-semibold opacity-90">
        Đơn <span class="font-mono">{{ banner.internal_code ?? banner.code }}</span>
        <span v-if="banner.store_order_id"> ({{ banner.store_order_id }})</span>
      </p>
      <template v-if="banner.channel.unknown">
        <p class="mt-2 text-sm font-medium">
          Đơn cũ có link label nhưng chưa có đơn vị gửi — chọn hãng của label để lưu vào đơn, rồi mới in label.
        </p>
        <div v-if="canPick" class="mx-auto mt-3 flex max-w-md flex-col items-stretch gap-2 text-left text-foreground sm:flex-row">
          <UiSelect
            v-model="pick"
            :options="pickOptions"
            placeholder="Chọn đơn vị gửi…"
            aria-label="Chọn đơn vị gửi"
            class="flex-1"
          />
          <button
            type="button"
            class="btn-secondary whitespace-nowrap"
            :disabled="!pick || savingPick"
            data-testid="channel-pick-save"
            @click="savePickAndPrint"
          >
            <UiSpinner v-if="savingPick" :size="16" />
            <UiIcon v-else name="print" :size="16" />
            Lưu &amp; in label
          </button>
        </div>
        <p v-else class="mt-2 text-sm font-semibold">
          Tài khoản này không chọn được đơn vị gửi — nhờ người có quyền Chờ gửi hàng (Thao tác) chọn, rồi quét lại.
        </p>
      </template>
    </div>

    <!-- Kết quả lần quét gần nhất, chữ to để đứng xa vẫn đọc được. -->
    <div
      v-if="lastEntry"
      class="mt-3 rounded-lg px-4 py-3 text-lg font-semibold"
      :class="lineClass(lastEntry.outcome)"
      role="status"
      data-testid="last-result"
    >
      <template v-if="lastEntry.outcome === 'printed'">Đã in label {{ lastEntry.kind === 'the' ? 'THE' : 'ngoài' }} — đơn {{ lastEntry.internal_code }}</template>
      <template v-else-if="lastEntry.outcome === 'no_label'">Đơn {{ lastEntry.internal_code }} chưa có label ngoài</template>
      <template v-else-if="lastEntry.outcome === 'recent'">Đơn {{ lastEntry.internal_code }} vừa in — không in lần hai</template>
      <template v-else-if="lastEntry.outcome === 'load_error'">Đơn {{ lastEntry.internal_code }}: không tải được label</template>
      <template v-else-if="lastEntry.outcome === 'unknown_channel'">Đơn {{ lastEntry.internal_code }}: chưa in — chưa rõ đơn vị gửi</template>
      <template v-else>{{ lastEntry.code }}: {{ lastEntry.reason }}</template>
      <span v-if="lastEntry.notQc" class="ml-2 text-sm font-medium">· {{ lastEntry.notQc }}</span>
    </div>

    <div v-if="log.length" class="mt-4 border-t border-border pt-3">
      <p class="mb-2 text-xs font-medium text-muted-foreground">
        Phiên quét này: <span class="font-semibold text-emerald-700 dark:text-emerald-300">{{ printedCount }}</span> lượt đã in
        <template v-if="problemCount > 0">
          · <span class="font-semibold text-red-700 dark:text-rose-300">{{ problemCount }}</span> lượt chưa in được
        </template>
      </p>
      <ul class="max-h-64 space-y-1 overflow-y-auto pr-1" data-testid="label-scan-log">
        <li
          v-for="entry in log"
          :key="entry.key"
          class="flex items-start gap-2 rounded-md px-2.5 py-1.5 text-sm"
          :class="lineClass(entry.outcome)"
        >
          <UiIcon :name="entry.outcome === 'printed' ? 'check' : 'alert'" :size="15" class="mt-0.5 shrink-0" />
          <span class="min-w-0 flex-1">
            <span class="font-mono text-xs opacity-80" title="Mã đã quét">{{ entry.code }}</span>
            <template v-if="entry.internal_code">
              · đơn <span class="font-mono font-semibold">{{ entry.internal_code }}</span>
              <span v-if="entry.store_order_id"> ({{ entry.store_order_id }})</span>
            </template>
            — {{ OUTCOME_TEXT[entry.outcome] }}<template v-if="entry.outcome === 'printed' && entry.kind"> label {{ entry.kind === 'the' ? 'THE' : 'ngoài' }}</template>
            <template v-if="entry.channel && !entry.channel.unknown && entry.channel.name"> · đi <b>{{ entry.channel.name }}</b></template>
            <template v-if="entry.reason">: {{ entry.reason }}</template>
            <span
              v-if="entry.notQc"
              class="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
            >{{ entry.notQc }}</span>
            <span class="ml-1 text-xs opacity-70">{{ entry.time }}</span>
            <button
              class="ml-2 rounded bg-white/70 px-1.5 py-0.5 text-xs font-medium hover:bg-white dark:bg-white/10"
              @click="reprint(entry)"
            >
              In lại
            </button>
          </span>
        </li>
      </ul>
    </div>
  </div>
</template>
