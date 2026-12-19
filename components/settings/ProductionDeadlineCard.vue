<script setup lang="ts">
// Thời gian sản xuất theo nơi (anh Kiên 19/12: "tạo Rule là SX trong 2 ngày —
// sang ngày thứ 3 là cần warning"). Ngày up đơn là ngày 1; sang ngày N+1 mà đơn
// chưa xuất kho thì đơn + batch chứa nó hiện "TRỄ". Sửa: OWNER / ADMIN / Kỹ thuật
// viên (API kiểm lại); người khác chỉ xem.
import { deadlinesApi } from '~/services/api'
import type { ProductionDeadline } from '~/services/api'
import { errorMessage } from '~/utils/api-error'
import { useToastStore } from '~/stores/toast'
import { useAuthStore } from '~/stores/auth'

const toast = useToastStore()
const auth = useAuthStore()
const canEdit = computed(() => auth.hasAdminRights && !auth.user?.production_site)

const rows = ref<ProductionDeadline[]>([])
const draft = reactive<Record<string, number>>({})
const loading = ref(true)
const loadError = ref('')
const saving = ref('')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const { data } = await deadlinesApi.list()
    rows.value = data ?? []
    for (const r of rows.value) draft[r.site] = r.days
  } catch (e) {
    loadError.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function save(r: ProductionDeadline) {
  const days = Number(draft[r.site])
  if (!Number.isInteger(days) || days < 1 || days > 60) {
    toast.error('Thời gian sản xuất phải là số ngày từ 1 đến 60.')
    return
  }
  saving.value = r.site
  try {
    const { data } = await deadlinesApi.set(r.site, days)
    rows.value = data ?? rows.value
    for (const x of rows.value) draft[x.site] = x.days
    toast.success(`Đã đặt thời gian SX ${r.name}: ${days} ngày.`)
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = ''
  }
}
</script>

<template>
  <div class="card p-5">
    <h3 class="text-sm font-semibold text-foreground">Thời gian sản xuất (cảnh báo trễ)</h3>
    <p class="mt-1 text-xs text-muted-foreground">
      Ngày up đơn lên hệ thống là ngày 1. Hết N ngày (sang ngày N+1) mà đơn chưa xuất kho thì đơn và batch
      chứa đơn hiện đỏ "TRỄ"; ngày thứ N hiện vàng "SẮP TRỄ". Đơn nằm ở cả 2 xưởng lấy số nhỏ hơn.
    </p>
    <p v-if="loading" class="mt-3 text-sm text-muted-foreground">Đang tải…</p>
    <p v-else-if="loadError" class="mt-3 text-sm text-rose-600">{{ loadError }}</p>
    <div v-else class="mt-3 space-y-2">
      <div v-for="r in rows" :key="r.site" class="flex flex-wrap items-center gap-2">
        <span class="w-28 text-sm text-foreground">{{ r.name }} ({{ r.site }})</span>
        <input
          v-model.number="draft[r.site]"
          type="number"
          min="1"
          max="60"
          class="input w-24"
          :disabled="!canEdit || saving === r.site"
          :aria-label="`Thời gian sản xuất ${r.name} (ngày)`"
          @keyup.enter="save(r)"
        />
        <span class="text-sm text-muted-foreground">ngày</span>
        <button
          v-if="canEdit"
          class="btn-secondary"
          :disabled="saving === r.site || draft[r.site] === r.days"
          @click="save(r)"
        >
          <UiSpinner v-if="saving === r.site" :size="14" /> Lưu
        </button>
      </div>
      <p v-if="!canEdit" class="text-xs text-muted-foreground">Chỉ quản trị viên sửa được.</p>
    </div>
  </div>
</template>
