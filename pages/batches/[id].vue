<script setup lang="ts">
import { batchesApi } from '~/services/api'
import type { Batch, BatchLink, BatchLinkKind, InternalStatus, Timeline } from '~/types'
import { useAuthStore } from '~/stores/auth'
import { useApiResource } from '~/composables/useApiResource'
import { INTERNAL_STATUS, PRODUCTION_STATUS_ORDER } from '~/utils/enums'
import { errorMessage } from '~/utils/api-error'
import { designDownloadFailure, type DesignDownloadFailure } from '~/utils/design-download-error'
import { formatDate, formatDateTime, isValidUrl } from '~/utils/format'
import {
  isBatchOverdue, overdueDays, missingBatchLinks,
  batchItemChip, batchItemStage, batchItemNotHanded, matchesStageFilter,
  BATCH_STAGE_FILTERS, type BatchStage, type BatchStageFilter,
} from '~/utils/batch'
import { useToastStore } from '~/stores/toast'
import { useConfirm } from '~/composables/useConfirm'
import { useSelection } from '~/composables/useSelection'
import { refreshActionCounts } from '~/composables/useActionCounts'
import { productionSiteBadgeClass, productionSiteName } from '~/utils/productionSite'

const route = useRoute()
const id = route.params.id as string
// Nguồn mở trang: ?from=<URL đầy đủ của trang nguồn kèm bộ lọc> (Bảng sản xuất hoặc
// Batch sản xuất). Chỉ nhận đường dẫn nội bộ /production hoặc /batches (chặn
// open-redirect kiểu //evil.com, /batches/123…); không biết nguồn thì về danh sách batch.
const backTo = computed(() => {
  const from = Array.isArray(route.query.from) ? route.query.from[0] : route.query.from
  return typeof from === 'string' && /^\/(production|batches)(\?|$)/.test(from) ? from : '/batches'
})
const backLabel = computed(() => (backTo.value.startsWith('/production') ? '← Về bảng sản xuất' : '← Về danh sách batch'))
const auth = useAuthStore()
const toast = useToastStore()

const { data: batch, loading, error, reload } = useApiResource<Batch>(() => batchesApi.get(id))

// Ô "Tiến độ": lúc tạo / in / cắt / QC xong + người bấm, từ lịch sử trạng thái của
// batch (lần ĐẦU đạt mỗi trạng thái). Là phần phụ: lỗi thì ô hiện "chưa có", trang vẫn chạy.
// Tải lại mỗi khi batch tải lại (đổi trạng thái, nộp file…).
const { data: progress, reload: reloadProgress } = useApiResource<Timeline>(() => batchesApi.timeline(id), {
  immediate: false,
})
watch(batch, (b) => {
  if (b) reloadProgress()
})
const PROGRESS_CELLS = [
  { key: 'created', label: 'Tạo lúc' },
  { key: 'printed', label: 'Đã in lúc' },
  { key: 'cut', label: 'Đã cắt lúc' },
  { key: 'qc_passed', label: 'QC xong lúc' },
]
const progressCells = computed(() =>
  PROGRESS_CELLS.map((c) => {
    const st = progress.value?.steps.find((s) => s.key === c.key)
    return { ...c, at: st?.at ?? null, by: st?.at ? st.by_name || '' : '' }
  }),
)
const items = computed(() =>
  (batch.value?.items ?? []).filter(
    (item) => item.order_item?.cancellation_status !== 'SELLER_CANCELLED' && item.order_item?.cancellation_status !== 'APPROVED',
  ),
)
// Phần đã ghi bỏ vẫn nằm trong batch làm bằng chứng "tấm này đã làm ra những gì"
// (BE trả kèm khi batch đã đóng). Chúng không còn là việc phải làm, nên bảng
// dưới đánh dấu rõ thay vì để lẫn với hàng đang sản xuất.
const liveItemCount = computed(() => items.value.filter((i) => !i.scrapped_at).length)

// Chuyển chặng in/cắt là "Thao tác" của Bảng sản xuất — khớp guard BE
// PATCH /batches/:id/status.
const canChangeStatus = computed(() => auth.can('production.manage'))

// Nơi sản xuất (anh Kiên 08/12): chuyển batch sang Bắc Giang / Hà Nội — chỉ OWNER /
// ADMIN / Kỹ thuật viên, khớp guard BE PATCH /api/batches/production-site.
const canMoveSite = computed(() => auth.hasAdminRights && !auth.user?.production_site)
const siteDialogOpen = ref(false)

// Batch đã QC (roll-up từ item đã QC ở trạm QC) → khoá board, không cho hạ cấp
// trạng thái sản xuất. QC_PASSED chỉ do trạm QC đặt, 1 lần cho cả sản phẩm.
const qcLocked = computed(() => batch.value?.status === 'QC_PASSED')

// Batch đã đóng: hoặc mọi phần bị huỷ lẻ ở QC, hoặc cả tấm bị huỷ. Không còn gì
// để sản xuất — hàng làm lại nằm ở batch MỚI — nên mọi nút sửa đều tắt và màn
// này chỉ còn là lịch sử của tấm đó.
const closed = computed(() => !!batch.value?.closed_at)

// Sản xuất tiến 1 chiều: một chặng ĐỨNG TRƯỚC trạng thái hiện tại đã qua rồi → làm
// mờ + không cho bấm (lùi về sẽ hạ cấp batch-item và phá cổng QC "mọi NVL đã cắt").
function isPastStep(s: InternalStatus): boolean {
  if (!batch.value) return false
  return PRODUCTION_STATUS_ORDER.indexOf(s) < PRODUCTION_STATUS_ORDER.indexOf(batch.value.status)
}

// Chỉ OWNER / Kỹ thuật viên được hạ trạng thái (sửa khi bấm nhầm) — khớp guard BE. Các role khác
// chỉ tiến. Item đã QC trong batch không bị đụng tới dù có hạ (BE bảo vệ).
const isOwner = computed(() => auth.isSuper)

// Production rows for the batch table — mirrors the legacy production template.
// Reads from the preloaded order item (real API); falls back to the flat fields
// some mock/list shapes carry.
interface ProdRow {
  // id của PHẦN (batch_items.id) — thứ "Bỏ khỏi batch" gửi lên BE.
  batch_item_id: number
  internal_code: string
  sku_code: string
  material: string
  qc_description: string
  image_code: string
  // STT = vị trí của item trong batch, API đánh số (cùng thứ tự tem QR và Excel).
  // Là số CỦA ITEM: lọc/sắp xếp bảng không làm nó đổi.
  sequence: number | string
  quantity: number | string
  design_url: string
  mockup_url: string
  production_file_name: string
  print_file_url: string
  cut_file_url: string
  status: InternalStatus
  // Chip cột Trạng thái: cùng luật với Đơn hàng/Sản phẩm (orderStatusBadge).
  chip: { kind: 'review' | 'internal' | 'seller' | 'tracking'; value: string }
  stage: BatchStage
  not_handed: boolean
  // Phần đã ghi bỏ (QC fail lẻ hoặc huỷ cả batch) — dòng vẫn hiện để truy vết.
  scrapped: boolean
  scrap_reason: string
  // Đơn gốc — hiện ở cột "Mã đơn shop" (orderID đi xuyên suốt vòng đời đơn,
  // từ import tới hành trình) và in trên tem QR cùng người nhận + seller.
  order_id: number | null
  store_order_id: string
  shipping_name: string
  seller_name: string
}
const prodRows = computed<ProdRow[]>(() =>
  items.value.map((bi, idx) => {
    const oi = bi.order_item
    // BatchLink is the canonical production link shared by every row. Keep the
    // old per-item URL as a fallback for legacy batches that have no shared link.
    const sharedPrintUrl = batchLink('PRINT')?.url
    const sharedCutUrl = batchLink('CUT')?.url
    return {
      batch_item_id: bi.id,
      internal_code: oi?.internal_code ?? bi.item_code ?? '—',
      sku_code: oi?.sku_code ?? bi.sku_code ?? '—',
      material: bi.material?.name ?? batch.value?.material_name ?? batch.value?.material?.name ?? '—',
      qc_description: oi?.qc_description ?? '',
      image_code: oi?.image_code ?? '',
      // API đánh số (0 = không có tem, vd phần đã huỷ ghi bỏ). Chỉ khi API chưa trả
      // trường này hẳn (undefined) mới rơi về vị trí trong danh sách.
      sequence: bi.sequence ?? (bi.scrapped_at ? 0 : idx + 1),
      quantity: oi?.quantity ?? '',
      design_url: oi?.design_url ?? '',
      mockup_url: oi?.mockup_url ?? bi.mockup_url ?? '',
      production_file_name: oi?.production_file_name ?? '',
      print_file_url: sharedPrintUrl || oi?.print_file_url || bi.print_file_url || '',
      cut_file_url: sharedCutUrl || oi?.cut_file_url || bi.cut_file_url || '',
      status: bi.status,
      chip: batchItemChip(oi?.order, bi.status),
      stage: batchItemStage(oi?.order, bi.status),
      not_handed: batchItemNotHanded(oi?.order),
      scrapped: !!bi.scrapped_at,
      scrap_reason: bi.scrap_reason ?? '',
      // Batch detail preload kèm order_item.order; hai nhánh sau là dự phòng cho
      // các shape phẳng (list endpoint / mock) không có object order lồng bên trong.
      order_id: oi?.order_id ?? oi?.order?.id ?? null,
      store_order_id: oi?.order?.store_order_id || oi?.store_order_id || bi.store_order_id || '',
      shipping_name: oi?.order?.shipping_name ?? '',
      seller_name: oi?.order?.seller?.name ?? '',
    }
  }),
)

// MỖI CÁI MỘT DÒNG (khách 23/10/2026): dòng SL 5 hiện thành 5 dòng "103062_1/4-1/5" …
// "103062_1/4-5/5" để thợ đếm và đối chiếu từng cái. Chỉ để hiển thị — tem, tổng số
// sản phẩm và các thao tác khác vẫn dựa trên prodRows (một dòng = một item).
const MAX_PIECES = 100
function pieceCount(r: ProdRow): number {
  return Math.min(MAX_PIECES, Math.max(1, Math.floor(Number(r.quantity) || 1)))
}
function pieceCode(r: ProdRow, piece: number, of: number): string {
  return of > 1 ? `${r.internal_code}-${piece}/${of}` : r.internal_code
}
// Bộ lọc theo chặng (chip). Batch tải đủ item một lần (không phân trang) nên lọc ở
// client. Lọc chỉ ẩn dòng — STT vẫn là số của item.
const stageFilter = ref<BatchStageFilter>('ALL')
const stageCounts = computed<Record<BatchStageFilter, number>>(() => {
  const c: Record<BatchStageFilter, number> = { ALL: 0, NOT_HANDED: 0, NOT_QC: 0, QC: 0, PACKED: 0, HANDED: 0, DELIVERED: 0, OTHER: 0 }
  for (const r of prodRows.value) {
    c.ALL++
    if (r.scrapped) continue
    c[r.stage]++
    if (r.not_handed) c.NOT_HANDED++
  }
  return c
})
const filteredRows = computed(() =>
  prodRows.value.filter((r) =>
    stageFilter.value === 'ALL' || (!r.scrapped && matchesStageFilter(stageFilter.value, r.stage, r.not_handed)),
  ),
)
const tableRows = computed(() =>
  filteredRows.value.flatMap((r) => {
    const n = pieceCount(r)
    return Array.from({ length: n }, (_, i) => ({
      ...r,
      display_code: pieceCode(r, i + 1, n),
      // Dòng tách ra là 1 cái; dòng nguyên giữ SL gốc.
      quantity: n > 1 ? 1 : r.quantity,
    }))
  }),
)

// Chặng đang chờ server xác nhận (null = rảnh). Giữ chính status thay vì cờ
// boolean để nút vừa bấm hiện spinner đúng chỗ và màn hình chờ gọi tên chặng.
const pendingStatus = ref<InternalStatus | null>(null)
const updating = computed(() => pendingStatus.value !== null)
// 0 = đang gọi PATCH (BE cascade xuống item), 1 = đang áp dữ liệu trả về.
const busyStep = ref(0)
const busySubtitle = computed(() => {
  if (!batch.value) return ''
  return `Batch ${batch.value.code} · ${items.value.length} sản phẩm cập nhật theo.`
})

async function setStatus(status: InternalStatus) {
  if (!batch.value || updating.value) return
  pendingStatus.value = status
  busyStep.value = 0
  try {
    const { data: updated } = await batchesApi.setStatus(batch.value.id, status)
    // PATCH trả về đúng payload của GET /batches/:id (BE dùng chung FindByID sau
    // khi commit) nên gán thẳng. Gọi reload() ở đây là tốn thêm một vòng ~0.5s
    // chỉ để lấy lại y hệt dữ liệu vừa nhận.
    batch.value = updated
    busyStep.value = 1
    toast.success(`Đã cập nhật batch → ${INTERNAL_STATUS[status].label}`)
  } catch (e) {
    toast.error(errorMessage(e))
    // Chỉ khi lỗi mới cần hỏi lại server: có thể BE đã đổi một phần trước khi hỏng.
    await reload()
  } finally {
    pendingStatus.value = null
  }
}

// Từ nút board: nếu là hạ trạng thái (OWNER sửa bấm nhầm) thì xác nhận trước —
// vì nó cascade xuống item. Tiến tới thì cập nhật thẳng.
async function chooseStatus(status: InternalStatus) {
  if (!batch.value) return
  if (isPastStep(status)) {
    const ok = await useConfirm().confirm({
      title: 'Hạ trạng thái sản xuất',
      message: `Batch đang ở "${INTERNAL_STATUS[batch.value.status].label}". Hạ về "${INTERNAL_STATUS[status].label}"? Chỉ dùng khi bấm nhầm — sản phẩm đã QC sẽ không bị ảnh hưởng.`,
      tone: 'danger',
      confirmText: 'Hạ trạng thái',
    })
    if (!ok) return
  }
  setStatus(status)
}

// Download the legacy-compatible production template as a real .xlsx workbook
// (server-generated so columns split cleanly in Excel on any locale and the
// Vietnamese headers match the workshop's spreadsheet exactly).
const exporting = ref(false)
async function exportProduction() {
  if (!batch.value || exporting.value) return
  exporting.value = true
  try {
    await batchesApi.exportProductionTemplate(batch.value.id, batch.value.code)
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    exporting.value = false
  }
}

const HTML_ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s: string | number) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESC[c])

const downloadingZip = ref(false)
async function downloadBatchAssets() {
  if (!batch.value || downloadingZip.value) return
  downloadingZip.value = true
  try {
    await batchesApi.downloadAssetsZip(batch.value.id, batch.value.code)
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    downloadingZip.value = false
  }
}

// Tải riêng file Design gốc (front/back, KHÔNG kèm mockup) — tách khỏi bundle đầy đủ.
const downloadingDesignZip = ref(false)
// Không file nào tải được → dialog liệt kê từng link hỏng thay cho một toast bị cắt chữ.
const designFailure = ref<DesignDownloadFailure | null>(null)
const designFailureOpen = ref(false)
async function downloadBatchDesign() {
  if (!batch.value || downloadingDesignZip.value) return
  downloadingDesignZip.value = true
  try {
    await batchesApi.downloadDesignZip(batch.value.id, batch.value.code)
  } catch (e) {
    const failure = designDownloadFailure(e)
    if (failure) {
      designFailure.value = failure
      designFailureOpen.value = true
    } else {
      toast.error(errorMessage(e))
    }
  } finally {
    downloadingDesignZip.value = false
  }
}

// ---- Link sản xuất theo Batch (Print/Cut) ----------------------------------
// Link dùng chung cho cả batch (nhập 1 lần, mọi design trong batch dùng chung).
// Cần quyền "Thao tác" màn Batch — BE guard giống hệt.
const LINK_LABELS: Record<BatchLinkKind, string> = { PRINT: 'Link in', CUT: 'Link cắt' }
const canEditLinks = computed(() =>
  auth.can('batches.manage') &&
  !closed.value &&
  // khớp guard BE — bộ file khoá sau khi bắt đầu sản xuất.
  batch.value?.status === 'PENDING',
)

function batchLink(kind: BatchLinkKind): BatchLink | undefined {
  return batch.value?.links?.find((l) => l.kind === kind)
}
const linkRows = computed<{ kind: BatchLinkKind; label: string; link: BatchLink | undefined }[]>(() => [
  { kind: 'PRINT', label: LINK_LABELS.PRINT, link: batchLink('PRINT') },
  { kind: 'CUT', label: LINK_LABELS.CUT, link: batchLink('CUT') },
])

// Entering fabrication needs both shared files: nobody can have printed or cut
// without them, and the backend refuses the transition. Mirrored here so the buttons
// explain themselves instead of failing on click. Parent batches hold no items and
// carry no links, so the rule doesn't apply to them (backend skips them too).
const missingProductionLinks = computed(() =>
  batch.value ? missingBatchLinks(batch.value).map((kind) => LINK_LABELS[kind].toLowerCase()) : [],
)
function statusNeedsLinks(s: InternalStatus) {
  return s === 'PRINTED' || s === 'CUT'
}
function statusBlockedReason(s: InternalStatus) {
  // In xong mới được cắt (khách chốt 06/10/2026: "tránh vượt rào") — khớp guard
  // BE cutNeedsPrint, áp cho mọi vai trò kể cả OWNER.
  const cur = batch.value?.status
  if (s === 'CUT' && cur && cur !== 'PRINTED' && cur !== 'CUT' && !isPastStep(s)) {
    return 'Batch chưa in — bấm "Đã in" trước, in xong mới được cắt.'
  }
  if (!statusNeedsLinks(s) || !missingProductionLinks.value.length) return ''
  return `Batch chưa có ${missingProductionLinks.value.join(' và ')} — thêm link sản xuất dùng chung trước.`
}

// Trạng thái bộ file sản xuất — SUY RA từ status + link hiện có, không thêm
// trạng thái mới nào vào database.
const packageState = computed<{ tone: 'locked' | 'missing' | 'ready'; text: string }>(() => {
  const b = batch.value
  if (!b) return { tone: 'missing', text: '' }
  if (closed.value) {
    return { tone: 'locked', text: 'Bộ file đã khóa — batch đã đóng, chỉ còn là lịch sử của tấm này.' }
  }
  if (b.status !== 'PENDING') {
    return {
      tone: 'locked',
      text: 'Bộ file đã khóa — batch đã bắt đầu sản xuất. Nếu sản xuất sai, dùng luồng huỷ/làm lại thay vì thay file lịch sử.',
    }
  }
  const missing = missingProductionLinks.value
  if (missing.length === 2) return { tone: 'missing', text: 'Chưa có bộ file sản xuất — đang chờ thiết kế nộp.' }
  if (missing.length === 1) return { tone: 'missing', text: `Thiếu ${missing[0]} — cần đủ cả hai link mới sản xuất được.` }
  return { tone: 'ready', text: 'Đã đủ bộ file — batch sẵn sàng vào sản xuất.' }
})

// Nộp CẢ CẶP link in + cắt trong một lần: backend lưu nguyên tử (không bao giờ
// có link in mới đi kèm link cắt cũ) và fan-out cả hai xuống từng sản phẩm.
const pairModalOpen = ref(false)
const pairPrintUrl = ref('')
const pairCutUrl = ref('')
const pairReason = ref('')
const savingPair = ref(false)

const currentPrintUrl = computed(() => batchLink('PRINT')?.url ?? '')
const currentCutUrl = computed(() => batchLink('CUT')?.url ?? '')
const normalizedPrintUrl = computed(() => pairPrintUrl.value.trim())
const normalizedCutUrl = computed(() => pairCutUrl.value.trim())
const printUrlValid = computed(() => isValidUrl(normalizedPrintUrl.value))
const cutUrlValid = computed(() => isValidUrl(normalizedCutUrl.value))
// Thay thế = ít nhất một link ĐANG CÓ bị đổi sang URL khác (thêm link còn thiếu
// không tính là thay). Khớp luật REPLACE của backend.
const isReplacingPair = computed(
  () =>
    (!!currentPrintUrl.value && currentPrintUrl.value !== normalizedPrintUrl.value) ||
    (!!currentCutUrl.value && currentCutUrl.value !== normalizedCutUrl.value),
)
const pairUnchanged = computed(
  () =>
    normalizedPrintUrl.value === currentPrintUrl.value &&
    normalizedCutUrl.value === currentCutUrl.value,
)
const pairReasonMissing = computed(() => isReplacingPair.value && !pairReason.value.trim())

function openPairModal() {
  pairPrintUrl.value = currentPrintUrl.value
  pairCutUrl.value = currentCutUrl.value
  pairReason.value = ''
  pairModalOpen.value = true
}

// Đóng modal là xoá sạch nháp: mở lại lần sau không dính lý do/URL cũ.
watch(pairModalOpen, (v) => {
  if (!v) {
    pairPrintUrl.value = ''
    pairCutUrl.value = ''
    pairReason.value = ''
  }
})

async function savePair() {
  if (!batch.value || savingPair.value) return
  if (!printUrlValid.value || !cutUrlValid.value) {
    toast.error('Cả hai link đều phải là URL bắt đầu bằng http:// hoặc https://')
    return
  }
  if (pairUnchanged.value) return
  if (isReplacingPair.value) {
    const ok = await useConfirm().confirm({
      title: 'Thay bộ file sản xuất',
      message:
        'Batch đã có bộ file. Thao tác này sẽ THAY file in/cắt hiện tại của batch và đóng dấu lại lên mọi sản phẩm trong batch. Tiếp tục?',
      tone: 'warning',
      confirmText: 'Thay bộ file',
    })
    if (!ok) return
  }
  savingPair.value = true
  try {
    const { data } = await batchesApi.setLinkPair(batch.value.id, {
      print_url: normalizedPrintUrl.value,
      cut_url: normalizedCutUrl.value,
      reason: isReplacingPair.value ? pairReason.value.trim() : undefined,
    })
    // Cập nhật ngay để các dòng item đổi sang link dùng chung, không có khoảng
    // hiển thị dữ liệu cũ; reload sau đó lấy lại người sửa + thời điểm từ BE.
    batch.value.links = data.links ?? []
    if (data.action === 'REPLACE') toast.success('Đã thay bộ file sản xuất')
    else if (data.action === 'UNCHANGED') toast.info('Bộ link không đổi')
    else toast.success('Đã nộp bộ file sản xuất')
    pairModalOpen.value = false
    await reload()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    savingPair.value = false
  }
}

// ---- Huỷ batch ĐÃ sản xuất --------------------------------------------------
// Hai lệnh khác hẳn nhau, đừng lẫn:
//   Xoá  = undo của lệnh gom batch. Chưa ai đụng vào, xoá sạch dấu vết.
//   Huỷ  = tấm đã in/cắt hỏng thật. Vật liệu đã tiêu, nên bản ghi phải ở lại:
//          từng phần đánh dấu huỷ kèm lý do, batch đóng, sản phẩm về hàng chờ
//          để làm lại ở một batch MỚI.
// Hiện nút khi batch đã vào sản xuất (hoặc còn PENDING nhưng đã có phần bị huỷ
// ở QC — trường hợp đó xoá cũng từ chối, không có nút này thì batch kẹt).
// Quyền riêng "Huỷ batch in/cắt hỏng" (mặc định: sản xuất, QC — người đứng cạnh
// cái tấm đó; DESIGNER thì không — họ gom batch, không ghi bỏ vật liệu đã tiêu).
const canScrap = computed(() =>
  auth.can('batch_scrap.manage') &&
  !!batch.value &&
  !closed.value &&
  (batch.value.status !== 'PENDING' || (batch.value.scrapped_count ?? 0) > 0),
)
const scrapOpen = ref(false)
const scrapping = ref(false)
const scrapForm = reactive({ reason: '', route: 'PRODUCTION' as 'PRODUCTION' | 'DESIGN' })
const scrapReason = computed(() => scrapForm.reason.trim())
// 60 ký tự là đúng sức chứa cột lý do ở BE — chặn ngay ở đây để không mất công gõ.
const scrapReasonValid = computed(() => scrapReason.value.length > 0 && scrapReason.value.length <= 60)

function openScrap() {
  scrapForm.reason = ''
  scrapForm.route = 'PRODUCTION'
  scrapOpen.value = true
}

async function submitScrap() {
  if (!batch.value || scrapping.value || !scrapReasonValid.value) return
  scrapping.value = true
  try {
    const { data } = await batchesApi.scrap(batch.value.id, {
      reason: scrapReason.value,
      route: scrapForm.route,
    })
    toast.success(
      `Đã huỷ ${data.batch_codes.join(', ')} — ${data.scrapped_parts} phần sản xuất ghi bỏ, sản phẩm về hàng chờ gom batch để làm lại.`,
    )
    scrapOpen.value = false
    await reload()
    // Huỷ batch mở một ghi chú "cần xử lý" ở BE → badge sidebar vừa tăng.
    void refreshActionCounts()
  } catch (e) {
    toast.error(errorMessage(e))
    await reload()
  } finally {
    scrapping.value = false
  }
}

// ---- Xoá batch chưa sản xuất ------------------------------------------------
// Chỉ hiện khi còn xoá được: PENDING toàn bộ, chưa đóng. Role khớp guard BE
// (roleDesignOps). BE còn chặn lần cuối trong transaction nên bấm trễ sau khi
// xưởng đã chuyển trạng thái chỉ nhận 422, không mất dữ liệu.
const canDelete = computed(() =>
  auth.can('batches.manage') &&
  !!batch.value &&
  batch.value.status === 'PENDING' &&
  !batch.value.closed_at,
)
const deleting = ref(false)
async function deleteBatch() {
  if (!batch.value || deleting.value) return
  const ok = await useConfirm().confirm({
    title: `Xoá batch ${batch.value.code}`,
    message: `Xoá batch? Sản phẩm trong batch sẽ quay về màn gom batch để gom lại; tem QR đã in cho batch này (nếu có) phải bỏ, gom batch mới in tem mới. Chỉ xoá được batch chưa sản xuất.`,
    tone: 'danger',
    confirmText: 'Xoá batch',
  })
  if (!ok) return
  deleting.value = true
  try {
    await batchesApi.remove(batch.value.id)
    toast.success(`Đã xoá batch ${batch.value.code} — sản phẩm đã trả về hàng chờ gom batch`)
    navigateTo('/batches')
  } catch (e) {
    toast.error(errorMessage(e))
    // BE từ chối thường vì batch vừa đổi trạng thái — tải lại cho khớp thực tế.
    await reload()
  } finally {
    deleting.value = false
  }
}

// Tem chỉ in cho phần CÒN SỐNG. Batch đã đóng vẫn trả về cả phần đã huỷ để màn
// chi tiết kể được tấm đó đã làm ra những gì, nhưng in tem cho một sản phẩm đã
// vứt đi là dán nhãn lên hàng không tồn tại — và số trên tem lô sẽ sai theo.
// Cùng quy tắc với STT: tem = các dòng có sequence > 0, in theo thứ tự sequence.
const labelRows = computed(() =>
  prodRows.value.filter((r) => Number(r.sequence) > 0).sort((a, b) => Number(a.sequence) - Number(b.sequence)),
)

// Số trên tem lô là số SẢN PHẨM, không phải số dòng: một dòng có thể mang SL > 1,
// mà người ở xưởng đếm hàng chứ không đếm dòng. Dữ liệu thiếu SL thì rơi về số
// dòng để tem không hiện con số 0 vô nghĩa.
const labelProductCount = computed(() => {
  const total = labelRows.value.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0)
  return total > 0 ? total : labelRows.value.length
})

// ---- Bỏ khỏi batch (anh Kiên 01/12) -----------------------------------------
// Xoá batch thu nhỏ: tick vài mã CHƯA sản xuất (vd 2 mã lỗi file) → chúng rời
// batch, quay về màn Tạo batch; batch còn lại vẫn sống, khỏi phải xoá cả batch
// rồi gom lại. Cùng quyền + cùng điều kiện với "Xoá batch" (batch PENDING, chưa
// đóng); BE kiểm lại từng phần trong transaction. Phần đã in/cắt/QC là hàng thật
// → trạm QC ("QC không đạt → Làm lại"), không qua đây.
const canRemoveItems = canDelete
function removeBlockReason(r: ProdRow): string {
  if (r.scrapped) return 'Phần đã huỷ ở QC — không bỏ khỏi batch được.'
  if (r.status !== 'PENDING') {
    return `Đã sản xuất (${INTERNAL_STATUS[r.status]?.label ?? r.status}) — không bỏ khỏi batch được. Hàng lỗi xử lý ở trạm QC: "QC không đạt → Làm lại".`
  }
  return ''
}
// useSelection cần { id }: id = batch_item_id. "Chọn tất cả" ở đầu cột chỉ chọn
// các dòng ĐANG HIỆN (theo chip lọc) và bỏ được.
const removableVisible = computed(() =>
  filteredRows.value.filter((r) => !removeBlockReason(r)).map((r) => ({ id: r.batch_item_id })),
)
const removeSel = useSelection(() => removableVisible.value)
// Dòng vừa đổi trạng thái/biến mất sau khi tải lại thì rơi khỏi lựa chọn — không
// gửi lên một id mà màn hình không còn hiện là bỏ được.
watch(prodRows, (rows) => {
  const ok = new Set(rows.filter((r) => !removeBlockReason(r)).map((r) => r.batch_item_id))
  const kept = removeSel.selectedIds.value.filter((id) => ok.has(id))
  if (kept.length !== removeSel.count.value) removeSel.selected.value = new Set(kept)
})
const selectedRemoveRows = computed(() =>
  prodRows.value.filter((r) => removeSel.isSelected(r.batch_item_id)),
)
// Bỏ hết = batch rỗng → đó là "Xoá batch" (BE cũng từ chối). Đếm theo dòng có
// STT, đúng thứ bảng đang hiện.
const removeLeft = computed(() => labelRows.value.length - selectedRemoveRows.value.length)
const removeEmptiesBatch = computed(() => selectedRemoveRows.value.length > 0 && removeLeft.value <= 0)
const hasProductionFiles = computed(() => (batch.value?.links?.length ?? 0) > 0)
const FILES_STALE_WARNING = 'Batch đã nộp bộ file — bỏ mã xong nhớ nộp lại file cho đúng số sản phẩm.'

const removingItems = ref(false)
async function removeSelectedItems() {
  if (!batch.value || removingItems.value) return
  const rows = selectedRemoveRows.value
  if (!rows.length) return
  if (removeEmptiesBatch.value) {
    toast.error('Bỏ hết sản phẩm thì batch rỗng — dùng "Xoá batch" để xoá cả batch.')
    return
  }
  const code = batch.value.code
  const lines = [
    `Các mã dưới đây rời batch ${code} và quay về màn "Tạo batch" để gom lại. Batch còn lại ${removeLeft.value} mã.`,
    'Nếu đã in tem QR cho batch này thì in lại tem — STT các dòng sau mã bị bỏ sẽ đánh lại.',
  ]
  if (hasProductionFiles.value) lines.push(`Lưu ý: ${FILES_STALE_WARNING}`)
  const ok = await useConfirm().confirm({
    title: `Bỏ ${rows.length} sản phẩm khỏi batch ${code}`,
    message: lines.join('\n\n'),
    items: rows.map((r) => `${r.internal_code} · ${r.sku_code}${Number(r.quantity) > 1 ? ` · SL ${r.quantity}` : ''}`),
    tone: 'warning',
    confirmText: `Bỏ ${rows.length} mã khỏi batch`,
  })
  if (!ok) return
  removingItems.value = true
  try {
    const { data } = await batchesApi.removeItems(batch.value.id, {
      batch_item_ids: rows.map((r) => r.batch_item_id),
    })
    toast.success(`Đã bỏ ${data.removed} sản phẩm khỏi batch ${data.batch_code} — đã trả về màn Tạo batch.`)
    if (data.production_files_stale) toast.push(data.warning || FILES_STALE_WARNING, 'info', 8000)
    removeSel.clear()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    removingItems.value = false
    // Thành công hay bị từ chối (thường vì batch vừa đổi) đều tải lại cho khớp thực tế.
    await reload()
  }
}

const printingLabels = ref(false)
async function printLabels() {
  if (!batch.value || printingLabels.value) return
  const rows = labelRows.value
  // Kiểm tra TRƯỚC khi mở popup: mở rồi mới phát hiện không có gì để in thì
  // người dùng phải tự đóng một cửa sổ trắng.
  if (!rows.length) {
    toast.info('Batch không còn sản phẩm nào để in tem.')
    return
  }
  // Open the print window synchronously (before any await) so popup blockers
  // don't kill it; fill in the real content once QR codes are generated.
  const w = window.open('', '_blank')
  if (!w) {
    toast.error('Trình duyệt chặn cửa sổ in. Hãy cho phép popup rồi thử lại.')
    return
  }
  w.document.write('<!doctype html><meta charset="utf-8"><body style="font:14px sans-serif;padding:24px">Đang tạo tem…</body>')

  printingLabels.value = true
  try {
    const { code, created_at } = batch.value
    // Ngày trên tem = ngày tạo batch sản xuất; batch cũ thiếu created_at thì lấy ngày in.
    const labelDate = created_at
      ? formatDate(created_at)
      : new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
    const QRCode = (await import('qrcode')).default
    // Cỡ SKU theo số ký tự, cùng lý do với batchCodeSize bên dưới: cột chữ cạnh QR
    // chỉ rộng ~45mm. SKU thật dài 5–13 ký tự ("D1835", "BR-HC-2.5-KEP") vừa một
    // dòng ở cỡ to; mã dài hơn thì hạ cỡ chứ không để xuống dòng đội chiều cao tem.
    const skuSize = (len: number): string => {
      if (len <= 10) return '4.6mm'
      if (len <= 13) return '4mm'
      if (len <= 16) return '3.4mm'
      return '2.9mm'
    }
    // MỖI CÁI MỘT TEM (khách 21/10/2026): dòng SL 2 in 2 tem, mỗi tem ghi "CÁI 1/2",
    // "CÁI 2/2" — tem nào cũng có tên riêng nên thợ không sót một cái. QR vẫn là mã
    // item (QC quét cái nào cũng ra đúng sản phẩm đó). Chặn trên 100 tem / dòng để một
    // số lượng gõ nhầm không in ra cả ream giấy.
    const units = rows.flatMap((r) => {
      const n = Math.min(MAX_PIECES, Math.max(1, Math.floor(Number(r.quantity) || 1)))
      return Array.from({ length: n }, (_, i) => ({ r, piece: i + 1, of: n }))
    })
    // Mã in trên tem dài thêm hậu tố "-1/5" nên hạ cỡ chữ theo độ dài, để vẫn nằm
    // gọn một/hai dòng trong cột chữ cạnh QR.
    const codeSize = (len: number): string => {
      if (len <= 11) return '5.25mm'
      if (len <= 14) return '4.3mm'
      if (len <= 17) return '3.6mm'
      return '3.1mm'
    }
    const labels = await Promise.all(
      units.map(async ({ r, piece, of }) => {
        const sku = r.sku_code || '—'
        const qty = of > 1 ? 1 : Number(r.quantity) || 0
        const payload = r.internal_code || code
        // Tem từng cái ghi thẳng "103062_1/4-1/5" thay vì ô "CÁI 1/5" riêng.
        const shownCode = of > 1 ? `${r.internal_code || '—'}-${piece}/${of}` : r.internal_code || '—'
        let qr = ''
        try {
          // 25mm ở 300dpi ≈ 300px — render 512px cho nét khi in nhiệt.
          qr = await QRCode.toDataURL(payload, { margin: 1, width: 512 })
        } catch { /* QR optional — fall through to text-only label */ }
        return `
          <div class="label">
            <div class="top">
              ${qr ? `<img class="qr" src="${esc(qr)}" alt="QR ${esc(payload)}" />` : ''}
              <div class="meta">
                <div class="code" style="font-size:${codeSize(shownCode.length)}">${esc(shownCode)}</div>
                <div class="sku" style="font-size:${skuSize(sku.length)}">${esc(sku)}</div>
                <div class="qrow">
                  ${of > 1
                    ? ''
                    : `<span class="qty${qty > 1 ? ' multi' : ''}"><span class="qk">Qty</span>${esc(qty || '—')}</span>`}
                  <span class="sub">${esc(code)} · ${esc(labelDate)}</span>
                </div>
              </div>
            </div>
            <div class="info">
              ${r.seller_name ? `<div class="row"><span class="key">Seller</span><span class="val">${esc(r.seller_name)}</span></div>` : ''}
              <div class="row"><span class="key">Order ID</span><span class="val">${esc(r.store_order_id || '—')}</span></div>
              <div class="row"><span class="key">Name</span><span class="val">${esc(r.shipping_name || '—')}</span></div>
              ${r.qc_description ? `<div class="desc">${esc(r.qc_description)}</div>` : ''}
            </div>
          </div>`
      }),
    )
    // ---- Tem lô: tờ đầu tiên, dán lên khay/chồng hàng của cả batch ----------
    //
    // Đọc bằng MẮT TỪ XA, không phải để quét: nó nằm trên kệ, trên xe đẩy, và
    // câu hỏi duy nhất người ta hỏi nó là "lô nào, bao nhiêu cái". Nên hai con
    // số đó chiếm gần hết tem, phần còn lại chỉ đủ để không phải mở máy tra.
    //
    // Cố tình KHÔNG có QR: mã batch không tra được ở trạm QC (trạm đó quét mã
    // tem sản phẩm), nên một ô QR ở đây chỉ mời người ta quét nhầm rồi nhận
    // "không tìm thấy item". Khung viền + chữ "TEM LÔ" là để trong chồng tem
    // vừa in ra, tờ này không bao giờ bị nhặt nhầm thành tem sản phẩm.
    // Cỡ mã batch theo số ký tự. Mã thường là "#101041" (7); các batch con cũ
    // (trước 24/09) còn hậu tố kiểu "#101041-10" (10). Ở cỡ lớn nhất, mã 10 ký
    // tự tràn bề ngang 70mm của tem và bị đẩy xuống dòng — nên mã càng dài thì hạ cỡ.
    const batchCodeSize = (len: number): string => {
      if (len <= 8) return '10.5mm'
      if (len <= 10) return '8.25mm'
      if (len <= 12) return '7mm'
      return '5.5mm'
    }
    const materialName = batch.value.material_name || batch.value.material?.name || batch.value.material_code || ''
    const productCount = labelProductCount.value
    const sheetNote = productCount !== units.length ? `${units.length} tem sản phẩm` : ''
    const batchLabel = `
      <div class="label batch-label">
        <div class="frame">
          <div class="kind">Tem lô sản xuất</div>
          <div class="bcode" style="font-size:${batchCodeSize(code.length)}">${esc(code)}</div>
          <div class="bcount"><span class="num">${productCount}</span><span class="unit">sản phẩm</span></div>
          <div class="bfoot">
            ${materialName ? esc(materialName) + ' · ' : ''}${esc(labelDate)}${sheetNote ? ' · ' + esc(sheetNote) : ''}
          </div>
        </div>
      </div>`

    // Cửa sổ in không phân giải được đường dẫn tương đối → nhúng origin vào @font-face.
    const origin = window.location.origin
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(code)} labels</title>
      <style>
        /* Tem KHOÁ CỨNG 70x50mm — khổ decal khách đã chốt (17/09/2026).
           Lịch sử: 13/08 từng bỏ khoá để tem co giãn phủ kín mọi khổ giấy (đơn vị
           vmin), vì hồi đó chưa biết khổ decal thật. Hệ quả: hộp thoại in để A4 là
           tem phóng to kín A4, còn driver tự thu nhỏ trang thì tem teo lại — cỡ tem
           in ra tuỳ vào máy nào đang cài gì, không ai kiểm soát được.
           Giờ mọi kích thước bằng mm (quy đổi 1:1 từ thiết kế vmin cũ ở khổ 70x50:
           1vmin = 0.5mm), nên in ở Tỉ lệ 100% thì máy nào tem cũng ra đúng 70x50mm,
           in lên A4 là một tem 70x50 thật nằm giữa tờ. Tem ra sai cỡ → lỗi nằm ở cài
           đặt máy in (khổ giấy driver, DPI, Scale), đo bằng thước là biết.
           Khi in vẫn cần: khổ giấy 70x50 trong driver, Lề = Không có, Tỉ lệ 100%,
           tắt Đầu trang và chân trang.
           Bố cục: QR bên trái + mã nội bộ/thông tin phụ bên cạnh, các trường
           Seller/Order/Người nhận chạy full chiều ngang bên dưới. */
        @page { size: 70mm 50mm; margin: 0; }
        html, body { margin: 0; padding: 0; }
        /* Font tem — KHÔNG được để số 0 có gạch chéo, CS đọc nhầm mã đơn.
           Cửa sổ in là about:blank mở bằng window.open nên KHÔNG kế thừa CSS của
           app: phải khai lại @font-face ở đây, và phải dùng URL tuyệt đối
           (${origin}) vì đường dẫn tương đối không phân giải được trên
           about:blank. Ba lớp bảo hiểm chồng nhau:
             1. Inter tự host — số 0 trơn, không gạch chéo, có đủ dấu tiếng Việt;
             2. chain dự phòng chỉ toàn font sans, chốt bằng sans-serif, tuyệt đối
                không có font monospace nào (mono là thứ đẻ ra 0-gạch-chéo);
             3. font-feature-settings "zero" 0 khoá biến thể 0-gạch-chéo ở bất kỳ
                font nào có sẵn feature ấy.
           Mất mạng hay font lỗi thì rơi xuống lớp 2 — vẫn không gạch chéo. */
        @font-face { font-family: 'Inter'; font-style: normal; font-weight: 100 900;
          font-display: block; src: url('${origin}/fonts/inter-vietnamese.woff2') format('woff2');
          unicode-range: U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB; }
        @font-face { font-family: 'Inter'; font-style: normal; font-weight: 100 900;
          font-display: block; src: url('${origin}/fonts/inter-latin-ext.woff2') format('woff2');
          unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }
        @font-face { font-family: 'Inter'; font-style: normal; font-weight: 100 900;
          font-display: block; src: url('${origin}/fonts/inter-latin.woff2') format('woff2');
          unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
        body { font-family: 'Inter', "Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif;
          color: #000; -webkit-font-smoothing: antialiased;
          font-variant-numeric: normal; font-feature-settings: "zero" 0; }
        .label { display: block; box-sizing: border-box; width: 70mm; height: 50mm;
          padding: 2mm; overflow: hidden; page-break-inside: avoid; page-break-after: always; }
        .label:last-child { page-break-after: auto; }
        .top { display: flex; gap: 2.5mm; align-items: center; }
        .qr { width: 18mm; height: 18mm; flex: 0 0 auto; }
        .meta { min-width: 0; flex: 1; }
        /* Phân cấp: mã nội bộ to đậm nhất, thông tin phụ nhẹ hơn. Bản cũ bold
           tất cả mọi dòng nên mắt không bám được vào đâu.
           Chỉ dùng 3 nấc 400/600/700 vì Segoe UI đúng có ngần ấy nét thật —
           đặt 500 hay 800 là trình duyệt tự kéo béo chữ, in nhiệt ra nhoè. */
        .code { font-size: 5.25mm; font-weight: 700; letter-spacing: -0.02em;
          line-height: 1.05; word-break: break-all; }
        .sub { font-size: 2.4mm; font-weight: 400; line-height: 1.2;
          overflow-wrap: anywhere; }
        /* SKU + SL to đậm ngay dưới mã nội bộ (anh Kiên, 18/10/2026): xưởng đối
           chiếu hai thứ này với hàng thật. Cả cột vẫn phải lọt trong 18mm chiều cao
           của QR — cao hơn là đẩy phần Seller/Order xuống, tràn khỏi tem 50mm. */
        .sku { font-weight: 700; letter-spacing: -0.01em; line-height: 1.05;
          margin-top: 0.6mm; overflow-wrap: anywhere; }
        .qrow { display: flex; align-items: center; gap: 1.5mm; flex-wrap: wrap;
          margin-top: 0.8mm; }
        .qty { font-size: 4.6mm; font-weight: 700; line-height: 1; white-space: nowrap; }
        .qty .qk { font-size: 2.4mm; font-weight: 400; letter-spacing: 0.06em;
          margin-right: 0.8mm; }
        /* SL > 1 đóng khung: QC hay soi 1 cái trong khi đơn có 2. Viền chứ không tô
           nền đen — trình duyệt mặc định không in màu nền, viền thì luôn ra. */
        .qty.multi { border: 0.5mm solid #000; border-radius: 0.6mm; padding: 0.3mm 1mm; }
        /* Các trường chạy hết chiều ngang tem nên giá trị dài vẫn đọc được;
           xuống dòng thay vì cắt cụt. Nhãn thành cột trái nhỏ, giá trị to đậm —
           mắt nhảy thẳng vào tên/mã mà không phải đọc lại chữ "Seller:".
           Dùng nét liền đen thay dashed xám: máy in nhiệt chỉ có đen/trắng nên
           mọi sắc xám đều bị rỗ, khó nhìn. */
        .info { margin-top: 1.5mm; border-top: 0.25mm solid #000; padding-top: 1.2mm; }
        .row { display: flex; gap: 1mm; align-items: baseline; font-size: 3.3mm;
          font-weight: 600; line-height: 1.2; margin-top: 0.9mm; }
        .key { flex: 0 0 13mm; font-size: 2.2mm; font-weight: 400;
          letter-spacing: 0.06em; text-transform: uppercase; }
        .val { min-width: 0; overflow-wrap: anywhere; }
        .desc { font-size: 2.6mm; font-weight: 400; margin-top: 0.9mm;
          overflow-wrap: anywhere; }

        /* ---- Tem lô (tờ đầu) --------------------------------------------
           Khung viền nằm TRONG padding của .label chứ không đặt border thẳng
           lên .label: viền sát mép hay rơi vào vùng máy in không in được, ra
           tem cụt một cạnh. Nội dung căn giữa cả hai chiều để đọc được ở tư
           thế bất kỳ khi tem nằm trên khay.
           Không dùng xám ở đâu cả — máy in nhiệt chỉ có đen/trắng, mọi sắc xám
           đều rỗ. Phân cấp làm bằng cỡ chữ và nét, không bằng độ đậm màu. */
        .batch-label { padding: 1.5mm; }
        .batch-label .frame { box-sizing: border-box; height: 100%; width: 100%;
          border: 0.55mm solid #000; border-radius: 1mm; padding: 1.7mm;
          display: flex; flex-direction: column; align-items: center;
          justify-content: center; text-align: center; overflow: hidden; }
        /* Nhãn loại tem: nhỏ, giãn chữ — đọc lướt là biết ngay tờ này không
           phải tem sản phẩm, mà không cạnh tranh với mã batch bên dưới. */
        .kind { font-size: 2.7mm; font-weight: 400; letter-spacing: 0.22em;
          text-transform: uppercase; line-height: 1; }
        /* Mã batch: thứ to nhất trên tem, và KHÔNG BAO GIỜ được ngắt dòng —
           "#101041-10" rớt thành "#101041" / "-10" đọc ra hai thứ khác nhau, đúng
           kiểu nhầm lẫn mà tem lô sinh ra để dập tắt. Vì thế nowrap, và cỡ chữ do
           JS chọn theo số ký tự (xem batchCodeSize): CSS không đo được chuỗi, nên
           không có một cỡ nào vừa bề ngang 70mm cho mọi độ dài mã. */
        .bcode { font-weight: 700; letter-spacing: -0.02em; line-height: 1.02;
          margin-top: 1.2mm; max-width: 100%; white-space: nowrap; }
        /* Số lượng: con số to ngang mã batch, đơn vị nhỏ hơn hẳn và đứng cùng
           dòng — mắt bắt được "3" trước, "sản phẩm" chỉ để xác nhận đơn vị. */
        .bcount { margin-top: 1.3mm; display: flex; align-items: baseline;
          justify-content: center; gap: 1.1mm; flex-wrap: wrap; }
        .bcount .num { font-size: 9mm; font-weight: 700; line-height: 1; }
        .bcount .unit { font-size: 3.5mm; font-weight: 400; letter-spacing: 0.04em; }
        /* Chân tem: NVL + ngày, đủ để đối chiếu mà không phải mở máy. */
        .bfoot { margin-top: 1.5mm; font-size: 2.6mm; font-weight: 400;
          line-height: 1.3; overflow-wrap: anywhere; }
      </style></head>
      <body>${batchLabel}${labels.join('')}
      <script>
        (function () {
          var printed = false;
          function go() { if (!printed) { printed = true; window.print(); } }
          // Đợi Inter tải xong rồi mới bung hộp thoại in: in sớm thì tem ra font
          // dự phòng, mỗi máy một kiểu chữ. document.fonts.ready có thể không
          // bao giờ resolve nếu font lỗi nên chặn trần 3s.
          if (document.fonts && document.fonts.ready) {
            Promise.race([
              document.fonts.ready,
              new Promise(function (r) { setTimeout(r, 3000); }),
            ]).then(go);
          } else {
            window.addEventListener('load', go);
          }
          setTimeout(go, 5000); // fallback cuối nếu mọi thứ trên đều câm
        })();
      <\/script></body></html>`
    w.document.open()
    w.document.write(html)
    w.document.close()
  } catch (e) {
    w.close()
    toast.error(errorMessage(e))
  } finally {
    printingLabels.value = false
  }
}
</script>

<template>
  <div>
    <div class="mb-4 flex items-center gap-4">
      <NuxtLink :to="backTo" class="text-sm text-primary hover:underline">{{ backLabel }}</NuxtLink>
    </div>

    <!-- Chỉ blank cả trang ở lần tải đầu; reload sau thao tác giữ nguyên nội dung
         (màn hình chờ ở trên đã báo trạng thái rồi) nên không bị nháy trắng. -->
    <UiStateBlock :loading="loading && !batch" :error="error" @retry="reload">
      <template v-if="batch">
        <!-- Header -->
        <div class="card mb-5 p-5">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 class="text-xl font-semibold text-foreground">
                Batch {{ batch.code }}
                <span class="ml-2 text-sm font-normal text-muted-foreground">
                  Chất liệu: {{ batch.material_name || batch.material?.name || batch.material_code }}
                </span>
              </h1>
              <div class="mt-2 flex flex-wrap items-center gap-2">
                <UiStatusBadge kind="internal" :value="batch.status" />
                <UiStatusBadge kind="priority" :value="batch.priority || 'NORMAL'" />
                <span
                  class="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold"
                  :class="productionSiteBadgeClass(batch.production_site)"
                  title="Nơi sản xuất của batch"
                >
                  Nơi SX: {{ productionSiteName(batch.production_site) }}
                </span>
                <span
                  v-if="closed"
                  class="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                >
                  <UiIcon name="alert" :size="13" /> Đã đóng
                </span>
                <span class="text-xs text-muted-foreground">
                  {{ liveItemCount }} sản phẩm
                  <template v-if="batch.scrapped_count"> · {{ batch.scrapped_count }} đã huỷ</template>
                  <template v-if="liveItemCount"> · {{ stageCounts.NOT_HANDED }} chưa bàn giao</template>
                </span>
                <span v-if="batch.due_date" class="text-xs text-muted-foreground">· Hạn: {{ formatDate(batch.due_date) }}</span>
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              <button
                class="btn-secondary"
                :disabled="printingLabels"
                title="In 1 tem lô (mã batch + số sản phẩm) ở tờ đầu, rồi tem QR của từng sản phẩm"
                @click="printLabels"
              >
                <UiSpinner v-if="printingLabels" :size="16" />
                <UiIcon v-else name="qc" :size="16" /> In tem QR
              </button>
              <button class="btn-primary" :disabled="exporting" @click="exportProduction">
                <UiSpinner v-if="exporting" :size="16" />
                <UiIcon v-else name="upload" :size="16" /> Xuất Excel (.xlsx)
              </button>
              <button class="btn-secondary" :disabled="downloadingZip" @click="downloadBatchAssets">
                <UiSpinner v-if="downloadingZip" :size="16" />
                <UiIcon v-else name="box" :size="16" /> Tải ZIP
              </button>
              <button class="btn-secondary" :disabled="downloadingDesignZip" @click="downloadBatchDesign">
                <UiSpinner v-if="downloadingDesignZip" :size="16" />
                <UiIcon v-else name="download" :size="16" /> Tải file thiết kế (ZIP)
              </button>
              <button
                v-if="canMoveSite"
                class="btn-secondary"
                title="Chuyển batch này sang Bắc Giang / Hà Nội — tài khoản xưởng nơi đó thấy batch và các đơn trong nó"
                @click="siteDialogOpen = true"
              >
                <UiIcon name="layers" :size="16" /> Chuyển nơi SX
              </button>
              <button
                v-if="canScrap"
                class="btn-danger"
                title="Huỷ cả tấm đã sản xuất — sản phẩm quay về hàng chờ để làm lại ở batch mới"
                @click="openScrap"
              >
                <UiIcon name="alert" :size="16" /> Huỷ batch
              </button>
              <button
                v-if="canDelete"
                class="btn-danger"
                :disabled="deleting"
                title="Xoá batch chưa sản xuất — sản phẩm quay về màn gom batch"
                @click="deleteBatch"
              >
                <UiSpinner v-if="deleting" :size="16" />
                <UiIcon v-else name="trash" :size="16" /> Xoá batch
              </button>
            </div>
          </div>

          <!-- Batch đã đóng: kể lý do ngay, nếu không màn này trông như một batch
               trống rỗng không ai hiểu vì sao. -->
          <div
            v-if="closed"
            class="mt-4 flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/15 dark:text-rose-200"
          >
            <UiIcon name="alert" :size="16" class="mt-0.5 shrink-0" />
            <div>
              <p class="font-semibold">
                Batch đã đóng{{ batch.close_reason ? ` — ${batch.close_reason}` : '' }}
              </p>
              <p class="mt-0.5 text-xs">
                Không còn gì để sản xuất ở batch này. Sản phẩm đã quay về hàng chờ và được làm lại ở
                một batch MỚI; bảng dưới giữ lại để truy vết tấm này đã làm ra những gì. Tem QR đã in
                cho batch này bỏ đi, batch mới in tem mới.
              </p>
            </div>
          </div>

          <!-- Overdue warning -->
          <div
            v-if="isBatchOverdue(batch)"
            class="mt-4 flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-600 dark:bg-rose-500/15 dark:text-rose-300"
          >
            <UiIcon name="alert" :size="16" />
            Batch đã trễ hạn {{ overdueDays(batch) }} ngày (hạn {{ formatDate(batch.due_date) }}) mà chưa hoàn tất QC.
          </div>

          <!-- Status control -->
          <div v-if="canChangeStatus && !closed" class="mt-4 border-t border-border pt-4">
            <div v-if="qcLocked" class="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <UiIcon name="check" :size="16" />
              Đã QC ở trạm QC — batch hoàn tất, không cần cập nhật trạng thái sản xuất nữa.
            </div>
            <div v-else class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-medium text-muted-foreground">Cập nhật trạng thái sản xuất:</span>
              <button
                v-for="s in PRODUCTION_STATUS_ORDER"
                :key="s"
                class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed"
                :class="[
                  batch.status === s
                    ? 'border-primary bg-accent text-primary'
                    : isPastStep(s)
                      ? (isOwner ? 'border-dashed border-border text-muted-foreground hover:bg-muted' : 'border-border text-muted-foreground opacity-40')
                      : 'border-border text-foreground hover:bg-muted',
                  pendingStatus === s ? 'border-primary bg-accent text-primary' : '',
                  updating && pendingStatus !== s ? 'opacity-50' : '',
                ]"
                :disabled="updating || batch.status === s || (isPastStep(s) && !isOwner) || Boolean(statusBlockedReason(s))"
                :title="statusBlockedReason(s) || (isPastStep(s) ? (isOwner ? 'Chặng đã qua — bấm để hạ về (sửa nhầm)' : 'Chặng đã qua — sản xuất chỉ tiến, không lùi') : '')"
                @click="chooseStatus(s)"
              >
                <UiSpinner v-if="pendingStatus === s" :size="12" />
                {{ INTERNAL_STATUS[s].label }}
              </button>
              <span class="text-[11px] text-muted-foreground">
                (áp xuống từng sản phẩm · QC làm 1 lần ở trạm QC{{ isOwner ? ' · OWNER được hạ để sửa nhầm' : '' }})
              </span>
            </div>
            <p
              v-if="!qcLocked && !missingProductionLinks.length && batch.status === 'PENDING'"
              class="mt-2 text-xs text-muted-foreground"
            >
              In xong bấm “Đã in” — nút “Đã cắt” chỉ mở sau khi batch đã in.
            </p>
            <p
              v-if="!qcLocked && missingProductionLinks.length"
              class="mt-2 text-xs font-medium text-amber-700 dark:text-amber-400"
            >
              Chưa thêm {{ missingProductionLinks.join(' và ') }} — cần đủ cả hai link mới chuyển được
              sang “Đã in” / “Đã cắt”.
            </p>
          </div>
        </div>

        <!-- Tiến độ: mỗi chặng xong lúc nào, ai bấm (chủ xưởng 25/11). -->
        <div class="card mb-5 p-5" data-testid="batch-progress">
          <h3 class="text-sm font-semibold text-foreground">Tiến độ</h3>
          <dl class="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div v-for="c in progressCells" :key="c.key" :data-progress="c.key">
              <dt class="text-xs text-muted-foreground">{{ c.label }}</dt>
              <dd class="mt-0.5 text-sm font-medium tabular-nums" :class="c.at ? 'text-foreground' : 'text-muted-foreground'">
                {{ c.at ? formatDateTime(c.at) : 'Chưa' }}
              </dd>
              <dd v-if="c.by" class="text-xs text-muted-foreground">{{ c.by }}</dd>
            </div>
          </dl>
        </div>

        <!-- Bộ file sản xuất của batch (link in + link cắt) — nộp một lần cho cả batch -->
        <div class="card mb-5 p-5">
          <div class="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 class="text-sm font-semibold text-foreground">Bộ file sản xuất</h3>
              <p class="mt-1 text-xs text-muted-foreground">
                Link in + link cắt nộp một lần cho cả batch, áp dụng cho toàn bộ {{ items.length }} sản phẩm, gồm bảng bên dưới, file Excel và ZIP sản xuất.
              </p>
            </div>
            <button v-if="canEditLinks" class="btn-primary shrink-0" @click="openPairModal">
              <UiIcon name="link" :size="16" />
              {{ missingProductionLinks.length ? 'Nộp bộ file sản xuất' : 'Thay bộ file sản xuất' }}
            </button>
          </div>

          <!-- Trạng thái bộ file: suy ra từ status + link, không phải status DB -->
          <div
            class="mb-4 flex items-start gap-2 rounded-md px-3 py-2 text-xs"
            :class="{
              'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300': packageState.tone === 'ready',
              'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300': packageState.tone === 'missing',
              'bg-muted text-muted-foreground': packageState.tone === 'locked',
            }"
          >
            <UiIcon
              :name="packageState.tone === 'ready' ? 'check' : 'alert'"
              :size="14"
              class="mt-0.5 shrink-0"
            />
            <span>{{ packageState.text }}</span>
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <div v-for="row in linkRows" :key="row.kind" class="min-w-0 rounded-lg border border-border p-4">
              <div class="min-w-0">
                <p class="text-sm font-medium text-foreground">{{ row.label }}</p>
                <a
                  v-if="row.link"
                  :href="row.link.url"
                  target="_blank"
                  rel="noopener"
                  class="mt-1 block break-all text-sm text-primary hover:underline [overflow-wrap:anywhere]"
                  :title="row.link.url"
                >
                  {{ row.link.url }}
                </a>
                <p v-else class="mt-1 text-sm text-muted-foreground">Chưa có</p>
                <p v-if="row.link" class="mt-1 text-xs text-muted-foreground">
                  Người cập nhật: {{ row.link.updated_by?.full_name || row.link.updated_by?.email || '—' }}
                  <span v-if="row.link.link_updated_at"> · {{ formatDateTime(row.link.link_updated_at) }}</span>
                </p>
              </div>
            </div>
          </div>
        </div>

        <!-- Items (production template fields) -->
        <div class="card overflow-hidden">
          <div class="border-b border-border bg-muted px-4 py-2.5">
            <h3 class="text-sm font-semibold text-foreground">Sản phẩm trong batch (dữ liệu sản xuất)</h3>
          </div>
          <!-- Lọc theo chặng (cùng chip cột Trạng thái). STT là số của item nên
               không đổi khi lọc. Số đếm tính theo item, không theo cái. -->
          <div class="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2.5" role="group" aria-label="Lọc theo trạng thái">
            <button
              v-for="f in BATCH_STAGE_FILTERS"
              :key="f.value"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
              :class="stageFilter === f.value
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:bg-muted'"
              :aria-pressed="stageFilter === f.value"
              @click="stageFilter = f.value"
            >
              {{ f.label }}
              <span class="rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-foreground">{{ stageCounts[f.value] }}</span>
            </button>
          </div>
          <!-- Bỏ khỏi batch: trượt xuống khi có mã được tick. -->
          <UiBulkBar v-if="canRemoveItems" :count="removeSel.count.value" noun="mã" @clear="removeSel.clear()">
            <template #note>
              <span v-if="removeEmptiesBatch" class="text-xs font-medium text-rose-600 dark:text-rose-400">
                Bỏ hết thì batch rỗng — dùng “Xoá batch”.
              </span>
              <span v-else-if="hasProductionFiles" class="text-xs text-amber-700 dark:text-amber-400">
                {{ FILES_STALE_WARNING }}
              </span>
            </template>
            <button
              class="btn-danger"
              :disabled="removingItems || removeEmptiesBatch"
              :title="removeEmptiesBatch ? 'Bỏ hết sản phẩm thì batch rỗng — dùng Xoá batch' : 'Các mã đã chọn rời batch, quay về màn Tạo batch'"
              @click="removeSelectedItems"
            >
              <UiSpinner v-if="removingItems" :size="16" />
              <UiIcon v-else name="trash" :size="16" /> Bỏ khỏi batch ({{ removeSel.count.value }})
            </button>
          </UiBulkBar>
          <div class="overflow-x-auto">
            <table class="min-w-full divide-y divide-border">
              <thead class="bg-card">
                <tr>
                  <th class="table-th sticky left-0 z-20 bg-card">
                    <!-- Ô tick nằm chung ô Mã nội bộ để giữ cột dính bên trái khi cuộn ngang. -->
                    <span class="inline-flex items-center gap-2">
                      <input
                        v-if="canRemoveItems"
                        type="checkbox"
                        class="h-4 w-4 cursor-pointer rounded border-border accent-primary disabled:cursor-not-allowed"
                        :checked="removeSel.allSelected.value"
                        :indeterminate.prop="removeSel.someSelected.value"
                        :disabled="!removableVisible.length"
                        :title="removableVisible.length ? 'Chọn tất cả mã đang hiện để bỏ khỏi batch' : 'Không có mã nào bỏ được ở nhóm này'"
                        aria-label="Chọn tất cả mã đang hiện"
                        @change="removeSel.toggleAll()"
                      />
                      Mã nội bộ
                    </span>
                  </th>
                  <!-- STT đứng ngay sau Mã nội bộ, xa cột SL — anh Kiên 10/11: thợ nhìn nhầm STT thành số lượng -->
                  <th class="table-th" title="Số thứ tự của sản phẩm trong batch, theo thứ tự tem QR và file Excel">STT</th>
                  <th class="table-th">Seller</th>
                  <th class="table-th">Mã đơn shop</th>
                  <th class="table-th hidden sm:table-cell">SKU</th>
                  <th class="table-th hidden md:table-cell">Loại VL</th>
                  <th class="table-th hidden lg:table-cell">Mã ảnh</th>
                  <th class="table-th hidden sm:table-cell">SL</th>
                  <th class="table-th hidden lg:table-cell">Link ảnh</th>
                  <th class="table-th hidden md:table-cell">Mockup</th>
                  <th class="table-th hidden md:table-cell">Link in</th>
                  <th class="table-th hidden md:table-cell">Link cắt</th>
                  <th class="table-th">Trạng thái</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                <tr v-if="!tableRows.length">
                  <td colspan="13" class="table-td py-6 text-center text-sm text-muted-foreground">Không có sản phẩm nào ở nhóm này.</td>
                </tr>
                <tr v-for="(r, idx) in tableRows" :key="idx" class="group hover:bg-muted">
                  <td class="table-td sticky left-0 z-10 bg-card font-medium text-foreground group-hover:bg-muted">
                    <!-- Dòng tách theo SL (…-1/5, …-2/5) cùng một mã: tick dòng nào cũng là
                         tick cả mã — cả mã rời batch, không bỏ lẻ từng cái. -->
                    <span class="inline-flex items-center gap-2">
                      <!-- title đặt ở span bọc: ô bị disabled không nhận chuột nên
                           một số trình duyệt không hiện tooltip của chính nó. -->
                      <span
                        v-if="canRemoveItems"
                        class="inline-flex"
                        :title="removeBlockReason(r) || `Chọn ${r.internal_code} để bỏ khỏi batch`"
                      >
                        <input
                          type="checkbox"
                          class="h-4 w-4 cursor-pointer rounded border-border accent-primary disabled:cursor-not-allowed disabled:opacity-40"
                          :checked="removeSel.isSelected(r.batch_item_id)"
                          :disabled="!!removeBlockReason(r)"
                          :aria-label="`Chọn ${r.internal_code} để bỏ khỏi batch`"
                          @change="removeSel.toggle(r.batch_item_id)"
                        />
                      </span>
                      {{ r.display_code }}
                    </span>
                  </td>
                  <td class="table-td text-xs font-semibold text-foreground">{{ Number(r.sequence) > 0 ? r.sequence : '—' }}</td>
                  <td class="table-td whitespace-nowrap">{{ r.seller_name || '—' }}</td>
                  <td class="table-td whitespace-nowrap">
                    <!-- OrderID theo đơn từ import tới hành trình — bấm là sang
                         thẳng trang đơn, khỏi tra lại bằng mã nội bộ. -->
                    <NuxtLink
                      v-if="r.order_id && r.store_order_id"
                      :to="`/orders/${r.order_id}`"
                      class="text-primary hover:underline"
                    >{{ r.store_order_id }}</NuxtLink>
                    <span v-else>{{ r.store_order_id || '—' }}</span>
                  </td>
                  <td class="table-td hidden sm:table-cell">{{ r.sku_code }}</td>
                  <td class="table-td hidden md:table-cell">{{ r.material }}</td>
                  <td class="table-td hidden text-xs lg:table-cell">{{ r.image_code || '—' }}</td>
                  <td class="table-td hidden text-xs sm:table-cell">{{ r.quantity === '' ? '—' : r.quantity }}</td>
                  <td class="table-td hidden lg:table-cell">
                    <a v-if="r.design_url" :href="r.design_url" target="_blank" class="text-primary hover:underline"><UiIcon name="link" :size="14" /></a>
                    <span v-else class="text-xs text-muted-foreground">—</span>
                  </td>
                  <td class="table-td hidden md:table-cell"><UiMockupLink :url="r.mockup_url" small label="Mockup" /></td>
                  <td class="table-td hidden md:table-cell">
                    <a v-if="r.print_file_url" :href="r.print_file_url" target="_blank" class="text-primary hover:underline"><UiIcon name="link" :size="14" /></a>
                    <span v-else class="text-xs text-muted-foreground">—</span>
                  </td>
                  <td class="table-td hidden md:table-cell">
                    <a v-if="r.cut_file_url" :href="r.cut_file_url" target="_blank" class="text-primary hover:underline"><UiIcon name="link" :size="14" /></a>
                    <span v-else class="text-xs text-muted-foreground">—</span>
                  </td>
                  <td class="table-td">
                    <span
                      v-if="r.scrapped"
                      class="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                      :title="r.scrap_reason ? `Đã huỷ: ${r.scrap_reason}` : 'Đã huỷ'"
                    >
                      <UiIcon name="alert" :size="12" /> Đã huỷ
                    </span>
                    <UiStatusBadge v-else :kind="r.chip.kind" :value="r.chip.value" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <p class="mt-4 text-xs text-muted-foreground">
          Lịch sử thao tác: Designer tạo batch → thợ in/cắt sản xuất → QC mở mockup đối chiếu → scan cập nhật Đã QC.
        </p>
      </template>
    </UiStateBlock>

    <!-- Màn hình chờ khi đổi trạng thái: PATCH cascade xuống từng item nên hay
         mất vài giây — che thao tác lại để không ai bấm chồng chặng khác. -->
    <UiBusyOverlay
      :open="updating"
      icon="batches"
      :title="pendingStatus ? `Đang chuyển batch sang “${INTERNAL_STATUS[pendingStatus].label}”` : 'Đang cập nhật batch…'"
      :subtitle="busySubtitle"
      :steps="['Ghi trạng thái xuống từng sản phẩm', 'Cập nhật lại bảng']"
      :active-step="busyStep"
    />

    <!-- Huỷ batch đã sản xuất -->
    <UiModal v-model="scrapOpen" :title="`Huỷ batch ${batch?.code ?? ''}`">
      <div class="space-y-3">
        <div class="rounded-md border border-rose-300 bg-rose-50 px-3 py-2.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
          <p class="font-semibold">Đây là huỷ hàng đã sản xuất, không phải xoá batch.</p>
          <p class="mt-1 text-xs">
            {{ liveItemCount }} phần sản xuất trong batch sẽ được đánh dấu huỷ (vẫn lưu ở batch này để
            truy vết), batch đóng lại và sản phẩm quay về hàng chờ để làm lại ở một batch MỚI. Tem QR
            đã in cho batch này bỏ đi.
          </p>
          <p class="mt-1 text-xs">
            Sản phẩm nhiều NVL (combo): các phần NVL khác của cùng sản phẩm nếu đang “đã QC” sẽ được
            hạ về “đã cắt” — sản phẩm còn phần đang làm lại thì chưa QC xong.
          </p>
        </div>
        <div>
          <label class="label" for="scrap-reason">Lý do huỷ <span class="text-rose-600">*</span></label>
          <input
            id="scrap-reason"
            v-model="scrapForm.reason"
            class="input"
            maxlength="60"
            placeholder="VD: cắt lệch cả tấm, máy in nhoè nửa tấm…"
            @keyup.enter="submitScrap"
          />
          <p class="mt-1 flex justify-between text-[11px] text-muted-foreground">
            <span>Lý do đi vào lịch sử sản xuất — tháng sau còn tra được vì sao mất tấm này.</span>
            <span>{{ scrapReason.length }}/60</span>
          </p>
        </div>
      </div>
      <template #footer>
        <button class="btn-secondary" @click="scrapOpen = false">Không huỷ</button>
        <button class="btn-danger" :disabled="scrapping || !scrapReasonValid" @click="submitScrap">
          <UiSpinner v-if="scrapping" :size="16" /> Xác nhận huỷ batch
        </button>
      </template>
    </UiModal>

    <DesignDownloadErrorDialog
      v-model="designFailureOpen"
      :failure="designFailure"
      :source="batch ? `Batch ${batch.code}` : undefined"
    />

    <!-- Nộp bộ file sản xuất: cả link in + link cắt trong một lần, lưu nguyên tử -->
    <UiModal v-model="pairModalOpen" title="Nộp bộ file sản xuất">
      <div v-if="batch" class="space-y-3">
        <!-- Designer phải thấy rõ đang nộp file cho batch nào -->
        <div class="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          Batch <span class="font-semibold text-foreground">{{ batch.code }}</span>
          · {{ batch.material_name || batch.material?.name || batch.material_code }}
          · {{ liveItemCount }} sản phẩm
        </div>

        <div>
          <label class="label">{{ LINK_LABELS.PRINT }} (URL) <span class="text-rose-600">*</span></label>
          <input
            v-model="pairPrintUrl"
            class="input"
            :class="pairPrintUrl && !printUrlValid ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : ''"
            placeholder="https://…"
            autocomplete="url"
          />
          <p v-if="pairPrintUrl && !printUrlValid" class="mt-1 text-xs text-red-600 dark:text-red-400">
            Link phải bắt đầu bằng http:// hoặc https://
          </p>
          <p v-else-if="currentPrintUrl" class="mt-1 break-all text-[11px] text-muted-foreground" :title="currentPrintUrl">
            Hiện tại: {{ currentPrintUrl }}
          </p>
        </div>

        <div>
          <label class="label">{{ LINK_LABELS.CUT }} (URL) <span class="text-rose-600">*</span></label>
          <input
            v-model="pairCutUrl"
            class="input"
            :class="pairCutUrl && !cutUrlValid ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : ''"
            placeholder="https://…"
            autocomplete="url"
          />
          <p v-if="pairCutUrl && !cutUrlValid" class="mt-1 text-xs text-red-600 dark:text-red-400">
            Link phải bắt đầu bằng http:// hoặc https://
          </p>
          <p v-else-if="currentCutUrl" class="mt-1 break-all text-[11px] text-muted-foreground" :title="currentCutUrl">
            Hiện tại: {{ currentCutUrl }}
          </p>
        </div>

        <div
          v-if="isReplacingPair"
          class="rounded-md border border-amber-200/60 bg-amber-50 p-3 dark:border-amber-500/25 dark:bg-amber-500/10"
        >
          <p class="text-xs font-semibold text-amber-800 dark:text-amber-300">
            Thao tác sẽ THAY bộ file sản xuất hiện có của batch
          </p>
          <p class="mt-1 text-[11px] text-amber-800/90 dark:text-amber-300/90">
            File mới được đóng dấu lại lên mọi sản phẩm trong batch. Lý do được lưu vào nhật ký.
          </p>
          <label class="label mt-2">Lý do thay thế <span class="text-rose-600">*</span></label>
          <textarea
            v-model="pairReason"
            class="input"
            rows="2"
            placeholder="VD: file in cũ sai khổ, đã dựng lại bộ mới"
          />
          <p v-if="pairReasonMissing" class="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
            Bắt buộc nhập lý do khi thay bộ file sản xuất.
          </p>
        </div>

        <p class="text-[11px] text-muted-foreground">
          Cả hai link được lưu cùng lúc: hoặc vào cả bộ, hoặc không đổi gì — batch không bao giờ
          còn một nửa bộ file. Batch đủ hai link mới chuyển được sang “Đã in” / “Đã cắt”.
        </p>
      </div>
      <template #footer>
        <button class="btn-secondary" @click="pairModalOpen = false">Huỷ</button>
        <button
          class="btn-primary"
          :disabled="savingPair || !printUrlValid || !cutUrlValid || pairUnchanged || pairReasonMissing"
          :title="pairUnchanged ? 'Bộ link không đổi' : ''"
          @click="savePair"
        >
          <UiSpinner v-if="savingPair" :size="16" />
          {{ isReplacingPair ? 'Thay bộ file' : 'Nộp bộ file' }}
        </button>
      </template>
    </UiModal>

    <!-- Chuyển nơi sản xuất (admin) -->
    <BatchesProductionSiteDialog
      v-if="canMoveSite && batch"
      v-model="siteDialogOpen"
      :batch-ids="[batch.id]"
      :subject="`batch ${batch.code}`"
      :current-site="batch.production_site || 'BG'"
      @done="reload()"
    />
  </div>
</template>
