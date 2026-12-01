<script setup lang="ts">
// "Đơn vị gửi" của đơn ở trang chi tiết: đơn đi THE hay GKE… Đơn vị CHỈ đến từ cột
// "Dịch vụ gửi" lúc import hoặc chọn tay; để trống = THE (đơn vị mặc định). Link
// label không bao giờ tự đổi đơn vị. Người có quyền Đơn hàng — Thao tác chọn lại
// được. Đơn có link label không chọn được đơn vị mặc định (THE không gửi đơn có
// label ngoài) — API kiểm lại, kể cả link thuộc tên miền của hãng khác.
import { ordersApi } from '~/services/api'
import ChannelBadge from '~/components/orders/ChannelBadge.vue'
import { useShippingChannels } from '~/composables/useShippingChannels'
import { errorMessage } from '~/utils/api-error'
import { useToastStore } from '~/stores/toast'
import { useAuthStore } from '~/stores/auth'

const props = defineProps<{
  orderId: number
  internalCode: string
  channelId?: number | null
  explicit?: boolean
  hasLabel?: boolean
}>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const toast = useToastStore()
const auth = useAuthStore()
const canEdit = computed(() => auth.can('orders.manage'))
const channels = useShippingChannels()
onMounted(() => channels.load())

const choice = ref<string>('')
watch(
  () => props.channelId,
  (id) => {
    choice.value = id != null ? String(id) : ''
  },
  { immediate: true },
)
// Đơn có link label: bỏ đơn vị mặc định khỏi danh sách (không chọn được).
const options = computed(() =>
  channels.active.value
    .filter((c) => !(props.hasLabel && c.is_default_no_label))
    .map((c) => ({ value: String(c.id), label: c.name })),
)
const dirty = computed(() => choice.value !== '' && choice.value !== (props.channelId != null ? String(props.channelId) : ''))

const how = computed(() => {
  if (props.channelId == null) return 'Chưa rõ (đơn cũ có link label, chưa có đơn vị) — chọn hãng của label ở đây hoặc ở Quét in label.'
  if (props.explicit) return 'Đã ghi ở cột Dịch vụ gửi hoặc chọn tay.'
  return 'Đơn vị mặc định — cột Dịch vụ gửi để trống.'
})

const saving = ref(false)
async function save() {
  if (saving.value || !dirty.value) return
  saving.value = true
  try {
    const { data } = await ordersApi.setShippingChannel(props.orderId, { shipping_channel_id: Number(choice.value) })
    toast.success(`Đơn ${props.internalCode}: đi ${data.shipping_channel_name}`)
    emit('changed')
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="card p-4 text-sm" data-testid="shipping-channel-card">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="font-semibold text-foreground">Đơn vị gửi</p>
      <ChannelBadge :channel-id="channelId" :explicit="explicit" size="md" />
    </div>
    <p class="mt-1 text-xs text-muted-foreground">{{ how }}</p>
    <p v-if="hasLabel" class="mt-1 text-xs text-muted-foreground">
      Đơn có link label phải đi đúng hãng của label (không đi THE).
    </p>
    <div v-if="canEdit" class="mt-3 flex flex-col gap-2 sm:flex-row">
      <UiSelect v-model="choice" :options="options" placeholder="Chọn đơn vị gửi…" aria-label="Đổi đơn vị gửi" class="flex-1" />
      <button type="button" class="btn-primary px-3 py-1.5 text-xs" :disabled="!dirty || saving" @click="save">
        <UiSpinner v-if="saving" :size="14" /> Lưu
      </button>
    </div>
  </div>
</template>
