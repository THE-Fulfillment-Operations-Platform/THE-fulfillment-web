// Ô lọc "Hoàn thiện" (anh Kiên 22/12/2026) ở màn Đơn hàng và Batch sản xuất. Lọc ở
// server (?finishing=), cùng định nghĩa với trạm /finishing:
//   at_cut      — đã cắt xong, chưa quét chuyển sang hoàn thiện (lần SX hiện tại)
//   transferred — đã quét chuyển sang hoàn thiện (lần SX hiện tại)
export const FINISHING_FILTERS = ['at_cut', 'transferred'] as const
export type FinishingFilter = (typeof FINISHING_FILTERS)[number]

export const isFinishingFilter = (v: unknown): v is FinishingFilter =>
  typeof v === 'string' && (FINISHING_FILTERS as readonly string[]).includes(v)

export function finishingFilterOptions() {
  return [
    { value: '', label: 'Tất cả' },
    { value: 'at_cut', label: 'Còn ở khu cắt (đã cắt chưa chuyển)' },
    { value: 'transferred', label: 'Đã sang hoàn thiện' },
  ]
}
