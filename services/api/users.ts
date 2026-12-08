import { apiGet, apiPost, apiPut, apiDelete } from '../http'
import type { User, Role, AuditLog, ListParams, PermissionCatalog, RolePermission } from '~/types'

export interface UserInput {
  email: string
  password: string
  full_name: string
  role: Role
  seller_id?: number
  is_active?: boolean
  /** Quyền tick riêng; null = theo mặc định của vai trò. Bỏ trống = không đổi. */
  permissions?: string[] | null
  /**
   * Nơi sản xuất ("BG" / "HN"): tài khoản chỉ thấy batch, đơn, QC, xuất kho của nơi
   * đó. "" = không giới hạn. Bỏ trống (không gửi) = không đổi. API từ chối nơi khác
   * rỗng cho OWNER / ADMIN / Kỹ thuật viên / Seller.
   */
  production_site?: string
  /**
   * Xác nhận dùng lại một tài khoản ĐÃ XOÁ đang giữ email này. Thiếu cờ thì
   * backend từ chối với code USER_DELETED_EMAIL kèm tên tài khoản cũ, để người
   * dùng biết mình sắp nhận lại lịch sử công việc của ai trước khi đồng ý.
   */
  restore_deleted?: boolean
}

/** Code backend trả khi email trùng một tài khoản đã xoá (cần xác nhận khôi phục). */
export const ERR_USER_DELETED_EMAIL = 'USER_DELETED_EMAIL'

export const usersApi = {
  list: (params?: { page?: number; page_size?: number }) => apiGet<User[]>('/api/users', params),
  get: (id: number | string) => apiGet<User>(`/api/users/${id}`),
  create: (body: UserInput) => apiPost<User>('/api/users', body),
  update: (id: number | string, body: Partial<UserInput>) => apiPut<User>(`/api/users/${id}`, body),
  remove: (id: number | string) => apiDelete<unknown>(`/api/users/${id}`),
  // Các màn tick được + bộ tick mặc định của từng vai trò, cho form người dùng.
  permissionCatalog: () => apiGet<PermissionCatalog>('/api/permission-catalog'),
  // Quyền theo vai trò: đọc / lưu bộ tick của từng vai trò. permissions = null là
  // về bộ gốc có sẵn.
  rolePermissions: () => apiGet<RolePermission[]>('/api/role-permissions'),
  updateRolePermissions: (role: Role, permissions: string[] | null) =>
    apiPut<RolePermission>(`/api/role-permissions/${role}`, { permissions }),
}

export interface AuditListParams extends ListParams {
  page?: number
  page_size?: number
  order?: string
  batch?: string
  actor?: string
  date_from?: string
  date_to?: string
}

export const auditApi = {
  // Audit logs grow fastest of all tables — always page server-side instead of
  // pulling the whole trail into the browser.
  // Tìm phía server: order = mã đơn (nội bộ / mã đơn shop / mã item) → dòng của đơn, item và
  // phần batch của đơn; batch = #103000 hoặc 103000; actor = một phần email/tên;
  // date_from (gồm) / date_to (LOẠI TRỪ) = RFC3339 (utils/dateRange).
  list: (params?: AuditListParams) => apiGet<AuditLog[]>('/api/audit-logs', params),
}
