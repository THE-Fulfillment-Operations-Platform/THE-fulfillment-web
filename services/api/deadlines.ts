import { apiGet, apiPut } from '../http'

// Cảnh báo trễ hạn sản xuất (anh Kiên 19/12): "SX trong 2 ngày — sang ngày thứ 3
// là cần warning". API đếm TOÀN BỘ (không theo trang), theo nơi của tài khoản.

/** Thời gian sản xuất (ngày) của một nơi. */
export interface ProductionDeadline {
  site: string
  name: string
  days: number
}

export interface OverdueSummary {
  orders_overdue: number
  orders_due_soon: number
  batches_overdue: number
  /** Số ngày đang áp (mọi nơi giống nhau), khác nhau thì là số nhỏ nhất. */
  days: number
  uniform: boolean
  sites: ProductionDeadline[]
}

export const deadlinesApi = {
  list: () => apiGet<ProductionDeadline[]>('/api/production-deadlines'),
  // Chỉ OWNER / ADMIN / Kỹ thuật viên; 1..60 ngày (mã lỗi INVALID_PRODUCTION_DAYS).
  set: (site: string, days: number) => apiPut<ProductionDeadline[]>('/api/production-deadlines', { site, days }),
  summary: () => apiGet<OverdueSummary>('/api/overdue-summary'),
}
