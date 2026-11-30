import type { ShippingChannel } from '~/types'
import { shippingChannelsApi } from '~/services/api'

// Danh mục "Đơn vị gửi" dùng chung cho mọi màn (lọc, chip, Quét in label, chi
// tiết đơn): tải một lần mỗi phiên, giữ trong useState (không để biến cấp module).
// Nhiều nơi gọi load() cùng lúc (mỗi chip một lần) chỉ tốn MỘT request: lần gọi
// đang chạy được dùng chung. Cài đặt gọi load(true) sau khi sửa để màn khác thấy ngay.
export function useShippingChannels() {
  const list = useState<ShippingChannel[]>('shipping-channels', () => [])
  const loaded = useState<boolean>('shipping-channels-loaded', () => false)
  const inflight = useState<Promise<void> | null>('shipping-channels-inflight', () => null)

  function load(force = false): Promise<void> {
    if (loaded.value && !force) return Promise.resolve()
    if (inflight.value && !force) return inflight.value
    const p = shippingChannelsApi
      .list()
      .then(({ data }) => {
        list.value = data ?? []
        loaded.value = true
      })
      .catch(() => {
        // Phụ trợ: màn vẫn chạy (chip hiện "#id"); lần gọi sau thử lại.
      })
      .finally(() => {
        if (inflight.value === p) inflight.value = null
      })
    inflight.value = p
    return p
  }

  const byId = computed(() => new Map(list.value.map((c) => [c.id, c])))
  const active = computed(() => list.value.filter((c) => c.is_active))
  return { list, active, byId, loaded, load }
}
