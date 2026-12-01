<script setup lang="ts">
// Chip "Đơn vị gửi" của một đơn: icon xe + tên, nền đặc theo màu của đơn vị (đỏ =
// Chưa rõ). Icon xe để không lẫn với chip trạng thái đứng cạnh.
import { channelDisplay } from '~/utils/shippingChannels'
import { useShippingChannels } from '~/composables/useShippingChannels'

const props = withDefaults(
  defineProps<{
    channelId?: number | null
    /** Có người chọn hẳn (không tự suy ra từ link label) — chỉ ghi ở tooltip. */
    explicit?: boolean
    size?: 'sm' | 'md'
  }>(),
  { channelId: null, explicit: false, size: 'sm' },
)

const { byId, load } = useShippingChannels()
onMounted(() => load())

const d = computed(() => channelDisplay(props.channelId, byId.value))
const title = computed(() => {
  if (d.value.unknown) return 'Chưa rõ đơn vị gửi (đơn cũ có link label) — chọn ở chi tiết đơn hoặc Quét in label'
  const how = props.explicit ? 'đã ghi / đã chọn' : 'mặc định, Dịch vụ gửi để trống'
  return `Đơn vị gửi: ${d.value.name} (${how})${d.value.inactive ? ' — đơn vị đang ngừng dùng' : ''}`
})
</script>

<template>
  <span
    class="inline-flex items-center gap-1 whitespace-nowrap rounded-full font-semibold"
    :class="[d.classes, size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-1.5 py-0.5 text-[10px]']"
    :title="title"
    data-testid="channel-badge"
  >
    <UiIcon name="shipping" :size="size === 'md' ? 14 : 11" />
    {{ d.name }}
  </span>
</template>
