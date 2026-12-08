<script setup lang="ts">
// Chuyển nơi sản xuất (anh Kiên 08/12): một batch (màn chi tiết) hoặc nhiều batch đã
// tick (màn Batch sản xuất) sang Bắc Giang / Hà Nội. Chỉ OWNER / ADMIN / Kỹ thuật
// viên (API chặn người khác). Đơn đi theo batch: tài khoản xưởng nơi mới thấy batch
// và các đơn trong nó ngay lần tải sau.
import { batchesApi } from '~/services/api'
import type { SetBatchProductionSiteResult } from '~/types'
import { errorMessage } from '~/utils/api-error'
import { useToastStore } from '~/stores/toast'
import { PRODUCTION_SITES, DEFAULT_PRODUCTION_SITE, productionSiteName } from '~/utils/productionSite'

const props = defineProps<{
  modelValue: boolean
  batchIds: number[]
  // Chữ nói batch nào: "#101602" hoặc "5 batch".
  subject: string
  // Nơi hiện tại khi chuyển MỘT batch — chọn sẵn nơi kia cho đỡ một cú bấm.
  currentSite?: string
}>()
const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'done', result: SetBatchProductionSiteResult): void
}>()

const toast = useToastStore()
const site = ref<string>('HN')
const saving = ref(false)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    const cur = props.currentSite || DEFAULT_PRODUCTION_SITE
    site.value = props.currentSite ? (PRODUCTION_SITES.find((s) => s.code !== cur)?.code ?? cur) : 'HN'
  },
  { immediate: true },
)

const unchanged = computed(() => !!props.currentSite && props.currentSite === site.value)

function close() {
  emit('update:modelValue', false)
}

async function submit() {
  if (saving.value || !props.batchIds.length || unchanged.value) return
  saving.value = true
  try {
    const { data } = await batchesApi.setProductionSite(props.batchIds, site.value)
    toast.success(`Đã chuyển ${data.updated} batch sang ${productionSiteName(data.production_site)}.`)
    if (data.split_orders > 0) {
      toast.push(
        `Lưu ý: ${data.split_orders} đơn giờ có sản phẩm ở cả hai nơi (đơn nhiều chất liệu). Kiểm các batch còn lại của những đơn đó.`,
        'info',
        10000,
      )
    }
    emit('done', data)
    close()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiModal :model-value="modelValue" :title="`Chuyển nơi sản xuất — ${subject}`" @update:model-value="emit('update:modelValue', $event)">
    <div class="space-y-4">
      <div>
        <p class="label">Chuyển sang</p>
        <div class="grid grid-cols-2 gap-2">
          <label
            v-for="s in PRODUCTION_SITES"
            :key="s.code"
            class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm"
            :class="site === s.code ? 'border-primary bg-accent/60 font-medium text-foreground' : 'border-border text-muted-foreground hover:bg-muted'"
          >
            <input v-model="site" type="radio" name="production-site" :value="s.code" class="h-4 w-4 accent-primary" />
            {{ s.name }} ({{ s.code }})
            <span v-if="currentSite === s.code" class="ml-auto text-[11px] font-normal text-muted-foreground">đang ở đây</span>
          </label>
        </div>
      </div>
      <p class="text-xs text-muted-foreground">
        Tài khoản của xưởng {{ productionSiteName(site) }} sẽ thấy {{ subject }} cùng các đơn trong đó (chi tiết, file in / cắt,
        QC, xuất kho). Tài khoản bị giới hạn ở nơi kia không còn thấy nữa; tài khoản không giới hạn vẫn thấy tất cả. Quy
        trình sản xuất giữ nguyên.
      </p>
    </div>
    <template #footer>
      <button class="btn-secondary" @click="close">Huỷ</button>
      <button class="btn-primary" :disabled="saving || unchanged || !batchIds.length" @click="submit">
        <UiSpinner v-if="saving" :size="16" /> Chuyển sang {{ productionSiteName(site) }}
      </button>
    </template>
  </UiModal>
</template>
