<script setup lang="ts">
// Chip "bộ lọc đang áp" cho bộ lọc KHÔNG có ô riêng trên màn — vd "Ngày xuất kho"
// khi mở màn Đơn hàng / Batch từ ô Đã xuất kho ở Tổng quan (anh Kiên 02/12). Người
// dùng phải thấy danh sách đang bị lọc thêm và bỏ được bằng một chạm.
const props = defineProps<{ label: string; value: string }>()
const emit = defineEmits<{ (e: 'clear'): void }>()
</script>

<template>
  <span
    class="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/40 bg-accent py-0.5 pl-2.5 pr-1 text-xs text-accent-foreground"
  >
    <span class="truncate"><span class="font-medium">{{ props.label }}:</span> {{ props.value }}</span>
    <button
      type="button"
      class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      :aria-label="`Bỏ lọc ${props.label}`"
      :title="`Bỏ lọc ${props.label}`"
      @click="emit('clear')"
    >
      <UiIcon name="close" :size="12" />
    </button>
  </span>
</template>
