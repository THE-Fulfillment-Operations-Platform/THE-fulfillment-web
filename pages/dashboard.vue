<script setup lang="ts">
import { ordersApi, itemsApi, batchesApi, notesApi, handoffsApi } from '~/services/api'
import type { Note, Order } from '~/types'
import { errorMessage } from '~/utils/api-error'
import { formatShort } from '~/utils/format'
import {
  entityTypeLabel,
  reasonCodeLabel,
  orderStatusBadge,
  orderInternalStatus,
} from '~/utils/enums'
import { PRODUCTION_FILES_READY } from '~/utils/batch'
import { TONE } from '~/utils/statusColors'
import {
  ITEM_STATUS_FILES_READY,
  ITEM_STATUS_PACKED,
  itemStatusParams,
  itemStatusQuery,
} from '~/utils/itemStatusFilter'
import { canAccessPath } from '~/utils/navigation'
import { useAuthStore } from '~/stores/auth'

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

// Batch KPIs come from the server-side totals (page_size:1 + meta.total per
// status) — the dashboard never has to download the batch objects themselves.
const BATCH_STATUSES = ['PENDING', 'PRINTED', 'CUT', 'QC_PASSED'] as const
const batchByStatus = ref<Record<string, number>>({ PENDING: 0, PRINTED: 0, CUT: 0, QC_PASSED: 0 })
const runningBatches = computed(
  () => batchByStatus.value.PENDING + batchByStatus.value.PRINTED + batchByStatus.value.CUT,
)

// Sản phẩm còn trong xưởng theo từng chặng (anh Kiên 01/12, thay ô "Item chờ xử lý"
// chỉ đếm PENDING). Mỗi ô là MỘT giá trị của ô Trạng thái ở màn Đơn hàng / Sản phẩm,
// đếm bằng đúng tham số màn đó gửi (itemStatusParams) và mở màn đó lọc đúng giá trị
// ấy — số trên ô luôn bằng số dòng danh sách. Đếm SẢN PHẨM (dòng), không đếm đơn;
// dòng đã huỷ /api/items tự bỏ. Màu = màu chip trạng thái cùng tên (utils/statusColors).
type Stage = { value: string; label: string; hint: string; tone: string; hideWhenEmpty?: boolean }
const STAGES: Stage[] = [
  // = chip "Chờ xử lý" trên bảng (PENDING chưa đủ file in + cắt).
  { value: 'PENDING', label: 'Chưa có file', hint: 'Chờ file in + cắt', tone: TONE.pending },
  { value: ITEM_STATUS_FILES_READY, label: PRODUCTION_FILES_READY.label, hint: 'Chờ in', tone: TONE.files },
  { value: 'PRINTED', label: 'Đã in', hint: 'Chờ cắt', tone: TONE.printed },
  { value: 'CUT', label: 'Đã cắt', hint: 'Chờ QC', tone: TONE.cut },
  // "Đã QC" như chip: chỉ đơn còn trong xưởng (chưa đóng gói / bàn giao), đã duyệt, chưa huỷ.
  { value: 'QC_PASSED', label: 'Đã QC', hint: 'Chờ đóng gói / xuất', tone: TONE.qc },
  // Xưởng chưa dùng bước đóng gói (prod 01/12: chưa đơn nào từng sang PACKED, 0 kiện)
  // nên ô này chỉ hiện khi có hàng; ô Tổng vẫn luôn cộng nó.
  { value: ITEM_STATUS_PACKED, label: 'Đã đóng gói', hint: 'Chờ bàn giao', tone: TONE.packed, hideWhenEmpty: true },
]
const STAGE_VALUES = STAGES.map((s) => s.value)
// null = không tải được (lỗi / vai trò không có quyền) — ô hiện "—", không hiện 0 giả.
const stageCounts = ref<Record<string, number | null>>({})
// Tổng còn trong xưởng: MỘT lần đếm với cả các giá trị trên (API OR các token) — đúng
// danh sách ô Tổng mở ra. Các chặng loại trừ nhau nên bằng tổng các ô.
const inWorkshop = ref<number | null>(null)
const visibleStages = computed(() =>
  STAGES.filter((s) => !s.hideWhenEmpty || (stageCounts.value[s.value] ?? 0) > 0),
)
const auth = useAuthStore()
const canOpenOrders = computed(() => canAccessPath(auth.user, '/orders'))
const NuxtLink = resolveComponent('NuxtLink')
const ordersLink = (values: string[]) => ({ path: '/orders', query: { status: itemStatusQuery(values) } })
const countText = (n: number | null | undefined) => (n == null ? '—' : String(n))

async function load() {
  loading.value = true
  error.value = null
  try {
    // allSettled: one KPI a role can't access (e.g. handoffs) must not blank the
    // whole dashboard — that widget just shows 0 instead. Every call here asks
    // for meta.total with page_size:1 (or a small page for the two lists) so the
    // dashboard stays a fixed, tiny payload no matter how much data exists.
    const r = await Promise.allSettled([
      ordersApi.list({ page_size: 1 }),
      notesApi.list({ required_attention: true, page_size: 1 }),
      handoffsApi.list({ page_size: 1 }),
      ordersApi.list({ page_size: 8 }),
      notesApi.list({ required_attention: true, page_size: 6 }),
      ...BATCH_STATUSES.map((status) => batchesApi.list({ status, page_size: 1 })),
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
    const BATCH_AT = 5
    const counts: Record<string, number> = { PENDING: 0, PRINTED: 0, CUT: 0, QC_PASSED: 0 }
    BATCH_STATUSES.forEach((status, i) => {
      const res = val<any>(BATCH_AT + i)
      counts[status] = res?.meta?.total ?? 0
    })
    batchByStatus.value = counts
    const STAGE_AT = BATCH_AT + BATCH_STATUSES.length
    const totalAt = (i: number): number | null => {
      const res = val<any>(i)
      return res ? (res.meta?.total ?? res.data?.length ?? 0) : null
    }
    stageCounts.value = Object.fromEntries(STAGES.map((s, i) => [s.value, totalAt(STAGE_AT + i)]))
    inWorkshop.value = totalAt(STAGE_AT + STAGES.length)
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

    <UiStateBlock :loading="loading" :error="error" @retry="load">
      <!-- KPI row -->
      <div class="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <KpiCard label="Tổng đơn hàng" :value="totalOrders" icon="orders" />
        <KpiCard label="Batch đang chạy" :value="runningBatches" icon="board" />
        <KpiCard label="Cần chú ý" :value="attentionCount" icon="alert" tone="danger" />
        <KpiCard label="Đã bàn giao THE" :value="handoffCount" icon="shipping" tone="success" />
      </div>

      <!-- Sản phẩm còn trong xưởng theo chặng: mỗi ô mở màn Đơn hàng / Sản phẩm lọc đúng chặng đó. -->
      <div class="card mt-6 p-5">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 class="text-sm font-semibold text-foreground">Sản phẩm trong xưởng theo chặng</h3>
          <p v-if="canOpenOrders" class="text-xs text-muted-foreground">Bấm một ô để xem danh sách sản phẩm</p>
        </div>
        <!-- flex-wrap: 6–7 ô một hàng trên màn rộng, tự xuống dòng 2–3 ô một hàng trên điện thoại. -->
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
        </div>
      </div>

      <div class="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <!-- Batch status breakdown -->
        <div class="card p-5">
          <h3 class="mb-4 text-sm font-semibold text-foreground">Batch theo trạng thái</h3>
          <div class="space-y-3">
            <div
              v-for="(key, idx) in (['PENDING','PRINTED','CUT','QC_PASSED'] as const)"
              :key="key"
              class="flex items-center justify-between"
            >
              <UiStatusBadge kind="internal" :value="key" />
              <span class="text-sm font-semibold text-foreground">{{ batchByStatus[key] }}</span>
            </div>
          </div>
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
