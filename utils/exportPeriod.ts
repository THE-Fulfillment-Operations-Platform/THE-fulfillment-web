// Kỳ của ô "Đã xuất kho" ở Tổng quan (anh Kiên 02/12: "QC xong chưa hẳn đã là xong
// mà phải là xk sang THE").
//
// Các ô chặng đếm hàng ĐANG nằm trong xưởng lúc này. Hàng đã xuất kho thì rời xưởng,
// nên đếm dồn "mọi thứ từng xuất kho" sẽ tăng mãi (prod 02/12: 13.095 sản phẩm) và
// không nói lên gì. Ô "Đã xuất kho" vì thế đếm theo KỲ: hôm nay (mặc định), 7 ngày
// hoặc 30 ngày gần nhất, tính tới hết hôm nay.
//
// Ngày là NGÀY GIỜ VIỆT NAM (giờ xưởng), không phải giờ máy: máy đặt múi khác vẫn ra
// đúng "hôm nay" của xưởng. Khoảng gửi API là NGÀY TRƠN `yyyy-mm-dd`, NỬA MỞ
// [from, ngày sau to): API đọc ngày trơn là 00:00 giờ xưởng (handlers.parseTimeBound)
// và lọc `>= handed_over_from`, `< handed_over_to` trên orders.handed_over_at.
// Trên URL (/orders, /batches ?handed_from=&handed_to=) hai đầu là ngày ĐÃ CHỌN, gồm
// cả ngày cuối — như ô "Đến ngày".

export const WORKSHOP_TIME_ZONE = 'Asia/Ho_Chi_Minh'

export type ExportPeriod = 'today' | '7d' | '30d'

export interface ExportPeriodMeta {
  value: ExportPeriod
  /** Chữ trên nút chọn kỳ. */
  label: string
  /** Số ngày, tính cả hôm nay. */
  days: number
  /** Chữ ngắn dưới số của ô (vd "hôm nay", "7 ngày qua"). */
  hint: string
}

export const EXPORT_PERIODS: ExportPeriodMeta[] = [
  { value: 'today', label: 'Hôm nay', days: 1, hint: 'hôm nay' },
  { value: '7d', label: '7 ngày', days: 7, hint: '7 ngày qua' },
  { value: '30d', label: '30 ngày', days: 30, hint: '30 ngày qua' },
]

export const DEFAULT_EXPORT_PERIOD: ExportPeriod = 'today'

export function exportPeriodMeta(p: ExportPeriod): ExportPeriodMeta {
  return EXPORT_PERIODS.find((x) => x.value === p) ?? EXPORT_PERIODS[0]
}

/** Giá trị ?xk= trên URL Tổng quan → kỳ; lạ / thiếu = hôm nay. */
export function exportPeriodFromQuery(v: unknown): ExportPeriod {
  const s = Array.isArray(v) ? v[0] : v
  return EXPORT_PERIODS.some((x) => x.value === s) ? (s as ExportPeriod) : DEFAULT_EXPORT_PERIOD
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Ngày có thật `yyyy-mm-dd` không (30/02 = không). */
export function isYmd(v: unknown): v is string {
  if (typeof v !== 'string') return false
  const m = v.match(YMD_RE)
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
}

/** Ngày `yyyy-mm-dd` cộng n ngày theo LỊCH (UTC thuần, không dính múi giờ máy). */
export function addDays(ymd: string, n: number): string {
  const m = ymd.match(YMD_RE)
  if (!m) return ymd
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n))
  return d.toISOString().slice(0, 10)
}

/** Hôm nay theo giờ xưởng (VN), `yyyy-mm-dd`. */
export function workshopToday(now: Date = new Date()): string {
  // en-CA in ngày dạng yyyy-mm-dd; timeZone cố định nên không phụ thuộc múi giờ máy.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: WORKSHOP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** Khoảng ngày (gồm cả hai đầu, ngày VN) của một kỳ, tính tới hết hôm nay. */
export function exportPeriodRange(p: ExportPeriod, now: Date = new Date()): { from: string; to: string } {
  const to = workshopToday(now)
  return { from: addDays(to, 1 - exportPeriodMeta(p).days), to }
}

/**
 * Hai đầu ngày đã chọn (gồm cả ngày cuối) → tham số API nửa mở: ngày trơn, cận trên
 * là ngày KẾ TIẾP. Đầu nào trống / sai dạng thì không gửi đầu đó.
 */
export function handedOverParams(from?: string, to?: string): { handed_over_from?: string; handed_over_to?: string } {
  return {
    handed_over_from: isYmd(from) ? from : undefined,
    handed_over_to: isYmd(to) ? addDays(to, 1) : undefined,
  }
}

/** ?handed_from=&handed_to= trên URL → hai đầu hợp lệ (đầu sai dạng bị bỏ); null = không có. */
export function handedRangeFromQuery(q: Record<string, unknown>): { from: string; to: string } | null {
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v)
  const from = isYmd(one(q.handed_from)) ? (one(q.handed_from) as string) : ''
  const to = isYmd(one(q.handed_to)) ? (one(q.handed_to) as string) : ''
  if (!from && !to) return null
  // Khoảng ngược (từ > đến): đổi chỗ thay vì trả về danh sách rỗng khó hiểu.
  return from && to && from > to ? { from: to, to: from } : { from, to }
}

/**
 * Chữ của khoảng xuất kho: "02/12/2026", "26/11/2026 – 02/12/2026", "từ 26/11/2026".
 * short = bỏ năm ("02/12", "26/11 – 02/12") cho chỗ chật trên điện thoại.
 */
export function handedRangeLabel(from?: string, to?: string, short = false): string {
  const dmy = (ymd: string) => {
    const m = ymd.match(YMD_RE)
    if (!m) return ymd
    return short ? `${m[3]}/${m[2]}` : `${m[3]}/${m[2]}/${m[1]}`
  }
  if (from && to) return from === to ? dmy(from) : `${dmy(from)} – ${dmy(to)}`
  if (from) return `từ ${dmy(from)}`
  if (to) return `tới hết ${dmy(to)}`
  return ''
}
