<script setup lang="ts">
// Xoá nhiều batch (anh Kiên 18/12). Mở hộp là hỏi backend xem trước (không ghi):
// batch nào xoá được (đang chờ, chưa có file sản xuất, chưa vào sản xuất) và
// batch nào bị chặn kèm lý do. Xác nhận chỉ gửi batch xoá được; backend xoá trong
// MỘT transaction theo đúng cách xoá một batch — một batch vừa đổi trạng thái thì
// không xoá batch nào, người dùng xem lại.
import { batchesApi } from '~/services/api'
import type { BulkDeleteBatchesPreview } from '~/services/api'
import { errorMessage } from '~/utils/api-error'
import { useToastStore } from '~/stores/toast'

const props = defineProps<{ modelValue: boolean; batchIds: number[] }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void; (e: 'done'): void }>()
const toast = useToastStore()

const open = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
})

const loading = ref(false)
const deleting = ref(false)
const error = ref<string | null>(null)
const preview = ref<BulkDeleteBatchesPreview | null>(null)
const deletable = computed(() => preview.value?.deletable ?? [])
const blocked = computed(() => preview.value?.blocked ?? [])

async function load() {
  loading.value = true
  error.value = null
  preview.value = null
  try {
    const { data } = await batchesApi.previewBulkDelete(props.batchIds)
    preview.value = data
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

watch(open, (v) => {
  if (v) load()
  else {
    preview.value = null
    error.value = null
  }
})

async function confirmDelete() {
  if (!deletable.value.length || deleting.value) return
  deleting.value = true
  error.value = null
  try {
    const { data } = await batchesApi.bulkDelete(deletable.value.map((b) => b.batch_id))
    toast.success(`Đã xoá ${data.deleted} batch`)
    emit('done')
    open.value = false
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <UiModal v-model="open" title="Xoá nhiều batch">
    <div class="space-y-3 text-sm">
      <div v-if="loading" class="flex items-center gap-2 text-muted-foreground">
        <UiSpinner :size="16" /> Đang kiểm tra batch…
      </div>

      <template v-else-if="preview">
        <div>
          <p class="font-medium text-foreground">Sẽ xoá {{ deletable.length }} batch</p>
          <p class="text-xs text-muted-foreground">
            Sản phẩm trong các batch này quay về màn Tạo batch để gom lại; tem QR đã in cho
            các batch này (nếu có) phải bỏ. Batch được xoá mềm (vẫn còn trong nhật ký).
          </p>
          <div v-if="deletable.length" class="mt-1 flex flex-wrap gap-1">
            <span
              v-for="b in deletable"
              :key="b.batch_id"
              class="inline-flex items-center rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground"
            >{{ b.batch_code }}</span>
          </div>
        </div>

        <div v-if="blocked.length">
          <p class="font-medium text-rose-700 dark:text-rose-300">Không xoá {{ blocked.length }} batch</p>
          <ul class="mt-1 max-h-48 space-y-0.5 overflow-auto text-xs">
            <li v-for="b in blocked" :key="b.batch_id" class="flex gap-1.5">
              <span class="font-mono text-foreground">{{ b.batch_code || `ID ${b.batch_id}` }}</span>
              <span class="text-muted-foreground">— {{ b.reason }}</span>
            </li>
          </ul>
        </div>
      </template>

      <div
        v-if="error"
        class="rounded-md border border-rose-200/60 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300"
      >
        {{ error }}
        <button class="btn-secondary mt-2" :disabled="loading" @click="load">Kiểm tra lại</button>
      </div>
    </div>

    <template #footer>
      <button class="btn-secondary" @click="open = false">Huỷ</button>
      <button
        class="btn-danger"
        :disabled="loading || deleting || !deletable.length"
        @click="confirmDelete"
      >
        <UiSpinner v-if="deleting" :size="16" />
        Xoá {{ deletable.length }} batch
      </button>
    </template>
  </UiModal>
</template>
