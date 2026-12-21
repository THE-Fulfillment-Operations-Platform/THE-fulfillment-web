<script setup lang="ts">
import { ordersApi, itemsApi, batchesApi, notesApi, handoffsApi, finishingApi } from '~/services/api'
import type { FinishingSummary } from '~/services/api'
import type { Note, Order } from '~/types'
import { errorMessage } from '~/utils/api-error'
import { formatShort } from '~/utils/format'
import {
  entityTypeLabel,
  reasonCodeLabel,
  orderStatusBadge,
  orderInternalStatus,
} from '~/utils/enums'
import type { BatchLifecycleStage } from '~/utils/batchStages'
import { itemStatusParams, itemStatusQuery } from '~/utils/itemStatusFilter'
import {
  BATCH_IN_WORKSHOP,
  BATCH_RUNNING,
  DASHBOARD_STAGES as STAGES,
  EXPORTED,
  exportedBatchParams,
  exportedBatchesQuery,
  exportedItemParams,
  exportedOrdersQuery,
} from '~/utils/dashboardStages'
import {
  EXPORT_PERIODS,
  exportPeriodFromQuery,
  exportPeriodMeta,
  exportPeriodRange,
  handedRangeLabel,
  type ExportPeriod,
} from '~/utils/exportPeriod'
import { canAccessPath } from '~/utils/navigation'
import { useAuthStore } from '~/stores/auth'
import { useOverdueSummary } from '~/composables/useOverdueSummary'

// Cảnh báo trễ hạn SX (anh Kiên 19/12): khối đỏ đầu Tổng quan, bấm ra danh sách đã lọc.
const { summary: overdue, load: loadOverdue } = useOverdueSummary()

const loading = ref(true)
const error = ref<string | null>(null)

const totalOrders = ref(0)
const attentionCount = ref(0)
const handoffCount = ref(0)
const recentOrders = ref<Order[]>([])
// Dashboard là màn nội bộ nên truyền khâu sản xuất vào; danh sách đơn có kèm
// items (backend preload) nên cuộn được lên cấp đơn mà không cần gọi thêm.
const rowStatus = (o: Order) => orderStatusBadge(o, orderInternalStatus(o.items))
const attentionNotes = ref<Note[]>([])

// Sản phẩm còn trong xưởng theo từng chặng (anh Kiên 01/12, thay ô "Item chờ xử lý"
// chỉ đếm PENDING). Mỗi ô là MỘT giá trị của ô Trạng thái ở màn Đơn hàng / Sản phẩm,
// đếm bằng đúng tham số màn đó gửi (itemStatusParams) và mở màn đó lọc đúng giá trị
// ấy — số trên ô luôn bằng số dòng danh sách. Đếm SẢN PHẨM (dòng), không đếm đơn;
// dòng đã huỷ /api/items tự bỏ. Màu = màu chip trạng thái cùng tên (utils/statusColors).
//
// Khung "Batch theo trạng thái" (anh Kiên 02/12: "chi tiết thêm … như cái trên có cả đã
// có file sx") dùng CHUNG bảng chặng này (utils/dashboardStages) — cùng chữ, cùng màu —
// mỗi chặng ứng với một chặng batch (utils/batchStages ↔ repositories/batch_stage.go
// bên API), đếm bằng /api/batches/stage-counts và mở màn Batch lọc đúng chặng đó, nên
// số khớp ô Trạng thái của màn Batch / Bảng sản xuất.
const STAGE_VALUES = STAGES.map((s) => s.value)
// null = không tải được (lỗi / vai trò không có quyền) — ô hiện "—", không hiện 0 giả.
const stageCounts = ref<Record<string, number | null>>({})
// Tổng còn trong xưởng: MỘT lần đếm với cả các giá trị trên (API OR các token) — đúng
// danh sách ô Tổng mở ra. Các chặng loại trừ nhau nên bằng tổng các ô.
const inWorkshop = ref<number | null>(null)
const visibleStages = computed(() =>
  STAGES.filter((s) => !s.hideWhenEmpty || (stageCounts.value[s.value] ?? 0) > 0),
)
// Batch: số mỗi chặng từ /api/batches/stage-counts (một câu GROUP BY). null = không tải được.
const batchStageCounts = ref<Record<string, number> | null>(null)
const batchCount = (s: BatchLifecycleStage): number | null =>
  batchStageCounts.value ? (batchStageCounts.value[s] ?? 0) : null
const sumBatches = (list: BatchLifecycleStage[]): number | null =>
  batchStageCounts.value ? list.reduce((n, s) => n + (batchStageCounts.value?.[s] ?? 0), 0) : null
// Cùng luật "ẩn khi 0" với ô sản phẩm (chỉ Đã đóng gói), xét theo số BATCH.
const visibleBatchStages = computed(() =>
  STAGES.filter((s) => !s.hideWhenEmpty || (batchCount(s.batchStage) ?? 0) > 0),
)
const batchesInWorkshop = computed(() => sumBatches(BATCH_IN_WORKSHOP))
// "Batch đang chạy" theo chặng (trước 02/12 cộng trạng thái lưu PENDING + PRINTED + CUT,
// lẫn cả batch đã đóng — prod 02/12: 98 so với 66 thật).
const runningBatches = computed(() => sumBatches(BATCH_RUNNING))

// ---- Đã xuất kho (anh Kiên 02/12: "QC xong chưa hẳn đã là xong mà phải là xk sang THE")
// Hàng đã xuất kho thì RỜI xưởng: không phải một chặng "đang nằm" như các ô trên, và
// đếm dồn mọi thứ từng xuất thì tăng mãi. Ô này đếm theo KỲ (hôm nay / 7 / 30 ngày,
// ngày giờ VN — utils/exportPeriod) và KHÔNG cộng vào Tổng còn trong xưởng.
//   - Sản phẩm: dòng (không huỷ) của đơn đã bàn giao THE trong kỳ (orders.handed_over_at).
//   - Batch: batch đã xuất kho HẾT (chặng Đã bàn giao / Đã gửi đi / Đã giao) mà phần còn
//     sống rời xưởng sau cùng trong kỳ. Batch mới xuất một phần vẫn ở "Đã QC".
// Kỳ nằm trên URL (?xk=7d) để bấm ô rồi Back vẫn đúng kỳ đang xem.
const route = useRoute()
const router = useRouter()
const period = ref<ExportPeriod>(exportPeriodFromQuery(route.query.xk))
const periodMeta = computed(() => exportPeriodMeta(period.value))
// Khoảng ngày VN của lần đếm gần nhất (tính lại mỗi lần tải: để qua nửa đêm rồi bấm
// Làm mới là sang ngày mới).
const exportRange = ref(exportPeriodRange(period.value))
const exportedItems = ref<number | null>(null)
const exportedBatches = ref<number | null>(null)
const exportedLoading = ref(false)
let exportSeq = 0

const totalOf = (res: any): number | null => (res ? (res.meta?.total ?? res.data?.length ?? 0) : null)

async function loadExported() {
  const mine = ++exportSeq
  const r = exportPeriodRange(period.value)
  exportRange.value = r
  exportedLoading.value = true
  const [items, batches] = await Promise.allSettled([
    itemsApi.list({ ...exportedItemParams(r), page_size: 1 }),
    batchesApi.list({ ...exportedBatchParams(r), page_size: 1 }),
  ])
  if (mine !== exportSeq) return // bấm kỳ khác trong lúc chờ: lần mới nhất thắng
  exportedItems.value = items.status === 'fulfilled' ? totalOf(items.value) : null
  exportedBatches.value = batches.status === 'fulfilled' ? totalOf(batches.value) : null
  exportedLoading.value = false
}

function setPeriod(p: ExportPeriod) {
  if (p === period.value) return
  period.value = p
  const { xk: _xk, ...rest } = route.query
  void router.replace({ query: p === 'today' ? rest : { ...rest, xk: p } })
  void loadExported()
}

const exportedRangeText = computed(() => handedRangeLabel(exportRange.value.from, exportRange.value.to, true))
// Dòng nhỏ dưới số: "Hôm nay" / "7 ngày qua".
const periodHint = computed(() => periodMeta.value.hint.charAt(0).toUpperCase() + periodMeta.value.hint.slice(1))
// Trong câu giải thích: "hôm nay (02/12)" / "trong 7 ngày qua (26/11 – 02/12)".
const periodPhrase = computed(() =>
  period.value === 'today'
    ? `hôm nay (${exportedRangeText.value})`
    : `trong ${periodMeta.value.hint} (${exportedRangeText.value})`,
)
const exportedTitle = (what: string) =>
  `${what} ${handedRangeLabel(exportRange.value.from, exportRange.value.to)} (giờ VN) — đã rời xưởng, không cộng vào Tổng`

const auth = useAuthStore()
const canOpenOrders = computed(() => canAccessPath(auth.user, '/orders'))
const canOpenBatches = computed(() => canAccessPath(auth.user, '/batches'))
const NuxtLink = resolveComponent('NuxtLink')
const ordersLink = (values: string[]) => ({ path: '/orders', query: { status: itemStatusQuery(values) } })
const exportedOrdersLink = computed(() => ({ path: '/orders', query: exportedOrdersQuery(exportRange.value) }))
const batchesLink = (stages: BatchLifecycleStage[]) => ({ path: '/batches', query: { status: stages.join(',') } })
const exportedBatchesLink = computed(() => ({ path: '/batches', query: exportedBatchesQuery(exportRange.value) }))
// ---- Chuyển hoàn thiện (anh Kiên 22/12) --------------------------------------------
// Khối số của trạm /finishing: món còn ở khu cắt (đỏ khi có món đã cắt quá 4 tiếng),
// số đã chuyển hôm nay; bấm vào mở trạm. Chỉ ai vào được /finishing mới thấy (cùng
// quyền Xem Bảng sản xuất / Quét QC); tài khoản xưởng BG / HN chỉ đếm xưởng mình (API ép).
const canOpenFinishing = computed(() => canAccessPath(auth.user, '/finishing'))
const finishing = ref<FinishingSummary | null>(null)
const finishingFailed = ref(false)
async function loadFinishing() {
  if (!canOpenFinishing.value) return
  try {
    finishing.value = (await finishingApi.summary()).data
    finishingFailed.value = false
  } catch {
    finishing.value = null
    finishingFailed.value = true
  }
}
const finishingStale = computed(() => (finishing.value?.at_cut_stale ?? 0) > 0)

const countText = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('vi-VN'))
const batchRowLink = 'transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'

async function load() {
  loadOverdue()
  loading.value = true
  error.value = null
  try {
    // allSettled: one KPI a role can't access (e.g. handoffs) must not blank the
    // whole dashboard — that widget just shows 0 instead. Every call here asks
    // for meta.total with page_size:1 (or a small page for the two lists) so the
    // dashboard stays a fixed, tiny payload no matter how much data exists.
    const exported = loadExported()
    const fin = loadFinishing()
    const r = await Promise.allSettled([
      ordersApi.list({ page_size: 1 }),
      notesApi.list({ required_attention: true, page_size: 1 }),
      handoffsApi.list({ page_size: 1 }),
      ordersApi.list({ page_size: 8 }),
      notesApi.list({ required_attention: true, page_size: 6 }),
      batchesApi.stageCounts(),
      ...STAGES.map((s) => itemsApi.list({ ...itemStatusParams([s.value]), page_size: 1 })),
      itemsApi.list({ ...itemStatusParams(STAGE_VALUES), page_size: 1 }),
    ])
    const val = <T>(i: number): T | null => (r[i].status === 'fulfilled' ? (r[i] as PromiseFulfilledResult<T>).value : null)
    const orders = val<any>(0), attn = val<any>(1)
    const handoffs = val<any>(2), recent = val<any>(3), attnList = val<any>(4)
    totalOrders.value = orders?.meta?.total ?? orders?.data?.length ?? 0
    attentionCount.value = attn?.meta?.total ?? attn?.data?.length ?? 0
    handoffCount.value = handoffs?.meta?.total ?? handoffs?.data?.length ?? 0
    recentOrders.value = recent?.data ?? []
    attentionNotes.value = attnList?.data ?? []
    batchStageCounts.value = val<any>(5)?.data?.stages ?? null
    const STAGE_AT = 6
    stageCounts.value = Object.fromEntries(STAGES.map((s, i) => [s.value, totalOf(val<any>(STAGE_AT + i))]))
    inWorkshop.value = totalOf(val<any>(STAGE_AT + STAGES.length))
    await exported
    await fin
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div>
    <PageHeader title="Tổng quan" subtitle="Tình hình vận hành xưởng hôm nay">
      <template #actions>
        <button class="btn-secondary" @click="load">
          <UiIcon name="refresh" :size="16" /> Làm mới
        </button>
      </template>
    </PageHeader>

    <div
      v-if="overdue && (overdue.orders_overdue > 0 || overdue.batches_overdue > 0 || overdue.orders_due_soon > 0)"
      class="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
      role="alert"
    >
      <UiIcon name="alert" :size="16" />
      <span class="font-medium">Trễ thời gian SX ({{ overdue.days }} ngày):</span>
      <NuxtLink v-if="canOpenOrders" to="/orders?overdue=overdue" class="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white hover:bg-rose-700">
        {{ overdue.orders_overdue }} đơn trễ
      </NuxtLink>
      <NuxtLink v-if="canOpenBatches" to="/batches?overdue=1" class="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white hover:bg-rose-700">
        {{ overdue.batches_overdue }} batch trễ
      </NuxtLink>
      <NuxtLink
        v-if="overdue.orders_due_soon > 0 && canOpenOrders"
        to="/orders?overdue=due_soon"
        class="rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-white hover:bg-amber-600"
      >
        {{ overdue.orders_due_soon }} đơn sắp trễ (hạn hôm nay)
      </NuxtLink>
    </div>

    <UiStateBlock :loading="loading" :error="error" @retry="load">
      <!-- KPI row -->
      <div class="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <KpiCard label="Tổng đơn hàng" :value="totalOrders" icon="orders" />
        <KpiCard label="Batch đang chạy" :value="countText(runningBatches)" icon="board" />
        <KpiCard label="Cần chú ý" :value="attentionCount" icon="alert" tone="danger" />
        <KpiCard label="Đã bàn giao THE" :value="handoffCount" icon="shipping" tone="success" />
      </div>

      <!-- Sản phẩm còn trong xưởng theo chặng: mỗi ô mở màn Đơn hàng / Sản phẩm lọc đúng chặng đó.
           Ô Đã xuất kho đứng SAU ô Tổng, viền gạch: số theo kỳ, không phải hàng đang nằm trong xưởng. -->
      <div class="card mt-6 p-5">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div class="min-w-0">
            <h3 class="text-sm font-semibold text-foreground">Sản phẩm trong xưởng theo chặng</h3>
            <p v-if="canOpenOrders" class="text-xs text-muted-foreground">Bấm một ô để xem danh sách sản phẩm</p>
          </div>
          <!-- Kỳ của ô Đã xuất kho (cả ô này lẫn dòng Đã xuất kho của khung Batch). Nhóm nút
               bật/tắt (aria-pressed) như tab của màn Hành trình. -->
          <div class="flex items-center gap-2">
            <span id="xk-period-label" class="text-xs font-medium text-muted-foreground">Xuất kho</span>
            <div role="group" aria-labelledby="xk-period-label" class="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              <button
                v-for="p in EXPORT_PERIODS"
                :key="p.value"
                type="button"
                :aria-pressed="period === p.value"
                class="whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
                :class="period === p.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
                @click="setPeriod(p.value)"
              >
                {{ p.label }}
              </button>
            </div>
          </div>
        </div>
        <!-- flex-wrap: 7–8 ô một hàng trên màn rộng, tự xuống dòng 2–3 ô một hàng trên điện thoại. -->
        <div class="flex flex-wrap gap-3">
          <component
            :is="canOpenOrders ? NuxtLink : 'div'"
            v-for="s in visibleStages"
            :key="s.value"
            :to="canOpenOrders ? ordersLink([s.value]) : undefined"
            class="flex min-w-0 flex-1 basis-[8.5rem] flex-col gap-1.5 rounded-lg border border-border p-3"
            :class="canOpenOrders && 'transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'"
          >
            <span class="inline-flex w-fit max-w-full items-center truncate rounded-md px-2 py-0.5 text-xs font-medium" :class="s.tone">
              {{ s.label }}
            </span>
            <span
              class="text-2xl font-semibold leading-tight tabular-nums text-foreground"
              :title="stageCounts[s.value] == null ? 'Không tải được số này' : undefined"
            >{{ countText(stageCounts[s.value]) }}</span>
            <span class="truncate text-[11px] text-muted-foreground">{{ s.hint }}</span>
          </component>
          <component
            :is="canOpenOrders ? NuxtLink : 'div'"
            :to="canOpenOrders ? ordersLink(STAGE_VALUES) : undefined"
            class="flex min-w-0 grow basis-[11rem] flex-col gap-1.5 rounded-lg border-2 border-primary/40 bg-accent p-3"
            :class="canOpenOrders && 'transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'"
          >
            <span class="truncate py-0.5 text-xs font-semibold text-foreground" title="Tổng còn trong xưởng">Tổng còn trong xưởng</span>
            <span
              class="text-2xl font-semibold leading-tight tabular-nums text-foreground"
              :title="inWorkshop == null ? 'Không tải được số này' : undefined"
            >{{ countText(inWorkshop) }}</span>
            <span class="truncate text-[11px] text-muted-foreground">Chưa xuất kho</span>
          </component>
          <component
            :is="canOpenOrders ? NuxtLink : 'div'"
            :to="canOpenOrders ? exportedOrdersLink : undefined"
            :title="exportedTitle('Sản phẩm đã bàn giao THE')"
            class="flex min-w-0 flex-1 basis-[8.5rem] flex-col gap-1.5 rounded-lg border border-dashed border-border p-3"
            :class="canOpenOrders && 'transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'"
          >
            <span class="inline-flex w-fit max-w-full items-center truncate rounded-md px-2 py-0.5 text-xs font-medium" :class="EXPORTED.tone">
              {{ EXPORTED.label }}
            </span>
            <span
              class="text-2xl font-semibold leading-tight tabular-nums text-foreground transition-opacity"
              :class="exportedLoading && 'opacity-40'"
            >{{ countText(exportedItems) }}</span>
            <span class="truncate text-[11px] text-muted-foreground">{{ periodHint }}</span>
          </component>
        </div>
        <!-- Giải thích ô Tổng / Đã xuất kho (anh Kiên 02/12): Tổng chỉ là hàng còn trong xưởng. -->
        <p class="mt-3 text-xs leading-relaxed text-muted-foreground">
          Các ô chặng và <span class="font-medium text-foreground">Tổng</span> là hàng đang nằm trong xưởng lúc này
          (Tổng = cộng các ô chặng). <span class="font-medium text-foreground">{{ EXPORTED.label }}</span> là sản phẩm
          đã bàn giao THE {{ periodPhrase }} — đã rời xưởng nên không cộng vào Tổng.
        </p>
      </div>

      <!-- Chuyển hoàn thiện (anh Kiên 22/12): cả khối bấm vào là mở trạm /finishing. -->
      <NuxtLink
        v-if="canOpenFinishing"
        to="/finishing"
        class="card mt-6 block p-5 transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        :class="finishingStale && 'border-rose-300 dark:border-rose-500/40'"
        data-test="finishing-card"
      >
        <div class="mb-3 flex items-baseline justify-between gap-2">
          <h3 class="text-sm font-semibold text-foreground">Chuyển hoàn thiện</h3>
          <span class="text-xs font-medium text-primary">Mở trạm quét →</span>
        </div>
        <p v-if="finishingFailed" class="text-sm text-muted-foreground">Không tải được số của trạm hoàn thiện.</p>
        <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div
            class="flex flex-col gap-1 rounded-lg border p-3"
            :class="finishingStale ? 'border-rose-300 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-500/10' : 'border-border'"
          >
            <span class="text-xs font-medium" :class="finishingStale ? 'text-rose-700 dark:text-rose-300' : 'text-muted-foreground'">Còn ở khu cắt</span>
            <span
              class="text-2xl font-semibold leading-tight tabular-nums"
              :class="finishingStale ? 'text-rose-700 dark:text-rose-300' : 'text-foreground'"
            >{{ countText(finishing?.at_cut) }}</span>
            <span class="text-[11px] text-muted-foreground">Đã cắt xong, chưa quét chuyển</span>
          </div>
          <div
            class="flex flex-col gap-1 rounded-lg border p-3"
            :class="finishingStale ? 'border-rose-500 bg-rose-600 text-white dark:bg-rose-600' : 'border-border'"
          >
            <span class="text-xs font-medium" :class="finishingStale ? 'text-white' : 'text-muted-foreground'">Quá 4 tiếng</span>
            <span class="text-2xl font-semibold leading-tight tabular-nums" :class="finishingStale ? 'text-white' : 'text-foreground'">
              {{ countText(finishing?.at_cut_stale) }}
            </span>
            <span class="text-[11px]" :class="finishingStale ? 'text-rose-50' : 'text-muted-foreground'">Cắt xong hơn 4 tiếng vẫn nằm ở khu cắt</span>
          </div>
          <div class="flex flex-col gap-1 rounded-lg border border-border p-3">
            <span class="text-xs font-medium text-emerald-700 dark:text-emerald-300">Đã chuyển hôm nay</span>
            <span class="text-2xl font-semibold leading-tight tabular-nums text-foreground">{{ countText(finishing?.transferred_today) }}</span>
            <span class="text-[11px] text-muted-foreground">Từ 0 giờ hôm nay</span>
          </div>
        </div>
      </NuxtLink>

      <div class="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <!-- Batch theo chặng: cùng bảng chặng (chữ + màu) với ô sản phẩm ở trên; mỗi dòng mở
             màn Batch lọc đúng chặng đó (số = số trong ô Trạng thái của màn Batch). -->
        <div class="card p-5">
          <div class="mb-3 flex items-baseline justify-between gap-2">
            <h3 class="text-sm font-semibold text-foreground">Batch theo trạng thái</h3>
            <NuxtLink v-if="canOpenBatches" to="/batches" class="text-xs font-medium text-primary hover:underline">Xem tất cả</NuxtLink>
          </div>
          <div class="-mx-2 space-y-0.5">
            <component
              :is="canOpenBatches ? NuxtLink : 'div'"
              v-for="s in visibleBatchStages"
              :key="s.batchStage"
              :to="canOpenBatches ? batchesLink([s.batchStage]) : undefined"
              class="flex items-center justify-between gap-3 rounded-md px-2 py-1.5"
              :class="canOpenBatches && batchRowLink"
            >
              <span class="flex min-w-0 items-center gap-2">
                <span class="inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium" :class="s.tone">{{ s.label }}</span>
                <span class="truncate text-[11px] text-muted-foreground">{{ s.hint }}</span>
              </span>
              <span class="text-sm font-semibold tabular-nums text-foreground">{{ countText(batchCount(s.batchStage)) }}</span>
            </component>
            <div class="mx-2 !my-1.5 border-t border-border" role="presentation" />
            <component
              :is="canOpenBatches ? NuxtLink : 'div'"
              :to="canOpenBatches ? batchesLink(BATCH_IN_WORKSHOP) : undefined"
              class="flex items-center justify-between gap-3 rounded-md px-2 py-1.5"
              :class="canOpenBatches && batchRowLink"
            >
              <span class="min-w-0 truncate text-xs font-semibold text-foreground">Tổng còn trong xưởng</span>
              <span class="text-sm font-semibold tabular-nums text-foreground">{{ countText(batchesInWorkshop) }}</span>
            </component>
            <component
              :is="canOpenBatches ? NuxtLink : 'div'"
              :to="canOpenBatches ? exportedBatchesLink : undefined"
              :title="exportedTitle('Batch có sản phẩm cuối cùng bàn giao THE')"
              class="flex items-center justify-between gap-3 rounded-md px-2 py-1.5"
              :class="canOpenBatches && batchRowLink"
            >
              <span class="flex min-w-0 items-center gap-2">
                <span class="inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium" :class="EXPORTED.tone">{{ EXPORTED.label }}</span>
                <span class="truncate text-[11px] text-muted-foreground">{{ periodHint }}</span>
              </span>
              <span
                class="text-sm font-semibold tabular-nums text-foreground transition-opacity"
                :class="exportedLoading && 'opacity-40'"
              >{{ countText(exportedBatches) }}</span>
            </component>
          </div>
          <p class="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            Batch {{ EXPORTED.label.toLowerCase() }} = mọi sản phẩm còn sống trong batch đã bàn giao THE, tính vào ngày sản
            phẩm cuối cùng rời xưởng. Mới xuất một phần thì vẫn ở chặng Đã QC.
          </p>
        </div>

        <!-- Recent orders -->
        <div class="card p-5 lg:col-span-2">
          <div class="mb-3 flex items-center justify-between">
            <h3 class="text-sm font-semibold text-foreground">Đơn hàng gần đây</h3>
            <NuxtLink to="/orders" class="text-xs font-medium text-primary hover:underline">Xem tất cả</NuxtLink>
          </div>
          <div v-if="recentOrders.length" class="divide-y divide-border">
            <NuxtLink
              v-for="o in recentOrders"
              :key="o.id"
              :to="`/orders/${o.id}`"
              class="flex items-center justify-between gap-2 py-2 text-sm hover:bg-muted"
            >
              <div class="min-w-0 truncate">
                <span class="font-medium text-foreground">{{ o.internal_code }}</span>
                <span class="ml-2 text-muted-foreground">{{ o.store_order_id }}</span>
              </div>
              <div class="flex shrink-0 items-center gap-2 sm:gap-3">
                <!-- Màn nội bộ: hiện khâu sản xuất khi hàng còn ở xưởng, và
                     chuyển sang trạng thái vận chuyển khi kiện đã lên đường —
                     không dừng ở khâu cuối cùng có người trong xưởng bấm. -->
                <UiStatusBadge
                  :kind="rowStatus(o).kind"
                  :value="rowStatus(o).value"
                />
                <span class="hidden text-xs text-muted-foreground sm:inline">{{ formatShort(o.created_at) }}</span>
              </div>
            </NuxtLink>
          </div>
          <p v-else class="py-6 text-center text-sm text-muted-foreground">Chưa có đơn hàng.</p>
        </div>
      </div>

      <!-- Required attention -->
      <div class="card mt-6 p-5">
        <div class="mb-3 flex items-center justify-between">
          <h3 class="text-sm font-semibold text-foreground">Việc cần chú ý gấp</h3>
          <NuxtLink to="/notes" class="text-xs font-medium text-primary hover:underline">Quản lý ghi chú</NuxtLink>
        </div>
        <div v-if="attentionNotes.length" class="space-y-2">
          <div
            v-for="n in attentionNotes"
            :key="n.id"
            class="flex items-center justify-between rounded-md border border-border px-3 py-2"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-foreground">{{ n.title }}</p>
              <p class="truncate text-xs text-muted-foreground">{{ entityTypeLabel(n.entity_type) }} #{{ n.entity_id }} · {{ reasonCodeLabel(n.reason_code) }}</p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <UiStatusBadge kind="severity" :value="n.severity" />
              <UiStatusBadge kind="noteStatus" :value="n.status" />
            </div>
          </div>
        </div>
        <p v-else class="py-4 text-center text-sm text-muted-foreground">Không có mục nào cần chú ý. 🎉</p>
      </div>
    </UiStateBlock>
  </div>
</template>
