// Nơi sản xuất (xưởng) của batch — anh Kiên 08/12: đẩy một số batch sang xưởng thứ
// hai chạy hàng cùng, xưởng đó chỉ thấy batch của mình. Nơi gắn trên BATCH (một
// batch = một tấm, in/cắt ở một chỗ); đơn đi theo batch. Batch cũ đều là BG.
//
// Danh sách cố định, khớp API. Thêm xưởng = thêm một dòng ở đây và ở API.
import type { Role } from '~/types'

export type ProductionSiteCode = 'BG' | 'HN'

export interface ProductionSite {
  code: ProductionSiteCode
  name: string
}

export const PRODUCTION_SITES: ProductionSite[] = [
  { code: 'BG', name: 'Bắc Giang' },
  { code: 'HN', name: 'Hà Nội' },
]

/** Nơi mặc định: mọi batch có từ trước đều là BG. */
export const DEFAULT_PRODUCTION_SITE: ProductionSiteCode = 'BG'

export function isProductionSite(v: unknown): v is ProductionSiteCode {
  return typeof v === 'string' && PRODUCTION_SITES.some((s) => s.code === v)
}

/** "Bắc Giang" / "Hà Nội"; mã lạ (API mới hơn web) trả nguyên mã; trống = BG. */
export function productionSiteName(code?: string | null): string {
  const c = code || DEFAULT_PRODUCTION_SITE
  return PRODUCTION_SITES.find((s) => s.code === c)?.name ?? c
}

/** Màu nhãn: BG (nơi mặc định) nhạt, nơi khác nổi hẳn lên để liếc là thấy. */
export function productionSiteBadgeClass(code?: string | null): string {
  return (code || DEFAULT_PRODUCTION_SITE) === DEFAULT_PRODUCTION_SITE
    ? 'bg-muted text-muted-foreground'
    : 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300'
}

/** Lựa chọn cho ô lọc: '' = mọi nơi. */
export function productionSiteFilterOptions(): { value: string; label: string }[] {
  return [
    { value: '', label: 'Tất cả nơi SX' },
    ...PRODUCTION_SITES.map((s) => ({ value: s.code, label: `${s.name} (${s.code})` })),
  ]
}

/**
 * Vai trò không gán được nơi sản xuất (API trả 400): OWNER / ADMIN / Kỹ thuật viên
 * quản trị cả hệ thống, Seller ở cổng seller riêng.
 */
export const SITE_LOCKED_ROLES: Role[] = ['OWNER', 'ADMIN', 'TECHNICIAN', 'SELLER']

export function roleCanHaveSite(role: Role): boolean {
  return !SITE_LOCKED_ROLES.includes(role)
}
