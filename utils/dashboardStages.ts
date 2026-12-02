// Bảng chặng của Tổng quan: ô "Sản phẩm trong xưởng theo chặng" và khung "Batch theo
// trạng thái" (anh Kiên 01/12 và 02/12). Tách khỏi pages/dashboard.vue để bài tự kiểm
// (tests/dashboardStages.selftest.ts) so được: số trên ô = số dòng của danh sách mà ô
// mở ra, và chữ / màu khớp chip của màn đó.
//
//   - Sản phẩm: mỗi ô là MỘT giá trị của ô Trạng thái màn Đơn hàng (utils/itemStatusFilter),
//     đếm và mở màn đó bằng đúng tham số ấy. Đếm DÒNG sản phẩm, dòng huỷ API tự bỏ.
//   - Batch: mỗi dòng là MỘT chặng batch (utils/batchStages ↔ repositories/batch_stage.go
//     bên API), đếm bằng /api/batches/stage-counts, mở /batches?status=<chặng>.
//   - Đã xuất kho: theo KỲ (utils/exportPeriod), không phải hàng đang nằm trong xưởng,
//     nên không cộng vào Tổng.
import type { BatchLifecycleStage } from './batchStages'
import { PRODUCTION_FILES_READY } from './batch'
import { ITEM_STATUS_FILES_READY, ITEM_STATUS_HANDED_OVER, ITEM_STATUS_PACKED, itemStatusParams } from './itemStatusFilter'
import { handedOverParams } from './exportPeriod'
import { TONE } from './statusColors'

export interface DashboardStage {
  /** Giá trị ô Trạng thái màn Đơn hàng. */
  value: string
  /** Chặng batch cùng nghĩa (khung Batch). */
  batchStage: BatchLifecycleStage
  label: string
  /** Việc kế tiếp, dòng nhỏ dưới số. */
  hint: string
  tone: string
  /** Chỉ hiện khi có hàng (Tổng vẫn luôn cộng). */
  hideWhenEmpty?: boolean
}

export const DASHBOARD_STAGES: DashboardStage[] = [
  // = chip "Chờ xử lý" trên bảng (PENDING chưa đủ file in + cắt).
  { value: 'PENDING', batchStage: 'FILES_MISSING', label: 'Chưa có file', hint: 'Chờ file in + cắt', tone: TONE.pending },
  { value: ITEM_STATUS_FILES_READY, batchStage: 'FILES_READY', label: PRODUCTION_FILES_READY.label, hint: 'Chờ in', tone: TONE.files },
  { value: 'PRINTED', batchStage: 'PRINTED', label: 'Đã in', hint: 'Chờ cắt', tone: TONE.printed },
  { value: 'CUT', batchStage: 'CUT', label: 'Đã cắt', hint: 'Chờ QC', tone: TONE.cut },
  // "Đã QC" như chip: chỉ đơn còn trong xưởng (chưa đóng gói / bàn giao), đã duyệt,
  // chưa huỷ. QC xong CHƯA là xong (anh Kiên 02/12): còn chờ xuất kho sang THE.
  // Batch: QC xong nhưng còn đơn chưa rời xưởng (kể cả batch mới xuất một phần).
  { value: 'QC_PASSED', batchStage: 'QC_PASSED', label: 'Đã QC', hint: 'Chờ xuất kho', tone: TONE.qc },
  // Xưởng chưa dùng bước đóng gói (prod 01/12: chưa đơn nào từng sang PACKED, 0 kiện)
  // nên ô này chỉ hiện khi có hàng.
  { value: ITEM_STATUS_PACKED, batchStage: 'PACKED', label: 'Đã đóng gói', hint: 'Chờ xuất kho', tone: TONE.packed, hideWhenEmpty: true },
]

/** Mọi chặng còn trong xưởng (ô Tổng). */
export const BATCH_IN_WORKSHOP: BatchLifecycleStage[] = DASHBOARD_STAGES.map((s) => s.batchStage)
/** "Batch đang chạy" = chưa QC xong; bỏ batch đã đóng / đơn đã huỷ hết như màn Batch. */
export const BATCH_RUNNING: BatchLifecycleStage[] = ['FILES_MISSING', 'FILES_READY', 'PRINTED', 'CUT']

/**
 * "Đã xuất kho" (anh Kiên 02/12: "QC xong chưa hẳn đã là xong mà phải là xk sang THE").
 * Màu = chip "Đã bàn giao" (SELLER_STATUS.HANDED_OFF) mà danh sách ô này mở ra hiện.
 * Batch đã xuất kho = chặng Đã bàn giao / Đã gửi đi / Đã giao.
 */
export const EXPORTED = {
  label: 'Đã xuất kho',
  tone: TONE.handed,
  batchStages: ['HANDED_OFF', 'SHIPPED', 'DELIVERED'] as BatchLifecycleStage[],
}

export type DayRange = { from: string; to: string }

/** Tham số /api/items đếm ô Đã xuất kho (sản phẩm) — đúng tham số màn Đơn hàng gửi khi mở từ ô. */
export function exportedItemParams(r: DayRange) {
  return { ...itemStatusParams([ITEM_STATUS_HANDED_OVER]), ...handedOverParams(r.from, r.to) }
}
/** Tham số /api/batches đếm dòng Đã xuất kho (batch) — đúng tham số màn Batch gửi khi mở từ dòng. */
export function exportedBatchParams(r: DayRange) {
  return { stage: EXPORTED.batchStages.join(','), ...handedOverParams(r.from, r.to) }
}
/** Query URL mở màn Đơn hàng từ ô Đã xuất kho. */
export function exportedOrdersQuery(r: DayRange) {
  return { status: ITEM_STATUS_HANDED_OVER, handed_from: r.from, handed_to: r.to }
}
/** Query URL mở màn Batch từ dòng Đã xuất kho. */
export function exportedBatchesQuery(r: DayRange) {
  return { status: EXPORTED.batchStages.join(','), handed_from: r.from, handed_to: r.to }
}
