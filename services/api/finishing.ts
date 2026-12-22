import { apiGet, apiPost } from '../http'
import type { FinishingBoard, FinishingScanResult } from '~/types'

// Chuyển sang hoàn thiện (anh Kiên 21/12/2026): quét tem sản phẩm khi bê từ khu cắt
// sang khu hoàn thiện. Ghi ai chuyển, lúc nào; không đổi trạng thái sản xuất.
export interface FinishingSummary {
  at_cut: number // còn ở khu cắt (đã cắt, chưa chuyển)
  at_cut_stale: number // trong đó đã cắt quá 4 tiếng
  transferred_today: number // số lần chuyển từ 0 giờ hôm nay (giờ VN)
}

export const finishingApi = {
  // "Còn ở khu cắt" + "Vừa chuyển hôm nay". site chỉ có tác dụng với tài khoản không
  // giới hạn xưởng (tài khoản BG / HN luôn chỉ thấy xưởng mình).
  board: (site = '') => apiGet<FinishingBoard>('/api/finishing', site ? { site } : undefined),
  // Số cho khối "Chuyển hoàn thiện" ở Tổng quan (anh Kiên 22/12): đếm toàn bộ ở server.
  summary: () => apiGet<FinishingSummary>('/api/finishing/summary'),
  scan: (code: string) => apiPost<FinishingScanResult>('/api/finishing/scan', { code }),
  // Chuyển hàng loạt các tem đã tick (anh Kiên 22/12): cùng luật quét từng tem, tối
  // đa FINISHING_BULK_LIMIT tem/lần; tem lỗi bị bỏ qua kèm lý do.
  bulk: (itemIds: number[]) => apiPost<FinishingBulkResult>('/api/finishing/bulk', { item_ids: itemIds }),
}

export const FINISHING_BULK_LIMIT = 500

export interface FinishingBulkResult {
  requested: number
  transferred: number
  items: FinishingScanResult[]
  failed: { item_id: number; item_code?: string; code: string; message: string }[]
}
