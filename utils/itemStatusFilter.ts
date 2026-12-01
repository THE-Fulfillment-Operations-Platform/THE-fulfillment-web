import type { LocationQueryValue } from 'vue-router'
import { INTERNAL_STATUS_ORDER } from '~/utils/enums'

// Ô "Trạng thái" (chọn nhiều) của màn Đơn hàng / Sản phẩm → tham số /api/items.
// Dùng chung cho màn đó (danh sách + các nút xuất) và các ô từng chặng ở Tổng quan:
// ô nào ở Tổng quan cũng đếm bằng đúng tham số này, nên số trên ô luôn bằng số
// dòng của danh sách mà ô mở ra.

// "Đã bàn giao" nằm chung ô lọc trạng thái nhưng không phải một trạng thái nội
// bộ: đơn đã bàn giao THE thì sản phẩm vẫn đứng ở Đã QC. Nó lọc theo trạng thái
// của đơn (đã bàn giao / đã gửi đi / đã giao) — đúng nhóm mà orderStatusBadge
// thôi hiện khâu nội bộ (isHandedOver) — nên gửi đi bằng ?handed_over, không phải
// ?status. Ngược lại, chọn "Đã QC" thì API loại các dòng của đơn nhóm này ra.
export const ITEM_STATUS_HANDED_OVER = 'HANDED_OVER'
// Tương tự: "Đã đóng gói" là trạng thái của đơn (seller_status PACKED), gửi bằng ?packed.
export const ITEM_STATUS_PACKED = 'PACKED'
// "Đã có file SX" (anh Kiên 19/11, #6360) cũng không lưu DB — y như màn Batch: là
// sản phẩm Chờ xử lý mà mọi phần sản xuất còn sống đã nằm trong batch có đủ link in
// + cắt. Lọc ở backend (?files=ready) để phân trang và tổng đúng; "Chờ xử lý" vì
// thế chỉ còn sản phẩm chưa có file (?files=missing), khớp chip trên bảng.
export const ITEM_STATUS_FILES_READY = 'FILES_READY'
// Tên token bên API của "Chờ xử lý" (PENDING chưa đủ file). Trong ô lọc, mục này
// vẫn mang giá trị 'PENDING'; token chỉ dùng khi gửi nhiều mục và trên URL.
export const ITEM_STATUS_FILES_MISSING = 'FILES_MISSING'

// Giá trị ô Trạng thái nội bộ (chọn NHIỀU, chủ xưởng 22/11) → tham số API.
//   - Chọn MỘT mục: đúng tham số kiểu cũ như trước (handed_over / packed / status +
//     files) — y hệt bản trước, chạy được cả với API chưa cập nhật.
//   - Chọn NHIỀU: ?status=a,b,c — mỗi mục một token, API OR với nhau (xem
//     repositories/status_filter.go bên API): FILES_READY, PACKED, HANDED_OVER,
//     QC_PASSED ("Đã QC" như chip: đơn còn trong xưởng), PRINTED, CUT giữ nguyên;
//     "Chờ xử lý" đổi thành FILES_MISSING (PENDING trần là MỌI sản phẩm PENDING).
export function itemStatusParams(list: string[]): {
  status?: string
  files?: 'ready' | 'missing'
  handed_over?: boolean
  packed?: boolean
} {
  if (!list.length) return {}
  if (list.length === 1) {
    const v = list[0]
    if (v === ITEM_STATUS_HANDED_OVER) return { handed_over: true }
    if (v === ITEM_STATUS_PACKED) return { packed: true }
    if (v === ITEM_STATUS_FILES_READY) return { status: 'PENDING', files: 'ready' }
    if (v === 'PENDING') return { status: 'PENDING', files: 'missing' }
    return { status: v }
  }
  return { status: itemStatusQuery(list) }
}

/**
 * Giá trị ô Trạng thái → chuỗi token "a,b,c" (?status= nhiều mục của API, và ?status=
 * trên URL mở màn Đơn hàng từ Tổng quan). "Chờ xử lý" viết là FILES_MISSING để không
 * nhầm với "mọi sản phẩm PENDING".
 */
export function itemStatusQuery(list: string[]): string {
  return list.map((v) => (v === 'PENDING' ? ITEM_STATUS_FILES_MISSING : v)).join(',')
}

// Mọi giá trị hợp lệ của ô Trạng thái.
const KNOWN = new Set<string>([...INTERNAL_STATUS_ORDER, ITEM_STATUS_FILES_READY, ITEM_STATUS_PACKED, ITEM_STATUS_HANDED_OVER])

/**
 * ?status= trên URL (/orders?status=FILES_READY hoặc ?status=PRINTED,CUT) → giá trị
 * ô Trạng thái. Nhận cả FILES_MISSING lẫn PENDING cho "Chờ xử lý", bỏ giá trị lạ và
 * trùng. null = URL không có ?status dùng được — màn giữ bộ lọc đã nhớ.
 */
export function itemStatusFromQuery(q: LocationQueryValue | LocationQueryValue[] | undefined): string[] | null {
  const raw = (Array.isArray(q) ? q : [q]).flatMap((v) => (typeof v === 'string' ? v.split(',') : []))
  const out: string[] = []
  for (const s of raw) {
    const v = s.trim() === ITEM_STATUS_FILES_MISSING ? 'PENDING' : s.trim()
    if (KNOWN.has(v) && !out.includes(v)) out.push(v)
  }
  return out.length ? out : null
}
