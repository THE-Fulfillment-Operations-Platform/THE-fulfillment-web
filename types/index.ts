// ============================================================================
// Domain types — derived from the BGDecor Fulfillment Backend Handoff Report.
// Enum values are the exact strings the API returns/accepts.
// ============================================================================

// ---- Roles & enums ---------------------------------------------------------

export type Role =
  | 'OWNER'
  | 'ADMIN'
  | 'OPS'
  | 'DESIGNER'
  | 'PRODUCTION'
  | 'QC'
  | 'PACKING'
  | 'SHIPPING'
  /** Customer support: looks orders up and attaches tracking numbers. */
  | 'CS'
  | 'SELLER'
  /** Kỹ thuật viên: quyền như ADMIN + công cụ test (tạo đơn lẻ) chỉ role này thấy. */
  | 'TECHNICIAN'

/** Internal item / batch status (hidden from sellers). */
export type InternalStatus = 'PENDING' | 'PRINTED' | 'CUT' | 'QC_PASSED'

/**
 * Seller-facing order status. DELIVERED do đồng bộ tracking đặt, không phải do
 * ai bấm ở xưởng — không có bàn nào chứng kiến việc giao hàng.
 */
export type SellerStatus = 'PRODUCTION' | 'PACKED' | 'HANDED_OFF' | 'SHIPPED' | 'DELIVERED'

/** Operational intake (review) status — orthogonal to production status. */
export type ReviewStatus =
  | 'PENDING_REVIEW'
  | 'NEEDS_CORRECTION'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'

/** Cancellation lifecycle on an order. */
export type CancellationStatus =
  | 'NONE'
  | 'SELLER_CANCELLED'
  | 'REQUESTED'
  | 'APPROVED'
  | 'REJECTED'

/**
 * Đơn/sản phẩm đang ở đâu tại thời điểm huỷ. Đây là căn cứ duy nhất cho cả hai
 * vế của luật huỷ: seller được huỷ thẳng hay phải chờ duyệt, và có tính tiền
 * khách hay không. Chỉ PRE_PRODUCTION là huỷ miễn phí.
 */
export type CancelStage = '' | 'PRE_PRODUCTION' | 'IN_PRODUCTION' | 'PACKED' | 'SHIPPED'

export type DesignStatus = 'PENDING' | 'IN_PROGRESS' | 'READY' | 'MISSING'

export type Priority = 'NORMAL' | 'HIGH' | 'URGENT'

/**
 * Kết quả một lần đối chiếu QC. UNDO là gỡ một lần PASS bấm nhầm — không phải
 * FAIL: FAIL nghĩa là hàng hỏng, đã huỷ tấm và phải làm lại.
 */
export type QcResult = 'PASS' | 'FAIL' | 'UNDO'

export type NoteSeverity = 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL'

export type NoteStatus = 'OPEN' | 'IN_PROGRESS' | 'WAITING' | 'RESOLVED'

export type EntityType = 'ORDER' | 'ORDER_ITEM' | 'BATCH' | 'BATCH_ITEM' | 'PACKAGE' | 'HANDOFF'

export type ImportJobStatus = 'PREVIEW' | 'COMMITTED' | 'FAILED' | 'CANCELLED'

export type PackageStatus = 'OPEN' | 'PACKED'

export type HandoffStatus = 'HANDED_OFF' | 'SHIPPED'

/**
 * Shipment tracking status on an order. Entered by hand at the shipping desk and
 * then kept in step with the parcel by the tracking sync.
 */
export type TrackingStatus =
  | 'NONE'
  | 'PENDING'
  | 'PRE_TRANSIT'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'PICK_UP'
  | 'DELIVERED'
  | 'UNDELIVERED'
  | 'EXCEPTION'
  | 'EXPIRED'
  | 'CANCELLED'

/** One scan in a parcel's journey, mirrored from the tracking provider. */
export interface OrderTrackingEvent {
  id: number
  order_id: number
  tracking_number: string
  /** Parsed scan time — present only when the provider's date string was understood. */
  event_at?: string | null
  /** The provider's own date string; shown as-is because it carries no timezone. */
  raw_date?: string
  location?: string
  description?: string
  status_hint?: string
  created_at: string
}

/** Which physical side of a product a design belongs to. */
export type DesignSide = 'SINGLE' | 'FRONT' | 'BACK'

/** Kind of production link attached to a whole batch. */
export type BatchLinkKind = 'PRINT' | 'CUT'

// ---- API envelope ----------------------------------------------------------

export interface ApiMeta {
  page: number
  page_size: number
  total: number
  total_pages: number
}

export interface ApiErrorPayload {
  code: string
  message: string
  details?: string
}

export interface ApiEnvelope<T> {
  success: boolean
  data?: T
  meta?: ApiMeta
  error?: ApiErrorPayload
}

// ---- Auth & users ----------------------------------------------------------

export interface User {
  id: number
  email: string
  full_name: string
  role: Role
  seller_id?: number | null
  is_active: boolean
  /**
   * Quyền đã tick riêng cho người này ("<màn>.view" / "<màn>.manage"), hoặc
   * null = dùng bộ mặc định của vai trò.
   */
  permissions?: string[] | null
  /** Quyền thực tế sau khi tính mặc định vai trò — dùng để ẩn/hiện menu, nút. */
  effective_permissions?: string[]
  /**
   * Nơi sản xuất của tài khoản ("BG" / "HN", utils/productionSite.ts): chỉ thấy
   * batch, đơn, QC, xuất kho của nơi đó. "" / thiếu = không giới hạn (thấy tất cả).
   */
  production_site?: string
}

// Một màn tick được trong form người dùng (danh mục do backend trả).
export interface PermissionFeature {
  key: string
  label: string
  /** 'view' | 'manage' — màn chỉ đọc chỉ có 'view'. */
  levels: ('view' | 'manage')[]
  /** "Thao tác" ở màn này mở khoá việc gì. */
  manage_hint?: string
}

export interface PermissionCatalog {
  features: PermissionFeature[]
  role_defaults: Record<Role, string[]>
}

// Một dòng màn "Quyền theo vai trò": bộ tick của vai trò và ai được sửa nó.
export interface RolePermission {
  role: Role
  /** Bộ tick người theo vai trò đang nhận: bộ đã cấu hình, không có thì bộ gốc. */
  permissions: string[]
  /** Bộ tick gốc có sẵn — đích của "Về mặc định gốc". */
  builtin: string[]
  /** Vai trò đã được cấu hình riêng (khác bộ gốc). */
  customized: boolean
  editable: boolean
  read_only_reason?: string
  /** Số tài khoản theo vai trò (chưa tick riêng) — người sẽ đổi theo khi lưu. */
  following: number
}

export interface LoginResponse {
  token: string
  expires_at: string
  user: User
}

// ---- Master data -----------------------------------------------------------

export interface StoreRef {
  id: number
  name: string
  platform: string
}

export interface Seller {
  id: number
  code: string
  name: string
  contact_email?: string
  contact_phone?: string
  status?: string
  note?: string
  stores?: StoreRef[]
}

/**
 * Key để HỆ THỐNG của seller gọi Open API (/api/open/v1). Máy chủ chỉ lưu mã
 * băm: `prefix` (12 ký tự đầu) là thứ duy nhất còn lại để phân biệt các key.
 */
export interface SellerApiKey {
  id: number
  seller_id: number
  name: string
  prefix: string
  last_used_at?: string | null
  revoked_at?: string | null
  created_at: string
}

/** Câu trả lời lúc tạo key — lần duy nhất có `key` (key gốc). */
export interface CreatedSellerApiKey extends SellerApiKey {
  key: string
}

export interface Store {
  id: number
  seller_id: number
  name: string
  platform: string
  external_ref?: string
}

export interface Material {
  id: number
  code: string
  name: string
  description?: string
  // Kích thước MỘT tấm NVL (mm). Cùng kích thước SKU cho ra định mức ƯỚC TÍNH
  // (xếp lưới, utils/quota.ts) cho cặp nào chưa khai định mức. null = chưa khai.
  length_mm?: number | null
  width_mm?: number | null
}

export interface SkuMaterial {
  material_id: number
  // Một sản phẩm ăn bao nhiêu đơn vị NVL (định lượng vật tư).
  quantity_per_unit: number
  // Định mức KHAI của cặp (SKU, NVL): số sản phẩm một tấm NVL này làm ra, lấy
  // từ file layout thật của xưởng (khách chốt 24/09/2026). Luôn thắng ước tính
  // theo kích thước. null/0 = chưa khai → utils/quota.ts ước tính bằng xếp lưới.
  products_per_unit?: number | null
  note?: string
  material?: Material
}

export interface Sku {
  id: number
  code: string
  name: string
  product_name?: string
  description?: string
  is_active?: boolean
  is_combo?: boolean
  // SKU cha của SKU này (vd cha "Hộp nhựa" chứa con "Hộp nhựa bé/lớn/vuông").
  // Đúng 2 tầng: SKU cha không có cha, SKU đang có con thì không nhận cha.
  // null = SKU cấp trên cùng (một SKU cha, hoặc SKU lẻ không thuộc nhóm nào).
  parent_id?: number | null
  // Kích thước D x R của sản phẩm, đơn vị mm — cùng kích thước tấm NVL tạo ra
  // định mức. null = chưa khai (phải có cả hai hoặc không có cả hai).
  length_mm?: number | null
  width_mm?: number | null
  // Thông tin vận chuyển của MỘT sản phẩm đã đóng gói (gửi cho THE khi tạo đơn):
  // cân nặng gram, hộp cm, giá trị khai báo USD, mã HS. null / '' = SKU này không
  // tự khai → lấy theo SKU cha, từng ô một.
  ship_weight_g?: number | null
  ship_length_cm?: number | null
  ship_width_cm?: number | null
  ship_height_cm?: number | null
  declared_value?: number | null
  hs_code?: string
  materials?: SkuMaterial[]
}

// ---- Orders & items --------------------------------------------------------

export interface BatchItemRef {
  // `id` / `material_id`: phần sản xuất thô (BatchItem) như hàng chờ Tạo batch trả.
  id?: number
  material_id?: number
  batch_item_id?: number
  // batch_id = id NỘI BỘ (vd 1909) — chỉ để dựng link /batches/:id, KHÔNG để hiện.
  // batch_code = mã người dùng thấy (vd "#102909"), API trả từ 23/11/2026; API cũ
  // chỉ có batch.code. Hiện mã qua batchRefCode / itemBatches (utils/item.ts).
  batch_id?: number
  batch_code?: string
  material_code?: string
  material?: Material
  status?: InternalStatus
  batch?: Batch
  // Phần đã bị huỷ (QC fail / huỷ batch) — vẫn trả về như lịch sử.
  scrapped_at?: string | null
}

export interface OrderItem {
  id: number
  internal_code: string
  // Vị trí dòng trong đơn (1-based). Dùng để hiện STT dạng "2.3" và để sắp xếp
  // các dòng của cùng một đơn theo đúng thứ tự.
  line_no?: number
  sku_code: string
  // Tên sản phẩm lấy từ SKU trong master data (không lưu trên dòng đơn nữa —
  // template mới của khách không còn cột tên sản phẩm).
  product_name?: string
  quantity: number
  internal_status: InternalStatus
  design_status: DesignStatus
  // Số lần sản phẩm bị QC fail và phải làm lại. >0 nghĩa là lần vào batch này là
  // lần sản xuất thứ (rework_count + 1).
  rework_count?: number
  cancellation_status?: CancellationStatus
  cancellation_requested_at?: string | null
  cancellation_reason?: string
  cancellation_resolution_note?: string
  cancel_stage?: CancelStage
  cancel_billable?: boolean
  mockup_url?: string
  engrave_text?: string
  print_file_url?: string
  cut_file_url?: string
  design_url?: string
  back_design_url?: string
  // Production-ready fields (legacy production-template columns).
  image_code?: string
  qc_description?: string
  production_sequence?: number
  production_file_name?: string
  material_code?: string
  material_name?: string
  // Flat order references some list endpoints include alongside the item.
  order_id?: number
  order_code?: string
  store_order_id?: string
  store_order_dup?: boolean
  store_name?: string
  batch_items?: BatchItemRef[]
  // "Đã có file SX": mọi phần sản xuất còn sống nằm trong batch đã đủ link in +
  // cắt. Server tính, chỉ có khi danh sách xin ?with_files=1; thiếu = false.
  production_files_ready?: boolean
  sku?: Sku
  order?: Order
  assets?: Record<string, unknown>
}

/** Hạn sản xuất (API tính, không lưu): state OVERDUE = trễ, DUE_SOON = ngày cuối. */
export interface DeadlineInfo {
  days: number
  due_at: string
  state?: 'OVERDUE' | 'DUE_SOON'
  /** Số ngày từ ngày up đơn tới hôm nay (nhãn "TRỄ X NGÀY"). */
  overdue_days?: number
  /** Chỉ batch: số sản phẩm trễ trong batch. */
  overdue_items?: number
}

export interface Order {
  id: number
  internal_code: string
  store_order_id: string
  seller_id: number
  store_name?: string
  account?: string
  seller_status: SellerStatus
  review_status?: ReviewStatus
  reviewed_by_id?: number | null
  reviewed_at?: string | null
  review_note?: string
  cancellation_status?: CancellationStatus
  cancellation_requested_at?: string | null
  cancellation_reason?: string
  cancellation_resolved_at?: string | null
  cancellation_resolution_note?: string
  // Đơn bị huỷ ở khâu nào, và có còn tính tiền khách không. Đã vào sản xuất thì
  // mặc định vẫn tính tiền; Ops/Admin có thể miễn khi duyệt.
  cancel_stage?: CancelStage
  cancel_billable?: boolean
  shipping_name?: string
  shipping_address1?: string
  shipping_address2?: string
  shipping_city?: string
  shipping_zip?: string
  shipping_province?: string
  shipping_country?: string
  shipping_phone?: string
  note?: string
  // Computed by list endpoints: true when this StoreOrderID is shared by more than
  // one order for the same seller (a repeated store order id, not just many items).
  store_order_dup?: boolean
  // Nơi sản xuất của ĐƠN (Nghĩa 09/12, #12870), API suy từ batch đang giữ các phần
  // còn sống: 'BG' (gồm đơn không có phần nào đang ở batch) / 'HN' / 'SPLIT' (tách 2
  // nơi), và production_sites = chính các nơi đó (xếp tăng, rỗng = không phần nào
  // đang ở batch: chưa vào batch, hoặc phần / dòng đã huỷ). Chi tiết
  // đơn luôn có; danh sách chỉ khi gọi kèm with_site — utils/productionSite orderSiteBadge.
  production_site?: string
  production_sites?: string[]
  // Hạn sản xuất — chỉ có khi đơn trễ / sắp trễ (cảnh báo trễ hạn 19/12).
  deadline?: DeadlineInfo
  // "STT trong ngày": stable per-day order number assigned at creation (business tz).
  order_date?: string
  daily_seq?: number
  // Thời điểm xuất xưởng (chuyển HANDED_OFF lần đầu) — màn Hành trình lọc theo đây.
  handed_over_at?: string | null
  // Tracking: entered at the shipping desk, then synced from 24hTrack.
  tracking_number?: string
  // Link label mua ở hãng ngoài (nhập bằng Excel); chỉ màn nội bộ dùng.
  external_label_url?: string
  // "Đơn vị gửi" (THE, GKE…) — chỉ màn nội bộ. null = chưa rõ (label ngoài từ
  // host lạ). explicit = có người chọn hẳn (cột Dịch vụ gửi / chọn tay); false =
  // tự suy ra từ link label. Tên + màu tra ở danh mục (useShippingChannels).
  shipping_channel_id?: number | null
  shipping_channel_explicit?: boolean
  tracking_status?: TrackingStatus
  // tracking_url là link NỘI BỘ tới nhà cung cấp tracking — không bao giờ đi ra
  // màn seller. Cũng không có trường "đơn vị vận chuyển": với seller thì chúng
  // ta là đơn vị vận chuyển, tên hãng chở thật là thông tin nhà cung cấp.
  tracking_url?: string
  tracking_updated_at?: string | null
  // Provider-sync mirror of the latest scan, so a list row can show
  // where the parcel is without loading its whole journey.
  tracking_detail?: string
  tracking_location?: string
  tracking_raw_status?: string
  tracking_delivered_at?: string | null
  tracking_synced_at?: string | null
  tracking_sync_error?: string
  created_at: string
  // Bảo hành: đơn bảo hành là đơn MỚI nối với đơn cũ (không reset đơn cũ).
  // warranty_seq > 0 = đây là đơn bảo hành lần N; parent = đơn vừa bảo hành,
  // root = đơn gốc đầu tiên. warranty_count (tính sẵn) = "Đã bảo hành ×N" ở đơn cũ.
  parent_order_id?: number | null
  root_order_id?: number | null
  warranty_seq?: number
  warranty_count?: number
  /** Backend tính: đơn bảo hành được VÀ người đang đăng nhập được bấm (chỉ danh sách item điền). */
  warranty_eligible?: boolean
  items?: OrderItem[]
  seller?: Seller
}

// ---- Bảo hành --------------------------------------------------------------
export type WarrantyReason = 'SHIPPING_DAMAGE' | 'WRONG_ITEM' | 'MISSING_ITEM' | 'OTHER'
export type WarrantyScope = 'FULL' | 'PARTIAL'

export interface WarrantyRef {
  id: number
  internal_code: string
  store_order_id: string
}

export interface WarrantyInfo {
  /** Vai trò này được bấm Bảo hành không. false = ẩn hẳn nút và lý do. */
  role_allowed: boolean
  can_warranty: boolean
  /** Lý do không bấm được (khi can_warranty = false). */
  reason?: string
  /** Đơn bảo hành chưa giao đang chặn bấm đúp. */
  blocking?: WarrantyRef
  can_override: boolean
  next_seq: number
  next_store_order_id: string
  bill_seller: boolean
  root_order_id: number
  warranty_count: number
}

export interface OrderWarranty {
  id: number
  order_id: number
  parent_order_id: number
  root_order_id: number
  seq: number
  reason: WarrantyReason
  reason_note: string
  scope: WarrantyScope
  address_changed: boolean
  bill_seller: boolean
  created_at: string
}

export interface WarrantyEntry {
  order: Order
  warranty?: OrderWarranty
}

// ---- Import ----------------------------------------------------------------

// Một dòng của file import (dán CSV). Khoá là NHÃN CỘT trong file — backend map
// nhãn → field, và chấp nhận cả nhãn template cũ (StoreOrderID, ShippingName…)
// lẫn nhãn template mới, nên cả hai đều khai báo được ở đây.
export interface ImportRow {
  // --- Template 2026-08 (tiếng Việt) ---
  'Seller ID'?: string
  'Shop name'?: string
  DATE?: string
  name?: string
  'Địa chỉ nhận'?: string
  'Địa chỉ nhận (Phụ)'?: string
  'Thành phố'?: string
  'Mã vùng'?: string
  Zipcode?: string
  'Quốc Gia'?: string
  'ORDER ID'?: string
  'MÃ SKU'?: string
  'Mã ảnh (nếu có)'?: string
  'SỐ LƯỢNG'?: number | string
  'DESIGN ORDER'?: string
  designBack?: string
  'EngraveText (if have)'?: string
  Phone?: string
  // --- Nhãn cũ, vẫn được backend chấp nhận ---
  StoreOrderID?: string
  StoreName?: string
  Quantity?: number | string
  SKU?: string
  'Mã ảnh'?: string
  Design?: string
  'Front Design'?: string
  'Back Design'?: string
  ShippingName?: string
  ShippingAddress1?: string
  ShippingAddress2?: string
  ShippingCity?: string
  ShippingZip?: string
  ShippingProvince?: string
  ShippingCountry?: string
  // --- Dùng chung cả hai template ---
  Account?: string
  Mockup?: string
  EngraveText?: string
  ShippingPhone?: string
  Note?: string
  // Tuỳ chọn (file của xưởng): tên đơn vị gửi trong Cài đặt → Đơn vị gửi; trống = THE.
  'Dịch vụ gửi'?: string
  // Tuỳ chọn (file của xưởng): link PDF label mua ngoài; đơn có link phải ghi Dịch vụ gửi (vd GKE).
  'Link label'?: string
}

// ---- Đơn vị gửi (THE, GKE…) -------------------------------------------------

/** Khoá màu trong bảng màu cố định (utils/shippingChannels.ts). Không có đỏ — đỏ là "Chưa rõ". */
export type ShippingChannelColor = 'blue' | 'orange' | 'green' | 'violet' | 'teal' | 'amber' | 'pink' | 'slate'

export interface ShippingChannel {
  id: number
  name: string
  color: ShippingChannelColor | string
  /**
   * Tên miền link label của hãng (gkelogistics.com khớp cả file.gkelogistics.com) —
   * chỉ để báo lỗi khi link label không đúng hãng, KHÔNG tự gán đơn vị cho đơn.
   */
  domains: string[]
  /** Đơn vị mặc định khi Dịch vụ gửi để trống (THE) — không bao giờ đi kèm link label. Luôn đúng một. */
  is_default_no_label: boolean
  is_active: boolean
  sort_order: number
  /** Số đơn đang dùng — chỉ có khi gọi list({ with_counts: true }). */
  order_count?: number
}

/** Đơn vị gửi của một đơn như API trả (quét in label, chọn đơn vị). */
export interface OrderChannelView {
  shipping_channel_id?: number | null
  shipping_channel_name?: string
  shipping_channel_color?: string
  shipping_channel_explicit?: boolean
  /** Chưa rõ đơn vị (label ngoài từ host lạ): phải chọn trước khi in. */
  channel_unknown?: boolean
}

export interface ImportError {
  row_number: number
  store_order_id?: string
  sku?: string
  field?: string
  error_code: string
  message: string
  suggestion?: string
  // Chỉ có ở preview nhiều seller: dòng này thuộc seller nào.
  seller_code?: string
}

export interface ImportPreview {
  import_job_id: number
  status: ImportJobStatus
  total_rows: number
  order_count: number
  valid_rows: number
  // Số sản phẩm sẽ tạo: dòng Số lượng N thành N sản phẩm riêng, mỗi cái một mã nội bộ.
  item_count?: number
  error_rows: number
  created_count?: number
  errors?: ImportError[]
  // Non-blocking heads-up rows (e.g. a StoreOrderID that already exists). These
  // rows ARE imported — the UI highlights them so staff can double-check a possible
  // duplicate with the customer — and never gate the commit.
  warnings?: ImportError[]
  // Backend đọc được gì từ dòng tiêu đề: cột thiếu, cột đã ngừng dùng, cột lạ.
  // Cột lạ nghĩa là dữ liệu trong cột đó KHÔNG được nhập — phải nói ra, không im.
  headers?: ImportHeaderReport
}

// Import một file nhiều seller (seller_mode=by_column): cột "Seller ID" quyết
// định dòng nào về seller nào. Mỗi seller một import job riêng, commit từng job.
export interface SellerImportShare {
  seller_id: number
  seller_code: string
  seller_name: string
  import_job_id: number
  total_rows: number
  order_count: number
  valid_rows: number
  error_rows: number
}

export interface MultiSellerImportPreview extends Omit<ImportPreview, 'import_job_id'> {
  // Dòng không khớp seller nào — đã nằm trong errors, không thuộc job nào.
  unassigned_rows: number
  sellers: SellerImportShare[]
}

export interface ImportHeaderReport {
  missing?: string[]
  retired?: string[]
  unknown?: string[]
  present?: string[]
}

export interface ImportCommitResult {
  preview?: ImportPreview
  commit?: ImportPreview
}

export interface ImportJob {
  id: number
  status: ImportJobStatus
  filename?: string
  total_rows?: number
  order_count?: number
  valid_rows?: number
  error_rows?: number
  created_count?: number
  created_at?: string
  errors?: ImportError[]
}

// ---- Master-data (legacy Excel) import -------------------------------------

export type MasterSkuStatus = 'OK' | 'MISSING_MATERIAL'

export interface MasterImportMaterialPlan {
  code: string
  name: string
  exists: boolean
}

export interface MasterImportSkuPlan {
  code: string
  name: string
  product_name?: string // tên sản phẩm đọc được (từ cột "Tên sản phẩm"); đại diện = tên đầu
  product_names?: string[] // tất cả tên khác nhau của SKU này (1 spec có thể gắn nhiều sản phẩm)
  exists: boolean
  material_names: string[]
  status: MasterSkuStatus
  row_count: number
  is_combo: boolean // built from ≥2 materials (BOM)
  parent_code?: string // SKU cha file khai cho SKU này ("" = không khai, giữ cha hiện tại)
  parent_changed?: boolean // SKU đã có sẵn, đang thuộc SKU cha khác → chuyển sang cha này
  length_mm?: number | null
  width_mm?: number | null
  description?: string
  // Định mức sẽ có trên từng NVL sau khi áp dụng (tên NVL → sp/tấm): số khai
  // trong file, không thì số đã khai trên cặp, không nữa thì ước tính theo kích
  // thước. quota_sources nói rõ từng NVL là 'declared' hay 'estimated'.
  quota_by_material?: Record<string, number>
  quota_sources?: Record<string, string>
  // Cân nặng / hộp / giá trị / mã HS file khai cho SKU (không có = file không nói
  // gì về vận chuyển của SKU này, giữ nguyên).
  ship?: {
    ship_weight_g?: number | null
    ship_length_cm?: number | null
    ship_width_cm?: number | null
    ship_height_cm?: number | null
    declared_value?: number | null
    hs_code?: string | null
  }
}

export interface MasterImportMappingPlan {
  sku_code: string
  material_code: string
  material_name: string
  exists: boolean
  // Định mức file khai cho cặp này (0/không có = file không nói, giữ số cũ).
  quota?: number
}

export interface MasterImportRowError {
  row_number: number
  sku?: string
  material?: string
  error_code: string
  message: string
}

export interface MasterImportSummary {
  total_rows: number
  new_materials: number
  new_skus: number
  new_mappings: number
  missing_count: number
  error_rows: number
  child_skus?: number // số SKU file xếp vào dưới một SKU cha
  parent_groups?: number // … thuộc bao nhiêu SKU cha khác nhau
  shipping_skus?: number // số SKU file khai cân nặng / hộp / giá trị / mã HS
  material_warnings?: number // số SKU đổi NVL cần xác nhận trước khi áp dụng (#6380)
}

// ---- Cửa xác nhận đổi NVL của SKU (409 SKU_MATERIAL_CHANGE_CONFIRM, #6380) --

export interface MaterialRef {
  id: number // 0 = NVL file import sắp tạo
  code: string
  name: string
}

export interface SkuMaterialImpact {
  sku_id: number
  sku_code: string
  before: MaterialRef[]
  after: MaterialRef[]
  added: MaterialRef[]
  removed: MaterialRef[]
  // Chỉ import: NVL SKU đang có mà file không ghi — import chỉ THÊM nên chúng ở lại.
  kept_not_in_file?: MaterialRef[]
  // Hai NVL cùng loại khác độ dày (vd Basswood 3 ly + 5 ly) — gần như chắc là nhầm.
  same_family?: { a: MaterialRef; b: MaterialRef }[]
  // Sản phẩm của SKU còn trong xưởng đã vào batch, tách theo NVL của phần.
  in_production: number
  in_production_by?: { material: MaterialRef; items: number; batches: string[]; more_batches: number }[]
  // Bộ mới nhiều NVL hơn: hàng đang làm sẽ hiện lại ở màn Tạo batch của NVL mới.
  grows: boolean
}

export interface MasterImportApplied {
  materials_created: number
  skus_created: number
  mappings_created: number
  skus_updated?: number // SKU có sẵn được đổi SKU cha / D x R / mô tả
  shipping_set?: number // SKU được ghi cân nặng / hộp / giá trị / mã HS
}

export interface MasterImportPreview {
  import_job_id: number
  status: ImportJobStatus
  filename?: string
  materials: MasterImportMaterialPlan[]
  skus: MasterImportSkuPlan[]
  mappings: MasterImportMappingPlan[]
  errors: MasterImportRowError[]
  summary: MasterImportSummary
  applied?: MasterImportApplied
  // SKU mà lần import này đổi NVL theo kiểu phải xác nhận (xem SkuMaterialImpact).
  material_warnings?: SkuMaterialImpact[]
}

// ---- Import SKU cha (bước 1 của thiết lập cha → con) -----------------------

export type ParentSkuImportAction = 'CREATE' | 'UPDATE' | 'NOCHANGE'

export interface ParentSkuImportItem {
  code: string
  name: string // mã đúng như gõ trong file
  product_name: string
  description: string
  exists: boolean
  current_product_name: string
  current_description: string
  child_count: number // số SKU con đang có
  action: ParentSkuImportAction
  row_numbers: number[]
}

export interface ParentSkuImportPreview {
  filename?: string
  items: ParentSkuImportItem[]
  errors: MasterImportRowError[]
  summary: {
    total_rows: number
    new: number
    updates: number
    unchanged: number
    error_rows: number
    duplicate_rows: number
  }
  applied?: { created: number; updated: number }
}

// ---- Material import (Loại VL + Dài + Rộng) --------------------------------

export type MaterialImportAction = 'CREATE' | 'UPDATE' | 'NOCHANGE'

export interface MaterialImportItem {
  name: string
  code: string
  exists: boolean
  // NVL trong catalog mà dòng này sửa (null = tạo mới).
  material_id: number | null
  current_length_mm: number | null
  current_width_mm: number | null
  // Kích thước từ file (null = ô trống → giữ nguyên).
  length_mm: number | null
  width_mm: number | null
  current_description: string
  description: string
  action: MaterialImportAction
  row_numbers: number[]
}

export interface MaterialImportRowError {
  row_number: number
  material: string
  error_code: string
  message: string
  // Mọi dòng file gây ra lỗi này (lỗi trùng định mức do ≥2 dòng chọi nhau).
  // Vắng mặt với các lỗi chỉ liên quan đúng 1 dòng.
  row_numbers?: number[]
}

export interface MaterialImportSummary {
  total_rows: number
  new_materials: number
  updates: number
  unchanged: number
  error_rows: number
  // Số dòng lặp lại cùng một NVL với dữ liệu khớp nhau, đã gộp làm một.
  duplicate_rows: number
}

export interface MaterialImportApplied {
  created: number
  updated: number
}

export interface MaterialImportPreview {
  filename?: string
  items: MaterialImportItem[]
  errors: MaterialImportRowError[]
  summary: MaterialImportSummary
  // Nhắc nhở cấp file, không phải lỗi — vd cột "Định mức" của mẫu cũ bị bỏ qua.
  notices?: string[]
  applied?: MaterialImportApplied
}

export interface MasterImportJob {
  id: number
  filename?: string
  source?: string
  status: ImportJobStatus
  total_rows?: number
  new_materials?: number
  new_skus?: number
  new_mappings?: number
  missing_count?: number
  error_rows?: number
  materials_created?: number
  skus_created?: number
  mappings_created?: number
  created_at?: string
}

// ---- Design queue ----------------------------------------------------------

export interface MaterialBucket {
  material_id: number
  material_code: string
  material_name: string
  item_count: number
}

// Một mục bị bỏ qua trong thao tác xoá hàng loạt, kèm lý do server trả về (đang
// được nơi khác tham chiếu, hoặc đã bị xoá trước đó).
export interface BulkDeleteSkip {
  id: number
  code: string
  name: string
  reason: string
}

// Kết quả xoá NVL / SKU hàng loạt: id đã xoá + những cái bị bỏ qua kèm lý do.
export interface MaterialDeleteResult {
  deleted_ids: number[]
  skipped: BulkDeleteSkip[]
}

// Kết quả xoá đơn hàng loạt. Đơn đã vào sản xuất bị bỏ qua kèm lý do.
export interface OrderDeleteSkip {
  id: number
  internal_code?: string
  reason: string
}
export interface OrderDeleteResult {
  deleted_ids: number[]
  skipped: OrderDeleteSkip[]
}

// Kết quả xoá ghi chú hàng loạt. Không có ràng buộc "đang được dùng" như NVL/SKU
// — note chỉ có thể bị bỏ qua nếu đã bị xoá trước đó.
export interface NoteDeleteResult {
  // Số bản ghi server thực sự xoá — dùng con số này để báo, vì chế độ "tất cả
  // theo bộ lọc" không trả về danh sách id.
  deleted_count: number
  deleted_ids: number[]
  missing_ids: number[]
}

export interface SkuDeleteResult {
  deleted_ids: number[]
  skipped: BulkDeleteSkip[]
}

// One SKU present in the design queue, with how many items it covers — backs the
// SKU filter dropdown so it only lists SKUs that actually have work.
export interface SKUBucket {
  sku_code: string
  sku_name: string
  item_count: number
}

// ---- Batches ---------------------------------------------------------------

export interface BatchItem {
  id: number
  order_item_id?: number
  // Lần sản xuất của (sản phẩm, NVL) này: 1 là lần đầu, 2 là sau một lần làm lại.
  attempt?: number
  // Phần đã bị ghi bỏ (QC fail lẻ hoặc huỷ cả batch). Dòng vẫn nằm ở batch đã làm
  // ra nó để truy vết, nhưng không còn tính vào trạng thái của batch/sản phẩm.
  scrapped_at?: string | null
  scrap_reason?: string
  scrapped_by_id?: number | null
  // STT của item trong batch (1, 2, 3…): API đánh số, cùng thứ tự tem QR và cột
  // "Số thứ tự" của Excel. 0/thiếu = không đánh số.
  sequence?: number
  item_code?: string
  order_code?: string
  store_order_id?: string
  sku_code?: string
  product_name?: string
  mockup_url?: string
  print_file_url?: string
  cut_file_url?: string
  status: InternalStatus
  material_id?: number
  material?: Material
  // The full order item is preloaded by the batch-detail endpoint and carries
  // the production-ready fields shown in the production table / CSV export.
  order_item?: OrderItem
}

export interface BatchSeller {
  id: number
  code: string
  name: string
}

export interface Batch {
  id: number
  code: string
  // Seller có hàng trong batch (API bỏ trùng, xếp theo tên). Danh sách batch và chi tiết đều có.
  sellers?: BatchSeller[]
  material_id: number
  material_code?: string
  material_name?: string
  material?: Material
  status: InternalStatus
  priority?: Priority
  due_date?: string
  note?: string
  created_by_id?: number
  created_by?: User | null
  item_count?: number
  created_at?: string
  items?: BatchItem[]
  // Batch đã đóng: mọi sản phẩm nó làm ra đều bị huỷ ở QC nên không còn gì để
  // sản xuất — hàng được làm lại ở batch khác. Không phải batch "trống".
  closed_at?: string | null
  close_reason?: string
  // Số phần đã huỷ do QC fail (vẫn thuộc batch này để truy vết).
  scrapped_count?: number
  // Server tính: đã QC và mọi đơn còn sống trong batch đã bàn giao trở đi.
  handed_over?: boolean
  // Server tính: chặng suy ra, loại trừ nhau (FILES_MISSING / FILES_READY / PRINTED /
  // CUT / QC_PASSED / PACKED / HANDED_OFF / SHIPPED / DELIVERED / CLOSED / NO_ITEMS) —
  // xem utils/batchStages.ts. API cũ không trả.
  stage?: string
  // Batch trễ: giữ sản phẩm của đơn trễ (API tính). Không có = không trễ.
  deadline?: DeadlineInfo
  // Số tấm NVL batch cần: ⌈Σ SL / định mức⌉ theo định mức của từng cặp SKU – NVL
  // (khai, chưa khai thì ước tính theo kích thước), server tính từ các phần còn
  // sống. null = có phần chưa có định mức → không có con số để nói.
  material_units?: number | null
  // Một batch = một tấm, phẳng. Lớp batch mẹ/con (18–24/09/2026) đã bỏ theo
  // yêu cầu khách; các batch con cũ giờ là batch thường (giữ nguyên mã).
  // Print/Cut links attached to the whole batch (entered once, shared by designs).
  links?: BatchLink[]
  // Nơi sản xuất ("BG" / "HN", utils/productionSite.ts). Batch cũ đều là BG; API
  // cũ không trả thì coi như BG.
  production_site?: string
}

/** PATCH /api/batches/production-site — chuyển nơi sản xuất một hoặc nhiều batch (admin). */
export interface SetBatchProductionSiteInput {
  batch_ids: number[]
  production_site: string
}

export interface SetBatchProductionSiteResult {
  /** Số batch đã đổi nơi. */
  updated: number
  production_site: string
  /** Số đơn giờ có phần ở cả hai nơi (đơn nhiều chất liệu) — > 0 thì cảnh báo. */
  split_orders: number
}

export interface BatchLink {
  id: number
  batch_id: number
  kind: BatchLinkKind
  url: string
  updated_by_id?: number | null
  updated_by?: User | null
  link_updated_at?: string
}

/** Huỷ batch: lý do bắt buộc (≤60 ký tự), route mặc định PRODUCTION. */
export interface ScrapBatchInput {
  reason: string
  route?: 'PRODUCTION' | 'DESIGN'
}

/** Kết quả một lần huỷ batch — đủ để trạm hiện một dòng tóm tắt. */
export interface ScrapBatchResult {
  /** Mã batch đã huỷ. */
  batch_codes: string[]
  scrapped_parts: number
  item_ids: number[]
  /** Số batch anh em bị hạ khỏi "đã QC" vì sản phẩm combo chưa còn nguyên vẹn. */
  unqced_parts: number
  route: 'PRODUCTION' | 'DESIGN'
  note?: Note | null
}

/** Bỏ khỏi batch: id các PHẦN (BatchItem.id — `id` của items[] ở chi tiết batch). */
export interface RemoveBatchItemsInput {
  batch_item_ids: number[]
}

/** Kết quả một lần bỏ mã khỏi batch (anh Kiên 01/12). */
export interface RemoveBatchItemsResult {
  batch_id: number
  batch_code: string
  removed: number
  batch_item_ids: number[]
  order_item_ids: number[]
  item_codes: string[]
  /** Số sản phẩm (dòng có STT) còn lại trong batch. */
  remaining: number
  /** Batch đã có link in / link cắt — bộ file dựng cho danh sách cũ, phải nộp lại. */
  production_files_stale: boolean
  warning?: string
}

/** Kết quả hạ QC (bấm nhầm) — không huỷ tấm nào, chỉ mở lại cổng QC. */
export interface QcUndoResult {
  item_id: number
  item_code: string
  /** Số phần NVL được hạ từ "đã QC" về "đã cắt". */
  parts: number
  internal_status: InternalStatus
}

export interface CreateBatchResult {
  // Mỗi tấm là một batch phẳng: `batches` là toàn bộ batch vừa tạo theo thứ tự
  // tấm; `batch` là batch đầu tiên (server giữ cho client cũ).
  batches: Batch[]
  batch: Batch
  skipped_item_ids: number[]
}

// ---- QC --------------------------------------------------------------------

export interface QcScanBatch {
  batch_item_id: number
  /** Id nội bộ của batch — chỉ để dựng link /batches/:id; API cũ không có. */
  batch_id?: number
  batch_code: string
  material_code: string
  status: InternalStatus
  /** Lần sản xuất của phần này (1 = lần đầu, 2 = làm lại lần 1…). */
  attempt?: number
  /**
   * Phần đã bị huỷ (QC fail / huỷ batch): chỉ còn là lịch sử, không QC được và
   * không tính là "sẵn sàng" dù status vẫn ghi Đã cắt. API cũ không có cờ này
   * nên trạm từng mở PASS cho tấm đã vứt đi — thợ bấm rồi mới văng lỗi.
   */
  scrapped?: boolean
  /** Lý do huỷ (mã lỗi QC như PRINT_WRONG, hoặc câu người huỷ batch gõ). */
  scrap_reason?: string
}

// Kết quả QC fail: note đã mở + hệ thống đã làm gì với sản phẩm.
export interface QcFailResult {
  note: Note
  scrapped_batch_item_id?: number
  batch_code?: string
  material_name?: string
  // PRODUCTION = chờ gom vào batch làm lại; DESIGN = chờ sửa file rồi mới batch lại.
  route: 'PRODUCTION' | 'DESIGN'
  attempt: number
}

// ---- Kết quả QC theo đơn -----------------------------------------------------

/** PASSED = đã QC đạt · REWORK = QC fail, đang làm lại · WAITING = chưa tới lượt QC. */
export type QcItemStatus = 'PASSED' | 'REWORK' | 'WAITING'
/** DONE = mọi sản phẩm đã đạt (sẵn sàng đóng gói) · PARTIAL = đạt một phần · NONE = chưa cái nào. */
export type QcOrderStatus = 'DONE' | 'PARTIAL' | 'NONE'

export interface QcResultItem {
  item_id: number
  internal_code: string
  sku_code: string
  product_name?: string
  quantity: number
  internal_status: InternalStatus
  qc_status: QcItemStatus
  rework_count: number
  mockup_url?: string
  last_result?: QcResult
  last_defect?: string
  last_note?: string
  last_checked_at?: string
  last_checked_by?: string
}

export interface QcResultOrder {
  order_id: number
  internal_code: string
  store_order_id: string
  seller_name?: string
  order_date?: string
  daily_seq?: number
  created_at: string
  status: QcOrderStatus
  total_items: number
  passed_items: number
  rework_items: number
  waiting_items: number
  items: QcResultItem[]
  // Nửa sau vòng đời đơn. Màn "Chờ gửi hàng" và "Hành trình đơn hàng" cùng dựng
  // trên endpoint này, nên cần biết đơn đã gửi cho THE chưa và kiện đang ở đâu.
  seller_status?: SellerStatus
  handed_over?: boolean
  tracking_number?: string
  tracking_status?: TrackingStatus
  // Giỏ chờ đang giữ hàng của đơn (đơn nhiều sản phẩm chưa đủ). Không có = không nằm giỏ.
  basket_number?: number
  // Label đã tạo trên THE (rỗng = chưa có). Tạo label và Xuất kho là hai bước riêng.
  the_tracking?: string
  the_last_mile?: string
  // Mã label cũ THE đã huỷ: đơn phải tạo label mới rồi mới xuất kho được.
  the_cancelled?: string
  // Label mua ở hãng ngoài, nhập bằng Excel ở Hành trình đơn hàng (rỗng = chưa có).
  external_label_url?: string
  // Đơn vị gửi của đơn (ChannelView) — màn Chờ gửi hàng hiện chip + lọc theo nó.
  shipping_channel_id?: number | null
  shipping_channel_name?: string
  shipping_channel_color?: string
  shipping_channel_explicit?: boolean
  channel_unknown?: boolean
  // SKU của đơn chưa có mã HS (cả SKU lẫn SKU cha đều trống): "Tạo label THE" sẽ
  // từ chối đơn tới khi khai (#6312). Chỉ có ở đơn chưa có label THE.
  missing_hs?: string[]
  // Dịch vụ THE "Tạo label THE" sẽ chọn theo loại hàng (PCU/SPU…) và lý do; chỉ có
  // khi kết nối THE đang bật và đơn chưa có label THE (#7783).
  the_service?: string
  the_service_reason?: string
}

// Quét MÃ ĐƠN ở trạm QC: đơn kèm trạng thái QC từng sản phẩm bên trong, để nhìn
// tổng thể rồi mở từng sản phẩm mà QC. order_note = ghi chú của đơn (nếu có).
export interface QcOrderScan extends QcResultOrder {
  order_note?: string
}

export interface QcResultSummary {
  orders: number
  orders_done: number
  orders_partial: number
  orders_none: number
  items_passed: number
  items_waiting: number
  items_rework: number
}

export interface QcResultsPayload {
  orders: QcResultOrder[]
  summary: QcResultSummary
}

export interface QcScanResult {
  item_id: number
  item_code: string
  order_id: number
  order_code: string
  store_order_id: string
  order_note?: string
  sku_code: string
  quantity?: number
  material_name?: string
  material_description?: string
  qc_description?: string
  sku_description?: string
  sku_product_name?: string
  image_code?: string
  engrave_text?: string
  design_url?: string
  back_design_url?: string
  mockup_url: string
  /**
   * API path to our own cached, screen-sized copy of mockup_url. The station
   * renders this; mockup_url stays the "open in a new tab" link so anyone who
   * needs the seller's full-resolution original still gets it. Empty when the
   * thumbnail cache is off or the item has no mockup.
   */
  mockup_thumb_url?: string
  print_file_url?: string
  cut_file_url?: string
  internal_status: InternalStatus
  batches: QcScanBatch[]
}

// ---- Packing ---------------------------------------------------------------

export interface PackingLine {
  order_item_id: number
  item_code: string
  sku_code: string
  expected: number
  scanned: number
}

export interface PackingResult {
  package_id: number
  package_code: string
  order_id: number
  order_code: string
  fully_packed: boolean
  status?: PackageStatus
  lines: PackingLine[]
}

// ---- Handoffs --------------------------------------------------------------

export interface Handoff {
  id: number
  code: string
  order_id?: number
  package_id?: number
  status: HandoffStatus
  tracking_number?: string
  label_url?: string
  box_type?: string
  weight_grams?: number
  handed_off_at?: string
  created_at?: string
}

// ---- Notes -----------------------------------------------------------------

export interface Note {
  id: number
  title: string
  body?: string
  reason_code?: string
  severity: NoteSeverity
  status: NoteStatus
  is_required_attention: boolean
  entity_type?: EntityType
  entity_id?: number
  owner_role?: Role
  due_date?: string
  created_at?: string
  updated_at?: string
}

// ---- Seller view -----------------------------------------------------------

export interface SellerOrderItem {
  // Line-item id the backend assigns (same value as the internal OrderItem.id).
  // Required to target a single product for per-item cancellation — SKU/name are
  // not unique within an order (an order can hold the same SKU several times).
  id?: number
  // Some backend serializers expose the FK-style name instead of `id`.
  // Accept it during the API transition, but the UI still requires one of the
  // two values before it offers a per-item cancellation action.
  item_id?: number
  sku_code: string
  // Tên sản phẩm lấy từ SKU master data.
  product_name?: string
  quantity: number
  mockup_url?: string
  // Per-item cancellation state. Absent/NONE = active. SELLER_CANCELLED/APPROVED
  // = the product was removed from the order; REQUESTED = a removal is waiting on
  // ops to approve. Mirrors the order-level cancellation lifecycle.
  cancellation_status?: CancellationStatus
  // Quyền huỷ tính theo tiến độ của CHÍNH dòng này: một sản phẩm chưa động tới
  // trong đơn đã sản xuất một phần vẫn được huỷ thẳng.
  can_cancel?: boolean
  can_request_cancellation?: boolean
  cancel_will_bill?: boolean
  cancel_stage?: CancelStage
  cancel_billable?: boolean
}

export interface SellerOrder {
  id: number
  internal_code: string
  store_order_id: string
  store_order_dup?: boolean
  store_name?: string
  // Cột "Account" seller tự điền trong file tải đơn lên.
  account?: string
  status: SellerStatus
  review_status: ReviewStatus
  cancellation_status: CancellationStatus
  review_note?: string
  // Đúng một trong hai được bật: huỷ thẳng (chưa sản xuất, không mất tiền) hoặc
  // gửi yêu cầu để vận hành duyệt (đã sản xuất → vẫn tính tiền).
  can_cancel: boolean
  can_request_cancellation: boolean
  // Đơn ĐANG đứng ở đâu, và huỷ từ đây có bị tính tiền không — dùng để cảnh báo
  // trước khi bấm.
  current_stage?: CancelStage
  cancel_will_bill?: boolean
  // Giai đoạn + quyết định tính tiền đã ghi lại của lần huỷ THỰC SỰ xảy ra.
  cancel_stage?: CancelStage
  cancel_billable?: boolean
  // Hồ sơ của lần huỷ đã xảy ra: seller xin gì, vận hành trả lời gì, lúc nào.
  // Seller còn bị tính tiền cho đơn đã huỷ thì phải đọc được lý do trên màn hình.
  cancellation_reason?: string
  cancellation_resolution_note?: string
  cancellation_requested_at?: string | null
  cancellation_resolved_at?: string | null
  item_count: number
  created_at: string
  // Tóm tắt "đơn này gồm gì" để in cạnh mã đơn ở danh sách: mỗi SKU một dòng,
  // cộng dồn số lượng, bỏ sản phẩm đã huỷ.
  skus?: { sku_code: string; quantity: number }[]
  items?: SellerOrderItem[]
  // Vận chuyển: seller up đơn thì được biết kiện hàng đang ở đâu. Trạng thái chỉ
  // xuất hiện khi thực sự có kiện — backend bỏ hẳn NONE để "chưa có mã vận đơn"
  // không bị hiểu nhầm là một trạng thái vận chuyển.
  tracking_number?: string
  tracking_status?: TrackingStatus
  tracking_detail?: string
  tracking_location?: string
  tracking_updated_at?: string | null
  // Người nhận — dữ liệu do CHÍNH seller up lên nên trả về nguyên vẹn (khác khối
  // tracking ở trên, vốn phải giấu tên đối tác vận chuyển). Backend chỉ gắn khối
  // này vào endpoint CHI TIẾT, không gắn vào list: bảng danh sách không hiện địa
  // chỉ nên gửi kèm 20 lần là phí payload.
  shipping_name?: string
  shipping_address1?: string
  shipping_address2?: string
  shipping_city?: string
  shipping_province?: string
  shipping_zip?: string
  shipping_country?: string
  shipping_phone?: string
  note?: string
}

/**
 * Một mốc trong lịch sử đơn hàng của seller. `kind` cho biết đọc from/to bằng bộ
 * nhãn nào — REVIEW_STATUS hay SELLER_STATUS — vì hai hệ thống con ghi lịch sử
 * bằng hai bộ enum khác nhau. `actor` là VAI TRÒ, không bao giờ là tên người:
 * seller được biết "phía nào làm", không phải danh tính nhân viên xưởng.
 */
export interface SellerOrderHistoryEvent {
  at: string
  kind: 'review' | 'production'
  from_status?: string
  to_status?: string
  actor: 'seller' | 'ops' | 'system'
  note?: string
}

// ---- Order review (intake) -------------------------------------------------

export interface ReviewIssue {
  item_id?: number
  item_code?: string
  sku_code?: string
  field: string
  severity: 'BLOCKER' | 'WARNING'
  code: string
  message: string
}

export interface ReviewOrderDetail {
  order: Order
  issues: ReviewIssue[]
}

// ---- Audit -----------------------------------------------------------------

/** Một khâu trong GET /api/orders/:id/timeline và /api/batches/:id/timeline. */
export interface TimelineStep {
  key: string
  /** RFC3339; null = chưa xong (hoặc không có lịch sử để biết). */
  at: string | null
  by_id?: number
  by_name?: string
}
export interface Timeline {
  entity_id: number
  steps: TimelineStep[]
}

export interface AuditLog {
  action: string
  actor_email: string
  summary: string
  entity_type?: string
  entity_id?: number
  created_at: string
}

// ---- Generic list params ---------------------------------------------------

export interface ListParams {
  page?: number
  page_size?: number
  [key: string]: string | number | boolean | undefined
}

export interface ListResult<T> {
  data: T[]
  meta?: ApiMeta
}

// ---- Giỏ chờ ----------------------------------------------------------------
// OPEN = đang gom (còn SP chưa QC đạt) · FULL = đủ (chỉ thoáng qua: sản phẩm cuối QC đạt là giỏ tự xoá) ·
// CANCELLED = đơn / mọi SP đã huỷ, bỏ hàng ra rồi xoá giỏ.
export type BasketStatus = 'OPEN' | 'FULL' | 'CANCELLED'

export interface Basket {
  id: number
  number: number
  code: string // mã trên tem giỏ, vd "GIO-37"
  status: BasketStatus
  order_id: number
  order_code: string
  store_order_id: string
  seller_name?: string
  total_items: number
  passed_items: number
  total_qty: number
  created_at: string
  released_at?: string
  release_note?: string
  items: QcResultItem[]
}

export interface BasketForOrder {
  order_id: number
  total_items: number
  passed_items: number
  basket: Basket | null
  needs_basket: boolean
}

export interface BasketLookup {
  basket: Basket | null
  order?: QcResultOrder
  needs_basket: boolean
  message?: string
}

// ---- Chuyển sang hoàn thiện (anh Kiên 21/12/2026) ---------------------------
/** Một dòng của trạm: món còn ở khu cắt, hoặc món vừa chuyển. */
export interface FinishingRow {
  item_id: number
  item_code: string
  order_id: number
  order_code: string
  store_order_id: string
  sku_code: string
  quantity: number
  production_site: string
  /** Lần gần nhất sản phẩm cắt xong (không rõ thì thiếu). */
  cut_at?: string | null
  transferred_at?: string | null
  transferred_by?: string
}

/** GET /api/finishing */
export interface FinishingBoard {
  waiting_at_cut: FinishingRow[]
  transferred_today: FinishingRow[]
  truncated: boolean
}

/** POST /api/finishing/scan — quét thành công. */
export interface FinishingScanResult {
  item_id: number
  item_code: string
  order_id: number
  order_code: string
  store_order_id: string
  sku_code: string
  quantity: number
  production_site: string
  transferred_at: string
  transferred_by: string
}
