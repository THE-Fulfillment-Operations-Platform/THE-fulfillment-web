import { apiGet, apiPost, apiPut, apiPatch, apiDelete, apiDownload } from '../http'
import type {
  Timeline,
  Batch, BatchLink, BatchLinkKind, CreateBatchResult, InternalStatus, Priority, ListParams,
  ScrapBatchInput, ScrapBatchResult, RemoveBatchItemsInput, RemoveBatchItemsResult,
  SetBatchProductionSiteInput, SetBatchProductionSiteResult,
} from '~/types'

// ---- Tự tạo batch (hệ thống tự gom cả pool, tự sinh mã) ---------------------

/** Kết quả gom của MỘT nguyên vật liệu trong một lần tự tạo. */
export interface AutoCreatedBatch {
  material_id: number
  material_code: string
  material_name: string
  /** Batch đầu tiên đã tạo (để bấm mở nhanh). */
  batch_id: number
  batch_code: string
  /** Mã mọi batch đã tạo cho NVL này — mỗi tấm một batch. */
  batch_codes: string[]
  item_count: number
  skipped_item_ids: number[]
}

/** Nguyên vật liệu hệ thống KHÔNG tự gom được, kèm lý do — không đoán mò. */
export interface AutoCreateSkip {
  material_code: string
  material_name: string
  reason: string
}

export interface AutoCreateBatchesResult {
  created: AutoCreatedBatch[]
  skipped: AutoCreateSkip[]
  total_batches: number
  total_items: number
}

// ---- Nộp bộ file sản xuất (cặp link in + cắt nguyên tử) ---------------------

export type BatchLinkPairAction = 'ASSIGN' | 'REPLACE' | 'UNCHANGED'

export interface SetBatchLinkPairInput {
  print_url: string
  cut_url: string
  /** Bắt buộc khi thay link hiện có bằng URL khác. */
  reason?: string
}

export interface BatchLinkPairResult {
  links: BatchLink[]
  action: BatchLinkPairAction
}

// ---- Excel link in/cắt: export → designer điền → preview → commit -----------

export type BatchLinkImportSeverity = 'OK' | 'WARNING' | 'ERROR'

export type BatchLinkImportIssueCode =
  | 'BAD_TEMPLATE'
  | 'MISSING_BATCH_ID'
  | 'MISSING_CODE'
  | 'NOT_FOUND'
  | 'CODE_MISMATCH'
  | 'CLOSED'
  | 'ALREADY_STARTED'
  | 'NO_ITEMS'
  | 'DUPLICATE_BATCH'
  | 'MISSING_PRINT'
  | 'MISSING_CUT'
  | 'INVALID_URL'
  | 'REPLACE'

/** Một dòng file sau đối chiếu: dữ liệu hiện tại vs dữ liệu sẽ ghi. */
export interface BatchLinkImportPreviewRow {
  row: number
  batch_id: number
  batch_code: string
  material?: string
  status?: InternalStatus
  item_count: number
  current_print_url: string
  current_cut_url: string
  new_print_url: string
  new_cut_url: string
  action?: BatchLinkPairAction
  severity: BatchLinkImportSeverity
  code?: BatchLinkImportIssueCode
  reason?: string
}

export interface BatchLinkImportSummary {
  total_rows: number
  ok: number
  warnings: number
  errors: number
  assign: number
  replace: number
  unchanged: number
}

export interface BatchLinkImportPreview {
  summary: BatchLinkImportSummary
  rows: BatchLinkImportPreviewRow[]
  /** false ngay khi CÓ MỘT dòng lỗi chặn — không nhập một nửa file. */
  can_commit: boolean
}

export interface BatchLinkImportCommitRow {
  batch_id: number
  batch_code: string
  print_url: string
  cut_url: string
  /** Link hiện tại đã THẤY ở preview — backend so lại, lệch là huỷ cả lần nhập. */
  expected_print_url: string
  expected_cut_url: string
}

export interface BatchLinkImportCommitInput {
  source_filename: string
  /** Bắt buộc khi có dòng REPLACE. */
  reason?: string
  rows: BatchLinkImportCommitRow[]
}

export interface BatchLinkImportCommitResult {
  updated: number
  unchanged: number
  updated_batch_codes: string[]
}

export interface BatchListParams extends ListParams {
  material_id?: number
  // Một hoặc nhiều giá trị, phẩy ngăn cách ("FILES_MISSING,FILES_READY,PRINTED"),
  // OR với nhau. Một giá trị trạng thái thật = y như trước (PENDING = mọi batch
  // PENDING). Token gộp chỉ dùng khi chọn nhiều: FILES_READY, FILES_MISSING,
  // HANDED_OVER, HANDOVER_PENDING — xem statusQuery() ở pages/batches/index.vue.
  status?: string
  priority?: string
  date_from?: string
  date_to?: string
  // open=true: chỉ batch còn việc — bỏ batch đã đóng vì toàn bộ hàng bị huỷ ở QC.
  open?: boolean
  // Mã nội bộ đơn ("100047") hoặc mã tem item ("100047_1/1") — trả về (các)
  // batch đang sản xuất đơn đó.
  code?: string
  // Batch chứa hàng của seller này / của đơn có mã đơn shop chứa chuỗi này.
  // seller_id nhận nhiều id phẩy ngăn cách ("3,7"): batch có hàng của BẤT KỲ seller nào.
  seller_id?: number | string
  store_order?: string
  // ĐÚNG mã batch, có/không dấu # ("101602" ra "#101602"; từ 23/11/2026 "1602"
  // không còn ra gì — trước đây khớp chuỗi con, "1909" ra nhầm #101909).
  batch?: string
  // Ô tìm chung: mã batch, mã đơn / mã tem, mã đơn shop hoặc tên seller.
  q?: string
  // Tách "Chờ xử lý" như nhãn trên bảng: ready = đã đủ link in + cắt ("Đã có file
  // SX"), missing = chưa đủ. Đi kèm status=PENDING.
  files?: 'ready' | 'missing'
  // Tách "Đã QC": done = đã QC và mọi đơn còn sống đã rời xưởng ("Đã bàn giao"),
  // pending = còn lại. Đi kèm status=QC_PASSED.
  handover?: 'done' | 'pending'
  // Chặng suy ra, loại trừ nhau, phẩy ngăn cách, OR với nhau (utils/batchStages.ts).
  // Giá trị lạ → API trả 400.
  stage?: string
  // Batch ĐÃ XUẤT KHO HẾT mà sản phẩm còn sống rời xưởng sau cùng trong khoảng này,
  // nửa mở; ngày trơn = 00:00 giờ VN, to là ngày KẾ TIẾP (utils/exportPeriod).
  handed_over_from?: string
  handed_over_to?: string
  // oldest = cũ nhất trước (cột còn việc của Bảng sản xuất); mặc định mới nhất trước.
  sort?: 'newest' | 'oldest'
  // 1 = chỉ batch trễ: giữ sản phẩm của đơn quá thời gian SX mà chưa xuất kho (đếm ở server).
  overdue?: 1
  // Nơi sản xuất "BG" / "HN" (utils/productionSite.ts). Tài khoản bị giới hạn nơi thì
  // API tự ép về nơi của họ, tham số này không nới ra được.
  production_site?: string
}

/** GET /api/batches/stage-counts — số batch mỗi chặng dưới bộ lọc (bỏ qua status/stage/open). */
export interface BatchStageCounts {
  /** Mọi chặng đã biết (0 nếu không có) + chặng lạ nếu DB có. */
  stages: Record<string, number>
  /** Trạng thái lưu → chặng → số (cột mặc định của bảng). */
  by_status: Record<string, Record<string, number>>
  rows: { status: string; stage: string; count: number }[]
  /** Thứ tự vòng đời; chặng lạ nối cuối. */
  order: string[]
}

/** Một lựa chọn của ô lọc, lấy từ chính các batch (kèm số batch). */
export interface BatchFacet {
  id: number
  code: string
  name: string
  /** NVL / seller đã xoá mềm nhưng vẫn còn batch. */
  deleted: boolean
  count: number
}

/** GET /api/batches/filter-options */
export interface BatchFilterOptions {
  materials: BatchFacet[]
  sellers: BatchFacet[]
  priorities: { value: string; count: number }[]
}

export interface CreateBatchInput {
  material_id: number
  order_item_ids: number[]
  priority?: Priority
  due_date?: string
  note?: string
  // Nơi sản xuất "BG" / "HN" (utils/productionSite.ts). Bỏ trống = BG; mã lạ → API 400.
  // /api/batches/auto không nhận trường này (luôn tạo BG).
  production_site?: string
}

// ---- Thao tác theo lô (anh Kiên 18/12) ----
export interface BulkDeleteBatchRow {
  batch_id: number
  batch_code: string
  reason?: string
}
export interface BulkDeleteBatchesPreview {
  deletable: BulkDeleteBatchRow[] | null
  blocked: BulkDeleteBatchRow[] | null
}
export interface BulkDeleteBatchesResult {
  deleted: number
  deleted_codes: string[] | null
}

export const batchesApi = {
  list: (params?: BatchListParams) => apiGet<Batch[]>('/api/batches', params),
  // Số batch mỗi chặng dưới cùng bộ lọc (ô Trạng thái + dòng tách ở đầu cột).
  stageCounts: (params?: Omit<BatchListParams, 'status' | 'stage' | 'open' | 'page' | 'page_size' | 'sort'>) =>
    apiGet<BatchStageCounts>('/api/batches/stage-counts', params),
  // Chất liệu / seller / ưu tiên đang có trong batch, kèm số batch.
  filterOptions: () => apiGet<BatchFilterOptions>('/api/batches/filter-options'),
  get: (id: number | string) => apiGet<Batch>(`/api/batches/${id}`),
  // Tiến độ batch: tạo / đã in / đã cắt / QC xong lúc nào, ai bấm.
  timeline: (id: number | string) => apiGet<Timeline>(`/api/batches/${id}/timeline`),
  create: (body: CreateBatchInput) => apiPost<CreateBatchResult>('/api/batches', body),
  setStatus: (id: number | string, status: InternalStatus, note?: string) =>
    apiPatch<Batch>(`/api/batches/${id}/status`, { status, note }),
  // Xoá batch CHƯA sản xuất (PENDING toàn bộ, chưa QC/scrap) — item được thả về
  // màn gom batch. Batch đã in/cắt bị BE từ chối (422).
  remove: (id: number | string) => apiDelete<{ deleted: boolean }>(`/api/batches/${id}`),
  // Bỏ khỏi batch (anh Kiên 01/12): xoá batch thu nhỏ cho một vài mã CHƯA sản
  // xuất — phần bị xoá, sản phẩm về màn Tạo batch, batch còn lại vẫn sống. BE từ
  // chối (422) phần đã sản xuất (dùng QC không đạt → Làm lại) và lệnh bỏ hết
  // (dùng remove()).
  removeItems: (id: number | string, body: RemoveBatchItemsInput) =>
    apiPost<RemoveBatchItemsResult>(`/api/batches/${id}/remove-items`, body),
  // Huỷ batch ĐÃ sản xuất: ngược lại với remove(). Xoá là undo của lệnh gom
  // batch (chưa ai đụng vào, xoá sạch dấu vết); huỷ ghi nhận một tấm đã in/cắt
  // hỏng thật — phần sản xuất được đánh dấu huỷ kèm lý do, batch đóng lại, sản
  // phẩm quay về hàng chờ gom batch (hoặc hàng chờ thiết kế nếu lỗi từ file).
  scrap: (id: number | string, body: ScrapBatchInput) =>
    apiPost<ScrapBatchResult>(`/api/batches/${id}/scrap`, body),
  // Chuyển nơi sản xuất (anh Kiên 08/12): một hoặc nhiều batch sang BG / HN. Chỉ
  // OWNER / ADMIN / Kỹ thuật viên. Đơn đi theo batch.
  setProductionSite: (batchIds: number[], site: string) =>
    apiPatch<SetBatchProductionSiteResult>('/api/batches/production-site', {
      batch_ids: batchIds,
      production_site: site,
    } satisfies SetBatchProductionSiteInput),
  // Hệ thống tự gom CẢ pool design-ready thành batch (phân theo NVL, chia theo
  // định mức, tự sinh mã) — người vận hành chỉ bấm một nút và đọc kết quả.
  autoCreate: () => apiPost<AutoCreateBatchesResult>('/api/batches/auto', {}),
  // Attach/replace the batch's print or cut link (đường dự phòng một-link;
  // thay bằng URL khác bắt buộc reason — BE từ chối nếu thiếu).
  setLink: (id: number | string, kind: BatchLinkKind, url: string, reason?: string) =>
    apiPatch<BatchLink>(`/api/batches/${id}/links`, { kind, url, reason }),
  // Nộp BỘ file sản xuất: cặp link in + cắt lưu nguyên tử trong một transaction
  // (không bao giờ có link in mới + link cắt cũ), fan-out cả hai xuống item.
  setLinkPair: (id: number | string, body: SetBatchLinkPairInput) =>
    apiPut<BatchLinkPairResult>(`/api/batches/${id}/links`, body),
  // Excel bàn làm việc designer: mỗi dòng một batch chờ file (Batch ID bất biến
  // + mã batch + link hiện tại). Designer điền Link in/Link cắt rồi upload lại.
  downloadLinksExport: () =>
    apiDownload('/api/batches/links/export.xlsx', 'batch-production-links.xlsx'),
  // File mẫu 2 cột "Mã batch | Link" cho xưởng tự điền.
  downloadLinkSample: () => apiDownload('/api/batches/links/sample.xlsx', 'mau-gan-link-batch.xlsx'),
  // Xuất nhiều batch vào MỘT file: sheet "Tổng hợp" + mỗi batch một sheet.
  exportDetailXlsx: (ids: number[], code?: string) =>
    apiDownload(
      `/api/batches/export-detail.xlsx?ids=${ids.join(',')}`,
      ids.length === 1 ? `batch-${(code ?? String(ids[0])).replace(/#/g, '')}.xlsx` : `batches-${ids.length}.xlsx`,
    ),
  // Tách mỗi batch một file batch-<mã>.xlsx (nội dung y file xuất một batch), server
  // gói zip "<n> batch.zip" (anh Kiên 22/12) — một lần tải, Chrome không chặn.
  exportDetailZip: (ids: number[]) =>
    apiDownload(`/api/batches/export-detail.xlsx?ids=${ids.join(',')}&split=1`, `${ids.length} batch.zip`),
  // Xoá nhiều batch: xem trước (không ghi) rồi xoá trong một transaction.
  previewBulkDelete: (batchIds: number[]) =>
    apiPost<BulkDeleteBatchesPreview>('/api/batches/bulk-delete/preview', { batch_ids: batchIds }),
  bulkDelete: (batchIds: number[]) =>
    apiPost<BulkDeleteBatchesResult>('/api/batches/bulk-delete', { batch_ids: batchIds }),
  /** Preview import link: backend đối chiếu theo Batch ID, KHÔNG ghi gì. */
  previewLinkImport: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return apiPost<BatchLinkImportPreview>('/api/batches/links/import/preview', fd)
  },
  /** Commit import link: MỘT transaction cho các dòng hợp lệ gửi lên — một dòng không còn hợp lệ thì huỷ cả lần ghi. */
  commitLinkImport: (body: BatchLinkImportCommitInput) =>
    apiPost<BatchLinkImportCommitResult>('/api/batches/links/import/commit', body),
  // Download the legacy-compatible production template as a real .xlsx workbook
  // (columns split cleanly in Excel on any locale, unlike a comma CSV).
  exportProductionTemplate: (id: number | string, code?: string) =>
    apiDownload(
      `/api/batches/${id}/production-template.xlsx`,
      `production-${(code ?? String(id)).replace('#', '')}.xlsx`,
    ),
  // Download all asset files for the batch as a ZIP bundle (design+mockup+print+cut).
  downloadAssetsZip: (id: number | string, code?: string) =>
    apiDownload(
      `/api/batches/${id}/assets.zip`,
      `batch-${(code ?? String(id)).replace('#', '')}-assets.zip`,
    ),
  // Download ONLY the original design files (front/back, no mockup) named
  // STT_SKU_QUANTITY[_SIDE].EXT, bundled as Batch_<code>.zip.
  downloadDesignZip: (id: number | string, code?: string) =>
    apiDownload(
      `/api/batches/${id}/assets.zip?assets=design`,
      `Batch_${(code ?? String(id)).replace('#', '')}.zip`,
    ),
}
