import type { ShippingChannel, ShippingChannelColor } from '~/types'

// Màu "Đơn vị gửi" (THE, GKE…). Nguồn DUY NHẤT: API chỉ lưu khoá màu, mọi màn
// (chip, banner Quét in label, Cài đặt) lấy class ở đây. Nền ĐẶC + chữ trắng/đen,
// tương phản >= 4.5:1, dùng y nguyên ở sáng và tối (như utils/statusColors).
// Không có ĐỎ: banner đỏ nghĩa là "Chưa rõ đơn vị gửi". Class viết nguyên văn để
// Tailwind JIT thấy (module @nuxtjs/tailwindcss quét cả utils/).
export const CHANNEL_COLORS: Record<ShippingChannelColor, { label: string; classes: string }> = {
  blue: { label: 'Xanh dương', classes: 'bg-blue-700 text-white' },
  orange: { label: 'Cam', classes: 'bg-orange-700 text-white' },
  green: { label: 'Xanh lá', classes: 'bg-green-700 text-white' },
  violet: { label: 'Tím', classes: 'bg-violet-700 text-white' },
  teal: { label: 'Xanh ngọc', classes: 'bg-teal-700 text-white' },
  amber: { label: 'Vàng', classes: 'bg-amber-400 text-black' },
  pink: { label: 'Hồng', classes: 'bg-pink-400 text-black' },
  slate: { label: 'Xám', classes: 'bg-slate-600 text-white' },
}

export const CHANNEL_COLOR_KEYS = Object.keys(CHANNEL_COLORS) as ShippingChannelColor[]

/** Màu của đơn chưa rõ đơn vị gửi — chỉ trạng thái này được đỏ. */
export const CHANNEL_UNKNOWN_CLASSES = 'bg-red-600 text-white'

export function channelColorClasses(color?: string | null): string {
  return CHANNEL_COLORS[(color ?? '') as ShippingChannelColor]?.classes ?? CHANNEL_COLORS.slate.classes
}

/** Đơn vị gửi của một đơn để hiển thị. unknown = đơn chưa có đơn vị (id null). */
export interface ChannelDisplay {
  name: string
  classes: string
  unknown: boolean
  inactive: boolean
}

export function channelDisplay(
  id: number | null | undefined,
  byId: Map<number, ShippingChannel>,
): ChannelDisplay {
  if (id == null) return { name: 'Chưa rõ', classes: CHANNEL_UNKNOWN_CLASSES, unknown: true, inactive: false }
  const c = byId.get(id)
  if (!c) return { name: `#${id}`, classes: CHANNEL_COLORS.slate.classes, unknown: false, inactive: false }
  return { name: c.name, classes: channelColorClasses(c.color), unknown: false, inactive: !c.is_active }
}

/** Dòng chọn đơn vị cho ô lọc: "Tất cả", từng đơn vị (kể cả đã ngừng), "Chưa rõ". */
export function channelFilterOptions(list: ShippingChannel[], allLabel = 'Tất cả'): { value: string; label: string }[] {
  return [
    { value: '', label: allLabel },
    ...list.map((c) => ({ value: String(c.id), label: c.is_active ? c.name : `${c.name} (ngừng dùng)` })),
    { value: 'unknown', label: 'Chưa rõ' },
  ]
}
