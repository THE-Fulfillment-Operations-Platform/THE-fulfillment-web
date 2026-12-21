<script setup lang="ts">
import { apiInstantFrom, apiInstantBefore } from '~/utils/dateRange'
import { handedOverParams, handedRangeFromQuery, handedRangeLabel } from '~/utils/exportPeriod'
import { usePersistedFilters } from '~/composables/usePersistedFilters'
import { finishingFilterOptions, isFinishingFilter } from '~/utils/finishingFilter'
import { itemsApi, materialsApi, ordersApi, sellersApi } from '~/services/api'
import type { Material, OrderItem, Seller } from '~/types'
import {
  INTERNAL_STATUS,
  INTERNAL_STATUS_ORDER,
  cancelStageLabel,
  isHandedOver,
  orderStatusBadge,
  type StatusBadgeRef,
} from '~/utils/enums'
import WarrantyBadge from '~/components/orders/WarrantyBadge.vue'
import ChannelBadge from '~/components/orders/ChannelBadge.vue'
import { useShippingChannels } from '~/composables/useShippingChannels'
import { channelFilterOptions } from '~/utils/shippingChannels'
import {
  itemOrderId,
  itemStoreOrderId,
  itemStoreOrderDup,
  itemMaterial,
  itemBatches,
  itemBatchesText,
  itemBatchFilterParams,
  type ItemBatch,
} from '~/utils/item'
import { PRODUCTION_FILES_READY } from '~/utils/batch'
import {
  ITEM_STATUS_FILES_READY as FILES_READY,
  ITEM_STATUS_HANDED_OVER as HANDED_OVER,
  ITEM_STATUS_PACKED as PACKED,
  itemStatusFromQuery,
  itemStatusParams as statusParams,
} from '~/utils/itemStatusFilter'
import { useApiResource } from '~/composables/useApiResource'
import { formatDate, formatDateTime, isValidUrl } from '~/utils/format'
import { useToastStore } from '~/stores/toast'
import { useAuthStore } from '~/stores/auth'
import { orderSiteBadge, orderSiteFilterOptions, partSiteBadge, type OrderSiteBadge } from '~/utils/productionSite'
import { useRowLink } from '~/composables/useRowLink'
import { useSelection } from '~/composables/useSelection'
import { useConfirm } from '~/composables/useConfirm'
import { refreshActionCounts } from '~/composables/useActionCounts'
import { errorMessage } from '~/utils/api-error'
import { useOverdueSummary } from '~/composables/useOverdueSummary'

// Bấm vào bất kỳ đâu trên một dòng là vào thẳng chi tiết (xem useRowLink).
const { rowLinkAttrs } = useRowLink()

// Ô "Trạng thái nội bộ" (chọn NHIỀU) → tham số API: utils/itemStatusFilter, dùng
// chung cho danh sách, các nút xuất và các ô từng chặng ở Tổng quan, để bộ lọc
// không bao giờ lệch giữa các nơi. "Đã bàn giao", "Đã đóng gói", "Đã có file SX"
// không phải trạng thái lưu DB — xem chú thích ở đó.

// Item-level operational view (matches Wireframe 02). Filters map to the
// /api/items query the backend actually supports.
const filters = reactive({
  // Ô Seller và ô Trạng thái chọn NHIỀU: mảng rỗng = Tất cả. Bản lưu cũ dạng chuỗi
  // đơn tự thành mảng (usePersistedFilters).
  seller_id: [] as string[],
  store_order_id: '',
  sku: '',
  internal_code: '',
  status: [] as string[],
  // NVL: sản phẩm có SKU gắn với vật liệu này (trước nằm ở màn Chờ thiết kế đã bỏ).
  material_id: '',
  review_status: '',
  warranty: '',
  // Label ngoài (link label của file import): yes = đã up, no = chưa (anh Kiên 30/11).
  label: '',
  // Đơn vị gửi: '' = tất cả, id đơn vị, 'unknown' = chưa rõ (anh Kiên 30/11).
  channel: '',
  // Nơi SX của ĐƠN (Nghĩa 09/12, #12870): '' = tất cả, BG (gồm đơn không phần nào ở batch),
  // HN, SPLIT = tách 2 nơi. Ẩn với tài khoản bị giới hạn nơi (xem siteFilterParam).
  production_site: '',
  // Ô Batch ID: MÃ batch như màn Batch hiện (#102909 / 102909), hoặc gõ rõ
  // "id 1909" để lọc theo id nội bộ — xem itemBatchFilterParams. Đổi tên từ
  // batch_id (23/11/2026): ô này từng gửi thẳng số gõ vào làm id nội bộ.
  batch: '',
  date_from: '',
  date_to: '',
  // Ngày XUẤT KHO (đơn bàn giao THE), ngày VN `yyyy-mm-dd`, gồm cả ngày cuối. Không có
  // ô riêng: chỉ đặt khi mở từ ô "Đã xuất kho" ở Tổng quan (anh Kiên 02/12), hiện bằng
  // chip có nút bỏ lọc (utils/exportPeriod).
  handed_from: '',
  handed_to: '',
  // Trễ hạn SX (anh Kiên 19/12): '' = tất cả, overdue = đơn trễ, due_soon = ngày cuối.
  overdue: '' as '' | 'overdue' | 'due_soon',
  // Hoàn thiện (anh Kiên 22/12): '' = tất cả, at_cut = còn ở khu cắt (đã cắt chưa
  // chuyển), transferred = đã sang hoàn thiện. Lọc ở server (?finishing=).
  finishing: '',
  page: 1,
  page_size: 20,
})
usePersistedFilters('orders', filters)

// Mọi ô lọc về "Tất cả" (giữ số dòng/trang) — nút Xóa bộ lọc và lối mở từ Tổng quan.
function clearFilterFields() {
  filters.seller_id = []
  filters.store_order_id = ''
  filters.sku = ''
  filters.internal_code = ''
  filters.status = []
  filters.review_status = ''
  filters.warranty = ''
  filters.label = ''
  filters.channel = ''
  filters.production_site = ''
  filters.material_id = ''
  filters.batch = ''
  filters.date_from = ''
  filters.date_to = ''
  filters.handed_from = ''
  filters.handed_to = ''
  filters.overdue = ''
  filters.finishing = ''
}

// Mở từ một ô chặng ở Tổng quan (/orders?status=FILES_READY…, anh Kiên 01/12): URL
// thắng bản lọc đã nhớ — mọi ô khác về "Tất cả", chỉ lọc đúng trạng thái đó, trang 1,
// để danh sách ra đúng con số trên ô. Xong thì gỡ ?status khỏi URL: từ đó bộ lọc
// sống như thường (nhớ trong phiên, F5 không áp lại URL đè lên lựa chọn mới).
// Ô "Đã xuất kho" (anh Kiên 02/12) gửi thêm ?handed_from=&handed_to= (ngày VN).
const route = useRoute()
const router = useRouter()
const URL_KEYS = ['status', 'handed_from', 'handed_to', 'overdue']
const statusFromUrl = itemStatusFromQuery(route.query.status)
const handedFromUrl = handedRangeFromQuery(route.query)
// ?overdue=overdue|due_soon — mở từ ô Trễ hạn ở Tổng quan.
const overdueFromUrl = route.query.overdue === 'overdue' || route.query.overdue === 'due_soon' ? route.query.overdue : ''
if (statusFromUrl || handedFromUrl || overdueFromUrl) {
  clearFilterFields()
  filters.overdue = overdueFromUrl
  if (statusFromUrl) filters.status = statusFromUrl
  if (handedFromUrl) {
    filters.handed_from = handedFromUrl.from
    filters.handed_to = handedFromUrl.to
  }
  filters.page = 1
}
onMounted(() => {
  if (!URL_KEYS.some((k) => route.query[k] !== undefined)) return
  const rest = Object.fromEntries(Object.entries(route.query).filter(([k]) => !URL_KEYS.includes(k)))
  void router.replace({ query: rest })
})
const handedChip = computed(() => handedRangeLabel(filters.handed_from, filters.handed_to))
function clearHanded() {
  filters.handed_from = ''
  filters.handed_to = ''
  applyFilters()
}


// Server-side sort. Empty `by` = backend default (newest first). Sorting SKU/date/
// quantity runs in the backend so it covers the whole dataset, not just this
// page (never a front-end array sort of the current page).
const sort = reactive<{ by: '' | 'sku' | 'quantity' | 'created_at'; dir: 'asc' | 'desc' }>({
  by: '',
  dir: 'asc',
})
usePersistedFilters('orders-sort', sort)

const auth = useAuthStore()
// Nơi sản xuất của tài khoản bị giới hạn (xưởng HN); '' = mọi nơi. API đã ép tài
// khoản đó chỉ thấy đơn có phần ở nơi mình, nên màn này không có ô Nơi SX cho họ
// (như màn Batch) và giá trị lọc còn nhớ từ phiên khác cũng không gửi đi.
const viewerSite = computed(() => auth.user?.production_site || '')
function siteFilterParam(): string | undefined {
  return viewerSite.value ? undefined : filters.production_site || undefined
}
const siteFilterOptions = orderSiteFilterOptions()

// Bộ lọc đang áp dụng (không kèm phân trang / sắp xếp) — dùng chung cho danh sách
// và nút "Xuất theo mẫu import".
function filterParams() {
  return {
    seller_id: filters.seller_id.length ? filters.seller_id.join(',') : undefined,
    store_order_id: filters.store_order_id || undefined,
    sku: filters.sku.trim() || undefined,
    internal_code: filters.internal_code || undefined,
    ...statusParams(filters.status),
    review_status: filters.review_status || undefined,
    warranty: (filters.warranty || undefined) as 'eligible' | 'child' | 'root' | undefined,
    label: (filters.label || undefined) as 'yes' | 'no' | undefined,
    channel: filters.channel || undefined,
    production_site: siteFilterParam(),
    material_id: filters.material_id ? Number(filters.material_id) : undefined,
    ...itemBatchFilterParams(filters.batch),
    date_from: apiInstantFrom(filters.date_from),
    date_to: apiInstantBefore(filters.date_to),
    ...handedOverParams(filters.handed_from, filters.handed_to),
    overdue: filters.overdue || undefined,
    finishing: isFinishingFilter(filters.finishing) ? filters.finishing : undefined,
  }
}
const finishingOptions = finishingFilterOptions()

const { data, meta, loading, error, reload } = useApiResource<OrderItem[]>(() =>
  itemsApi.list({
    ...filterParams(),
    // Màn này có cột Seller nên phải xin kèm: /api/items để seller ở chế độ
    // opt-in, mặc định không trả (một round trip nữa tới DB ở đầu kia internet).
    with_seller: true,
    // Cờ "Đã có file SX" cho chip cột Trạng thái (cũng opt-in, một câu lệnh nữa).
    with_files: true,
    // Nơi SX của đơn cho nhãn cạnh mã (BG / HN / BG + HN) — một câu lệnh gộp nữa.
    with_site: true,
    sort: sort.by || undefined,
    order: sort.by ? sort.dir : undefined,
    page: filters.page,
    page_size: filters.page_size,
  }),
)

// STT là số thứ tự DÒNG, chạy liên tục qua các trang (trang 2 cỡ 20 bắt đầu từ
// 21) — giống màn seller. Không dùng "STT trong ngày" (daily_seq): bộ đếm đó
// reset mỗi ngày nên cột đọc ra "1, 2, 3, 1, 2…" trông như đánh số sai; số đó
// vẫn xem được ở chi tiết đơn. Lấy trang từ meta (trang của dữ liệu đang hiện),
// không từ filters — filters đổi trước khi dữ liệu mới về.
function rowNumber(idx: number): number {
  const page = meta.value?.page ?? filters.page
  const size = meta.value?.page_size ?? filters.page_size
  return (page - 1) * size + idx + 1
}
// Tên seller của sản phẩm. Đơn cũ/payload gọn có thể không kèm seller — trả về
// dấu gạch thay vì để ô trống trông như dữ liệu lỗi.
function itemSellerName(it: OrderItem): string {
  return it.order?.seller?.name || it.order?.seller?.code || ''
}

function itemCreatedAt(it: OrderItem): string | undefined {
  return it.order?.created_at
}
function toggleSort(col: 'sku' | 'quantity' | 'created_at') {
  if (sort.by === col) {
    sort.dir = sort.dir === 'asc' ? 'desc' : 'asc'
  } else {
    sort.by = col
    sort.dir = 'asc'
  }
  filters.page = 1
  clear()
  reload()
}
function sortIcon(col: string): string {
  if (sort.by !== col) return '↕'
  return sort.dir === 'asc' ? '↑' : '↓'
}

// Danh sách seller cho bộ lọc. GET /api/sellers mở cho mọi vai trò đọc được
// đơn (gồm cả CS), nên ai vào được màn này đều dựng được bộ lọc.
const sellers = ref<Seller[]>([])
// Không có dòng "Tất cả": UiMultiSelect tự có (bỏ chọn hết = Tất cả).
const sellerOptions = computed(() =>
  sellers.value.map((s) => ({
    value: String(s.id),
    label: s.name || s.code,
    sublabel: s.name && s.code && s.name !== s.code ? s.code : undefined,
  })),
)
// Danh sách NVL cho bộ lọc NVL.
const materials = ref<Material[]>([])
const materialOptions = computed(() => [
  { value: '', label: 'Tất cả NVL' },
  ...materials.value.map((m) => ({ value: String(m.id), label: m.code ? `${m.name} (${m.code})` : m.name })),
])
onMounted(async () => {
  try {
    const { data: rows } = await materialsApi.list()
    materials.value = rows ?? []
  } catch {
    /* Bộ lọc NVL là phụ trợ: hỏng thì màn vẫn phải liệt kê được đơn. */
  }
})
onMounted(async () => {
  try {
    const { data: rows } = await sellersApi.list()
    sellers.value = rows ?? []
  } catch {
    /* Bộ lọc seller là phụ trợ: hỏng thì màn vẫn phải liệt kê được đơn. */
  }
})

const statusOptions = computed(() => [
  // "Đã có file SX" đứng ngay sau "Chờ xử lý" (đúng thứ tự xưởng: có file rồi mới in) — như màn Batch.
  ...INTERNAL_STATUS_ORDER.flatMap((s) =>
    s === 'PENDING'
      ? [
          { value: s, label: INTERNAL_STATUS[s].label },
          { value: FILES_READY, label: PRODUCTION_FILES_READY.label },
        ]
      : [{ value: s, label: INTERNAL_STATUS[s].label }],
  ),
  { value: PACKED, label: 'Đã đóng gói' },
  { value: HANDED_OVER, label: 'Đã bàn giao' },
])
const reviewStatusOptions = [
  { value: '', label: 'Tất cả' },
  { value: 'PENDING_REVIEW', label: 'Chờ duyệt' },
  { value: 'NEEDS_CORRECTION', label: 'Cần sửa' },
  { value: 'APPROVED', label: 'Đã duyệt' },
  { value: 'REJECTED', label: 'Từ chối' },
  { value: 'CANCELLED', label: 'Đã huỷ' },
]

// Bộ lọc "Bảo hành": tìm đơn để bấm Bảo hành mà không cần biết mã đơn.
const warrantyOptions = [
  { value: '', label: 'Tất cả' },
  { value: 'eligible', label: 'Có thể bảo hành' },
  { value: 'child', label: 'Đơn bảo hành (-BH)' },
  { value: 'root', label: 'Đơn đã từng bảo hành' },
]

// Bộ lọc "Label": đơn đã / chưa up label ngoài (cột Link label của file import).
const labelOptions = [
  { value: '', label: 'Tất cả' },
  { value: 'yes', label: 'Đã up label' },
  { value: 'no', label: 'Chưa up label' },
]

// Bộ lọc "Đơn vị gửi" (THE, GKE…, Chưa rõ) — danh mục ở Cài đặt → Đơn vị gửi.
const shippingChannels = useShippingChannels()
onMounted(() => shippingChannels.load())
const channelOptions = computed(() => channelFilterOptions(shippingChannels.list.value))

// Ô SKU tự tìm (anh Kiên 17/11: "chỉ cần gõ 2-3 ký tự là tự tìm"): từ 2 ký tự trở
// lên thì ngừng gõ 350 ms là lọc; xoá trắng ô là về danh sách không lọc SKU. Một ký
// tự thì chưa tìm (gần như SKU nào cũng chứa). API so khớp "có chứa", không phân
// biệt hoa thường. Enter và nút Lọc vẫn lọc ngay, không chờ.
const SKU_MIN_CHARS = 2
const SKU_DEBOUNCE_MS = 350
let skuTimer: ReturnType<typeof setTimeout> | null = null
// SKU của lần lọc gần nhất: gõ lại đúng chuỗi đó (hoặc Xóa bộ lọc đặt ô về rỗng ngay
// sau khi đã lọc) thì không gửi thêm một lần y hệt.
let appliedSku = filters.sku.trim()
function cancelSkuSearch() {
  if (skuTimer) {
    clearTimeout(skuTimer)
    skuTimer = null
  }
}
watch(
  () => filters.sku,
  (value) => {
    cancelSkuSearch()
    const term = value.trim()
    if (term === appliedSku) return
    if (term !== '' && term.length < SKU_MIN_CHARS) return
    skuTimer = setTimeout(() => {
      skuTimer = null
      applyFilters()
    }, SKU_DEBOUNCE_MS)
  },
)
onBeforeUnmount(cancelSkuSearch)

function applyFilters() {
  cancelSkuSearch()
  appliedSku = filters.sku.trim()
  filters.page = 1
  clear()
  reload()
}

// ---- Cảnh báo trễ hạn (anh Kiên 19/12) -------------------------------------------
// Đơn trễ = quá thời gian SX (Cài đặt) kể từ ngày up mà chưa xuất kho. Đếm theo ĐƠN,
// toàn bộ ở server; danh sách hiện từng sản phẩm của các đơn đó.
const { summary: overdue, load: loadOverdue } = useOverdueSummary()
const overdueDetail = computed(() =>
  `đã quá ${overdue.value?.days ?? 2} ngày kể từ ngày up mà chưa xuất kho`)
function setOverdue(v: '' | 'overdue' | 'due_soon') {
  if (filters.overdue === v) return
  filters.overdue = v
  applyFilters()
  loadOverdue()
}

function resetFilters() {
  clearFilterFields()
  applyFilters()
}

function changePage(p: number) {
  filters.page = p
  clear()
  reload()
}

function changePageSize(size: number) {
  filters.page_size = size
  filters.page = 1 // avoid landing past the last page after enlarging rows
  clear()
  reload()
}

const items = computed(() => data.value ?? [])

// Cột Batch: MÃ các batch chứa sản phẩm (#102909), không bao giờ id nội bộ —
// xem utils/item itemBatches. Tính một lần cho cả trang thay vì gọi lại 3-4 lần
// mỗi dòng trong template. Hiện tối đa BATCH_CELL_MAX mã, còn lại "+N", rê chuột
// (title) thấy đủ; bấm mã mở chi tiết batch (route theo id).
const BATCH_CELL_MAX = 2
const batchesByItem = computed(() => {
  const m = new Map<number, ItemBatch[]>()
  for (const it of items.value) m.set(it.id, itemBatches(it))
  return m
})
function rowBatches(it: OrderItem): ItemBatch[] {
  return batchesByItem.value.get(it.id) ?? []
}
// Nhãn Nơi SX của ĐƠN cạnh mã (Nghĩa 09/12, #12870: mọi đơn đều có nhãn, BG cũng
// hiện) — tính một lần cho cả trang như cột Batch.
const siteBadgeByItem = computed(() => {
  const m = new Map<number, OrderSiteBadge | null>()
  for (const it of items.value) m.set(it.id, orderSiteBadge(it.order))
  return m
})
function rowSiteBadge(it: OrderItem): OrderSiteBadge | null {
  return siteBadgeByItem.value.get(it.id) ?? null
}
// Rỗng khi đang lọc theo mã batch: nói rõ ô Batch ID khớp ĐÚNG mã, và cách lọc theo
// id nội bộ — người quen gõ id (cột Batch từng in "#1909") khỏi tưởng batch trống.
const emptyText = computed(() => {
  const code = itemBatchFilterParams(filters.batch).batch
  return code
    ? `Không có sản phẩm nào khớp bộ lọc. Ô Mã batch khớp đúng mã batch như màn Batch (vd #102909); lọc theo id nội bộ thì gõ “id ${code}”.`
    : 'Không có sản phẩm nào khớp bộ lọc.'
})

// ---- Chọn nhiều + xoá đơn (Admin/Owner) --------------------------------------
// Mỗi dòng là một SẢN PHẨM, nhưng xoá là xoá cả ĐƠN (như nút Xoá đơn ở chi tiết
// đơn): tick một sản phẩm của đơn 3 sản phẩm là xoá cả 3. Vì vậy thanh thao tác
// đếm cả hai con số. Chỉ chọn trong trang đang xem — đổi trang/bộ lọc/sắp xếp là
// bỏ chọn, để không bao giờ xoá thứ không nhìn thấy.

// Nơi sản xuất của từng batch ở cột Batch (anh Kiên 08/12): tài khoản bị giới hạn nơi
// thấy "Xưởng BG" ở batch không phải việc của họ (không mở được — API trả 404, nên
// không làm link); tài khoản không giới hạn thấy nhãn nơi khi batch không ở BG.
// (viewerSite khai ở trên, cạnh bộ lọc.)
function batchSiteBadge(b: ItemBatch) {
  return partSiteBadge(b.site, viewerSite.value)
}

const exportingImport = ref(false)
async function exportAsImport() {
  if (exportingImport.value) return
  exportingImport.value = true
  try {
    await itemsApi.exportAsImportTemplate(filterParams())
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    exportingImport.value = false
  }
}
const canDelete = computed(
  () => auth.hasAdminRights && auth.can('orders.manage'),
)

const { isSelected, toggle, toggleAll, allSelected, someSelected, clear } = useSelection(() => items.value)
const selectedItems = computed(() => items.value.filter((it) => isSelected(it.id)))
const selectedOrderIds = computed(() => {
  const ids = new Set<number>()
  for (const it of selectedItems.value) {
    const id = itemOrderId(it)
    if (id) ids.add(id)
  }
  return Array.from(ids)
})

const deleting = ref(false)
async function bulkDeleteOrders() {
  const ids = selectedOrderIds.value
  if (!ids.length || deleting.value) return
  const ok = await useConfirm().confirm({
    title: 'Xoá đơn đã chọn',
    message:
      `Xoá ${ids.length} đơn (mọi sản phẩm trong các đơn này, kể cả dòng không tick)? ` +
      (auth.user?.role === 'TECHNICIAN'
        ? 'Xoá HẲN khỏi hệ thống (đơn test): đơn, sản phẩm, QC, batch part, bàn giao… đều mất, không khôi phục được — kể cả đơn đã vào sản xuất / đã bàn giao. Đơn đã chốt trên THE thì phải huỷ đơn THE trước.'
        : 'Đơn đã vào sản xuất (đã vào batch hoặc đã in/cắt) sẽ được bỏ qua — huỷ đơn, hoặc Owner xoá lẻ trong chi tiết đơn.'),
    tone: 'danger',
    confirmText: `Xoá ${ids.length} đơn`,
  })
  if (!ok) return
  deleting.value = true
  try {
    const { data: res } = await ordersApi.bulkRemove(ids)
    const deleted = res?.deleted_ids.length ?? 0
    const skipped = res?.skipped ?? []
    if (deleted > 0) toast.success(`Đã xoá ${deleted} đơn`)
    if (skipped.length) {
      const detail = skipped
        .slice(0, 3)
        .map((s) => `${s.internal_code || '#' + s.id}: ${s.reason}`)
        .join(' · ')
      toast.error(`${skipped.length} đơn không xoá. ${detail}${skipped.length > 3 ? ' …' : ''}`)
    }
    clear()
    await reload()
    if (deleted > 0) void refreshActionCounts()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    deleting.value = false
  }
}

// Trạng thái hiển thị là chặng NGOÀI CÙNG mà sản phẩm đã tới, theo đúng thứ tự
// vòng đời của đơn:
//
//   chưa duyệt → sản xuất/QC (theo từng sản phẩm) → đã gửi THE → hành trình kiện
//
// Vì thế khi đơn đã rời xưởng thì cột này chuyển sang phần vận chuyển: để nguyên
// "Đã QC" sẽ khiến một đơn đang trên đường giao trông như vẫn còn nằm ở xưởng.
// Trạng thái sản xuất lúc đó không mất — nó là điều kiện để gửi được, nên đã hàm
// ý trong "Đã gửi đi".
function itemStatus(it: OrderItem): StatusBadgeRef {
  return orderStatusBadge(it.order ?? {}, it.internal_status)
}
// Chip "Đã có file SX" thay cho "Chờ xử lý" khi server báo mọi phần của sản phẩm
// đã nằm trong batch đủ link in + cắt — cùng điều kiện với bộ lọc ?files=ready.
// Chỉ thay đúng chip Chờ xử lý: qua khâu in rồi thì "Đã in"/"Đã cắt" đã hàm ý có file.
function itemFilesReady(it: OrderItem): boolean {
  const s = itemStatus(it)
  return s.kind === 'internal' && s.value === 'PENDING' && !!it.production_files_ready
}
function itemDead(it: OrderItem): boolean {
  const rv = it.order?.review_status
  return rv === 'REJECTED' || rv === 'CANCELLED'
}

const toast = useToastStore()
// "Xuất Excel": file .xlsx thật do API dựng (GET /api/items/export.xlsx) cho MỌI sản
// phẩm khớp bộ lọc đang chọn, không chỉ trang đang xem. Thay cho CSV dựng ở trình
// duyệt — Excel máy locale VN (dấu phẩy không phải ký tự phân cách) dồn cả dòng vào
// cột A. Cột Xuất kho (giờ VN) do API điền.
const exportingXlsx = ref(false)
async function exportItems() {
  if (exportingXlsx.value) return
  exportingXlsx.value = true
  try {
    await itemsApi.exportXlsx({ ...filterParams(), sort: sort.by || undefined, order: sort.by ? sort.dir : undefined })
    toast.success('Đã xuất file Excel.')
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    exportingXlsx.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Đơn hàng / Sản phẩm"
      subtitle="Xem theo từng sản phẩm — sản xuất, QC, đóng gói chạy theo từng sản phẩm"
    >
      <template #actions>
        <button
          class="btn-secondary"
          :disabled="!items.length || exportingXlsx"
          title="Xuất mọi sản phẩm khớp bộ lọc (mọi trang) ra file Excel .xlsx"
          @click="exportItems"
        >
          <UiSpinner v-if="exportingXlsx" :size="16" />
          <UiIcon v-else name="upload" :size="16" /> Xuất Excel
        </button>
        <!-- Chỉ kỹ thuật viên: file đúng mẫu import (sửa rồi import lại được). -->
        <button
          v-if="auth.isTechnician"
          class="btn-secondary"
          :disabled="exportingImport"
          title="Xuất mọi sản phẩm khớp bộ lọc (mọi trang) theo đúng mẫu Import đơn — sửa rồi nhập lại được"
          @click="exportAsImport"
        >
          <UiSpinner v-if="exportingImport" :size="16" />
          <UiIcon v-else name="upload" :size="16" />
          Xuất theo mẫu import
        </button>
      </template>
    </PageHeader>

    <DeadlineOverdueBanner
      :count="overdue?.orders_overdue ?? 0"
      noun="đơn"
      :detail="overdueDetail"
      :active="filters.overdue === 'overdue'"
      @show="setOverdue('overdue')"
      @clear="setOverdue('')"
    />

    <!-- Filters -->
    <div class="card mb-4 p-4">
      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        <div>
          <label class="label">Seller</label>
          <!-- Chọn nhiều: tick xong, đóng bảng (bấm ra ngoài / Xong) mới lọc một lần. -->
          <UiMultiSelect
            v-model="filters.seller_id"
            :options="sellerOptions"
            all-label="Tất cả seller"
            searchable
            search-placeholder="Tìm seller…"
            aria-label="Seller"
            @change="applyFilters"
          />
        </div>
        <div>
          <label class="label">Mã đơn shop</label>
          <input v-model="filters.store_order_id" class="input" placeholder="Etsy-7821…" @keyup.enter="applyFilters" />
        </div>
        <div>
          <label class="label">SKU</label>
          <input v-model="filters.sku" class="input" placeholder="WOOD-01" @keyup.enter="applyFilters" />
        </div>
        <div>
          <label class="label">Mã nội bộ (sản phẩm)</label>
          <input v-model="filters.internal_code" class="input" placeholder="100035_1/5" @keyup.enter="applyFilters" />
        </div>
        <div>
          <label class="label">Trạng thái nội bộ</label>
          <!-- Như trước: đổi trạng thái rồi bấm Lọc (không tự lọc). -->
          <UiMultiSelect v-model="filters.status" :options="statusOptions" aria-label="Trạng thái nội bộ" />
        </div>
        <div>
          <label class="label">NVL</label>
          <UiSelect v-model="filters.material_id" :options="materialOptions" aria-label="NVL" />
        </div>
        <div>
          <label class="label">Duyệt</label>
          <UiSelect v-model="filters.review_status" :options="reviewStatusOptions" aria-label="Trạng thái duyệt" />
        </div>
        <div>
          <label class="label">Mã batch</label>
          <!-- Mã batch như màn Batch hiện (#102909 hoặc 102909), khớp đúng mã.
               Lọc theo id nội bộ: gõ rõ "id 1909". -->
          <input
            v-model="filters.batch"
            class="input"
            placeholder="#101001"
            title="Mã batch như ở màn Batch (#102909 hoặc 102909), khớp đúng mã. Lọc theo id nội bộ: gõ “id 1909”."
            @keyup.enter="applyFilters"
          />
        </div>
        <!-- Nơi SX của ĐƠN suy từ batch (BG gồm đơn không phần nào ở batch); "Tách 2 nơi" ra đủ
             mọi sản phẩm của đơn còn phần ở cả BG lẫn HN. Tài khoản bị giới hạn nơi không
             có ô này (API đã ép), như màn Batch. -->
        <div v-if="!viewerSite">
          <label class="label">Nơi SX</label>
          <UiSelect v-model="filters.production_site" :options="siteFilterOptions" aria-label="Nơi sản xuất" />
        </div>
        <div>
          <label class="label">Từ ngày</label>
          <!-- Hai đầu khoá lẫn nhau: không chọn được khoảng ngược. -->
          <UiDatePicker v-model="filters.date_from" with-time :max="filters.date_to" aria-label="Từ ngày" />
        </div>
        <div>
          <label class="label">Đến ngày</label>
          <UiDatePicker v-model="filters.date_to" with-time :min="filters.date_from" aria-label="Đến ngày" />
        </div>
        <div>
          <label class="label" title="Sản phẩm còn ở khu cắt (đã cắt, chưa quét chuyển) / đã quét chuyển sang khu hoàn thiện">Hoàn thiện</label>
          <UiSelect v-model="filters.finishing" :options="finishingOptions" aria-label="Trạng thái hoàn thiện" />
        </div>
        <div>
          <label class="label">Bảo hành</label>
          <UiSelect v-model="filters.warranty" :options="warrantyOptions" aria-label="Bảo hành" />
        </div>
        <div>
          <label class="label">Label</label>
          <UiSelect v-model="filters.label" :options="labelOptions" aria-label="Label" />
        </div>
        <div>
          <label class="label">Đơn vị gửi</label>
          <UiSelect v-model="filters.channel" :options="channelOptions" aria-label="Đơn vị gửi" />
        </div>
        <div class="col-span-2 flex items-end gap-2 md:col-span-1">
          <button class="btn-primary flex-1" @click="applyFilters">
            <UiIcon name="search" :size="16" /> Lọc
          </button>
          <button class="btn-secondary" @click="resetFilters">Xóa</button>
        </div>
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <!-- Tab Tất cả / Trễ hạn / Sắp trễ (mẫu anh Kiên); số = số ĐƠN, đếm toàn bộ ở server. -->
        <div class="flex items-center gap-1 text-sm" role="tablist">
          <button
            v-for="t in ([
              { v: '', label: 'Tất cả', n: null, tone: '' },
              { v: 'overdue', label: 'Trễ hạn', n: overdue?.orders_overdue ?? 0, tone: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300' },
              { v: 'due_soon', label: 'Sắp trễ', n: overdue?.orders_due_soon ?? 0, tone: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' },
            ] as const)"
            :key="t.v"
            type="button"
            role="tab"
            :aria-selected="filters.overdue === t.v"
            class="inline-flex items-center gap-1.5 border-b-2 px-3 py-1.5"
            :class="filters.overdue === t.v ? 'border-primary font-medium text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'"
            @click="setOverdue(t.v)"
          >
            {{ t.label }}
            <span
              v-if="t.n !== null"
              class="rounded-full px-1.5 text-xs font-semibold"
              :class="t.n > 0 ? t.tone : 'bg-muted text-muted-foreground'"
              :title="`${t.n} đơn`"
            >{{ t.n }}</span>
          </button>
        </div>
        <UiFilterChip v-if="handedChip" label="Ngày xuất kho" :value="`${handedChip} (giờ VN)`" @clear="clearHanded" />
      </div>
    </div>

    <div class="card overflow-hidden">
      <UiBulkBar v-if="canDelete" :count="selectedItems.length" noun="sản phẩm" @clear="clear">
        <template #note>
          <span class="text-sm text-muted-foreground">thuộc {{ selectedOrderIds.length }} đơn</span>
        </template>
        <button
          class="table-action text-rose-600 disabled:opacity-50 dark:text-rose-400"
          :disabled="deleting"
          @click="bulkDeleteOrders"
        >
          <UiSpinner v-if="deleting" :size="14" /> Xoá {{ selectedOrderIds.length }} đơn
        </button>
      </UiBulkBar>

      <UiStateBlock
        :loading="loading"
        :error="error"
        :empty="!loading && !error && items.length === 0"
        :empty-text="emptyText"
        skeleton
        :skeleton-rows="8"
        @retry="reload"
      >
        <div class="overflow-x-auto lg:max-h-[calc(100dvh-14rem)] lg:min-h-[16rem] lg:overflow-y-auto">
          <!-- Bảng này phải vừa khung, không kéo ngang: SKU/Store Order/NVL/Tracking
               được xuống dòng trong ô có chiều rộng cố định, ô và tiêu đề gọn hơn mặc định
               (chỉ ở bảng này, không đụng .table-td dùng chung). -->
          <table class="min-w-full divide-y divide-border [&_.table-td]:px-2 [&_.table-th]:whitespace-normal [&_.table-th]:px-2">
            <thead class="sticky top-0 z-10 bg-muted">
              <tr>
                <th v-if="canDelete" class="table-th w-10">
                  <input
                    type="checkbox"
                    class="h-4 w-4 rounded border-border text-primary focus:ring-ring"
                    :checked="allSelected"
                    :indeterminate.prop="someSelected"
                    :disabled="items.length === 0"
                    aria-label="Chọn tất cả dòng trên trang"
                    @change="toggleAll"
                  />
                </th>
                <th class="table-th w-12">STT</th>
                <th class="table-th">Mã sản phẩm</th>
                <th class="table-th hidden md:table-cell">Mã đơn shop / Seller</th>
                <th class="table-th">
                  <button class="inline-flex items-center gap-1 hover:text-foreground" @click="toggleSort('sku')">
                    SKU <span class="text-[10px] opacity-70">{{ sortIcon('sku') }}</span>
                  </button>
                </th>
                <th class="table-th">
                  <button class="inline-flex items-center gap-1 hover:text-foreground" @click="toggleSort('quantity')">
                    SL <span class="text-[10px] opacity-70">{{ sortIcon('quantity') }}</span>
                  </button>
                </th>
                <th class="table-th hidden lg:table-cell">NVL</th>
                <th class="table-th hidden lg:table-cell">Thiết kế</th>
                <th class="table-th hidden lg:table-cell">Mockup</th>
                <th class="table-th hidden md:table-cell">Batch</th>
                <th class="table-th hidden lg:table-cell">
                  <button class="inline-flex items-center gap-1 hover:text-foreground" @click="toggleSort('created_at')">
                    Ngày tạo <span class="text-[10px] opacity-70">{{ sortIcon('created_at') }}</span>
                  </button>
                </th>
                <th class="table-th">Trạng thái</th>
                <th class="table-th hidden md:table-cell">Vận đơn</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr
                v-for="(it, idx) in items"
                :key="it.id"
                v-bind="rowLinkAttrs(itemOrderId(it) ? `/orders/${itemOrderId(it)}` : null)"
                class="hover:bg-muted"
                :class="{
                  'opacity-55': itemDead(it),
                  'bg-rose-50/60 dark:bg-rose-500/10': (itemStoreOrderDup(it) || it.order?.deadline?.state === 'OVERDUE') && !isSelected(it.id),
                  'shadow-[inset_4px_0_0_0_rgb(244_63_94)]': it.order?.deadline?.state === 'OVERDUE',
                  'bg-primary/5': isSelected(it.id),
                }"
              >
                <!-- Cả ô là vùng bấm (label): lỡ tay bấm cạnh checkbox không bị
                     nhảy sang chi tiết đơn. -->
                <td v-if="canDelete" class="table-td !p-0">
                  <label class="flex h-full cursor-pointer items-center px-3 py-2.5">
                    <input
                      type="checkbox"
                      class="h-4 w-4 rounded border-border text-primary focus:ring-ring"
                      :checked="isSelected(it.id)"
                      :aria-label="`Chọn ${it.internal_code}`"
                      @change="toggle(it.id)"
                    />
                  </label>
                </td>
                <td class="table-td font-semibold tabular-nums text-foreground">{{ rowNumber(idx) }}</td>
                <td class="table-td font-medium text-foreground">
                  <!-- Huy hiệu (Nơi SX / Làm lại / Trùng) được xuống dòng dưới mã, không đẩy rộng cột. -->
                  <div class="max-w-[9rem] whitespace-normal">
                  {{ it.internal_code }}
                  <!-- Nơi SX của ĐƠN: BG xám, HN hồng như màn Batch; đơn tách 2 nơi "BG + HN"
                       viền cảnh báo + icon (không chỉ dựa vào màu). -->
                  <span
                    v-if="rowSiteBadge(it)"
                    class="ml-1.5 inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 align-middle text-[10px] font-semibold"
                    :class="rowSiteBadge(it)!.classes"
                    :title="rowSiteBadge(it)!.title"
                  >
                    <UiIcon v-if="rowSiteBadge(it)!.split" name="alert" :size="10" />{{ rowSiteBadge(it)!.text }}
                  </span>
                  <!-- Sản phẩm từng QC không đạt: nói ngay đang ở lần sản xuất thứ mấy,
                       để không ai tưởng đơn "biến mất" khi nó rời batch cũ. -->
                  <span
                    v-if="(it.rework_count ?? 0) > 0"
                    class="ml-1.5 inline-flex items-center whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
                    :title="`QC không đạt ${it.rework_count} lần — đang làm lại (lần sản xuất thứ ${(it.rework_count ?? 0) + 1})`"
                  >
                    Làm lại ×{{ it.rework_count }}
                  </span>
                  <span
                    v-if="itemStoreOrderDup(it)"
                    class="ml-1.5 inline-flex items-center gap-0.5 whitespace-nowrap rounded bg-rose-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                    title="StoreOrderID này trùng với đơn khác — kiểm tra, báo khách nếu cần"
                  >
                    <UiIcon name="alert" :size="10" /> Trùng
                  </span>
                  <div v-if="it.order?.deadline" class="mt-1"><DeadlineLateTag :deadline="it.order.deadline" /></div>
                  </div>
                </td>
                <td class="table-td hidden md:table-cell">
                  <div class="max-w-[11rem] whitespace-normal break-words">
                    <span
                      class="whitespace-nowrap"
                      :class="itemStoreOrderDup(it) ? 'font-medium text-rose-700 dark:text-rose-300' : ''"
                    >{{ itemStoreOrderId(it) }}</span>
                    <div v-if="(it.order?.warranty_seq ?? 0) > 0 || (it.order?.warranty_count ?? 0) > 0">
                      <WarrantyBadge :seq="it.order?.warranty_seq" />
                      <span
                        v-if="(it.order?.warranty_count ?? 0) > 0"
                        class="whitespace-nowrap text-[10px] font-semibold text-orange-700 dark:text-orange-300"
                        :class="(it.order?.warranty_seq ?? 0) > 0 ? 'ml-1' : ''"
                        title="Đơn này đã được bảo hành — mở đơn để xem các đơn bảo hành"
                      >Đã BH ×{{ it.order?.warranty_count }}</span>
                    </div>
                    <!-- Seller: dòng nhỏ mờ dưới Store Order (đỡ một cột). -->
                    <div class="text-xs text-muted-foreground">{{ itemSellerName(it) || '—' }}</div>
                  </div>
                </td>
                <td class="table-td">
                  <!-- SKU dài xuống dòng trong ô hẹp, đủ chữ để CS copy; title = SKU đầy đủ. -->
                  <div class="w-28 whitespace-normal [overflow-wrap:anywhere]" :title="it.sku_code">{{ it.sku_code }}</div>
                </td>
                <td class="table-td tabular-nums">{{ it.quantity }}</td>
                <td class="table-td hidden lg:table-cell"><div class="max-w-[7rem] whitespace-normal break-words">{{ itemMaterial(it) }}</div></td>
                <td class="table-td hidden lg:table-cell">
                  <!-- Link design ngay trên bảng (anh Kiên 13/11): khỏi mở chi tiết đơn. Design có thể là mã tham chiếu, không phải link. -->
                  <div class="flex items-center gap-1.5">
                    <a v-if="isValidUrl(it.design_url)" :href="it.design_url" target="_blank" rel="noopener noreferrer" class="inline-flex items-center text-primary hover:underline" title="Design mặt trước" aria-label="Design mặt trước"><UiIcon name="link" :size="13" /></a>
                    <span v-else-if="it.design_url" class="max-w-[6rem] truncate text-xs" :title="it.design_url">{{ it.design_url }}</span>
                    <span v-else class="inline-flex text-muted-foreground" title="Thiếu design"><UiIcon name="alert" :size="13" /></span>
                    <a v-if="isValidUrl(it.back_design_url)" :href="it.back_design_url" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-0.5 text-xs text-primary hover:underline" title="Design mặt sau" aria-label="Design mặt sau"><UiIcon name="link" :size="13" />Sau</a>
                  </div>
                </td>
                <td class="table-td hidden lg:table-cell"><UiMockupLink :url="it.mockup_url" small icon-only label="Mockup" /></td>
                <!-- Mã batch (#102909), không bao giờ id nội bộ. Bấm mã = mở chi tiết
                     batch (link nằm trong dòng nên dòng không nhảy sang chi tiết đơn,
                     xem useRowLink). Quá BATCH_CELL_MAX mã thì "+N", rê chuột thấy đủ. -->
                <td class="table-td hidden md:table-cell">
                  <div
                    v-if="rowBatches(it).length"
                    class="flex max-w-[9rem] flex-wrap items-center gap-x-1.5 gap-y-0.5"
                    :title="itemBatchesText(it)"
                  >
                    <template v-for="b in rowBatches(it).slice(0, BATCH_CELL_MAX)" :key="b.key">
                      <NuxtLink
                        v-if="b.batchId && !batchSiteBadge(b)?.foreign"
                        :to="`/batches/${b.batchId}`"
                        class="whitespace-nowrap font-medium text-primary hover:underline"
                        :class="b.scrapped ? 'line-through opacity-70' : ''"
                      >{{ b.label }}</NuxtLink>
                      <span v-else class="whitespace-nowrap text-muted-foreground">{{ b.label }}</span>
                      <span
                        v-if="batchSiteBadge(b)"
                        class="whitespace-nowrap rounded px-1 text-[10px] font-semibold"
                        :class="batchSiteBadge(b)!.classes"
                        :title="batchSiteBadge(b)!.title"
                      >{{ batchSiteBadge(b)!.text }}</span>
                    </template>
                    <span
                      v-if="rowBatches(it).length > BATCH_CELL_MAX"
                      class="whitespace-nowrap rounded bg-muted px-1 text-[10px] font-semibold text-muted-foreground"
                    >+{{ rowBatches(it).length - BATCH_CELL_MAX }}</span>
                  </div>
                  <span v-else class="text-muted-foreground">—</span>
                </td>
                <td class="table-td hidden text-xs text-muted-foreground lg:table-cell" :title="formatDateTime(itemCreatedAt(it))">{{ formatDate(itemCreatedAt(it)) }}</td>
                <td class="table-td">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <!-- Đã có file SX: chip riêng thay "Chờ xử lý" (cùng màu/nhãn màn Batch), hiện cả trên điện thoại. -->
                    <span
                      v-if="itemFilesReady(it)"
                      class="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium"
                      :class="PRODUCTION_FILES_READY.classes"
                      title="Mọi phần của sản phẩm đã nằm trong batch có đủ file in + file cắt — chờ xưởng in"
                    >
                      {{ PRODUCTION_FILES_READY.label }}
                    </span>
                    <UiStatusBadge v-else :kind="itemStatus(it).kind" :value="itemStatus(it).value" />
                    <span
                      v-if="it.order?.cancellation_status === 'REQUESTED'"
                      class="inline-flex items-center gap-0.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
                      title="Đơn này có yêu cầu huỷ đang chờ xử lý — kiểm tra trước khi sản xuất tiếp"
                    >
                      <UiIcon name="alert" :size="10" /> Yêu cầu huỷ
                    </span>
                    <!-- Đơn đã huỷ nhưng vẫn phải xuất hoá đơn: dòng bị làm mờ vì
                         hết việc, nên phần tiền phải tự nói ra. -->
                    <span
                      v-if="it.order?.cancel_billable"
                      class="inline-flex rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                      :title="`Huỷ ở khâu ${cancelStageLabel(it.order?.cancel_stage)} — vẫn tính tiền khách`"
                    >
                      Vẫn tính tiền
                    </span>
                  </div>
                </td>
                <!-- Mã vận đơn nằm trên ĐƠN nên mọi sản phẩm cùng một đơn hiện
                     cùng một mã. Cột này in ra chính con số CS đã gắn — trạng
                     thái kiện hàng đã có ở cột Trạng thái bên cạnh. -->
                <td class="table-td hidden md:table-cell">
                  <!-- Đơn vị gửi của đơn (THE / GKE… / Chưa rõ), trên mã vận đơn. -->
                  <ChannelBadge
                    v-if="it.order"
                    :channel-id="it.order.shipping_channel_id"
                    :explicit="it.order.shipping_channel_explicit"
                    class="mb-0.5"
                  />
                  <div v-if="it.order?.tracking_number" class="w-[5.5rem] whitespace-normal font-mono text-xs text-foreground [overflow-wrap:anywhere]">
                    {{ it.order.tracking_number }}
                  </div>
                  <span
                    v-else-if="isHandedOver(it.order?.seller_status)"
                    class="text-xs text-amber-600 dark:text-amber-400"
                    title="Đơn đã gửi cho THE, CS chưa gắn mã vận đơn"
                  >
                    chờ gắn mã
                  </span>
                  <span v-else class="text-xs text-muted-foreground">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="px-4">
          <UiPagination
            :meta="meta"
            :page-size="filters.page_size"
            @change="changePage"
            @update:page-size="changePageSize"
          />
        </div>
      </UiStateBlock>
    </div>
  </div>
</template>
