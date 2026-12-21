<script setup lang="ts">
import { batchFilterParams, batchFiltersFromQuery, batchFiltersToQuery } from '~/utils/batchFilters'
import { useBatchFilterOptions } from '~/composables/useBatchFilterOptions'
import { usePersistedFilters } from '~/composables/usePersistedFilters'
import { batchesApi } from '~/services/api'
import type { AutoCreateBatchesResult, BatchStageCounts } from '~/services/api'
import type { Batch } from '~/types'
import { PRIORITY } from '~/utils/enums'
import { BATCH_LIST_LEGACY, batchStageBadge, stageFilterOptions, stagesFromQuery } from '~/utils/batchStages'
import { handedRangeLabel } from '~/utils/exportPeriod'
import { useApiResource } from '~/composables/useApiResource'
import { useOverdueSummary } from '~/composables/useOverdueSummary'
import { formatDate, formatDateTime } from '~/utils/format'
import {
  batchProductTotal,
  batchMaterialUnits,
  batchMaterialLabel,
  missingBatchLinks,
} from '~/utils/batch'
import { exportCsv } from '~/utils/csv'
import { errorMessage } from '~/utils/api-error'
import { useToastStore } from '~/stores/toast'
import { useAuthStore } from '~/stores/auth'
import { useConfirm } from '~/composables/useConfirm'
import { useRowLink } from '~/composables/useRowLink'
import { useSelection } from '~/composables/useSelection'
import { productionSiteBadgeClass, productionSiteFilterOptions, productionSiteName } from '~/utils/productionSite'

// Bấm vào bất kỳ đâu trên một dòng là vào thẳng chi tiết (xem useRowLink).
const { rowLinkAttrs } = useRowLink()

const toast = useToastStore()
const auth = useAuthStore()

// Gom batch + gắn file sản xuất: quyền "Thao tác" của màn Batch — khớp guard BE
// trên /api/batches/auto và /api/batches/links/*.
const canDesignOps = computed(() => auth.can('batches.manage'))

// Nơi sản xuất (anh Kiên 08/12). Tài khoản bị giới hạn nơi (xưởng HN…) chỉ nhận batch
// của nơi mình — API ép — nên không có ô lọc / cột Nơi SX. Chuyển nơi: chỉ OWNER /
// ADMIN / Kỹ thuật viên (khớp guard BE PATCH /api/batches/production-site).
const restrictedSite = computed(() => auth.user?.production_site || '')
const canMoveSite = computed(() => auth.hasAdminRights && !restrictedSite.value)
const siteOptions = computed(() => (restrictedSite.value ? [] : productionSiteFilterOptions()))

const filters = reactive({
  material_id: '',
  // Ô Trạng thái và ô Seller chọn NHIỀU (chủ xưởng 22/11): mảng rỗng = Tất cả. Bản lưu
  // cũ dạng chuỗi đơn tự thành mảng (usePersistedFilters).
  status: [] as string[],
  priority: '',
  batch_id: '', // server-side: mã batch chứa chuỗi này
  sku: '', // server-side: batch chứa dòng có SKU chứa chuỗi này
  code: '', // server-side: mã nội bộ đơn / mã tem item → batch chứa đơn đó
  seller_id: [] as string[], // server-side: batch chứa hàng của (một trong) các seller này
  store_order: '', // server-side: batch chứa đơn có mã đơn shop khớp
  overdue: false, // server-side: chỉ batch trễ (giữ SP của đơn quá thời gian SX chưa xuất kho)
  date_from: '', // server-side: batch tạo từ ngày/phút này, giờ máy (utils/dateRange apiInstantFrom) — anh Kiên 20/11
  date_to: '', // server-side: tới HẾT ngày/phút này — gửi đầu ngày/phút kế tiếp, API lọc < (apiInstantBefore)
  // server-side: batch XUẤT KHO HẾT trong các ngày VN này (gồm cả ngày cuối). Không có ô
  // riêng — đặt khi mở từ ô "Đã xuất kho" ở Tổng quan (anh Kiên 02/12), hiện bằng chip.
  handed_from: '',
  handed_to: '',
  production_site: '', // server-side: nơi sản xuất BG / HN ('' = mọi nơi)
  finishing: '', // server-side: at_cut | transferred — batch có SP còn ở khu cắt / đã sang hoàn thiện (anh Kiên 22/12)
  page: 1,
  page_size: 20,
})
usePersistedFilters('batches', filters)
// Bản lưu trước 27/11 dùng mã cũ (PENDING = "Chờ xử lý" chưa đủ file, QC_PASSED =
// "Đã QC" chưa bàn giao hết, HANDED_OVER, FILES_READY…): đổi sang chặng cùng nghĩa.
filters.status = stagesFromQuery(filters.status, BATCH_LIST_LEGACY)

// ---- Bộ lọc <-> URL (Nghĩa 29/11) ------------------------------------------------
// Bộ lọc + trang + số dòng/trang nằm trên URL (?status=…&seller_id=…&page=2): mở chi tiết
// rồi vuốt Back / bấm "← Về danh sách batch" là về đúng danh sách đang xem. URL có
// khoá lọc thì URL thắng bản nhớ trong sessionStorage.
const route = useRoute()
const router = useRouter()
function listQuery(): Record<string, string> {
  const q = batchFiltersToQuery(filters)
  if (filters.overdue) q.overdue = '1'
  if (filters.page > 1) q.page = String(filters.page)
  if (filters.page_size !== 20) q.page_size = String(filters.page_size)
  return q
}
{
  const qs = route.query
  const parsed = batchFiltersFromQuery(qs)
  const { q: _q, status, ...fields } = parsed
  const hasUrl = Boolean(Object.keys(fields).length || status.length || qs.overdue || qs.page || qs.page_size)
  if (hasUrl) {
    Object.assign(filters, {
      material_id: '', priority: '', batch_id: '', sku: '', code: '', seller_id: [], store_order: '',
      date_from: '', date_to: '', handed_from: '', handed_to: '', production_site: '', finishing: '', overdue: false, page: 1, page_size: 20,
    }, fields)
    filters.status = stagesFromQuery(status, BATCH_LIST_LEGACY)
    filters.overdue = qs.overdue === '1'
    const pg = Number(Array.isArray(qs.page) ? qs.page[0] : qs.page)
    if (Number.isInteger(pg) && pg > 1) filters.page = pg
    const ps = Number(Array.isArray(qs.page_size) ? qs.page_size[0] : qs.page_size)
    if (Number.isInteger(ps) && ps >= 1 && ps <= 200) filters.page_size = ps
  }
  // Tài khoản bị giới hạn nơi không có ô Nơi SX: bỏ giá trị cũ còn nhớ (sessionStorage /
  // link dán vào), kẻo một bộ lọc vô hình làm danh sách trống không rõ lý do.
  if (restrictedSite.value) filters.production_site = ''
}
watch(
  () => JSON.stringify(listQuery()),
  (cur) => {
    if (router.currentRoute.value.path !== '/batches') return
    if (cur === JSON.stringify(route.query)) return
    router.replace({ query: JSON.parse(cur) })
  },
  { immediate: true },
)
// Đường dẫn chi tiết kèm nguồn: trang chi tiết dùng ?from= để quay về đúng danh sách.
const detailLink = (id: number | string) => `/batches/${id}?from=${encodeURIComponent(route.fullPath)}`

// Ô Trạng thái dùng CHUNG bộ chặng với Bảng sản xuất (utils/batchStages.ts, Nghĩa
// 27/11): 11 chặng loại trừ nhau, cùng nhãn + màu, lọc ở server bằng ?stage= (OR
// với nhau) nên phân trang và tổng số đúng. Mảng rỗng = Tất cả (mọi batch, kể cả
// batch Đã đóng — màn này là sổ batch đầy đủ, khác bảng sản xuất).
const stageCounts = ref<BatchStageCounts | null>(null)
let countsSeq = 0
async function loadStageCounts() {
  const mine = ++countsSeq
  try {
    const { data: c } = await batchesApi.stageCounts(batchFilterParams(filters))
    if (mine === countsSeq) stageCounts.value = c
  } catch {
    // Đếm là phụ trợ (API cũ chưa có): ô lọc chỉ thiếu số, danh sách vẫn chạy.
    if (mine === countsSeq) stageCounts.value = null
  }
}

const { data, meta, loading, error, reload } = useApiResource<Batch[]>(() => {
  loadStageCounts()
  return batchesApi.list({
    ...batchFilterParams(filters),
    stage: filters.status.length ? filters.status.join(',') : undefined,
    overdue: filters.overdue ? 1 : undefined,
    page: filters.page,
    page_size: filters.page_size,
  })
})

// Không có dòng "Tất cả": UiMultiSelect tự có (bỏ chọn hết = Tất cả). Mỗi mục kèm
// số batch khớp các bộ lọc khác.
const statusOptions = computed(() => stageFilterOptions(stageCounts.value?.stages))
const { materialOptions, sellerOptions, priorityOptions } = useBatchFilterOptions()

// Mọi SKU của batch (đã bỏ trùng). List endpoint lồng SKU trong order_item
// (không có field phẳng trên batch item).
function skuCodes(b: Batch): string[] {
  return Array.from(
    new Set((b.items ?? []).map((i) => i.sku_code ?? i.order_item?.sku_code).filter((c): c is string => !!c)),
  )
}
// Chữ hiện trong ô: cột SKU bị giới hạn bề rộng (xem <td> bên dưới) nên chỉ cần
// danh sách đầy đủ — phần dài bị cắt bằng dấu …, rê chuột vào xem đủ (title).
// Seller của batch: một batch có thể gom hàng của nhiều seller. Ô hiện tối đa 2 tên
// ("A, B +2"), rê chuột thấy đủ (title). API đã bỏ trùng và xếp theo tên.
const SELLER_SHOWN = 2
const sellerName = (s: { name?: string; code?: string }) => s.name || s.code || ''
function sellerSummary(b: Batch): string {
  const list = (b.sellers ?? []).map(sellerName).filter(Boolean)
  if (!list.length) return '—'
  const head = list.slice(0, SELLER_SHOWN).join(', ')
  return list.length > SELLER_SHOWN ? `${head} +${list.length - SELLER_SHOWN}` : head
}
function sellerFull(b: Batch): string {
  return (b.sellers ?? []).map(sellerName).filter(Boolean).join(', ')
}
function skuSummary(b: Batch): string {
  const codes = skuCodes(b)
  return codes.length ? codes.join(', ') : '—'
}

const rows = computed(() => data.value ?? [])

// ---- Cảnh báo trễ hạn (anh Kiên 19/12, theo ảnh mẫu) -----------------------------
// Batch trễ = giữ sản phẩm của đơn đã quá thời gian SX (Cài đặt) mà chưa xuất kho.
// Đếm toàn bộ ở server (không chỉ trang đang xem); tab "Trễ hạn" lọc ở server.
const { summary: overdue, load: loadOverdue } = useOverdueSummary()
const overdueDetail = computed(() =>
  `chứa sản phẩm thuộc đơn đã quá ${overdue.value?.days ?? 2} ngày mà chưa xuất kho`)
function setOverdue(on: boolean) {
  if (filters.overdue === on) return
  filters.overdue = on
  applyFilters()
  loadOverdue()
}

// ---- Thao tác theo lô: xuất Excel, xoá, chuyển nơi SX -----------------------------
// Tick giữ qua các trang (thanh trên bảng ghi tổng số đã chọn); đổi bộ lọc thì bỏ
// chọn, kẻo thao tác cả batch đã khuất khỏi danh sách đang xem. Ai xem được màn
// này đều xuất Excel được (cùng quyền xuất một batch); xoá cần quyền Thao tác
// batch (như xoá một batch); chuyển nơi SX chỉ admin.
const sel = useSelection(() => rows.value)
const siteDialogOpen = ref(false)
const bulkDeleteOpen = ref(false)
const exportingDetail = ref(false)
function onSiteMoved() {
  sel.clear()
  reload()
}
function onBulkDeleted() {
  sel.clear()
  reload()
}
// Xuất Excel có 2 cách (anh Kiên 22/12): gộp 1 file (sheet Tổng hợp + mỗi batch một
// sheet "#<mã>", như trước) hoặc tách mỗi batch 1 file "batch-<mã>.xlsx". Tách nhiều
// file thì server gói zip "<n> batch.zip" — Chrome trên Windows chặn trang tự tải
// nhiều file liền nhau (hỏi "tải nhiều tệp", bấm Chặn một lần là mất file âm thầm),
// một file zip là một lần tải chắc chắn. Chọn 1 batch thì không cần hỏi.
const exportDialogOpen = ref(false)
const exportMode = ref<'merged' | 'split'>('merged')
function openExport() {
  if (sel.count.value === 1) {
    exportSelectedDetail()
    return
  }
  exportDialogOpen.value = true
}
async function exportSelectedDetail() {
  if (exportingDetail.value || !sel.count.value) return
  exportingDetail.value = true
  try {
    const ids = sel.selectedIds.value
    const code = ids.length === 1 ? rows.value.find((b) => b.id === ids[0])?.code : undefined
    if (ids.length > 1 && exportMode.value === 'split') await batchesApi.exportDetailZip(ids)
    else await batchesApi.exportDetailXlsx(ids, code)
    exportDialogOpen.value = false
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    exportingDetail.value = false
  }
}

function applyFilters() {
  filters.page = 1
  sel.clear()
  reload()
}

// Chip "Ngày xuất kho" (mở từ ô Đã xuất kho ở Tổng quan): hiện khoảng, bấm × là bỏ.
const handedChip = computed(() => handedRangeLabel(filters.handed_from, filters.handed_to))
function clearHanded() {
  filters.handed_from = ''
  filters.handed_to = ''
  applyFilters()
}
function changePage(p: number) {
  filters.page = p
  reload()
}

// Đổi số dòng/trang thì về trang 1: trang đang xem có thể không còn tồn tại ở
// kích thước mới.
function changePageSize(size: number) {
  filters.page_size = size
  filters.page = 1
  reload()
}

function exportBatches() {
  const list = rows.value
  if (!list.length) {
    toast.info('Không có batch nào để xuất.')
    return
  }
  exportCsv(`batches-${new Date().toISOString().slice(0, 10)}`, list, [
    { label: 'Batch', value: 'code' },
    { label: 'Nơi SX', value: (b) => b.production_site || 'BG' },
    { label: 'Chất liệu', value: (b) => batchMaterialLabel(b) },
    { label: 'Số lượng SP', value: (b) => batchProductTotal(b) ?? '' },
    { label: 'NVL cần (tấm)', value: (b) => batchMaterialUnits(b) ?? '' },
    { label: 'Đã huỷ', value: (b) => b.scrapped_count ?? 0 },
    { label: 'Tạo lúc', value: (b) => (b.created_at ? formatDateTime(b.created_at) : '') },
    { label: 'Đóng lúc', value: (b) => (b.closed_at ? formatDate(b.closed_at) : '') },
    { label: 'Seller', value: (b) => sellerFull(b) },
    { label: 'SKU', value: (b) => skuSummary(b) },
    { label: 'Trạng thái', value: (b) => batchStageBadge(b).label },
    { label: 'Ưu tiên', value: (b) => PRIORITY[b.priority || 'NORMAL']?.label ?? b.priority ?? '' },
    { label: 'Hạn', value: (b) => (b.due_date ? formatDate(b.due_date) : '') },
    { label: 'Trễ (ngày)', value: (b) => (b.deadline?.state === 'OVERDUE' ? b.deadline.overdue_days ?? '' : '') },
    { label: 'SP trễ', value: (b) => (b.deadline?.state === 'OVERDUE' ? b.deadline.overdue_items ?? '' : '') },
    { label: 'Người tạo', value: (b) => b.created_by?.full_name || b.created_by?.email || '' },
  ])
  toast.success(`Đã xuất ${list.length} batch ra CSV.`)
}

// ---- Tạo batch tự động ------------------------------------------------------
// Hệ thống tự gom TOÀN BỘ sản phẩm của đơn đã duyệt chưa vào batch: phân theo NVL, chia theo định mức,
// tự sinh mã batch. Người vận hành không chọn từng sản phẩm, không đặt tên.
const autoCreating = ref(false)
const autoResult = ref<AutoCreateBatchesResult | null>(null)
const autoResultOpen = ref(false)
const linkImportOpen = ref(false)

async function autoCreateBatches() {
  if (autoCreating.value) return
  const ok = await useConfirm().confirm({
    title: 'Tạo batch tự động',
    message:
      'Hệ thống sẽ tự gom TOÀN BỘ sản phẩm của đơn đã duyệt (chưa vào batch) thành batch theo từng nguyên vật liệu và định mức, tự sinh mã batch. Tiếp tục?',
    tone: 'primary',
    confirmText: 'Tạo batch',
  })
  if (!ok) return
  autoCreating.value = true
  try {
    const { data } = await batchesApi.autoCreate()
    autoResult.value = data
    const created = data.created ?? []
    const skipped = data.skipped ?? []
    if (!created.length && !skipped.length) {
      toast.info('Không có sản phẩm nào đang chờ gom batch.')
    } else {
      autoResultOpen.value = true
      toast.success(`Đã tạo ${data.total_batches} batch từ ${data.total_items} sản phẩm.`)
    }
    await reload()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    autoCreating.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader title="Batch sản xuất" subtitle="Lệnh sản xuất theo nhóm nguyên vật liệu">
      <template #actions>
        <button class="btn-secondary" :disabled="!rows.length" title="Xuất các batch đang hiển thị ra CSV" @click="exportBatches">
          <UiIcon name="upload" :size="16" /> Xuất CSV
        </button>
        <button
          v-if="canDesignOps"
          class="btn-secondary"
          title="Tải Excel danh sách batch chờ file, điền link in/cắt rồi upload lại"
          @click="linkImportOpen = true"
        >
          <UiIcon name="link" :size="16" /> Excel link in/cắt
        </button>
        <button
          v-if="canDesignOps"
          class="btn-primary"
          :disabled="autoCreating"
          title="Hệ thống tự gom sản phẩm của đơn đã duyệt thành batch theo NVL và định mức"
          @click="autoCreateBatches"
        >
          <UiSpinner v-if="autoCreating" :size="16" />
          <UiIcon v-else name="layers" :size="16" /> Tạo batch tự động
        </button>
        <NuxtLink to="/batches/new" class="btn-secondary">
          <UiIcon name="plus" :size="16" /> Tạo batch thủ công
        </NuxtLink>
      </template>
    </PageHeader>

    <DeadlineOverdueBanner
      :count="overdue?.batches_overdue ?? 0"
      noun="batch"
      :detail="overdueDetail"
      :active="filters.overdue"
      @show="setOverdue(true)"
      @clear="setOverdue(false)"
    />

    <div class="card mb-4 p-4">
      <BatchesFilterGrid
        :filters="filters"
        :material-options="materialOptions"
        :seller-options="sellerOptions"
        :status-options="statusOptions"
        :priority-options="priorityOptions"
        :site-options="siteOptions"
        show-finishing
        @apply="applyFilters"
      />
      <div class="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-3">
        <UiFilterChip v-if="handedChip" label="Xuất kho hết ngày" :value="`${handedChip} (giờ VN)`" @clear="clearHanded" />
        <!-- Tab Tất cả / Trễ hạn (mẫu anh Kiên): số trễ là đếm toàn bộ ở server. -->
        <div class="flex items-center gap-1 text-sm" role="tablist">
          <button
            type="button"
            role="tab"
            :aria-selected="!filters.overdue"
            class="border-b-2 px-3 py-1.5"
            :class="!filters.overdue ? 'border-primary font-medium text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'"
            @click="setOverdue(false)"
          >
            Tất cả
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="filters.overdue"
            class="inline-flex items-center gap-1.5 border-b-2 px-3 py-1.5"
            :class="filters.overdue ? 'border-primary font-medium text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'"
            @click="setOverdue(true)"
          >
            Trễ hạn
            <span
              class="rounded-full px-1.5 text-xs font-semibold"
              :class="(overdue?.batches_overdue ?? 0) > 0 ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300' : 'bg-muted text-muted-foreground'"
            >{{ overdue?.batches_overdue ?? 0 }}</span>
          </button>
        </div>
      </div>
    </div>

    <div class="card overflow-hidden">
      <!-- Thao tác theo lô: trượt xuống khi có batch được tick. -->
      <UiBulkBar :count="sel.count.value" noun="batch" @clear="sel.clear()">
        <button
          class="btn-secondary"
          :disabled="exportingDetail"
          title="Xuất Excel: gộp 1 file nhiều sheet, hoặc mỗi batch 1 file"
          @click="openExport"
        >
          <UiSpinner v-if="exportingDetail" :size="16" />
          <UiIcon v-else name="download" :size="16" /> Xuất Excel ({{ sel.count.value }})
        </button>
        <button
          v-if="canDesignOps"
          class="btn-danger"
          title="Xoá các batch đang chờ / tạo nhầm — batch đã có file hoặc đã sản xuất bị chặn"
          @click="bulkDeleteOpen = true"
        >
          <UiIcon name="trash" :size="16" /> Xoá ({{ sel.count.value }})
        </button>
        <button v-if="canMoveSite" class="btn-primary" title="Chuyển các batch đã chọn sang Bắc Giang / Hà Nội" @click="siteDialogOpen = true">
          <UiIcon name="layers" :size="16" /> Chuyển nơi SX ({{ sel.count.value }})
        </button>
      </UiBulkBar>
      <UiStateBlock
        :loading="loading"
        :error="error"
        :empty="!loading && !error && rows.length === 0"
        :empty-text="filters.code.trim()
          ? `Không có batch nào chứa mã ${filters.code.trim()} — kiểm tra lại mã, hoặc đơn chưa được gom vào batch.`
          : 'Không có batch nào.'"
        skeleton
        :skeleton-rows="8"
        @retry="reload"
      >
        <div class="overflow-x-auto">
          <table class="min-w-full divide-y divide-border">
            <thead class="bg-muted">
              <tr>
                <th class="table-th w-8">
                  <input
                    type="checkbox"
                    class="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                    :checked="sel.allSelected.value"
                    :indeterminate.prop="sel.someSelected.value"
                    title="Chọn tất cả batch đang hiện"
                    aria-label="Chọn tất cả batch đang hiện"
                    @change="sel.toggleAll()"
                  />
                </th>
                <th class="table-th">Batch</th>
                <th v-if="!restrictedSite" class="table-th" title="Nơi sản xuất: Bắc Giang (BG) / Hà Nội (HN)">Nơi SX</th>
                <th class="table-th">Chất liệu</th>
                <th class="table-th" title="Seller có hàng trong batch">Seller</th>
                <th class="table-th" title="Tổng số sản phẩm trong batch (cộng SL từng dòng)">Số lượng SP</th>
                <th class="table-th" title="Số tấm NVL cần, theo định mức của từng cặp SKU – NVL (khai, chưa khai thì ước tính theo kích thước)">NVL</th>
                <th class="table-th hidden lg:table-cell">SKU / Sản phẩm</th>
                <th class="table-th">Trạng thái</th>
                <th class="table-th hidden sm:table-cell">Ưu tiên</th>
                <th class="table-th hidden md:table-cell">Hạn</th>
                <th class="table-th hidden xl:table-cell">Tạo lúc</th>
                <th class="table-th hidden lg:table-cell">Người tạo</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr
                v-for="b in rows"
                :key="b.id"
                v-bind="rowLinkAttrs(detailLink(b.id))"
                class="hover:bg-muted"
                :class="{ 'bg-rose-50/60 dark:bg-rose-500/5': b.deadline?.state === 'OVERDUE' }"
              >
                <td
                  class="table-td w-8"
                  :class="{ 'border-l-4 border-l-rose-500': b.deadline?.state === 'OVERDUE' }"
                >
                  <!-- Ô tick bọc trong label cho dễ bấm; bấm vào đây không mở chi tiết (useRowLink bỏ qua label/input). -->
                  <label class="-m-2 inline-flex cursor-pointer p-2">
                    <input
                      type="checkbox"
                      class="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                      :checked="sel.isSelected(b.id)"
                      :aria-label="`Chọn batch ${b.code}`"
                      @change="sel.toggle(b.id)"
                    />
                  </label>
                </td>
                <td class="table-td font-medium text-foreground">
                  <div class="flex items-center gap-1.5">
                    <span>{{ b.code }}</span>
                    <!-- API cũ (chưa trả stage) thì nhãn trạng thái chưa nói "Đã đóng": giữ chip cũ. -->
                    <span
                      v-if="b.closed_at && !b.stage"
                      class="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                      :title="b.close_reason || 'Batch đã đóng'"
                    >
                      Đã đóng
                    </span>
                  </div>
                  <DeadlineLateTag v-if="b.deadline" :deadline="b.deadline" show-items class="mt-1" />
                </td>
                <td v-if="!restrictedSite" class="table-td">
                  <span
                    class="inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold"
                    :class="productionSiteBadgeClass(b.production_site)"
                    :title="productionSiteName(b.production_site)"
                  >
                    {{ b.production_site || 'BG' }}
                  </span>
                </td>
                <td class="table-td">{{ batchMaterialLabel(b) }}</td>
                <td class="table-td max-w-[12rem] truncate" :title="sellerFull(b) || undefined">{{ sellerSummary(b) }}</td>
                <td class="table-td font-medium text-foreground">
                  {{ batchProductTotal(b) ?? '—' }}
                  <!-- Batch có thể còn 0 sản phẩm mà vẫn tồn tại: hàng nó làm ra đã
                       bị huỷ ở QC. Nói ra để không ai tưởng batch lỗi/trống. -->
                  <span
                    v-if="(b.scrapped_count ?? 0) > 0"
                    class="ml-1 text-[11px] font-normal text-rose-600 dark:text-rose-400"
                    :title="`${b.scrapped_count} phần sản xuất của batch này đã bị huỷ (QC không đạt lẻ hoặc huỷ cả tấm) và đang được làm lại ở batch khác`"
                  >
                    ({{ b.scrapped_count }} huỷ)
                  </span>
                </td>
                <td class="table-td">
                  <span
                    v-if="batchMaterialUnits(b) != null"
                    title="Số tấm NVL cần, theo định mức của từng cặp SKU – NVL (khai, chưa khai thì ước tính theo kích thước)"
                  >{{ batchMaterialUnits(b) }} tấm</span>
                  <span v-else class="text-muted-foreground" title="Có sản phẩm hoặc NVL chưa khai kích thước trong Dữ liệu gốc (Master Data) — chưa tính được số tấm">—</span>
                </td>
                <td class="table-td hidden max-w-[9rem] truncate text-muted-foreground lg:table-cell" :title="skuSummary(b)">{{ skuSummary(b) }}</td>
                <td class="table-td">
                  <!-- Nhãn = chặng của batch, cùng bộ nhãn + màu với ô lọc và Bảng sản xuất. -->
                  <span
                    class="inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium"
                    :class="batchStageBadge(b).classes"
                    :title="b.closed_at ? b.close_reason || 'Batch đã đóng' : undefined"
                  >
                    {{ batchStageBadge(b).label }}
                  </span>
                  <!-- Có một link rồi mà thiếu link kia: vẫn là Chờ xử lý, nhưng nói
                       rõ còn thiếu gì để designer biết mà nộp nốt. -->
                  <p
                    v-if="b.status === 'PENDING' && !b.closed_at && missingBatchLinks(b).length === 1"
                    class="mt-0.5 whitespace-nowrap text-[11px] text-amber-600 dark:text-amber-400"
                  >
                    thiếu link {{ missingBatchLinks(b)[0] === 'PRINT' ? 'in' : 'cắt' }}
                  </p>
                </td>
                <td class="table-td hidden sm:table-cell"><UiStatusBadge kind="priority" :value="b.priority || 'NORMAL'" /></td>
                <td class="table-td hidden md:table-cell">
                  <span v-if="!b.due_date" class="text-muted-foreground">—</span>
                  <span v-else class="text-muted-foreground">{{ formatDate(b.due_date) }}</span>
                </td>
                <td class="table-td hidden text-xs text-muted-foreground xl:table-cell">
                  {{ b.created_at ? formatDateTime(b.created_at) : '—' }}
                </td>
                <td class="table-td hidden text-muted-foreground lg:table-cell">{{ b.created_by?.full_name || b.created_by?.email || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="px-4"><UiPagination
            :meta="meta"
            :page-size="filters.page_size"
            @change="changePage"
            @update:page-size="changePageSize"
          /></div>
      </UiStateBlock>
    </div>

    <!-- Kết quả tạo batch tự động: hệ thống đã gom gì, và NVL nào nó chưa tự
         xử lý được (phải gom tay) — không im lặng bỏ qua. -->
    <UiModal v-model="autoResultOpen" title="Kết quả tạo batch tự động" wide>
      <div v-if="autoResult" class="space-y-4">
        <div class="grid grid-cols-3 gap-2 text-center text-xs">
          <div class="rounded-md bg-muted p-2">
            <div class="text-base font-semibold text-foreground">{{ autoResult.total_batches }}</div>
            <div class="text-muted-foreground">Batch sản xuất</div>
          </div>
          <div class="rounded-md bg-muted p-2">
            <div class="text-base font-semibold text-foreground">{{ autoResult.total_items }}</div>
            <div class="text-muted-foreground">Sản phẩm đã gom</div>
          </div>
          <div class="rounded-md bg-muted p-2">
            <div class="text-base font-semibold text-foreground">{{ (autoResult.created ?? []).length }}</div>
            <div class="text-muted-foreground">Nguyên vật liệu</div>
          </div>
        </div>

        <div v-if="(autoResult.created ?? []).length" class="space-y-2">
          <div
            v-for="c in autoResult.created ?? []"
            :key="c.material_id"
            class="rounded-md border border-border p-3"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="text-sm font-medium text-foreground">
                {{ c.material_name }}
                <span class="text-xs font-normal text-muted-foreground">({{ c.material_code }})</span>
              </div>
              <div class="text-xs text-muted-foreground">
                {{ c.item_count }} sản phẩm · {{ (c.batch_codes ?? []).length }} batch
              </div>
            </div>
            <div class="mt-2 flex flex-wrap gap-1">
              <span
                v-for="code in c.batch_codes ?? []"
                :key="code"
                class="inline-flex items-center rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground"
              >{{ code }}</span>
            </div>
            <p v-if="(c.skipped_item_ids ?? []).length" class="mt-2 text-[11px] text-muted-foreground">
              Bỏ qua {{ (c.skipped_item_ids ?? []).length }} sản phẩm (đã được gom ở nơi khác trong lúc chạy).
            </p>
          </div>
        </div>

        <div v-if="(autoResult.skipped ?? []).length" class="space-y-2">
          <p class="text-xs font-medium text-amber-700 dark:text-amber-400">
            Nguyên vật liệu hệ thống chưa tự gom được — xử lý thủ công ở màn "Tạo batch thủ công":
          </p>
          <div
            v-for="sk in autoResult.skipped ?? []"
            :key="sk.material_code"
            class="rounded-md border border-amber-200/60 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300"
          >
            <span class="font-semibold">{{ sk.material_name }} ({{ sk.material_code }}):</span>
            {{ sk.reason }}
          </div>
        </div>
      </div>
      <template #footer>
        <button class="btn-secondary" @click="autoResultOpen = false">Đóng</button>
      </template>
    </UiModal>

    <UiModal v-model="exportDialogOpen" :title="`Xuất Excel ${sel.count.value} batch`">
      <fieldset class="space-y-3">
        <legend class="sr-only">Cách xuất</legend>
        <label
          class="flex cursor-pointer gap-3 rounded-md border p-3"
          :class="exportMode === 'merged' ? 'border-primary bg-primary/5' : 'border-border'"
        >
          <input v-model="exportMode" type="radio" value="merged" class="mt-1 accent-primary" />
          <span>
            <span class="block text-sm font-medium text-foreground">Gộp 1 file, mỗi batch 1 sheet</span>
            <span class="block text-xs text-muted-foreground">batches-{{ sel.count.value }}.xlsx — sheet "Tổng hợp" + mỗi batch một sheet "#mã batch"</span>
          </span>
        </label>
        <label
          class="flex cursor-pointer gap-3 rounded-md border p-3"
          :class="exportMode === 'split' ? 'border-primary bg-primary/5' : 'border-border'"
        >
          <input v-model="exportMode" type="radio" value="split" class="mt-1 accent-primary" />
          <span>
            <span class="block text-sm font-medium text-foreground">Tách mỗi batch 1 file</span>
            <span class="block text-xs text-muted-foreground">{{ sel.count.value }} file batch-&lt;mã&gt;.xlsx gói trong "{{ sel.count.value }} batch.zip" (một lần tải, giải nén là có từng file)</span>
          </span>
        </label>
      </fieldset>
      <template #footer>
        <button class="btn-secondary" @click="exportDialogOpen = false">Huỷ</button>
        <button class="btn-primary" :disabled="exportingDetail" @click="exportSelectedDetail">
          <UiSpinner v-if="exportingDetail" :size="16" />
          <UiIcon v-else name="download" :size="16" /> Tải xuống
        </button>
      </template>
    </UiModal>

    <BatchesLinkImportDialog v-model="linkImportOpen" @done="reload" />
    <BatchesBulkDeleteDialog
      v-if="canDesignOps"
      v-model="bulkDeleteOpen"
      :batch-ids="sel.selectedIds.value"
      @done="onBulkDeleted"
    />
    <BatchesProductionSiteDialog
      v-if="canMoveSite"
      v-model="siteDialogOpen"
      :batch-ids="sel.selectedIds.value"
      :subject="`${sel.count.value} batch`"
      @done="onSiteMoved"
    />
  </div>
</template>
