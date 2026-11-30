import { apiGet, apiPost } from '../http'
import type {
  QcScanResult,
  QcOrderScan,
  OrderItem,
  QcFailResult,
  QcResultsPayload,
  QcUndoResult,
  ListParams,
} from '~/types'

export interface QcScanInput {
  code?: string
  item_id?: number
}

// Quét mã đơn: code = mã đơn nội bộ (hoặc store order id), hoặc order_id.
export interface QcScanOrderInput {
  code?: string
  order_id?: number
}

// QC là cổng cấp sản phẩm: PASS/FAIL áp cho cả item (mọi NVL), không QC lẻ theo
// từng batch-item — nên không còn batch_item_id.
export interface QcPassInput extends QcScanInput {
  note?: string
}

export interface QcFailInput extends QcScanInput {
  defect_code?: string
  note?: string
  // Phần NVL bị lỗi. Bắt buộc với SKU combo — không chỉ rõ thì server chặn, để
  // không huỷ oan phần đạt.
  batch_item_id?: number
  // Nơi trả sản phẩm về: PRODUCTION (làm lại) hoặc DESIGN (sửa file trước).
  rework_route?: 'PRODUCTION' | 'DESIGN'
}

// Hạ QC: dành cho ca BẤM NHẦM, không phải hàng hỏng. Hàng vẫn nguyên vẹn nên
// không tấm nào bị huỷ, không tính là một lần làm lại. Chỉ OWNER/ADMIN.
export interface QcUndoInput extends QcScanInput {
  reason?: string
}

export interface QcResultsParams extends ListParams {
  // done = đã QC đủ | partial = đạt một phần | none = chưa cái nào | rework = có hàng làm lại
  state?: string
  q?: string
  seller_id?: number
  date_from?: string
  date_to?: string
  /**
   * false = hàng đợi "chờ gửi cho THE" (đã QC, chưa gửi);
   * true  = đơn đã gửi, dùng cho màn Hành trình đơn hàng.
   */
  handed_over?: boolean
  /** Đơn vị gửi: id đơn vị, hoặc 'unknown' = chưa rõ (màn Chờ gửi hàng). */
  channel?: string
}

export const qcApi = {
  scan: (input: QcScanInput) => apiPost<QcScanResult>('/api/qc/scan', input),
  // Quét cả đơn: ra các sản phẩm trong đơn + trạng thái QC từng cái. Chỉ đọc —
  // PASS/FAIL vẫn làm trên từng sản phẩm (scan → pass/fail).
  scanOrder: (input: QcScanOrderInput) => apiPost<QcOrderScan>('/api/qc/scan-order', input),
  pass: (input: QcPassInput) => apiPost<OrderItem>('/api/qc/pass', input),
  fail: (input: QcFailInput) => apiPost<QcFailResult>('/api/qc/fail', input),
  // Gỡ một lần QC pass bấm nhầm — mọi phần còn sống về "Đã cắt", ghi lịch sử
  // QC result=UNDO. Hàng hỏng thật thì dùng fail() hoặc huỷ batch.
  undo: (input: QcUndoInput) => apiPost<QcUndoResult>('/api/qc/undo', input),
  // Làm lại tại chỗ: hàng QC fail đã được in/cắt LẺ bằng tay (không gom batch
  // mới). Server tạo phần sản xuất lần kế tiếp ở "Đã cắt" ngay trong batch cũ,
  // mở lại batch nếu đã đóng, không tăng rework_count, rồi trả về đúng kết quả
  // scan mới để trạm vẽ lại và PASS ngay. Chỉ OWNER/ADMIN/Kỹ thuật viên (như undo).
  reworkInPlace: (input: QcScanInput) => apiPost<QcScanResult>('/api/qc/rework-inplace', input),
  // Kết quả QC theo đơn: mỗi đơn kèm trạng thái QC của từng sản phẩm trong đó.
  results: (params?: QcResultsParams) => apiGet<QcResultsPayload>('/api/qc/results', params),
}
