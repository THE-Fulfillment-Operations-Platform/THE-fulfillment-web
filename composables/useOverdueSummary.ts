import { deadlinesApi } from '~/services/api'
import type { OverdueSummary } from '~/services/api'

// Số đơn / batch trễ hạn sản xuất cho banner đầu trang Batch, Đơn hàng và Tổng
// quan. API đếm TOÀN BỘ (không theo trang), theo nơi của tài khoản. Lỗi = không
// hiện banner (phụ trợ, không làm hỏng trang).
export function useOverdueSummary() {
  const summary = ref<OverdueSummary | null>(null)
  let seq = 0
  async function load() {
    const mine = ++seq
    try {
      const { data } = await deadlinesApi.summary()
      if (mine === seq) summary.value = data
    } catch {
      if (mine === seq) summary.value = null
    }
  }
  onMounted(load)
  return { summary, load }
}
