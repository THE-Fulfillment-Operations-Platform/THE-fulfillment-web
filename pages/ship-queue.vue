<script setup lang="ts">
import { usePersistedFilters } from '~/composables/usePersistedFilters'
import { qcApi, handoffsApi, carrierApi } from '~/services/api'
import type { ShipToCarrierResult, ShipOptions } from '~/services/api/handoffs'
import type { THEPreflight } from '~/services/api/carrier'
import type { QcResultOrder } from '~/types'
import { useApiResource } from '~/composables/useApiResource'
import { useSelection } from '~/composables/useSelection'
import { useConfirm } from '~/composables/useConfirm'
import { useToastStore } from '~/stores/toast'
import { ApiError, errorMessage } from '~/utils/api-error'
import { formatDateTime } from '~/utils/format'
import { useAuthStore } from '~/stores/auth'
import ChannelBadge from '~/components/orders/ChannelBadge.vue'
import { useShippingChannels } from '~/composables/useShippingChannels'
import { channelFilterOptions } from '~/utils/shippingChannels'

// Quét gửi cho THE = "Thao tác" màn Chờ gửi hàng; chỉ Xem thì xem danh sách.
const canShip = computed(() => useAuthStore().can('ship_queue.manage'))
// Chỉ Owner/Admin được "Vẫn xuất kho" khi đơn chưa QC đạt; API kiểm lại vai trò.
const canForceExport = computed(() => ['OWNER', 'ADMIN'].includes(useAuthStore().user?.role ?? ''))
// Nhãn "Thiếu mã HS" thành link sang Master Data khi người xem vào được màn đó.
const canSeeMaster = computed(() => useAuthStore().can('master_data.view'))

// Chờ gửi hàng — điểm nối giữa hai nửa vòng đời của đơn.
//
//   QC là việc cuối của xưởng. Xong QC, đơn rơi vào màn này.
//   Người phụ trách bấm "Quét gửi hàng" rồi quét QR trên từng đơn:
//   quét là gửi — mã nội bộ vừa đọc được chính là lệnh gửi đơn đó cho THE.
//   Từ đó đơn sang màn Hành trình đơn hàng để CS gắn mã vận đơn.
//
// HAI đường gửi, vì có hai hoàn cảnh thật khác nhau:
//
//   • Quét QR — người đứng trạm cầm chồng đơn giấy, quét tờ nào gửi tờ ấy. Nhanh
//     và gần như không thể gửi nhầm đơn, vì mã đọc từ chính tờ đang cầm.
//   • Tick rồi gửi hàng loạt — chỗ không có máy quét (quán/văn phòng), hoặc khi
//     cần tống cả hàng đợi đi một lệnh thay vì quét từng cái.
//
// Giữ cả hai chứ không chọn một: ép nơi không có máy quét phải quét là bắt họ
// ngồi gõ tay từng mã, còn bỏ quét thì trạm xưởng mất đường nhanh nhất.

const toast = useToastStore()

// channel: Đơn vị gửi ('' = tất cả, id, 'unknown' = chưa rõ) — xếp kiện theo hãng.
const filters = reactive({ q: '', channel: '', page: 1, page_size: 20 })
usePersistedFilters('ship-queue', filters)
const shippingChannels = useShippingChannels()
onMounted(() => shippingChannels.load())
// Ô lọc không có nhãn riêng trên màn này, nên dòng "tất cả" tự nói nó lọc gì.
const channelOptions = computed(() => channelFilterOptions(shippingChannels.list.value, 'Mọi đơn vị gửi'))

const { data, meta, loading, error, reload } = useApiResource(() =>
  qcApi.results({
    state: 'done',
    handed_over: false,
    q: filters.q.trim() || undefined,
    channel: filters.channel || undefined,
    page: filters.page,
    page_size: filters.page_size,
  }),
)
const orders = computed<QcResultOrder[]>(() => data.value?.orders ?? [])
// #6312: đơn có SKU chưa có mã HS (cả SKU lẫn SKU cha) — "Tạo label THE" sẽ giữ lại.
// Đánh dấu sẵn trên danh sách để sửa trước khi bấm, khỏi đợi tới lúc bị bỏ qua.
const missingHSCount = computed(() => orders.value.filter((o) => o.missing_hs?.length).length)
function missingHSTitle(o: QcResultOrder): string {
  return `Chưa có mã HS cho SKU ${(o.missing_hs ?? []).join(', ')} (cả SKU lẫn SKU cha đều trống) — ` +
    '"Tạo label THE" sẽ giữ đơn lại. Khai mã HS ở Master Data → SKU (Vận chuyển / Import) rồi gửi.'
}
function missingHSLabel(o: QcResultOrder): string {
  const codes = o.missing_hs ?? []
  return `Thiếu mã HS: ${codes.slice(0, 2).join(', ')}${codes.length > 2 ? ` +${codes.length - 2}` : ''}`
}

// "QC xong lúc" = lần QC muộn nhất trong các sản phẩm của đơn: màn này chỉ liệt kê
// đơn đã đạt hết, nên lần kiểm cuối cùng chính là lúc đơn QC xong. Bản cũ hiện
// created_at của ĐƠN (giờ import) dưới nhãn này, nên xưởng thấy "QC 14/9" cho đơn
// QC hôm nay. Giờ này do máy chủ ghi, không phụ thuộc đồng hồ máy ở xưởng.
function qcDoneAt(o: QcResultOrder): string | undefined {
  let latest: string | undefined
  for (const it of o.items ?? []) {
    const at = it.last_checked_at
    if (at && (!latest || new Date(at) > new Date(latest))) latest = at
  }
  return latest
}

function applyFilters() {
  filters.page = 1
  clearSelection()
  reload()
}
function changePage(p: number) {
  filters.page = p
  clearSelection()
  reload()
}
function changePageSize(size: number) {
  filters.page_size = size
  filters.page = 1
  clearSelection()
  reload()
}
function resetSearch() {
  filters.q = ''
  filters.channel = ''
  applyFilters()
}

// ---- Chọn nhiều + gửi hàng loạt ---------------------------------------------
// Chỉ tick được trong trang đang xem; đổi trang hay đổi bộ lọc là bỏ chọn, để
// không bao giờ gửi đi thứ mình không nhìn thấy. Muốn gửi cả hàng đợi thì có nút
// "chọn tất cả N đơn" riêng, bấm có ý thức.
const selectionRows = computed(() => orders.value.map((o) => ({ id: o.order_id })))
const { isSelected, toggle, rowClick, allSelected, someSelected, toggleAll, clear: clearSelection, selectedIds, count } =
  useSelection(() => selectionRows.value)

const shipping = ref(false)
const selectingAll = ref(false)
/** Kết quả lượt gửi gần nhất — giữ trên màn để soát, toast thì trôi mất. */
const lastResult = ref<ShipToCarrierResult | null>(null)

const totalMatching = computed(() => meta.value?.total ?? orders.value.length)
const hasMoreThanPage = computed(() => totalMatching.value > orders.value.length)

/** Tick luôn mọi đơn khớp bộ lọc, kể cả trang sau. */
async function selectAllMatching() {
  if (selectingAll.value) return
  selectingAll.value = true
  try {
    const { data } = await qcApi.results({
      state: 'done',
      handed_over: false,
      q: filters.q.trim() || undefined,
      channel: filters.channel || undefined,
      page: 1,
      // -1 = lấy tất cả (quy ước phân trang của API), không phải 200 dòng đầu.
      page_size: -1,
    })
    const all = data?.orders ?? []
    clearSelection()
    for (const o of all) toggle(o.order_id)
    toast.info(`Đã chọn ${all.length} đơn khớp bộ lọc.`)
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    selectingAll.value = false
  }
}

// Máy chủ chặn quá 200 đơn mỗi lệnh, nên chia lô ở đây rồi gộp kết quả lại —
// người dùng chỉ thấy một lần bấm, một bản tổng kết. Khi kết nối THE đang bật,
// mỗi đơn là vài lời gọi THE (tạo + chốt đơn, có khi tới cả phút) nên chia lô
// 10 đơn và hiện tiến độ, thay vì một request treo vài phút.
const SHIP_CHUNK = 200
const THE_CHUNK = 10

// ---- Kết nối THE -------------------------------------------------------------
// Bấm gửi khi kết nối THE bật: kiểm tra trước (không tốn tiền) → hộp xác nhận
// nêu số đơn sẵn sàng / bị giữ lại + số dư ví → mới tạo đơn THE thật.
const preflight = ref<THEPreflight | null>(null)
const confirmOpen = ref(false)
const progress = ref<{ done: number; total: number } | null>(null)
const readyIds = computed(() => (preflight.value?.orders ?? []).filter((o) => o.ready).map((o) => o.order_id))
const blockedOrders = computed(() => (preflight.value?.orders ?? []).filter((o) => !o.ready))
const paidAlready = computed(() => (preflight.value?.orders ?? []).filter((o) => o.already_paid).length)
// #7783: dịch vụ THE từng đơn sẽ dùng (theo loại hàng) — hiện rõ TRƯỚC khi bấm tạo.
const readyToCreate = computed(() => (preflight.value?.orders ?? []).filter((o) => o.ready && !o.already_paid && o.parcel))
const serviceSummary = computed(() => {
  const by = new Map<string, { code: string; name: string; count: number }>()
  for (const o of readyToCreate.value) {
    const code = o.parcel!.service?.service_code || '—'
    const cur = by.get(code) ?? { code, name: o.parcel!.service?.service_name || '', count: 0 }
    cur.count++
    by.set(code, cur)
  }
  return [...by.values()].sort((a, b) => b.count - a.count)
})

async function shipSelected() {
  const ids = selectedIds.value
  if (!ids.length || shipping.value) return
  shipping.value = true
  try {
    const { data: pf } = await carrierApi.preflight(ids.slice(0, SHIP_CHUNK))
    if (pf.enabled) {
      if (pf.problem && !pf.orders.length) {
        toast.error(pf.problem)
        return
      }
      preflight.value = pf
      confirmOpen.value = true
      return
    }
  } catch (e) {
    toast.error(errorMessage(e))
    return
  } finally {
    shipping.value = false
  }
  // Kết nối THE đang tắt: như trước — ghi nhận bàn giao.
  const ok = await useConfirm().confirm({
    title: 'Gửi đơn cho THE',
    message:
      `Gửi ${ids.length} đơn đã chọn cho THE? Sau khi gửi, đơn rời hàng đợi này và sang màn ` +
      'Hành trình đơn hàng để CS gắn mã vận đơn. Đơn nào chưa QC đủ sẽ bị bỏ qua kèm lý do.',
    confirmText: `Gửi ${ids.length} đơn`,
  })
  if (!ok) return
  await send(ids, {}, SHIP_CHUNK)
}

/** Xuất kho hàng loạt: hàng đã ra khỏi kho, không đụng THE. Tách riêng khỏi bước tạo label. */
async function exportSelected() {
  const ids = selectedIds.value
  if (!ids.length || shipping.value) return
  const ok = await useConfirm().confirm({
    title: 'Xuất kho',
    message:
      `Ghi nhận ${ids.length} đơn đã ra khỏi kho? Bước này KHÔNG tạo hay đổi gì trên THE ` +
      '(label tạo ở nút "Tạo label THE"). Sau khi xuất kho đơn sang màn Hành trình đơn hàng.',
    confirmText: `Xuất kho ${ids.length} đơn`,
  })
  if (!ok) return
  await send(ids, { export_only: true }, SHIP_CHUNK)
}

/** Xác nhận trong hộp THE: tạo đơn THE cho các đơn sẵn sàng. */
async function confirmTHE() {
  confirmOpen.value = false
  await send(readyIds.value, {}, THE_CHUNK)
}

/** Ghi nhận bàn giao KHÔNG tạo đơn THE — cho đơn THE không nhận qua API. */
async function sendManual(ids: number[]) {
  const ok = await useConfirm().confirm({
    title: 'Chỉ ghi nhận bàn giao',
    message:
      `Ghi nhận ${ids.length} đơn đã bàn giao cho THE mà KHÔNG tạo đơn trên THE qua API ` +
      '(không có label, không tự gắn mã). Chỉ dùng cho đơn đã tạo trên THE bằng cách khác.',
    confirmText: 'Ghi nhận',
  })
  if (!ok) return
  confirmOpen.value = false
  await send(ids, { manual_handoff: true }, SHIP_CHUNK)
}

/** Gửi lại các đơn trượt kiểm tra địa chỉ, bỏ qua kiểm tra (địa chỉ đã soát tay). */
async function resendSkippingAddress(ids: number[]) {
  const ok = await useConfirm().confirm({
    title: 'Gửi bỏ qua kiểm tra địa chỉ',
    message:
      `Gửi ${ids.length} đơn mà không kiểm tra địa chỉ với USPS. Chỉ làm khi đã xem kỹ địa chỉ: ` +
      'địa chỉ sai thì kiện có thể bị trả về và vẫn mất cước.',
    confirmText: `Gửi ${ids.length} đơn`,
  })
  if (!ok) return
  await send(ids, { skip_address_check: true }, THE_CHUNK)
}

async function send(ids: number[], opts: ShipOptions, chunk: number) {
  if (!ids.length || shipping.value) return
  shipping.value = true
  const merged: ShipToCarrierResult = { shipped: [], skipped: [] }
  progress.value = { done: 0, total: ids.length }
  try {
    for (let i = 0; i < ids.length; i += chunk) {
      const part = ids.slice(i, i + chunk)
      const { data } = await handoffsApi.shipToCarrier(part, opts)
      merged.shipped.push(...(data?.shipped ?? []))
      merged.skipped.push(...(data?.skipped ?? []))
      progress.value = { done: Math.min(i + part.length, ids.length), total: ids.length }
    }
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    lastResult.value = merged
    if (merged.shipped.length) {
      const labelOnly = !opts.export_only && merged.shipped.some((s) => s.the && !s.handoff_code)
      if (opts.export_only) toast.success(`Đã xuất kho ${merged.shipped.length} đơn.`)
      else if (labelOnly) toast.success(`Đã tạo label THE cho ${merged.shipped.length} đơn — đơn chưa ra khỏi kho, bấm Xuất kho khi hàng đi.`)
      else toast.success(`Đã gửi ${merged.shipped.length} đơn.`)
    }
    if (merged.skipped.length) {
      toast.error(`${merged.skipped.length} đơn không gửi được — xem lý do bên dưới bảng.`)
    }
    progress.value = null
    shipping.value = false
    clearSelection()
    reload()
  }
}

// ---- In label ------------------------------------------------------------------
const { printTHELabels, printExternalLabels } = useLabelPrint()
const printing = ref(false)
const labelOrders = computed(() =>
  (lastResult.value?.shipped ?? []).filter((s) => s.the?.has_label).map((s) => ({ id: s.order_id, code: s.internal_code })),
)
const addressSkipped = computed(() => (lastResult.value?.skipped ?? []).filter((s) => s.code === 'ADDRESS'))

async function printLabels(orders: Array<{ id: number; code?: string }>) {
  if (!orders.length || printing.value) return
  printing.value = true
  try {
    await printTHELabels(orders) // modal in label tự nêu đơn nào lỗi
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    printing.value = false
  }
}

// Label MUA NGOÀI (link nhập bằng Excel ở Hành trình đơn hàng). In qua server tải
// PDF về — xem printExternalLabels. Không đụng label THE ở trên.
const extOrders = computed(() => orders.value.filter((o) => !!o.external_label_url))
// Trang trộn đơn có/không label ngoài mới cần chữ "chưa có label" — trang toàn đơn
// THE thì chữ đó chỉ gây rối.
const showNoLabel = computed(() => extOrders.value.length > 0)

async function printExternal(list: Array<{ id: number; code?: string }>) {
  if (!list.length || printing.value) return
  printing.value = true
  try {
    await printExternalLabels(list) // modal in label tự nêu đơn nào lỗi
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    printing.value = false
  }
}
const toExt = (o: QcResultOrder) => ({ id: o.order_id, code: o.internal_code })
// Đơn "Chưa rõ đơn vị gửi" không in từ danh sách — cùng luật với hộp Quét in label:
// chọn đơn vị trước (ở Quét in label hoặc chi tiết đơn), rồi mới in. Nêu đích danh.
function withoutUnknownChannel(list: QcResultOrder[]): QcResultOrder[] {
  const unknown = list.filter((o) => o.channel_unknown)
  if (unknown.length) {
    const names = unknown.slice(0, 5).map((o) => o.internal_code).join(', ')
    toast.info(
      `${unknown.length} đơn chưa rõ đơn vị gửi nên chưa in: ${names}${unknown.length > 5 ? '…' : ''} — chọn đơn vị ở Quét in label hoặc chi tiết đơn`,
    )
  }
  return list.filter((o) => !o.channel_unknown)
}
function printExternalPage() {
  printExternal(withoutUnknownChannel(extOrders.value).map(toExt))
}
// In các đơn đang tick: đơn chưa có label ngoài được nêu đích danh, không im lặng bỏ qua.
function printExternalSelected() {
  const picked = orders.value.filter((o) => isSelected(o.order_id))
  const have = picked.filter((o) => !!o.external_label_url)
  const lack = picked.filter((o) => !o.external_label_url)
  if (lack.length) {
    const names = lack.slice(0, 5).map((o) => o.internal_code).join(', ')
    toast.info(`${lack.length} đơn đã chọn chưa có label ngoài: ${names}${lack.length > 5 ? '…' : ''}`)
  }
  const printable = withoutUnknownChannel(have)
  if (!printable.length) return
  printExternal(printable.map(toExt))
}
const selectedExtCount = computed(() => orders.value.filter((o) => isSelected(o.order_id) && !!o.external_label_url).length)

const SKIP_HINT: Record<string, string> = {
  DATA: 'Sửa dữ liệu đơn / SKU rồi gửi lại',
  ADDRESS: 'Kiểm tra địa chỉ, hoặc gửi bỏ qua kiểm tra',
  THE: 'THE từ chối',
  WAIT: 'Đợi rồi gửi lại — an toàn, không trừ tiền 2 lần',
  UNCLEAR: 'Gửi lại sau — hệ thống tự đối chiếu với THE',
  HELD: 'Đơn vẫn nằm chờ trên THE, chưa trừ tiền — nhân viên THE xử lý xong, hệ thống tự lấy label',
}

// ---- Trạm quét gửi hàng ------------------------------------------------------
// Máy quét là bàn phím: bắn chuỗi mã + Enter vào ô input. Vào chế độ quét thì ô
// này giữ focus liên tục — quét phát nào ăn phát đó, không cần chạm chuột.
const scanMode = ref(false)
// Hai kiểu quét (khách chốt 20/10/2026):
//   - 'export' = QUÉT XUẤT KHO (XK): chỉ đếm và ghi nhận đơn đã ra khỏi kho. KHÔNG tạo
//     đơn THE nên không vướng cân nặng / hộp (việc đó ở chỗ dán label), và nhận cả đơn
//     hệ thống còn ghi đang sản xuất — quét xong có cảnh báo, không chặn.
//   - 'the'    = quét là tạo + chốt đơn THE (như trước), cần đơn QC đủ và SKU đủ cân nặng / hộp.
// Mặc định XK: đó là việc thợ làm hằng ngày ở cửa kho.
const scanKind = ref<'export' | 'the'>('export')
const code = ref('')
const scanInput = ref<HTMLInputElement | null>(null)

function focusScan() {
  nextTick(() => scanInput.value?.focus())
}
function startScan() {
  labelScanMode.value = false
  scanMode.value = true
  focusScan()
}
// "Quét in label": hộp quét riêng (components/ship/LabelScanBox.vue), chỉ đọc —
// quét tem đơn là in label của đơn, không đổi trạng thái. Chỉ mở một hộp quét một lúc
// để ô nhập nào giữ focus là rõ.
const labelScanMode = ref(false)
function startLabelScan() {
  scanMode.value = false
  code.value = ''
  labelScanMode.value = true
}
// ---- Vượt chặn QC khi xuất kho (Owner/Admin) ----------------------------------
const forceTarget = ref<string | null>(null)
const forceReason = ref('')
const forceOpen = computed({
  get: () => forceTarget.value !== null,
  set: (v: boolean) => { if (!v) forceTarget.value = null },
})
function askForce(value: string) {
  forceReason.value = ''
  forceTarget.value = value
}
function confirmForce() {
  const value = forceTarget.value
  const reason = forceReason.value.trim()
  if (!value || !reason) return
  forceTarget.value = null
  runScan(value, { export_only: true, force_unqc: true, force_reason: reason })
}

function stopScan() {
  scanMode.value = false
  code.value = ''
}

// Nhật ký phiên quét: người đứng trạm cầm chồng đơn, quét liên tục — toast trôi
// mất, còn danh sách này giữ lại từng kết quả (gửi được / vì sao không) để soát.
interface ScanLogEntry {
  key: number
  code: string
  ok: boolean
  time: string
  internal_code?: string
  store_order_id?: string
  handoff_code?: string
  exported?: boolean
  label_only?: boolean
  already_exported?: boolean
  unfinished?: number
  total?: number
  order_id?: number
  the_tracking?: string
  /** Dịch vụ THE của label vừa tạo (PCU / SPU…). */
  the_service?: string
  has_label?: boolean
  /** Đơn vừa quét có label ngoài (link từ Excel) — nút "In label ngoài". */
  ext_label?: boolean
  reason?: string
  /** Lượt xuất kho bị chặn vì chưa QC đạt: Owner/Admin có nút "Vẫn xuất kho". */
  qcBlocked?: boolean
}
const scanLog = ref<ScanLogEntry[]>([])
const shippedCount = computed(() => scanLog.value.filter((e) => e.ok).length)
const exportMode = computed(() => scanKind.value === 'export')
let logKey = 0

function timeNow() {
  return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

// Không khoá input trong lúc chờ server: bắt trạm chạy theo tốc độ đường truyền
// là mỗi đơn tốn thêm cả giây nhìn spinner. Mỗi lần quét bắn một request chạy
// nền, kết quả về thì ghi vào nhật ký + toast; mã đang bay thì chặn quét trùng
// (máy quét hay bắn đúp) — server cũng tự chặn gửi lại đơn đã gửi.
const pending = ref<string[]>([])

// Đơn đã xuất kho / đã gửi mà vẫn bị quét lại (API trả mã don_da_xuat, 16/12/2026
// anh Kiên báo trùng nhiều): banner đỏ to + hai tiếng bíp trầm, để người đứng trạm
// không bỏ sót như một toast trôi mất. Banner giữ tới lượt quét thành công kế tiếp
// hoặc khi bấm đóng.
interface AlreadyOutInfo {
  internal_code?: string
  handoff_code?: string
  at?: string
  by_name?: string
  by_email?: string
  note?: string
}
const dupAlert = ref<{ code: string; message: string; info: AlreadyOutInfo } | null>(null)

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
function beepError() {
  const ctx = audioCtx
  if (!ctx) return
  try {
    for (const at of [0, 0.22, 0.44]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'square'
      osc.frequency.value = 330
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

function submitScan() {
  primeAudio()
  const value = code.value.trim()
  code.value = ''
  focusScan()
  runScan(value, scanKind.value === 'export' ? { export_only: true } : {})
}

function runScan(value: string, scanOpts: ShipOptions) {
  if (!value || pending.value.includes(value)) return

  pending.value.push(value)
  handoffsApi
    .shipScan(value, scanOpts)
    .then(({ data: res }) => {
      scanLog.value.unshift({
        key: ++logKey, code: value, ok: true, time: timeNow(),
        internal_code: res?.internal_code, store_order_id: res?.store_order_id,
        handoff_code: res?.handoff_code, order_id: res?.order_id,
        exported: res?.exported, unfinished: res?.unfinished_items, total: res?.total_items,
        the_tracking: res?.the?.tracking_code, the_service: res?.the?.service_code, has_label: res?.the?.has_label,
        label_only: res?.label_only, already_exported: res?.already_exported,
        // Đọc từ danh sách ĐANG HIỆN (trước reload): đơn quét xong có thể rời trang.
        ext_label: !!orders.value.find((o) => o.order_id === res?.order_id)?.external_label_url,
      })
      dupAlert.value = null
      if (res?.exported) {
        const left = res.unfinished_items ?? 0
        const msg = `Đã xuất kho đơn ${res.internal_code ?? value}`
        if (left > 0) toast.info(`${msg} (vượt chặn QC: còn ${left}/${res.total_items} sản phẩm chưa QC đạt)`)
        else toast.success(msg)
      } else if (res?.label_only && res?.already_exported) {
        toast.success(`Đã tạo label THE cho đơn ${res.internal_code ?? value} (đơn đã xuất kho trước đó)`)
      } else if (res?.label_only) {
        toast.success(`Đã tạo label THE cho đơn ${res.internal_code ?? value} — chưa xuất kho, quét ở chế độ Xuất kho khi hàng ra khỏi kho`)
      } else {
        toast.success(`Đã gửi đơn ${res?.internal_code ?? value}`)
      }
      void reload()
    })
    .catch((e) => {
      const reason = errorMessage(e)
      if (e instanceof ApiError && e.code === 'don_da_xuat') {
        dupAlert.value = { code: value, message: reason, info: (e.details ?? {}) as AlreadyOutInfo }
        beepError()
      }
      scanLog.value.unshift({
        key: ++logKey, code: value, ok: false, time: timeNow(), reason,
        qcBlocked: !!scanOpts.export_only && !scanOpts.force_unqc && /chưa QC đạt/.test(reason),
      })
      toast.error(`${value}: ${reason}`)
    })
    .finally(() => {
      const i = pending.value.indexOf(value)
      if (i !== -1) pending.value.splice(i, 1)
      // Nhật ký là để soát phiên đang làm, không phải lịch sử — giữ 50 dòng gần nhất.
      if (scanLog.value.length > 50) scanLog.value.splice(50)
    })
}
</script>

<template>
  <div>
    <PageHeader
      title="Chờ gửi hàng"
      subtitle="Đơn đã QC đủ và chưa gửi — tick chọn rồi gửi hàng loạt, bấm Quét xuất kho để quét QR từng đơn ra khỏi kho, hoặc Quét in label để in lại label mua ngoài của đơn"
    >
      <template #actions>
        <button class="btn-secondary" @click="reload">
          <UiIcon name="refresh" :size="16" /> Làm mới
        </button>
        <button v-if="!scanMode && canShip" class="btn-primary" @click="startScan">
          <UiIcon name="qc" :size="16" /> Quét xuất kho
        </button>
        <button v-else class="btn-secondary" @click="stopScan">
          <UiIcon name="close" :size="16" /> Dừng quét
        </button>
        <button v-if="!labelScanMode" class="btn-secondary" title="Quét tem QR của đơn là in ngay label mua ngoài — không đổi trạng thái đơn" @click="startLabelScan">
          <UiIcon name="print" :size="16" /> Quét in label
        </button>
      </template>
    </PageHeader>

    <ShipLabelScanBox v-if="labelScanMode" @close="labelScanMode = false" />

    <!-- Trạm quét -->
    <div v-if="scanMode" class="card mb-4 border-primary/40 p-4 ring-1 ring-primary/30">
      <div
        v-if="dupAlert"
        role="alert"
        class="mb-3 flex items-start gap-3 rounded-lg border-2 border-red-600 bg-red-600 px-4 py-3 text-white"
      >
        <UiIcon name="alert" :size="24" class="mt-0.5 shrink-0" />
        <div class="min-w-0 flex-1">
          <p class="text-lg font-bold">ĐƠN {{ dupAlert.info.internal_code || dupAlert.code }} ĐÃ XUẤT RỒI — KHÔNG XUẤT LẠI</p>
          <p class="text-sm">
            Lần trước<template v-if="dupAlert.info.at"> lúc {{ formatDateTime(dupAlert.info.at) }}</template><template v-if="dupAlert.info.by_name || dupAlert.info.by_email"> bởi {{ dupAlert.info.by_name || dupAlert.info.by_email }}</template><template v-if="dupAlert.info.handoff_code"> ({{ dupAlert.info.handoff_code }})</template>. Để kiện này riêng ra, kiểm lại.
          </p>
        </div>
        <button type="button" class="rounded px-2 py-1 text-sm font-medium hover:bg-white/20" @click="dupAlert = null; focusScan()">Đóng</button>
      </div>
      <!-- Kiểu quét: XK (chỉ đếm hàng ra khỏi kho) hoặc gửi THE (tạo đơn THE). -->
      <div class="mb-3 inline-flex rounded-lg border border-border p-0.5 text-sm" role="tablist" aria-label="Kiểu quét">
        <button
          type="button"
          role="tab"
          :aria-selected="exportMode"
          class="rounded-md px-3 py-1.5 font-medium transition-colors"
          :class="exportMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'"
          @click="scanKind = 'export'; focusScan()"
        >Xuất kho</button>
        <button
          type="button"
          role="tab"
          :aria-selected="!exportMode"
          class="rounded-md px-3 py-1.5 font-medium transition-colors"
          :class="!exportMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'"
          @click="scanKind = 'the'; focusScan()"
        >Gửi cho THE</button>
      </div>
      <p class="mb-3 text-xs text-muted-foreground">
        <template v-if="exportMode">
          <b class="text-foreground">Xuất kho:</b> chỉ đếm và ghi nhận đơn đã ra khỏi kho. Không tạo đơn THE, không cần cân nặng / kích thước hộp
          (việc đó ở chỗ dán label). Quét được cả đơn hệ thống còn ghi đang sản xuất — có cảnh báo, không chặn.
        </template>
        <template v-else>
          <b class="text-foreground">Gửi cho THE:</b> quét là tạo + chốt đơn THE (trừ ví) và có label — chỉ vậy thôi, đơn CHƯA ra khỏi kho.
          Hàng đi thì quét lại ở chế độ <b class="text-foreground">Xuất kho</b>. Cần đơn đã QC đủ và mọi SKU đã khai cân nặng + hộp + <b class="text-foreground">mã HS</b>.
        </template>
      </p>
      <form class="flex flex-col gap-3 sm:flex-row sm:items-end" @submit.prevent="submitScan">
        <div class="flex-1">
          <label class="label" for="ship-scan">Quét QR trên đơn (mã nội bộ)</label>
          <input
            id="ship-scan"
            ref="scanInput"
            v-model="code"
            class="input font-mono text-base"
            :placeholder="exportMode ? 'Quét hoặc nhập mã rồi Enter — đơn được ghi nhận xuất kho…' : 'Quét hoặc nhập mã rồi Enter — đơn sẽ gửi đi ngay…'"
            autocomplete="off"
            spellcheck="false"
          />
        </div>
        <button type="submit" class="btn-primary sm:w-44" :disabled="!code.trim()">
          <UiIcon name="shipping" :size="16" /> {{ exportMode ? 'Xuất kho' : 'Gửi cho THE' }}
        </button>
      </form>

      <!-- Request chạy nền nên trạm trống ngay; dòng này để việc đang chạy không vô hình. -->
      <p v-if="pending.length" class="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <UiSpinner :size="14" />
        Đang {{ exportMode ? 'ghi nhận' : 'gửi' }}: <span class="font-mono">{{ pending.join(', ') }}</span>
      </p>

      <!-- Nhật ký phiên quét -->
      <div v-if="scanLog.length" class="mt-4 border-t border-border pt-3">
        <p class="mb-2 text-xs font-medium text-muted-foreground">
          Phiên quét này: <span class="font-semibold text-emerald-700 dark:text-emerald-300">{{ shippedCount }}</span> đơn {{ exportMode ? 'đã xuất kho' : 'đã gửi' }}
          <template v-if="scanLog.length - shippedCount > 0">
            · <span class="font-semibold text-red-700 dark:text-rose-300">{{ scanLog.length - shippedCount }}</span> lượt quét lỗi
          </template>
        </p>
        <ul class="max-h-64 space-y-1 overflow-y-auto pr-1">
          <li
            v-for="entry in scanLog"
            :key="entry.key"
            class="flex items-start gap-2 rounded-md px-2.5 py-1.5 text-sm"
            :class="entry.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200' : 'bg-red-50 text-red-700 dark:bg-rose-500/10 dark:text-rose-300'"
          >
            <UiIcon :name="entry.ok ? 'check' : 'alert'" :size="15" class="mt-0.5 shrink-0" />
            <span class="min-w-0 flex-1">
              <span class="font-mono font-semibold">{{ entry.internal_code || entry.code }}</span>
              <template v-if="entry.ok">
                <span v-if="entry.store_order_id"> · {{ entry.store_order_id }}</span>
                <template v-if="entry.exported">
                  — đã xuất kho
                  <span
                    v-if="entry.unfinished"
                    class="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
                    title="Hệ thống còn ghi các sản phẩm này chưa QC đạt lúc đơn ra khỏi kho"
                  >còn {{ entry.unfinished }}/{{ entry.total }} SP chưa QC</span>
                </template>
                <template v-else>
                  — {{ entry.label_only ? (entry.already_exported ? 'đã tạo label THE (đơn đã xuất kho)' : 'đã tạo label THE (chưa xuất kho)') : 'đã gửi' }}<span v-if="entry.the_tracking" class="font-mono text-xs"> · {{ entry.the_tracking }}<template v-if="entry.the_service"> · {{ entry.the_service }}</template></span>
                  <span v-else-if="entry.handoff_code" class="font-mono text-xs"> ({{ entry.handoff_code }})</span>
                </template>
                <button
                  v-if="entry.ext_label && entry.order_id"
                  class="ml-2 rounded bg-white/70 px-1.5 py-0.5 text-xs font-medium text-emerald-800 hover:bg-white dark:bg-white/10 dark:text-emerald-200"
                  :disabled="printing"
                  @click="printExternal([{ id: entry.order_id, code: entry.internal_code }])"
                >
                  In label ngoài
                </button>
                <button
                  v-if="entry.has_label && entry.order_id"
                  class="ml-2 rounded bg-white/70 px-1.5 py-0.5 text-xs font-medium text-emerald-800 hover:bg-white dark:bg-white/10 dark:text-emerald-200"
                  :disabled="printing"
                  @click="printLabels([{ id: entry.order_id, code: entry.internal_code }])"
                >
                  In label
                </button>
              </template>
              <template v-else>
                — {{ entry.reason }}
                <button
                  v-if="entry.qcBlocked && canForceExport"
                  class="ml-2 rounded bg-white/70 px-1.5 py-0.5 text-xs font-medium text-red-800 hover:bg-white dark:bg-white/10 dark:text-rose-200"
                  @click="askForce(entry.code)"
                >
                  Vẫn xuất kho (xe đang đợi)
                </button>
              </template>
            </span>
            <span class="shrink-0 text-xs opacity-70">{{ entry.time }}</span>
          </li>
        </ul>
      </div>
    </div>

    <div class="card mb-4 p-4">
      <form class="flex flex-col gap-3 sm:flex-row sm:items-center" @submit.prevent="applyFilters">
        <div class="relative flex-1">
          <UiIcon
            name="search"
            :size="16"
            class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            v-model="filters.q"
            class="input pl-9"
            placeholder="Mã đơn shop, mã nội bộ, mã sản phẩm hoặc SKU…"
          />
        </div>
        <!-- Đơn vị gửi: lọc ngay khi chọn (xếp kiện theo hãng). -->
        <div class="sm:w-48">
          <UiSelect
            v-model="filters.channel"
            :options="channelOptions"
            placeholder="Đơn vị gửi"
            aria-label="Đơn vị gửi"
            @change="applyFilters"
          />
        </div>
        <div class="flex gap-2">
          <button type="submit" class="btn-primary" :disabled="loading">
            <UiSpinner v-if="loading" :size="16" />
            <UiIcon v-else name="search" :size="16" />
            Tìm
          </button>
          <button type="button" class="btn-secondary" @click="resetSearch">Xoá lọc</button>
        </div>
      </form>
    </div>

    <div class="card overflow-hidden">
      <!-- Thanh thao tác: chỉ hiện khi có dòng được tick -->
      <UiBulkBar :count="count" noun="đơn" @clear="clearSelection">
        <template #note>
          <button
            v-if="hasMoreThanPage"
            class="table-action text-primary"
            :disabled="selectingAll"
            @click="selectAllMatching"
          >
            <UiSpinner v-if="selectingAll" :size="13" />
            Chọn tất cả {{ totalMatching }} đơn khớp bộ lọc
          </button>
        </template>
        <button class="btn-secondary px-3 py-1.5 text-xs" :disabled="shipping" @click="shipSelected">
          <UiSpinner v-if="shipping" :size="14" />
          <UiIcon v-else name="print" :size="14" />
          <template v-if="progress">Đang xử lý {{ progress.done }}/{{ progress.total }}…</template>
          <template v-else>1. Tạo label THE ({{ count }})</template>
        </button>
        <button
          class="btn-secondary px-3 py-1.5 text-xs"
          :disabled="printing"
          title="In label mua ngoài (link nhập bằng Excel) của các đơn đã chọn — gộp một lần in"
          @click="printExternalSelected"
        >
          <UiSpinner v-if="printing" :size="14" />
          <UiIcon v-else name="print" :size="14" />
          In label ngoài ({{ selectedExtCount }}/{{ count }})
        </button>
        <button class="btn-primary px-3 py-1.5 text-xs" :disabled="shipping" @click="exportSelected">
          <UiIcon name="shipping" :size="14" />
          2. Xuất kho ({{ count }})
        </button>
      </UiBulkBar>

      <UiStateBlock
        :loading="loading"
        :error="error"
        :empty="!loading && !error && orders.length === 0"
        empty-text="Không có đơn nào chờ gửi. Đơn sẽ xuất hiện ở đây ngay khi QC đủ sản phẩm."
        @retry="reload"
      >
        <p
          v-if="missingHSCount"
          class="flex items-center gap-1.5 border-b border-border bg-rose-50 px-4 py-2 text-xs text-rose-800 dark:bg-rose-500/10 dark:text-rose-200"
        >
          <UiIcon name="alert" :size="14" class="shrink-0" />
          {{ missingHSCount }} đơn trong trang có SKU chưa có mã HS (nhãn đỏ "Thiếu mã HS") — "Tạo label THE" sẽ bỏ qua các đơn này
          cho tới khi khai mã HS ở Master Data → SKU (cho SKU hoặc SKU cha).
        </p>
        <p
          v-if="extOrders.length"
          class="flex flex-wrap items-center gap-2 border-b border-border bg-sky-50 px-4 py-2 text-xs text-sky-900 dark:bg-sky-500/10 dark:text-sky-200"
        >
          <UiIcon name="print" :size="14" class="shrink-0" />
          <span>
            <b>{{ extOrders.length }}</b>/{{ orders.length }} đơn trong trang có label mua ngoài (nhập từ Excel)<template v-if="orders.length - extOrders.length > 0">
              — {{ orders.length - extOrders.length }} đơn còn lại chưa có label ngoài</template>.
            Hoặc bấm
            <button type="button" class="font-medium underline" @click="startLabelScan">Quét in label</button>
            rồi quét tem QR của đơn là in luôn.
            "Tạo label THE" bỏ qua các đơn có label ngoài (tránh 2 label cho 1 kiện); muốn dùng label THE thì gỡ link label ở chi tiết đơn.
          </span>
          <button class="btn-primary px-2.5 py-1 text-xs" :disabled="printing" @click="printExternalPage">
            <UiSpinner v-if="printing" :size="13" />
            In {{ extOrders.length }} label ngoài
          </button>
        </p>
        <p
          v-else-if="orders.length"
          class="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted px-4 py-2 text-xs text-muted-foreground"
        >
          <!-- 23/11: anh Kiên vào đây tìm nút in khi chưa nhập link nào ("a hông thấy chỗ inlabel"),
               nên nói rõ nút In label chỉ hiện sau khi nhập link label bằng Excel. -->
          <UiIcon name="print" :size="14" class="shrink-0" />
          <span>
            Muốn in label mua ngoài (GKE, JFT…): vào
            <NuxtLink to="/journeys" class="font-medium text-primary hover:underline">Hành trình đơn hàng</NuxtLink>
            → "Gắn mã từ Excel", điền cột <b>Link label</b>. Đơn có link sẽ hiện nút "In label" ở đây, và nút
            <button type="button" class="font-medium text-primary hover:underline" @click="startLabelScan">Quét in label</button>
            (góc trên) cho phép quét tem QR của đơn là in luôn label của đơn đó.
          </span>
        </p>
        <div class="overflow-x-auto lg:max-h-[calc(100dvh-14rem)] lg:min-h-[16rem] lg:overflow-y-auto">
          <table class="min-w-full divide-y divide-border">
            <thead class="sticky top-0 z-10 bg-muted">
              <tr>
                <th v-if="canShip" class="table-th w-10">
                  <input
                    type="checkbox"
                    class="h-4 w-4 cursor-pointer rounded border-input accent-primary"
                    :checked="allSelected"
                    :indeterminate.prop="someSelected"
                    aria-label="Chọn tất cả đơn trong trang"
                    @change="toggleAll"
                  />
                </th>
                <th class="table-th">Mã đơn shop</th>
                <th class="table-th">Mã nội bộ</th>
                <th class="table-th hidden md:table-cell">Seller</th>
                <th class="table-th">Sản phẩm</th>
                <th class="table-th hidden sm:table-cell">QC xong lúc</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr
                v-for="o in orders"
                :key="o.order_id"
                class="transition-colors hover:bg-muted/60"
                :class="isSelected(o.order_id) ? 'bg-primary/5' : ''"
                @click="canShip && rowClick(o.order_id, $event)"
              >
                <td v-if="canShip" class="table-td">
                  <input
                    type="checkbox"
                    class="h-4 w-4 cursor-pointer rounded border-input accent-primary"
                    :checked="isSelected(o.order_id)"
                    :aria-label="`Chọn đơn ${o.store_order_id}`"
                    @change="toggle(o.order_id)"
                  />
                </td>
                <td class="table-td font-medium text-foreground">{{ o.store_order_id }}</td>
                <td class="table-td font-mono text-xs text-muted-foreground">
                  {{ o.internal_code }}
                  <!-- Đơn vị gửi (THE / GKE… / Chưa rõ) — đỏ "Chưa rõ" thì Quét in label bắt chọn trước khi in. -->
                  <ChannelBadge
                    :channel-id="o.shipping_channel_id"
                    :explicit="o.shipping_channel_explicit"
                    class="ml-1 font-sans"
                  />
                  <!-- Giỏ chờ tự xoá khi đơn đủ, nên nhãn này chỉ có thể là giỏ đang dọn dở. -->
                  <NuxtLink
                    v-if="o.basket_number"
                    :to="`/baskets?code=GIO-${o.basket_number}`"
                    class="ml-1 inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-amber-800 hover:underline dark:bg-amber-500/20 dark:text-amber-200"
                    title="Đơn còn ở giỏ chờ (giỏ tự xoá khi đủ sản phẩm)"
                    @click.stop
                  >Giỏ #{{ o.basket_number }}</NuxtLink>
                  <!-- Label THE đã tạo (bước 1) — đơn chỉ còn chờ Xuất kho (bước 2). -->
                  <span
                    v-if="o.the_tracking"
                    class="ml-1 inline-flex items-center rounded-md bg-emerald-100 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200"
                    :title="`Đã tạo label THE ${o.the_tracking}${o.the_last_mile ? ' · mã chặng cuối ' + o.the_last_mile : ''} — chờ Xuất kho`"
                  >Đã có label THE</span>
                  <!-- Label mua ngoài (link từ Excel): bấm là in; chưa có thì nói rõ. -->
                  <button
                    v-if="o.external_label_url"
                    type="button"
                    class="ml-1 inline-flex items-center gap-1 rounded-md bg-sky-100 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-sky-800 hover:bg-sky-200 disabled:opacity-60 dark:bg-sky-500/20 dark:text-sky-200"
                    :disabled="printing || o.channel_unknown"
                    :title="o.channel_unknown ? 'Chưa rõ đơn vị gửi — chọn đơn vị ở Quét in label hoặc chi tiết đơn rồi mới in' : 'In label mua ngoài của đơn này'"
                    @click.stop="printExternal([toExt(o)])"
                  ><UiIcon name="print" :size="11" /> In label</button>
                  <span
                    v-else-if="showNoLabel && !o.the_tracking"
                    class="ml-1 inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground"
                    title="Đơn này chưa có label ngoài — nhập link label bằng Excel ở Hành trình đơn hàng, hoặc tạo label THE"
                  >Chưa có label</span>
                  <!-- THE đã huỷ label cũ: Xuất kho bị chặn tới khi có label mới. -->
                  <span
                    v-if="o.the_cancelled"
                    class="ml-1 inline-flex items-center rounded-md bg-rose-100 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-rose-800 dark:bg-rose-500/20 dark:text-rose-200"
                    :title="`THE đã huỷ label ${o.the_cancelled} — bấm 1. Tạo label THE, dán đè label cũ rồi mới Xuất kho`"
                  >THE đã huỷ label — tạo lại</span>
                  <!-- #7783: dịch vụ THE "Tạo label THE" sẽ chọn cho đơn này theo loại hàng. -->
                  <span
                    v-if="o.the_service"
                    class="ml-1 inline-flex items-center rounded-md bg-indigo-100 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200"
                    :title="`Tạo label THE sẽ dùng dịch vụ ${o.the_service}: ${o.the_service_reason ?? ''}`"
                  >THE: {{ o.the_service }}</span>
                  <span
                    v-else-if="o.the_service_reason"
                    class="ml-1 inline-flex items-center rounded-md bg-rose-100 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-rose-800 dark:bg-rose-500/20 dark:text-rose-200"
                    :title="o.the_service_reason"
                  >Chưa chọn được dịch vụ THE</span>
                  <!-- #6312: SKU chưa có mã HS — "Tạo label THE" sẽ giữ đơn lại tới khi khai. -->
                  <template v-if="o.missing_hs?.length">
                    <NuxtLink
                      v-if="canSeeMaster"
                      :to="{ path: '/master-data', query: { tab: 'skus', q: o.missing_hs[0] } }"
                      class="ml-1 inline-flex items-center rounded-md bg-rose-100 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-rose-800 hover:underline dark:bg-rose-500/20 dark:text-rose-200"
                      :title="missingHSTitle(o)"
                      @click.stop
                    >{{ missingHSLabel(o) }}</NuxtLink>
                    <span
                      v-else
                      class="ml-1 inline-flex items-center rounded-md bg-rose-100 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-rose-800 dark:bg-rose-500/20 dark:text-rose-200"
                      :title="missingHSTitle(o)"
                    >{{ missingHSLabel(o) }}</span>
                  </template>
                </td>
                <td class="table-td hidden text-muted-foreground md:table-cell">{{ o.seller_name || '—' }}</td>
                <td class="table-td">
                  <span class="text-emerald-700 dark:text-emerald-300">{{ o.passed_items }}</span>
                  <span class="text-muted-foreground">/{{ o.total_items }} đã QC</span>
                </td>
                <td class="table-td hidden text-xs text-muted-foreground sm:table-cell">
                  {{ formatDateTime(qcDoneAt(o)) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <UiPagination
          :meta="meta"
          :page-size="filters.page_size"
          @change="changePage"
          @update:page-size="changePageSize"
        />
      </UiStateBlock>
    </div>

    <!-- Kết quả lượt gửi gần nhất. Đơn bị bỏ qua phải nêu đích danh kèm lý do:
         bấm một nút gửi 50 đơn mà chỉ nói "xong" thì không ai biết 3 đơn nào rơi. -->
    <div v-if="lastResult" class="card mt-4 p-4">
      <div class="mb-2 flex items-center justify-between gap-2">
        <p class="text-sm font-semibold text-foreground">Kết quả lượt gửi vừa rồi</p>
        <button class="table-action text-muted-foreground" @click="lastResult = null">Đóng</button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <p class="text-sm text-muted-foreground">
          <span class="font-semibold text-emerald-700 dark:text-emerald-300">{{ lastResult.shipped.length }}</span>
          đơn đã xử lý<template v-if="lastResult.skipped.length">
            · <span class="font-semibold text-red-700 dark:text-rose-300">{{ lastResult.skipped.length }}</span>
            đơn bị bỏ qua</template>
        </p>
        <span class="flex-1" />
        <button v-if="labelOrders.length" class="btn-primary px-3 py-1.5 text-xs" :disabled="printing" @click="printLabels(labelOrders)">
          <UiSpinner v-if="printing" :size="14" />
          <UiIcon v-else name="print" :size="14" />
          In {{ labelOrders.length }} label THE
        </button>
        <button
          v-if="addressSkipped.length && canShip"
          class="btn-secondary px-3 py-1.5 text-xs"
          :disabled="shipping"
          @click="resendSkippingAddress(addressSkipped.map((x) => x.order_id))"
        >
          Gửi lại {{ addressSkipped.length }} đơn, bỏ qua kiểm tra địa chỉ
        </button>
      </div>
      <ul v-if="lastResult.shipped.some((x) => x.the)" class="mt-2 max-h-40 space-y-1 overflow-y-auto">
        <li
          v-for="sh in lastResult.shipped.filter((x) => x.the)"
          :key="sh.order_id"
          class="flex items-center gap-2 rounded-md bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          <UiIcon name="check" :size="13" class="shrink-0" />
          <span class="font-mono font-semibold">{{ sh.internal_code }}</span>
          <span class="font-mono">{{ sh.the?.tracking_code }}</span>
          <span v-if="sh.the?.service_code" class="font-semibold">· {{ sh.the.service_code }}</span>
          <span v-if="sh.the?.last_mile_tracking" class="font-mono opacity-80">· {{ sh.the.last_mile_tracking }}</span>
          <span v-if="sh.the?.cost" class="opacity-80">· ${{ sh.the.cost.toFixed(2) }}</span>
          <span v-if="sh.the?.reused" class="opacity-80">· đã có đơn THE từ trước</span>
        </li>
      </ul>
      <ul v-if="lastResult.skipped.length" class="mt-2 max-h-56 space-y-1 overflow-y-auto">
        <li
          v-for="sk in lastResult.skipped"
          :key="sk.order_id"
          class="flex items-start gap-2 rounded-md bg-red-50 px-2.5 py-1.5 text-sm text-red-700 dark:bg-rose-500/10 dark:text-rose-300"
        >
          <UiIcon name="alert" :size="15" class="mt-0.5 shrink-0" />
          <span class="min-w-0 flex-1">
            <span class="font-mono font-semibold">{{ sk.internal_code || sk.order_id }}</span> — {{ sk.reason }}
            <span v-if="sk.code && SKIP_HINT[sk.code]" class="block text-xs opacity-80">{{ SKIP_HINT[sk.code] }}</span>
          </span>
          <button
            v-if="sk.code === 'ADDRESS' && canShip"
            class="shrink-0 rounded bg-white/70 px-1.5 py-0.5 text-xs font-medium hover:bg-white dark:bg-white/10"
            :disabled="shipping"
            @click="resendSkippingAddress([sk.order_id])"
          >
            Gửi bỏ qua kiểm tra
          </button>
        </li>
      </ul>
    </div>

    <!-- Xác nhận trước khi tạo đơn THE thật (trừ tiền ví THE). -->
    <UiModal v-model="confirmOpen" title="Tạo đơn trên THE" wide>
      <div v-if="preflight" class="space-y-3 text-sm">
        <p v-if="preflight.problem" class="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          {{ preflight.problem }}
        </p>
        <div class="grid grid-cols-3 gap-2">
          <div class="rounded-md bg-emerald-50 p-2 dark:bg-emerald-500/10">
            <p class="text-lg font-semibold text-emerald-700 dark:text-emerald-300">{{ preflight.ready }}</p>
            <p class="text-[11px] text-muted-foreground">Đơn sẵn sàng<template v-if="paidAlready"> ({{ paidAlready }} đã có đơn THE)</template></p>
          </div>
          <div class="rounded-md bg-rose-50 p-2 dark:bg-rose-500/10">
            <p class="text-lg font-semibold text-rose-600 dark:text-rose-300">{{ preflight.blocked }}</p>
            <p class="text-[11px] text-muted-foreground">Bị giữ lại</p>
          </div>
          <div class="rounded-md bg-muted p-2">
            <p class="text-lg font-semibold text-foreground">
              {{ preflight.balance != null ? '$' + preflight.balance.toFixed(2) : '—' }}
            </p>
            <p class="text-[11px] text-muted-foreground">Số dư ví THE</p>
          </div>
        </div>
        <p class="text-xs text-muted-foreground">
          Mỗi đơn sẵn sàng sẽ được tạo và chốt trên THE — <b class="text-foreground">THE trừ tiền ví lúc chốt</b>, mỗi đơn một lần.
          Địa chỉ đơn đi Mỹ được kiểm với USPS trước; đơn trượt sẽ được giữ lại kèm lý do. Xong là in label ngay tại đây.
        </p>
        <p v-if="count > 200" class="text-xs text-amber-700 dark:text-amber-300">Mỗi lần chỉ xử lý 200 đơn đầu — gửi phần còn lại ở lượt sau.</p>
        <!-- #7783: dịch vụ THE theo loại hàng của từng đơn (thiệp → PCU, mica / gỗ → SPU). -->
        <div v-if="readyToCreate.length" class="rounded-md border border-border">
          <p class="flex flex-wrap items-center gap-2 border-b border-border bg-muted px-3 py-1.5 text-xs font-semibold text-foreground">
            Dịch vụ THE sẽ dùng:
            <span
              v-for="sv in serviceSummary"
              :key="sv.code"
              class="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[11px] text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200"
            >{{ sv.name ? `${sv.name} (${sv.code})` : sv.code }}: {{ sv.count }} đơn</span>
          </p>
          <ul class="max-h-40 divide-y divide-border overflow-y-auto">
            <li v-for="r in readyToCreate" :key="r.order_id" class="flex items-baseline gap-2 px-3 py-1 text-xs">
              <span class="font-mono font-semibold">{{ r.internal_code || r.order_id }}</span>
              <span class="font-semibold text-indigo-700 dark:text-indigo-300">{{ r.parcel!.service?.service_code }}</span>
              <span class="min-w-0 flex-1 truncate text-muted-foreground" :title="r.parcel!.service?.reason">{{ r.parcel!.service?.reason }}</span>
            </li>
          </ul>
        </div>
        <div v-if="blockedOrders.length" class="max-h-48 overflow-y-auto rounded-md border border-border">
          <p class="border-b border-border bg-muted px-3 py-1.5 text-xs font-semibold text-foreground">Bị giữ lại — sửa rồi gửi lại</p>
          <ul class="divide-y divide-border">
            <li v-for="b in blockedOrders" :key="b.order_id" class="px-3 py-1.5 text-xs">
              <span class="font-mono font-semibold">{{ b.internal_code || b.order_id }}</span>
              <span class="text-rose-600 dark:text-rose-400"> — {{ b.reason }}</span>
            </li>
          </ul>
        </div>
      </div>
      <template #footer>
        <button
          class="btn-secondary mr-auto text-xs"
          title="Chỉ ghi nhận đã bàn giao, KHÔNG tạo đơn trên THE qua API — cho đơn đã tạo trên THE bằng cách khác"
          :disabled="shipping || !preflight?.orders.length"
          @click="sendManual((preflight?.orders ?? []).map((o) => o.order_id))"
        >
          Chỉ ghi nhận bàn giao
        </button>
        <button class="btn-secondary" @click="confirmOpen = false">Huỷ</button>
        <button class="btn-primary" :disabled="shipping || !readyIds.length || !!(preflight?.problem && !preflight.ready)" @click="confirmTHE">
          Tạo & gửi {{ readyIds.length }} đơn
        </button>
      </template>
    </UiModal>

    <UiModal v-model="forceOpen" title="Vẫn xuất kho đơn chưa QC đạt">
      <p class="mb-2 text-sm">
        Đơn <span class="font-mono font-semibold">{{ forceTarget }}</span> còn sản phẩm chưa QC đạt. Chỉ Owner/Admin được vượt;
        lý do và tên bạn được ghi vào nhật ký.
      </p>
      <label class="label">Lý do (bắt buộc)</label>
      <input v-model="forceReason" class="input" maxlength="200" placeholder="Ví dụ: xe đang đợi, hàng đã kiểm tay" @keyup.enter="confirmForce" />
      <template #footer>
        <button class="btn-secondary" @click="forceOpen = false">Huỷ</button>
        <button class="btn-primary" :disabled="!forceReason.trim()" @click="confirmForce">Xuất kho</button>
      </template>
    </UiModal>
  </div>
</template>
