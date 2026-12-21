import { apiGet, apiPost } from '../http'
import type { FinishingBoard, FinishingScanResult } from '~/types'

// Chuyển sang hoàn thiện (anh Kiên 21/12/2026): quét tem sản phẩm khi bê từ khu cắt
// sang khu hoàn thiện. Ghi ai chuyển, lúc nào; không đổi trạng thái sản xuất.
export const finishingApi = {
  // "Còn ở khu cắt" + "Vừa chuyển hôm nay". site chỉ có tác dụng với tài khoản không
  // giới hạn xưởng (tài khoản BG / HN luôn chỉ thấy xưởng mình).
  board: (site = '') => apiGet<FinishingBoard>('/api/finishing', site ? { site } : undefined),
  scan: (code: string) => apiPost<FinishingScanResult>('/api/finishing/scan', { code }),
}
