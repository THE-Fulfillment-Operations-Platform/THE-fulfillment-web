import { apiGet, apiPost, apiPut, apiDelete } from '../http'
import type { ShippingChannel } from '~/types'

/** Thêm / sửa đơn vị gửi. Sửa: chỉ gửi trường cần đổi. */
export interface ShippingChannelInput {
  name?: string
  color?: string
  domains?: string[]
  is_default_no_label?: boolean
  is_active?: boolean
  sort_order?: number
}

/** Đơn vị vừa lưu + số đơn "Chưa rõ" vừa được gán nhờ tên miền mới. */
export interface ShippingChannelSaved extends ShippingChannel {
  backfilled_orders: number
}

// Danh mục "Đơn vị gửi" (Cài đặt). Đọc: mọi tài khoản nội bộ; sửa: Master Data — Thao tác.
export const shippingChannelsApi = {
  list: (params?: { with_counts?: boolean }) => apiGet<ShippingChannel[]>('/api/shipping-channels', params),
  create: (body: ShippingChannelInput) => apiPost<ShippingChannelSaved>('/api/shipping-channels', body),
  update: (id: number, body: ShippingChannelInput) => apiPut<ShippingChannelSaved>(`/api/shipping-channels/${id}`, body),
  // Chỉ xoá được đơn vị chưa đơn nào dùng; đang dùng thì API trả 409 — ngừng dùng thay vì xoá.
  remove: (id: number) => apiDelete<{ deleted: boolean }>(`/api/shipping-channels/${id}`),
}
