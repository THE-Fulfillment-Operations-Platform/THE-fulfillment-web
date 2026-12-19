<script setup lang="ts">
import type { DeadlineInfo } from '~/types'

// Nhãn dưới mã batch / mã đơn theo mẫu anh Kiên: "TRỄ 4 NGÀY" / "TRỄ 3 NGÀY · 2 SP"
// (đỏ); đơn đang ở ngày cuối: "SẮP TRỄ" (vàng). Số ngày = từ ngày up đơn tới hôm nay.
const props = defineProps<{ deadline?: DeadlineInfo | null; showItems?: boolean }>()
const title = computed(() => {
  const d = props.deadline
  if (!d) return ''
  const due = new Date(d.due_at).toLocaleString('vi-VN')
  return d.state === 'OVERDUE'
    ? `Quá thời gian sản xuất ${d.days} ngày mà chưa xuất kho (trễ từ ${due})`
    : `Hôm nay là ngày cuối của thời gian sản xuất ${d.days} ngày — trễ từ ${due}`
})
</script>

<template>
  <span
    v-if="props.deadline?.state === 'OVERDUE'"
    class="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold uppercase text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
    :title="title"
  >
    <UiIcon name="calendar" :size="12" />
    Trễ {{ props.deadline.overdue_days }} ngày<template v-if="props.showItems && (props.deadline.overdue_items ?? 0) > 1"> · {{ props.deadline.overdue_items }} SP</template>
  </span>
  <span
    v-else-if="props.deadline?.state === 'DUE_SOON'"
    class="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold uppercase text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
    :title="title"
  >
    <UiIcon name="calendar" :size="12" /> Sắp trễ
  </span>
</template>
