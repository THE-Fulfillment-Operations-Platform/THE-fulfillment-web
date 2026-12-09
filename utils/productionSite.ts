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

// ---- Nơi sản xuất của ĐƠN (Nghĩa 09/12, #12870: "BG vẫn phải hiện") -----------
// Đơn không lưu nơi: API suy từ batch đang giữ các phần CÒN SỐNG của đơn (dòng chưa
// huỷ, phần chưa huỷ ở QC, batch chưa xoá) — Order.production_site 'BG' / 'HN' /
// 'SPLIT'; đơn không có phần nào đang ở batch (chưa vào batch, hoặc mọi phần / mọi
// dòng đã huỷ) tính là BG. Cùng định nghĩa với chặn xuất kho
// "đơn tách 2 nơi".

/** Đơn còn phần sống ở từ hai nơi ("tách 2 nơi") — giá trị production_site của đơn. */
export const ORDER_SITE_SPLIT = 'SPLIT'

/**
 * Nhãn đơn tách 2 nơi: cảnh báo (cần admin gom về một nơi trước khi xuất kho), nên
 * VIỀN hổ phách + icon + chữ "BG + HN" — không chỉ dựa vào màu (skill
 * mau-nhan-trang-thai, WCAG 1.4.1). Khác nhãn ưu tiên "Cao" (nền cam ĐẶC, TONE.cut)
 * và nhãn "Làm lại ×N" (nền hổ phách, không viền, không icon). Viền amber-600 trên
 * nền trắng 3,2:1, chữ amber-800 trên amber-50 6,8:1 (Tailwind 3.4).
 */
export const ORDER_SITE_SPLIT_CLASS =
  'border border-amber-600 bg-amber-50 text-amber-800 dark:border-amber-400/70 dark:bg-amber-400/10 dark:text-amber-200'

export interface OrderSiteBadge {
  text: string
  title: string
  classes: string
  /** Đơn tách 2 nơi — template thêm icon cảnh báo. */
  split: boolean
}

/**
 * Nhãn nơi cạnh mã đơn (màn Đơn hàng / Sản phẩm, chi tiết đơn): mọi đơn đều có nhãn.
 *  - BG (gồm đơn không có phần nào đang ở batch): xám, y màu cột Nơi SX màn Batch;
 *  - HN: hồng, y màn Batch;
 *  - tách 2 nơi: "BG + HN" (đúng các nơi API trả), viền cảnh báo + icon.
 * API chưa trả nơi (bản cũ, hoặc danh sách không xin with_site) → null, không đoán.
 */
export function orderSiteBadge(
  order: { production_site?: string | null; production_sites?: string[] | null } | null | undefined,
): OrderSiteBadge | null {
  const site = order?.production_site
  if (!site) return null
  const sites = order?.production_sites ?? []
  if (site === ORDER_SITE_SPLIT) {
    const parts = sites.length >= 2 ? sites : PRODUCTION_SITES.map((s) => s.code)
    return {
      text: parts.join(' + '),
      title: `Đơn tách ${parts.length} nơi: còn phần ở ${parts.map(productionSiteName).join(' và ')} — admin gom về một nơi rồi mới xuất kho được`,
      classes: ORDER_SITE_SPLIT_CLASS,
      split: true,
    }
  }
  return {
    text: site,
    // production_sites rỗng: chưa vào batch, hoặc mọi phần đã huỷ ở QC / mọi dòng đã
    // huỷ — câu phải đúng cho cả ba, không nói "chưa vào batch".
    title: sites.length
      ? `Nơi sản xuất của đơn: ${productionSiteName(site)}`
      : `Không có phần nào đang ở batch — tính là ${productionSiteName(site)}`,
    classes: productionSiteBadgeClass(site),
    split: false,
  }
}

/** Ô lọc "Nơi SX" màn Đơn hàng / Sản phẩm (?production_site=): '' = mọi nơi. */
export function orderSiteFilterOptions(): { value: string; label: string }[] {
  return [
    ...productionSiteFilterOptions(),
    { value: ORDER_SITE_SPLIT, label: `Tách 2 nơi (${PRODUCTION_SITES.map((s) => s.code).join(' + ')})` },
  ]
}

export interface PartSiteBadge {
  text: string
  title: string
  classes: string
  /** Tài khoản bị giới hạn đang xem phần của nơi KHÁC: không mở được batch đó (API 404). */
  foreign: boolean
}

/**
 * Nhãn nơi cho MỘT phần batch của sản phẩm (chi tiết đơn, cột Batch màn Đơn hàng):
 *  - tài khoản bị giới hạn nơi (`viewerSite` khác rỗng): phần ở nơi KHÁC nơi mình →
 *    "Xưởng BG" — để người xưởng HN biết phần đó không phải việc của họ;
 *  - tài khoản không giới hạn: phần ở nơi khác BG → tên nơi ("Hà Nội"); phần BG để
 *    như cũ (null).
 * `always` (chi tiết đơn, Nghĩa 09/12 #12870 "BG vẫn phải hiện"): phần ở nơi của
 * chính mình / phần BG cũng có nhãn tên nơi ("Bắc Giang"), không chỉ ngoại lệ.
 * Phần chưa kèm batch / API cũ chưa có production_site → null, không đoán.
 */
export function partSiteBadge(
  partSite: string | null | undefined,
  viewerSite: string | null | undefined,
  opts: { always?: boolean } = {},
): PartSiteBadge | null {
  if (!partSite) return null
  if (viewerSite && partSite !== viewerSite) {
    return {
      text: `Xưởng ${partSite}`,
      title: `Phần này sản xuất ở xưởng ${productionSiteName(partSite)}, không phải việc của xưởng ${productionSiteName(viewerSite)}`,
      classes: productionSiteBadgeClass(partSite),
      foreign: true,
    }
  }
  // Còn lại: phần ở nơi của chính tài khoản bị giới hạn, hoặc tài khoản không giới
  // hạn — phần BG là "bình thường", chỉ hiện khi `always`.
  const usual = viewerSite ? true : partSite === DEFAULT_PRODUCTION_SITE
  if (usual && !opts.always) return null
  return {
    text: productionSiteName(partSite),
    title: `Nơi sản xuất của batch này: ${productionSiteName(partSite)}`,
    classes: productionSiteBadgeClass(partSite),
    foreign: false,
  }
}

/**
 * Vai trò không gán được nơi sản xuất (API trả 400): OWNER / ADMIN / Kỹ thuật viên
 * quản trị cả hệ thống, Seller ở cổng seller riêng.
 */
export const SITE_LOCKED_ROLES: Role[] = ['OWNER', 'ADMIN', 'TECHNICIAN', 'SELLER']

export function roleCanHaveSite(role: Role): boolean {
  return !SITE_LOCKED_ROLES.includes(role)
}
