// Bài tự kiểm Tổng quan (anh Kiên 02/12): kỳ "Đã xuất kho" theo ngày giờ VN
// (utils/exportPeriod) và bảng chặng (utils/dashboardStages) — số trên ô = số dòng
// của danh sách mà ô mở ra, chữ / màu khớp chip của màn đó. Chạy bằng
// `npm run test:dashboard`, script chạy file này dưới nhiều múi giờ máy (TZ=…): kết
// quả phải GIỐNG NHAU ở mọi múi vì ngày là ngày của xưởng, không phải của máy.
import {
  EXPORT_PERIODS,
  addDays,
  exportPeriodFromQuery,
  exportPeriodRange,
  handedOverParams,
  handedRangeFromQuery,
  handedRangeLabel,
  isYmd,
  workshopToday,
} from '../utils/exportPeriod'
import {
  BATCH_IN_WORKSHOP,
  BATCH_RUNNING,
  DASHBOARD_STAGES,
  EXPORTED,
  exportedBatchParams,
  exportedBatchesQuery,
  exportedItemParams,
  exportedOrdersQuery,
} from '../utils/dashboardStages'
import { BATCH_LIFECYCLE, BATCH_LIST_LEGACY, stagesFromQuery } from '../utils/batchStages'
import { batchFilterParams, batchFiltersFromQuery, batchFiltersToQuery, type BatchFilterFields } from '../utils/batchFilters'
import { itemStatusFromQuery, itemStatusParams } from '../utils/itemStatusFilter'
import { INTERNAL_STATUS, SELLER_STATUS } from '../utils/enums'
import { TONE } from '../utils/statusColors'

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
let failures = 0
let passed = 0
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    passed++
    return
  }
  failures++
  console.log(`FAIL [${tz}] ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

// ---- 1. Hôm nay của XƯỞNG (VN, +07), không phải của máy ----------------------------
const Z = (s: string) => new Date(s)
eq('16:59:59.999Z = 23:59:59 VN 01/12', workshopToday(Z('2026-12-01T16:59:59.999Z')), '2026-12-01')
eq('17:00Z = 00:00 VN 02/12', workshopToday(Z('2026-12-01T17:00:00Z')), '2026-12-02')
eq('07:50Z = 14:50 VN', workshopToday(Z('2026-12-02T07:50:00Z')), '2026-12-02')
eq('giao thừa VN', workshopToday(Z('2026-12-31T17:00:00Z')), '2027-01-01')
eq('29/02 năm nhuận VN', workshopToday(Z('2028-02-28T17:30:00Z')), '2028-02-29')

// ---- 2. Kỳ: tính tới hết hôm nay, gồm cả hai đầu ---------------------------------
const now = Z('2026-12-02T07:50:00Z') // 14:50 VN 02/12
eq('hôm nay', exportPeriodRange('today', now), { from: '2026-12-02', to: '2026-12-02' })
eq('7 ngày', exportPeriodRange('7d', now), { from: '2026-11-26', to: '2026-12-02' })
eq('30 ngày', exportPeriodRange('30d', now), { from: '2026-11-03', to: '2026-12-02' })
// 23:30 VN 02/12 (16:30Z): vẫn là 02/12 dù UTC cùng ngày; 00:10 VN 03/12 (17:10Z 02/12) là 03/12.
eq('23:30 VN', exportPeriodRange('today', Z('2026-12-02T16:30:00Z')), { from: '2026-12-02', to: '2026-12-02' })
eq('00:10 VN hôm sau', exportPeriodRange('today', Z('2026-12-02T17:10:00Z')), { from: '2026-12-03', to: '2026-12-03' })
eq('7 ngày qua đầu năm', exportPeriodRange('7d', Z('2027-01-02T01:00:00Z')), { from: '2026-12-27', to: '2027-01-02' })
eq('nhãn kỳ', EXPORT_PERIODS.map((p) => [p.value, p.label, p.days]), [['today', 'Hôm nay', 1], ['7d', '7 ngày', 7], ['30d', '30 ngày', 30]])
eq('?xk= lạ → hôm nay', [exportPeriodFromQuery('7d'), exportPeriodFromQuery(['30d']), exportPeriodFromQuery('x'), exportPeriodFromQuery(undefined)], ['7d', '30d', 'today', 'today'])

// ---- 3. Ngày lịch + tham số API nửa mở --------------------------------------------
eq('addDays cuối năm', addDays('2026-12-31', 1), '2027-01-01')
eq('addDays nhuận', [addDays('2028-02-28', 1), addDays('2028-02-29', 1), addDays('2026-03-01', -1)], ['2028-02-29', '2028-03-01', '2026-02-28'])
eq('addDays lùi 29', addDays('2026-12-02', -29), '2026-11-03')
eq('isYmd', ['2026-12-02', '2026-02-30', '02/12/2026', '', undefined, '2026-12-2'].map(isYmd), [true, false, false, false, false, false])
// API đọc ngày trơn là 00:00 giờ VN và lọc < cận trên: cận trên là NGÀY KẾ TIẾP.
eq('một ngày', handedOverParams('2026-12-02', '2026-12-02'), { handed_over_from: '2026-12-02', handed_over_to: '2026-12-03' })
eq('cuối năm', handedOverParams('2026-12-31', '2026-12-31'), { handed_over_from: '2026-12-31', handed_over_to: '2027-01-01' })
eq('chỉ có từ', handedOverParams('2026-11-26', ''), { handed_over_from: '2026-11-26', handed_over_to: undefined })
eq('trống / sai dạng = không gửi', handedOverParams('', '2026-02-30'), { handed_over_from: undefined, handed_over_to: undefined })

// ---- 4. URL ?handed_from/_to ------------------------------------------------------
eq('URL đủ', handedRangeFromQuery({ handed_from: '2026-11-26', handed_to: '2026-12-02' }), { from: '2026-11-26', to: '2026-12-02' })
eq('URL ngược → đổi chỗ', handedRangeFromQuery({ handed_from: '2026-12-02', handed_to: '2026-11-26' }), { from: '2026-11-26', to: '2026-12-02' })
eq('URL sai dạng bị bỏ', handedRangeFromQuery({ handed_from: '02/12/2026', handed_to: '2026-12-02' }), { from: '', to: '2026-12-02' })
eq('URL không có', handedRangeFromQuery({ status: 'HANDED_OVER' }), null)
eq('URL mảng', handedRangeFromQuery({ handed_from: ['2026-12-02', 'x'], handed_to: ['2026-12-02'] }), { from: '2026-12-02', to: '2026-12-02' })
eq('nhãn', [
  handedRangeLabel('2026-12-02', '2026-12-02'),
  handedRangeLabel('2026-11-26', '2026-12-02'),
  handedRangeLabel('2026-11-26', '2026-12-02', true),
  handedRangeLabel('2026-11-26', ''),
  handedRangeLabel('', ''),
], ['02/12/2026', '26/11/2026 – 02/12/2026', '26/11 – 02/12', 'từ 26/11/2026', ''])

// ---- 5. Ô sản phẩm Đã xuất kho: số trên ô = số dòng màn Đơn hàng mở ra ------------
// Màn Đơn hàng đọc URL ô đưa sang (itemStatusFromQuery + handedRangeFromQuery) rồi gửi
// itemStatusParams + handedOverParams — phải RA ĐÚNG tham số ô đã dùng để đếm.
for (const p of EXPORT_PERIODS) {
  const r = exportPeriodRange(p.value, now)
  const q = exportedOrdersQuery(r)
  const status = itemStatusFromQuery(q.status) ?? []
  const h = handedRangeFromQuery(q)
  const listParams = { ...itemStatusParams(status), ...handedOverParams(h?.from, h?.to) }
  eq(`sản phẩm ${p.value}: ô = danh sách`, listParams, exportedItemParams(r))
}
eq('sản phẩm hôm nay: tham số', exportedItemParams({ from: '2026-12-02', to: '2026-12-02' }), {
  handed_over: true, handed_over_from: '2026-12-02', handed_over_to: '2026-12-03',
})

// ---- 6. Dòng batch Đã xuất kho: số = số dòng màn Batch mở ra ----------------------
// Màn Batch: batchFiltersFromQuery → ô lọc, stagesFromQuery(status) → ?stage=, và
// batchFilterParams → handed_over_from/_to.
const blankBatch = (): BatchFilterFields => ({
  batch_id: '', code: '', store_order: '', seller_id: [], material_id: '', sku: '', priority: '',
  date_from: '', date_to: '', handed_from: '', handed_to: '',
})
for (const p of EXPORT_PERIODS) {
  const r = exportPeriodRange(p.value, now)
  const parsed = batchFiltersFromQuery(exportedBatchesQuery(r))
  const { q: _q, status, ...fields } = parsed
  const f = { ...blankBatch(), ...fields }
  const params = batchFilterParams(f)
  const listParams = {
    stage: stagesFromQuery(status, BATCH_LIST_LEGACY).join(','),
    handed_over_from: params.handed_over_from,
    handed_over_to: params.handed_over_to,
  }
  eq(`batch ${p.value}: dòng = danh sách`, listParams, exportedBatchParams(r))
  // URL của màn Batch ghi lại đúng khoảng (Back từ chi tiết batch vẫn còn lọc).
  eq(`batch ${p.value}: URL giữ khoảng`, [batchFiltersToQuery({ ...f, status }).handed_from, batchFiltersToQuery({ ...f, status }).handed_to], [r.from, r.to])
}
eq('màn Batch bỏ ngày xuất kho sai dạng', batchFiltersFromQuery({ handed_from: '2026-13-01', handed_to: '2026-12-02T10:00' }), { q: '', status: [] })
eq('màn Batch không có ngày xuất kho = không gửi', batchFilterParams(blankBatch()).handed_over_from, undefined)

// ---- 7. Bảng chặng: chữ / màu / ánh xạ batch ---------------------------------------
eq('thứ tự chặng', DASHBOARD_STAGES.map((s) => s.batchStage), ['FILES_MISSING', 'FILES_READY', 'PRINTED', 'CUT', 'QC_PASSED', 'PACKED'])
eq('Tổng batch = mọi chặng còn trong xưởng', BATCH_IN_WORKSHOP, ['FILES_MISSING', 'FILES_READY', 'PRINTED', 'CUT', 'QC_PASSED', 'PACKED'])
eq('Batch đang chạy = chưa QC xong', BATCH_RUNNING, ['FILES_MISSING', 'FILES_READY', 'PRINTED', 'CUT'])
// Dòng batch cùng màu chip của màn Batch (cùng chặng → cùng màu mọi nơi).
eq('màu dòng batch = chip màn Batch', DASHBOARD_STAGES.map((s) => s.tone === BATCH_LIFECYCLE[s.batchStage].classes), DASHBOARD_STAGES.map(() => true))
// Mỗi dòng batch mở /batches?status=<chặng>: màn Batch đọc lại đúng chặng đó.
eq('URL chặng batch đọc lại đúng', DASHBOARD_STAGES.map((s) => stagesFromQuery([s.batchStage], BATCH_LIST_LEGACY)), DASHBOARD_STAGES.map((s) => [s.batchStage]))
// Ô sản phẩm: mỗi ô là một giá trị hợp lệ của ô Trạng thái màn Đơn hàng.
eq('giá trị ô sản phẩm hợp lệ', DASHBOARD_STAGES.map((s) => itemStatusFromQuery(s.value === 'PENDING' ? 'FILES_MISSING' : s.value)), DASHBOARD_STAGES.map((s) => [s.value]))
eq('Đã QC = chip Đã QC', [DASHBOARD_STAGES[4].label, DASHBOARD_STAGES[4].tone], [INTERNAL_STATUS.QC_PASSED.label, INTERNAL_STATUS.QC_PASSED.classes])
eq('Đã QC: chờ xuất kho', DASHBOARD_STAGES[4].hint, 'Chờ xuất kho')
eq('chỉ Đã đóng gói ẩn khi 0', DASHBOARD_STAGES.filter((s) => s.hideWhenEmpty).map((s) => s.batchStage), ['PACKED'])
// Đã xuất kho: màu chip "Đã bàn giao" (đơn và batch), khác mọi ô chặng trong xưởng.
eq('Đã xuất kho = màu Đã bàn giao', [EXPORTED.tone === SELLER_STATUS.HANDED_OFF.classes, EXPORTED.tone === BATCH_LIFECYCLE.HANDED_OFF.classes, EXPORTED.tone === TONE.handed], [true, true, true])
eq('Đã xuất kho khác màu mọi ô chặng', DASHBOARD_STAGES.filter((s) => s.tone === EXPORTED.tone).length, 0)
eq('batch xuất kho = 3 chặng sau QC', EXPORTED.batchStages, ['HANDED_OFF', 'SHIPPED', 'DELIVERED'])
eq('batch xuất kho: chặng "đã xong"', EXPORTED.batchStages.map((s) => BATCH_LIFECYCLE[s].done), [true, true, true])
eq('chặng trong xưởng: "còn việc"', BATCH_IN_WORKSHOP.map((s) => BATCH_LIFECYCLE[s].done), BATCH_IN_WORKSHOP.map(() => false))

console.log(`[${tz}] dashboardStages: ${passed} đạt, ${failures} lỗi`)
if (failures) process.exit(1)
