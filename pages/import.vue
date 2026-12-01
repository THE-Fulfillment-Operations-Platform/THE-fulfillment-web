<script setup lang="ts">
import { importsApi, sellersApi } from '~/services/api'
import type { ImportPreview, ImportRow, MultiSellerImportPreview, Seller, SellerImportShare } from '~/types'
import { parseCsv, importTemplateCsv, IMPORT_COLUMNS, WORKSHOP_IMPORT_COLUMNS } from '~/utils/csv'
import { importErrorVi } from '~/utils/import-errors'
import { refreshActionCounts } from '~/composables/useActionCounts'
import { errorMessage } from '~/utils/api-error'
import { useToastStore } from '~/stores/toast'
import { useAuthStore } from '~/stores/auth'

// Tải đơn lên = "Thao tác" màn Import đơn.
const canImport = computed(() => useAuthStore().can('import.manage'))
// "Tạo đơn" (đơn lẻ để test) chỉ dành cho Kỹ thuật viên — xem pages/orders/new.vue.
const isTechnician = computed(() => useAuthStore().isTechnician)

const toast = useToastStore()

const sellers = ref<Seller[]>([])
// Ô Seller: một seller cụ thể (cả file về seller đó, như trước giờ) hoặc tự chia
// theo cột "Seller ID" — một file lẫn đơn nhiều seller, mỗi dòng về đúng seller
// của nó, khỏi phải chọn seller rồi upload từng lần.
const BY_COLUMN = 'BY_COLUMN'
const sellerId = ref<number | typeof BY_COLUMN | null>(BY_COLUMN)
const byColumn = computed(() => sellerId.value === BY_COLUMN)
const sellerOptions = computed(() => [
  { value: BY_COLUMN, label: 'Tự chia theo cột Seller ID (nhiều seller)' },
  ...(sellers.value.length === 0
    ? [{ value: 1, label: 'SELLER01 (mặc định)' }]
    : sellers.value.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }))),
])
const mode = ref<'file' | 'paste'>('file')
const file = ref<File | null>(null)
const fileName = ref('')
const csvText = ref('')
const dragging = ref(false)

const previewing = ref(false)
const committing = ref(false)
const previewError = ref<string | null>(null)
const preview = ref<ImportPreview | MultiSellerImportPreview | null>(null)
const committed = ref(false)
// Preview nhiều seller: mỗi seller một import job; null khi là preview một seller.
const multi = computed(() =>
  preview.value && 'sellers' in preview.value ? preview.value : null,
)

// Kết quả commit của từng seller (theo import_job_id). Mỗi job là một transaction
// riêng: seller lỗi giữ nguyên PREVIEW, bấm Commit lại là thử lại đúng seller đó.
interface ShareState {
  status: 'done' | 'error'
  created?: number
  error?: string
}
const shareState = ref<Record<number, ShareState>>({})
const committingJob = ref<number | null>(null)
const pendingShares = computed(() =>
  (multi.value?.sellers ?? []).filter(
    (s) => s.valid_rows > 0 && shareState.value[s.import_job_id]?.status !== 'done',
  ),
)

onMounted(async () => {
  try {
    const { data } = await sellersApi.list()
    sellers.value = data ?? []
  } catch {
    // Danh sách seller chỉ phục vụ chế độ chọn một seller; tự chia vẫn chạy.
  }
})

// Shared by both the click-to-select input and the drag-drop zone.
function setFile(f: File | null | undefined) {
  if (!f) return
  if (!/\.(csv|xlsx|xls)$/i.test(f.name)) {
    toast.error('Chỉ nhận file .csv, .xlsx hoặc .xls')
    return
  }
  file.value = f
  fileName.value = f.name
  preview.value = null
  committed.value = false
}

function onFile(e: Event) {
  setFile((e.target as HTMLInputElement).files?.[0])
}

function onDrop(e: DragEvent) {
  dragging.value = false
  setFile(e.dataTransfer?.files?.[0])
}

// Dán CSV: gửi NGUYÊN các cột có trong text, không lọc theo danh sách cột hiện
// hành. Backend mới map cả nhãn template mới lẫn nhãn cũ (StoreOrderID,
// ShippingName…), nên lọc ở đây chỉ làm mất dữ liệu của người còn dùng file cũ —
// và mất im lặng, đúng thứ vừa được sửa ở backend.
function rowsFromCsv(): ImportRow[] {
  const parsed = parseCsv(csvText.value)
  return parsed.map((r) => {
    const row: Record<string, string> = {}
    for (const [col, value] of Object.entries(r)) {
      if (col && value !== undefined && value !== '') row[col] = value
    }
    return row as unknown as ImportRow
  })
}

async function runPreview() {
  if (!sellerId.value) {
    toast.error('Vui lòng chọn seller')
    return
  }
  previewing.value = true
  previewError.value = null
  preview.value = null
  committed.value = false
  shareState.value = {}
  const sid = sellerId.value
  try {
    if (mode.value === 'file') {
      if (!file.value) {
        toast.error('Chưa chọn file CSV/XLSX')
        return
      }
      const { data } =
        typeof sid === 'number'
          ? await importsApi.previewFile(file.value, sid)
          : await importsApi.previewFileBySellerColumn(file.value)
      preview.value = data
    } else {
      const rows = rowsFromCsv()
      if (!rows.length) {
        toast.error('Không đọc được dòng nào từ CSV')
        return
      }
      const { data } =
        typeof sid === 'number'
          ? await importsApi.preview({ seller_id: sid, commit: false, filename: 'pasted.csv', rows })
          : await importsApi.previewBySellerColumn(rows, 'pasted.csv')
      preview.value = data
    }
  } catch (e) {
    previewError.value = errorMessage(e)
  } finally {
    previewing.value = false
  }
}

async function commit() {
  const p = preview.value
  if (!p) return
  committing.value = true
  try {
    if ('sellers' in p) await commitShares(p)
    else await commitSingle(p)
  } finally {
    committing.value = false
  }
}

async function commitSingle(p: ImportPreview) {
  try {
    // Endpoint commit trả về chính import job: created_count nằm ở cấp trên cùng.
    const { data } = await importsApi.commitJob(p.import_job_id)
    committed.value = true
    p.status = 'COMMITTED'
    toast.success(`Đã tạo ${data.created_count ?? 0} đơn`)
    // Đơn vừa import vào thẳng hàng "Chờ duyệt" — badge TĂNG. Người vừa import
    // cần thấy ngay số việc mình vừa tạo ra. (Dòng thiếu link design/mockup không
    // còn lọt vào nữa: preview đã báo lỗi đỏ và không commit.)
    void refreshActionCounts()
  } catch (e) {
    toast.error(errorMessage(e))
  }
}

// Lần lượt từng seller, không song song: mỗi job là một transaction ghi số thứ
// tự đơn trong ngày, chạy đồng thời chỉ làm chúng tranh nhau khoá.
async function commitShares(p: MultiSellerImportPreview) {
  const queue = [...pendingShares.value]
  let created = 0
  const failed: string[] = []
  for (const sh of queue) {
    committingJob.value = sh.import_job_id
    try {
      const { data } = await importsApi.commitJob(sh.import_job_id)
      shareState.value[sh.import_job_id] = { status: 'done', created: data.created_count ?? 0 }
      created += data.created_count ?? 0
    } catch (e) {
      shareState.value[sh.import_job_id] = { status: 'error', error: errorMessage(e) }
      failed.push(sh.seller_code)
    }
  }
  committingJob.value = null
  if (created > 0) void refreshActionCounts()
  if (failed.length) {
    toast.error(`Commit lỗi ${failed.length} seller (${failed.join(', ')}) — bấm Commit lại để thử lại seller đó`)
    return
  }
  committed.value = true
  p.status = 'COMMITTED'
  toast.success(`Đã tạo ${created} đơn cho ${queue.length} seller`)
}

function shareLabel(sh: SellerImportShare): string {
  return sh.seller_name && sh.seller_name !== sh.seller_code ? `${sh.seller_code} — ${sh.seller_name}` : sh.seller_code
}

const downloadingTemplate = ref(false)
// Pull the template as a real .xlsx from the backend: columns split cleanly in
// Excel on any locale, unlike the old client-side comma CSV that opened with
// everything crammed into column A and "Mã ảnh" garbled.
async function downloadTemplate() {
  downloadingTemplate.value = true
  try {
    await importsApi.downloadTemplate()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    downloadingTemplate.value = false
  }
}

function loadSample() {
  mode.value = 'paste'
  csvText.value = importTemplateCsv(true)
}

const canCommit = computed(() => {
  const p = preview.value
  if (!p || committed.value || p.status === 'COMMITTED') return false
  return multi.value ? pendingShares.value.length > 0 : p.valid_rows > 0
})
const commitLabel = computed(() => {
  const p = preview.value
  if (!p) return ''
  if (committed.value || p.status === 'COMMITTED') return 'Đã commit'
  if (!multi.value) return `Commit ${p.valid_rows} dòng hợp lệ`
  const rows = pendingShares.value.reduce((n, s) => n + s.valid_rows, 0)
  return `Commit ${rows} dòng hợp lệ · ${pendingShares.value.length} seller`
})
const previewTitle = computed(() => {
  const p = preview.value
  if (!p) return ''
  return 'sellers' in p
    ? `Kết quả preview · chia cho ${p.sellers.length} seller`
    : `Kết quả preview · Job #${p.import_job_id}`
})

// SKU setup issues: SKU not in master (SKU_UNMAPPED) or SKU exists but has no
// material yet (SKU_NO_MATERIAL). Both are resolved in Master Data, so surface a
// clear call-to-action instead of a bare error.
const SKU_ISSUE_CODES = ['SKU_UNMAPPED', 'SKU_NO_MATERIAL']
function isSkuIssue(code?: string) {
  return !!code && SKU_ISSUE_CODES.includes(code)
}
// Enrich each row error with its Vietnamese, customer-friendly copy.
const errorRows = computed(() =>
  (preview.value?.errors ?? []).map((e) => ({ ...e, vi: importErrorVi(e) })),
)
// Cảnh báo KHÔNG chặn commit. Chia làm hai loại vì hai loại này đọc khác nhau:
//  - fileNotices: nói về CẢ FILE (cột bị bỏ qua, cột lạ, không có cột DATE…),
//    backend trả về với row_number = 0 và chỉ trả đúng một lần cho mỗi loại.
//  - warningRows: nói về MỘT DÒNG cụ thể (trùng ORDER ID, ngày mập mờ…).
// Trộn hai loại vào một bảng "Dòng" sẽ đẻ ra những dòng số 0 vô nghĩa.
const allWarnings = computed(() =>
  (preview.value?.warnings ?? []).map((e) => ({ ...e, vi: importErrorVi(e) })),
)
const fileNotices = computed(() => allWarnings.value.filter((w) => !w.row_number))
const warningRows = computed(() => allWarnings.value.filter((w) => !!w.row_number))
// Cột lạ là thứ nguy hiểm nhất trong đám cảnh báo: dữ liệu trong cột đó KHÔNG
// vào hệ thống mà file vẫn import "thành công". Nêu tên cột ra, không nói chung chung.
const unknownColumns = computed(() => preview.value?.headers?.unknown ?? [])
const retiredColumns = computed(() => preview.value?.headers?.retired ?? [])
const skuIssues = computed(() => (preview.value?.errors ?? []).filter((e) => isSkuIssue(e.error_code)))
const unmappedSkus = computed(() => [...new Set(skuIssues.value.map((e) => e.sku).filter(Boolean))] as string[])
// Deep-link: unknown SKU → legacy import / create; existing-but-unmapped → mapping.
function masterDataLink(code?: string) {
  return code === 'SKU_NO_MATERIAL' ? '/master-data?tab=mapping' : '/master-data?tab=skus'
}
</script>

<template>
  <div>
    <PageHeader title="Import đơn hàng" subtitle="Upload CSV/XLSX, kiểm tra lỗi theo dòng, commit các dòng hợp lệ">
      <template #actions>
        <NuxtLink v-if="isTechnician" to="/orders/new" class="btn-primary">+ Tạo đơn</NuxtLink>
        <button
          class="btn-secondary"
          :disabled="downloadingTemplate"
          title="File mẫu .xlsx — có 2 cột tuỳ chọn: Link label và Dịch vụ gửi (để trống = THE; đơn đi hãng khác ghi tên hãng, vd GKE)"
          @click="downloadTemplate"
        >
          <UiSpinner v-if="downloadingTemplate" :size="16" />
          <UiIcon v-else name="upload" :size="16" />
          {{ downloadingTemplate ? 'Đang tải…' : 'Tải template (.xlsx)' }}
        </button>
      </template>
    </PageHeader>

    <div class="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <!-- Input -->
      <div class="card p-5 lg:col-span-1">
        <div class="mb-4">
          <label class="label">Seller</label>
          <UiSelect v-model="sellerId" :options="sellerOptions" aria-label="Seller" />
          <p v-if="byColumn" class="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
            Mỗi dòng về đúng seller ghi ở cột <b class="text-foreground">Seller ID</b> (mã seller, vd. 005 —
            Excel bỏ số 0 thành 5 vẫn nhận). Muốn cả file về một seller thì chọn seller đó.
          </p>
        </div>

        <div class="mb-3 flex gap-1 rounded-xl bg-muted p-1 text-sm">
          <button
            class="flex-1 rounded-lg px-3 py-1.5 font-medium transition-colors"
            :class="mode === 'file' ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'"
            @click="mode = 'file'"
          >
            Upload file
          </button>
          <button
            class="flex-1 rounded-lg px-3 py-1.5 font-medium transition-colors"
            :class="mode === 'paste' ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'"
            @click="mode = 'paste'"
          >
            Dán CSV
          </button>
        </div>

        <div v-if="mode === 'file'">
          <label
            class="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors"
            :class="dragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary'"
            @dragenter.prevent="dragging = true"
            @dragover.prevent="dragging = true"
            @dragleave.prevent="dragging = false"
            @drop.prevent="onDrop"
          >
            <div class="pointer-events-none flex flex-col items-center gap-2">
              <UiIcon name="upload" :size="28" :class="dragging ? 'text-primary' : 'text-muted-foreground'" />
              <span class="text-sm text-foreground">
                {{ fileName || (dragging ? 'Thả file vào đây…' : 'Kéo thả file vào đây, hoặc bấm để chọn') }}
              </span>
              <span class="text-xs text-muted-foreground">Backend tự parse và validate · CSV / XLSX</span>
            </div>
            <input type="file" accept=".csv,.xlsx,.xls" class="hidden" @change="onFile" />
          </label>
        </div>
        <div v-else>
          <textarea
            v-model="csvText"
            rows="8"
            class="input font-mono text-xs"
            placeholder="Dán nội dung CSV (gồm header)…"
          />
          <button class="mt-2 text-xs text-primary hover:underline" @click="loadSample">
            Chèn dữ liệu mẫu
          </button>
        </div>

        <p v-if="!canImport" class="mt-4 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          Tài khoản chỉ có quyền xem màn Import — không tải đơn lên được.
        </p>
        <button v-else class="btn-primary mt-4 w-full" :disabled="previewing" @click="runPreview">
          <UiSpinner v-if="previewing" :size="16" />
          {{ previewing ? 'Đang kiểm tra…' : 'Preview & Validate' }}
        </button>

        <div class="mt-4 border-t border-border pt-3">
          <p class="mb-1 text-xs font-medium text-muted-foreground">Cột dữ liệu cần có</p>
          <p class="text-[11px] leading-relaxed text-muted-foreground">{{ IMPORT_COLUMNS.join(', ') }}</p>
          <p class="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            Cột tuỳ chọn của xưởng: {{ WORKSHOP_IMPORT_COLUMNS.join(', ') }}
          </p>
          <p class="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            <b class="text-foreground">DESIGN ORDER</b>: link (hoặc mã) design mặt trước — <b class="text-foreground">bắt buộc</b> mọi dòng.
            <b class="text-foreground">Mockup</b>: link ảnh mockup http(s) để QC đối chiếu — <b class="text-foreground">bắt buộc</b> mọi dòng.
            Thiếu một trong hai là lỗi đỏ, dòng đó không được commit.
            <b class="text-foreground">designBack</b>: link design mặt sau — chỉ điền khi sản phẩm in 2 mặt; để trống nếu chỉ in 1 mặt.
          </p>
          <p class="mt-2 text-[11px] leading-relaxed text-muted-foreground" data-testid="channel-column-note">
            <b class="text-foreground">Dịch vụ gửi</b> (tuỳ chọn): để trống = THE (đơn vị mặc định); đơn đi hãng khác ghi tên
            hãng, vd GKE — đúng tên trong Cài đặt → Đơn vị gửi, một giá trị cho cả đơn (ghi ở dòng đầu là đủ).
            <b class="text-foreground">Link label</b> (tuỳ chọn): link PDF label mua ngoài (http/https). Đơn có link label
            phải ghi tên hãng ở Dịch vụ gửi — để trống hoặc ghi THE thì cả đơn bị báo lỗi. Link label không tự đổi đơn vị gửi.
          </p>
        </div>
      </div>

      <!-- Preview -->
      <div class="lg:col-span-2">
        <div v-if="previewError" class="card mb-4 border-rose-200/60 dark:border-rose-500/25 bg-red-50 dark:bg-rose-500/10 p-4 text-sm text-red-700 dark:text-rose-300">
          {{ previewError }}
        </div>

        <div v-if="preview" class="space-y-4">
          <div class="card p-5">
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-semibold text-foreground">{{ previewTitle }}</h3>
              <UiStatusBadge
                v-if="preview.status === 'COMMITTED' || committed"
                kind="design"
                value="READY"
              />
            </div>
            <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div class="rounded-md bg-muted p-3">
                <p class="text-2xl font-semibold text-foreground">{{ preview.total_rows }}</p>
                <p class="text-xs text-muted-foreground">Tổng dòng</p>
              </div>
              <div class="rounded-md bg-muted p-3">
                <p class="text-2xl font-semibold text-foreground">{{ preview.order_count }}</p>
                <p class="text-xs text-muted-foreground">Số orders</p>
              </div>
              <div class="rounded-md bg-emerald-50 p-3 dark:bg-emerald-500/10">
                <p class="text-2xl font-semibold text-emerald-700 dark:text-emerald-300">{{ preview.valid_rows }}</p>
                <p class="text-xs text-emerald-600 dark:text-emerald-400">Hợp lệ</p>
                <p
                  v-if="preview.item_count && preview.item_count !== preview.valid_rows"
                  class="mt-1 text-[11px] leading-tight text-emerald-700 dark:text-emerald-300"
                >→ {{ preview.item_count }} sản phẩm (dòng Số lượng N thành N sản phẩm riêng, mỗi cái một mã nội bộ)</p>
              </div>
              <div class="rounded-md bg-red-50 dark:bg-rose-500/10 p-3">
                <p class="text-2xl font-semibold text-red-700 dark:text-rose-300">{{ preview.error_rows }}</p>
                <p class="text-xs text-red-600 dark:text-rose-400">Lỗi cần sửa</p>
              </div>
            </div>

            <!-- Nhiều seller: mỗi seller một job, xem trước ai nhận bao nhiêu đơn
                 rồi mới commit. Dòng không khớp seller nào không vào job nào. -->
            <div v-if="multi" class="mt-4 overflow-x-auto rounded-lg border border-border">
              <table class="min-w-full divide-y divide-border text-sm">
                <thead class="bg-muted/60">
                  <tr>
                    <th class="table-th">Seller</th>
                    <th class="table-th text-right">Dòng</th>
                    <th class="table-th text-right">Đơn</th>
                    <th class="table-th text-right">Hợp lệ</th>
                    <th class="table-th text-right">Lỗi</th>
                    <th class="table-th">Trạng thái</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  <tr v-for="sh in multi.sellers" :key="sh.import_job_id">
                    <td class="table-td font-medium text-foreground">{{ shareLabel(sh) }}</td>
                    <td class="table-td text-right tabular-nums">{{ sh.total_rows }}</td>
                    <td class="table-td text-right tabular-nums">{{ sh.order_count }}</td>
                    <td class="table-td text-right tabular-nums text-emerald-700 dark:text-emerald-300">{{ sh.valid_rows }}</td>
                    <td
                      class="table-td text-right tabular-nums"
                      :class="sh.error_rows ? 'text-red-600 dark:text-rose-400' : 'text-muted-foreground'"
                    >{{ sh.error_rows }}</td>
                    <td class="table-td text-xs">
                      <span v-if="committingJob === sh.import_job_id" class="inline-flex items-center gap-1 text-muted-foreground">
                        <UiSpinner :size="12" /> Đang commit…
                      </span>
                      <span
                        v-else-if="shareState[sh.import_job_id]?.status === 'done'"
                        class="font-medium text-emerald-600 dark:text-emerald-400"
                      >✓ Đã tạo {{ shareState[sh.import_job_id]?.created ?? 0 }} đơn</span>
                      <span
                        v-else-if="shareState[sh.import_job_id]?.status === 'error'"
                        class="block max-w-[16rem] whitespace-normal text-red-600 dark:text-rose-400"
                      >Lỗi: {{ shareState[sh.import_job_id]?.error }}</span>
                      <span v-else-if="!sh.valid_rows" class="text-muted-foreground">Không có dòng hợp lệ</span>
                      <span v-else class="text-muted-foreground">Chờ commit</span>
                    </td>
                  </tr>
                  <tr v-if="multi.unassigned_rows" class="bg-rose-50/50 dark:bg-rose-500/10">
                    <td class="table-td font-medium text-red-700 dark:text-rose-300">Không rõ seller</td>
                    <td class="table-td text-right tabular-nums">{{ multi.unassigned_rows }}</td>
                    <td class="table-td text-right text-muted-foreground">—</td>
                    <td class="table-td text-right tabular-nums text-muted-foreground">0</td>
                    <td class="table-td text-right tabular-nums text-red-600 dark:text-rose-400">{{ multi.unassigned_rows }}</td>
                    <td class="table-td text-xs text-red-600 dark:text-rose-400">Không import — sửa cột Seller ID</td>
                  </tr>
                  <tr v-if="!multi.sellers.length && !multi.unassigned_rows">
                    <td colspan="6" class="table-td text-center text-muted-foreground">Không có dòng nào.</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="mt-4 flex items-center gap-2">
              <button class="btn-success" :disabled="!canCommit || committing" @click="commit">
                <UiSpinner v-if="committing" :size="16" />
                {{ commitLabel }}
              </button>
              <p v-if="committed" class="text-sm text-emerald-600 dark:text-emerald-400">
                ✓ Đã tạo đơn. Xem ở <NuxtLink to="/orders" class="underline">Orders</NuxtLink>.
              </p>
            </div>
            <p v-if="warningRows.length" class="mt-3 text-xs font-medium text-rose-600 dark:text-rose-400">
              ⚠ {{ warningRows.length }} dòng có cảnh báo — vẫn import, xem chi tiết bên dưới.
            </p>
          </div>

          <!-- SKU setup call-to-action -->
          <div
            v-if="skuIssues.length"
            class="card border-amber-200/60 bg-amber-50 p-4 dark:border-amber-500/25 dark:bg-amber-500/10"
          >
            <div class="flex items-start gap-3">
              <div class="mt-0.5 shrink-0 rounded-full bg-amber-100 p-1.5 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                <UiIcon name="alert" :size="18" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="text-sm font-semibold text-amber-800 dark:text-amber-200">
                  {{ skuIssues.length }} dòng chưa import được vì SKU chưa được setup nguyên vật liệu
                </p>
                <p class="mt-0.5 text-xs text-amber-700/90 dark:text-amber-300/90">
                  Hệ thống cần biết mỗi SKU thuộc nguyên vật liệu nào trước khi gom batch.
                  Khai báo SKU/NVL rồi Preview lại file này.
                </p>
                <p v-if="unmappedSkus.length" class="mt-1.5 flex flex-wrap gap-1">
                  <span
                    v-for="sku in unmappedSkus"
                    :key="sku"
                    class="inline-flex rounded-md bg-amber-100 px-2 py-0.5 font-mono text-[11px] text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
                  >
                    {{ sku }}
                  </span>
                </p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <NuxtLink to="/master-data?tab=skus" class="btn-primary px-3 py-1.5 text-xs">
                    <UiIcon name="layers" :size="14" /> Setup SKU/NVL
                  </NuxtLink>
                  <button class="btn-secondary px-3 py-1.5 text-xs" :disabled="previewing" @click="runPreview">
                    <UiIcon name="refresh" :size="14" /> Validate lại
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Cột trong file: nói ngay nếu có cột hệ thống KHÔNG đọc, vì im lặng ở
               đây là cách dữ liệu biến mất mà file vẫn báo "import thành công". -->
          <div
            v-if="fileNotices.length"
            class="card border-amber-200/60 bg-amber-50 p-4 dark:border-amber-500/25 dark:bg-amber-500/10"
          >
            <div class="flex items-start gap-3">
              <div class="mt-0.5 shrink-0 rounded-full bg-amber-100 p-1.5 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                <UiIcon name="alert" :size="18" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="text-sm font-semibold text-amber-800 dark:text-amber-200">
                  Lưu ý về file ({{ fileNotices.length }})
                </p>
                <ul class="mt-1.5 space-y-1.5">
                  <li v-for="(n, i) in fileNotices" :key="i" class="text-xs text-amber-800/90 dark:text-amber-200/90">
                    <span class="font-medium">{{ n.vi.label }}:</span> {{ n.message || n.vi.detail }}
                    <span v-if="n.vi.suggestion" class="block text-amber-700/80 dark:text-amber-300/80">
                      → {{ n.vi.suggestion }}
                    </span>
                  </li>
                </ul>
                <p v-if="unknownColumns.length" class="mt-2 flex flex-wrap items-center gap-1">
                  <span class="text-xs font-medium text-amber-800 dark:text-amber-200">Cột bị bỏ qua:</span>
                  <span
                    v-for="c in [...unknownColumns, ...retiredColumns]"
                    :key="c"
                    class="inline-flex rounded-md bg-amber-100 px-2 py-0.5 font-mono text-[11px] text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
                  >
                    {{ c }}
                  </span>
                </p>
              </div>
            </div>
          </div>

          <!-- Cảnh báo theo dòng — không chặn, dòng vẫn được import -->
          <div v-if="warningRows.length" class="card overflow-hidden border-rose-300/60 dark:border-rose-500/30">
            <div class="border-b border-rose-200/60 bg-rose-50 px-4 py-2.5 dark:border-rose-500/25 dark:bg-rose-500/10">
              <h3 class="flex items-center gap-1.5 text-sm font-semibold text-rose-700 dark:text-rose-300">
                <UiIcon name="alert" :size="16" /> Cảnh báo theo dòng ({{ warningRows.length }}) — vẫn import, cần kiểm tra
              </h3>
              <p class="mt-0.5 text-xs text-rose-600/90 dark:text-rose-300/80">
                Những dòng dưới đây vẫn được tạo đơn. Đọc qua một lượt trước khi commit — trùng đơn hay sai ngày chỉ lộ ra khi kiện đã đi.
              </p>
            </div>
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-border">
                <thead class="bg-card">
                  <tr>
                    <th class="table-th">Dòng</th>
                    <th v-if="multi" class="table-th">Seller</th>
                    <th class="table-th">Mã đơn (ORDER ID)</th>
                    <th class="table-th">SKU</th>
                    <th class="table-th">Ghi chú</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  <tr v-for="(w, i) in warningRows" :key="i" class="bg-rose-50/50 dark:bg-rose-500/10">
                    <td class="table-td">{{ w.row_number }}</td>
                    <td v-if="multi" class="table-td">{{ w.seller_code || '—' }}</td>
                    <td class="table-td font-medium text-rose-700 dark:text-rose-300">{{ w.store_order_id || '—' }}</td>
                    <td class="table-td">{{ w.sku || '—' }}</td>
                    <td class="table-td max-w-xs whitespace-normal">
                      <span class="font-medium text-rose-700 dark:text-rose-300">{{ w.vi.label }}</span>
                      <span class="block text-muted-foreground">{{ w.vi.suggestion || w.vi.detail }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Errors -->
          <div v-if="preview.errors?.length" class="card overflow-hidden">
            <div class="border-b border-border bg-muted px-4 py-2.5">
              <h3 class="text-sm font-semibold text-foreground">Lỗi theo dòng ({{ preview.errors.length }})</h3>
            </div>
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-border">
                <thead class="bg-card">
                  <tr>
                    <th class="table-th">Dòng</th>
                    <th v-if="multi" class="table-th">Seller</th>
                    <th class="table-th">Mã đơn</th>
                    <th class="table-th">SKU</th>
                    <th class="table-th hidden sm:table-cell">Cột</th>
                    <th class="table-th">Lỗi</th>
                    <th class="table-th">Cần làm gì</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  <tr v-for="(err, i) in errorRows" :key="i" class="hover:bg-red-50/40 dark:bg-rose-500/10">
                    <td class="table-td">{{ err.row_number }}</td>
                    <td v-if="multi" class="table-td">{{ err.seller_code || '—' }}</td>
                    <td class="table-td">{{ err.store_order_id || '—' }}</td>
                    <td class="table-td">{{ err.sku || '—' }}</td>
                    <td class="table-td hidden text-xs text-muted-foreground sm:table-cell">{{ err.field || '—' }}</td>
                    <td class="table-td max-w-xs whitespace-normal">
                      <span class="font-medium text-red-600 dark:text-rose-400">{{ err.vi.label }}</span>
                      <span class="mt-0.5 block text-xs text-muted-foreground">{{ err.vi.detail }}</span>
                      <span class="mt-1 inline-block rounded bg-muted px-1.5 font-mono text-[10px] text-muted-foreground/60">{{ err.error_code }}</span>
                    </td>
                    <td class="table-td max-w-xs whitespace-normal text-muted-foreground">
                      <span>{{ err.vi.suggestion || '—' }}</span>
                      <NuxtLink
                        v-if="isSkuIssue(err.error_code)"
                        :to="masterDataLink(err.error_code)"
                        class="mt-0.5 block text-xs font-medium text-primary hover:underline"
                      >
                        → Thiết lập SKU/NVL
                      </NuxtLink>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div v-else class="card p-4 text-sm text-emerald-600 dark:text-emerald-400">
            Không có lỗi — tất cả dòng hợp lệ.
          </div>
        </div>

        <div v-else-if="!previewError" class="card flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
          <UiIcon name="upload" :size="32" />
          <p class="text-sm">Chọn file hoặc dán CSV rồi bấm Preview để xem kết quả.</p>
        </div>
      </div>
    </div>
  </div>
</template>
