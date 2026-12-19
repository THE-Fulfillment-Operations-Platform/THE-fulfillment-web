<script setup lang="ts">
// Banner đỏ đầu trang theo mẫu anh Kiên (19/12): "Đang có 3 batch trễ — chứa sản
// phẩm thuộc đơn đã quá 3 ngày mà chưa xuất kho" + nút XEM TẤT CẢ. Không trễ gì
// thì không hiện. Bấm nút → cha bật lọc trễ hạn.
const props = defineProps<{
  count: number
  /** "batch" | "đơn" */
  noun: string
  /** Phần mô tả sau dấu —. */
  detail: string
  /** Đang lọc trễ hạn rồi thì nút đổi thành "Bỏ lọc". */
  active?: boolean
}>()
const emit = defineEmits<{ (e: 'show'): void; (e: 'clear'): void }>()
</script>

<template>
  <div
    v-if="props.count > 0"
    class="mb-4 inline-flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
    role="alert"
  >
    <UiIcon name="alert" :size="16" class="shrink-0" />
    <span>
      Đang có <b>{{ props.count.toLocaleString('vi-VN') }}</b> {{ props.noun }} trễ — {{ props.detail }}
    </span>
    <button
      v-if="!props.active"
      type="button"
      class="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold uppercase text-white hover:bg-rose-700"
      @click="emit('show')"
    >
      Xem tất cả
    </button>
    <button
      v-else
      type="button"
      class="rounded-full border border-rose-300 px-2.5 py-0.5 text-xs font-semibold uppercase hover:bg-rose-100 dark:border-rose-500/40 dark:hover:bg-rose-500/20"
      @click="emit('clear')"
    >
      Bỏ lọc trễ
    </button>
  </div>
</template>
