<script setup lang="ts">
// "Đơn vị gửi" của đơn ở trang chi tiết: đơn đi THE hay GKE… và vì sao (tự nhận
// theo link label, hay có người chọn hẳn). Người có quyền Đơn hàng — Thao tác đổi
// được: chọn một đơn vị (chọn hẳn — link label không ghi đè nữa) hoặc "Tự động"
// (bỏ lựa chọn, link label quyết định lại).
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

const AUTO = 'auto'
const choice = ref<string>('')
watch(
  () => [props.channelId, props.explicit] as const,
  ([id, explicit]) => {
    choice.value = explicit && id != null ? String(id) : AUTO
  },
  { immediate: true },
)
const options = computed(() => [
  { value: AUTO, label: 'Tự động (theo link label)' },
  ...channels.active.value.map((c) => ({ value: String(c.id), label: c.name })),
])
const current = computed(() => (props.explicit && props.channelId != null ? String(props.channelId) : AUTO))
const dirty = computed(() => choice.value !== current.value)

const how = computed(() => {
  if (props.channelId == null) return 'Chưa rõ — link label không khớp đơn vị gửi nào. Chọn đơn vị ở đây hoặc ở Quét in label.'
  if (props.explicit) return 'Đã chọn hẳn (file import cột Dịch vụ gửi, hoặc chọn tay) — đổi link label không làm đổi.'
  return props.hasLabel ? 'Tự nhận theo tên miền của link label.' : 'Đơn không có label ngoài → đơn vị mặc định.'
})

const saving = ref(false)
async function save() {
  if (saving.value || !dirty.value) return
  saving.value = true
  try {
    const body = choice.value === AUTO ? ({ auto: true } as const) : { shipping_channel_id: Number(choice.value) }
    const { data } = await ordersApi.setShippingChannel(props.orderId, body)
    toast.success(
      `Đơn ${props.internalCode}: ${data.channel_unknown ? 'chưa rõ đơn vị gửi' : `đi ${data.shipping_channel_name}`}` +
        (choice.value === AUTO ? ' (tự động)' : ''),
    )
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
    <div v-if="canEdit" class="mt-3 flex flex-col gap-2 sm:flex-row">
      <UiSelect v-model="choice" :options="options" aria-label="Đổi đơn vị gửi" class="flex-1" />
      <button type="button" class="btn-primary px-3 py-1.5 text-xs" :disabled="!dirty || saving" @click="save">
        <UiSpinner v-if="saving" :size="14" /> Lưu
      </button>
    </div>
  </div>
</template>
