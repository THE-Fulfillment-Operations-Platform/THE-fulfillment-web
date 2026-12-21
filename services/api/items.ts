import { apiGet, apiPatch, apiDownload } from '../http'
import type { OrderItem, ListParams } from '~/types'

export interface ItemListParams extends ListParams {
  sku?: string
  // = internal_status. Một hoặc nhiều giá trị phẩy ngăn cách, OR với nhau; khi chọn
  // nhiều còn có token gộp FILES_READY / FILES_MISSING / PACKED / HANDED_OVER (xem
  // itemStatusParams() ở utils/itemStatusFilter.ts).
  status?: string
  // Chỉ sản phẩm của đơn đã rời xưởng (bàn giao THE / đã gửi đi / đã giao) —
  // nhãn "Đã bàn giao" ở cột Trạng thái, đọc từ seller_status của đơn.
  handed_over?: boolean
  packed?: boolean
  // Tách "Chờ xử lý" theo file sản xuất (backend tự kèm status=PENDING): ready =
  // "Đã có file SX" (mọi phần còn sống nằm trong batch đã đủ link in + cắt),
  // missing = phần Chờ xử lý còn lại. Cùng nghĩa ?files= của màn Batch.
  files?: 'ready' | 'missing'
  // Xin trả kèm cờ production_files_ready trên từng dòng (một câu lệnh nữa tới DB).
  with_files?: boolean
  // Ô "Nơi SX": nơi của ĐƠN cha suy từ batch — 'BG' (gồm đơn không phần nào ở batch), 'HN',
  // 'SPLIT' = đơn tách 2 nơi (ra đủ mọi sản phẩm của đơn đó). AND với giới hạn nơi
  // của tài khoản, không nới được. Cũng áp cho hai nút xuất Excel.
  production_site?: string
  // Xin trả kèm order.production_site(s) cho nhãn nơi cạnh mã (một câu lệnh gộp nữa).
  with_site?: boolean
  // Lọc bảo hành: eligible = có thể bảo hành, child = đơn bảo hành (-BH1…), root = đơn đã từng bảo hành.
  warranty?: 'eligible' | 'child' | 'root'
  // Đơn đã (yes) / chưa (no) up label ngoài — link label của file import.
  label?: 'yes' | 'no'
  // Đơn vị gửi của đơn: id đơn vị, hoặc 'unknown' = chưa rõ.
  channel?: string
  design_status?: string
  review_status?: string // parent order review status
  // Kéo cả dòng đã huỷ vào kết quả. Mặc định tắt ở mọi hàng chờ việc (dòng huỷ
  // không phải việc); bật khi đang tra cứu lịch sử. Backend tự bật khi
  // review_status=CANCELLED, vì huỷ đơn là huỷ mọi dòng của nó — không bật thì
  // bộ lọc "Đã huỷ" luôn trả về rỗng.
  include_cancelled?: boolean
  store_order_id?: string // partial match on the parent order's store order id
  internal_code?: string // partial match on the item's internal (QR) code
  // Mã batch người dùng thấy ("102909" / "#102909"): API khớp ĐÚNG mã. Ô Batch ID
  // màn Đơn hàng gửi tham số này (utils/item itemBatchFilterParams).
  batch?: string
  // Id NỘI BỘ của batch (vd 1909) — chỉ khi người dùng gõ rõ "id 1909".
  batch_id?: number
  // Sản phẩm có SKU gắn với NVL này (theo mapping SKU → NVL, kể cả chưa vào batch).
  material_id?: number
  // Một hoặc nhiều id phẩy ngăn cách ("3,7"): sản phẩm của đơn thuộc BẤT KỲ seller nào.
  seller_id?: number | string
  // Xin trả kèm seller của đơn (order.seller). Tắt mặc định ở backend vì đó là
  // một round trip nữa tới DB; chỉ màn nào in tên seller mới bật.
  with_seller?: boolean
  store_id?: number
  date_from?: string
  date_to?: string
  // Khoảng ĐƠN XUẤT KHO (orders.handed_over_at), nửa mở [from, to): ngày trơn
  // yyyy-mm-dd = 00:00 giờ xưởng (VN), to là ngày KẾ TIẾP — utils/exportPeriod
  // handedOverParams. Ô "Đã xuất kho" ở Tổng quan (anh Kiên 02/12).
  handed_over_from?: string
  handed_over_to?: string
  // overdue = đơn trễ thời gian SX chưa xuất kho; due_soon = đang ở ngày cuối.
  overdue?: 'overdue' | 'due_soon'
  // Hoàn thiện (anh Kiên 22/12): at_cut = còn ở khu cắt, transferred = đã sang hoàn thiện.
  finishing?: 'at_cut' | 'transferred'
  sort?: string // sku | created_at | quantity | stt | internal_code
  order?: 'asc' | 'desc'
}

export interface DesignPatch {
  print_file_url?: string
  cut_file_url?: string
  mockup_url?: string
  design_url?: string
  back_design_url?: string
  set_ready?: boolean
  // Production-ready fields (legacy production-template columns).
  image_code?: string
  qc_description?: string
  production_sequence?: number
  production_file_name?: string
}

export const itemsApi = {
  list: (params?: ItemListParams) => apiGet<OrderItem[]>('/api/items', params),
  /**
   * Xuất các sản phẩm khớp bộ lọc theo ĐÚNG mẫu import đơn (sửa rồi import lại được).
   * Chỉ kỹ thuật viên — backend chặn vai trò khác.
   */
  exportAsImportTemplate: (params: Omit<ItemListParams, 'page' | 'page_size'>) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
    }
    const today = new Date().toISOString().slice(0, 10)
    return apiDownload(`/api/orders/export/import-template.xlsx?${q.toString()}`, `orders-import-${today}.xlsx`)
  },
  /**
   * "Xuất Excel" màn Đơn hàng/Sản phẩm: file .xlsx thật (ngày giờ VN, cột Xuất kho)
   * cho MỌI sản phẩm khớp bộ lọc, tối đa 10.000 — vượt thì API báo lỗi kèm số lượng.
   */
  exportXlsx: (params: Omit<ItemListParams, 'page' | 'page_size'>) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
    }
    const d = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
    return apiDownload(`/api/items/export.xlsx?${q.toString()}`, `san-pham-${stamp}.xlsx`)
  },
  get: (id: number | string) => apiGet<OrderItem>(`/api/items/${id}`),
  patchDesign: (id: number | string, body: DesignPatch) =>
    apiPatch<OrderItem>(`/api/items/${id}/design`, body),
}
