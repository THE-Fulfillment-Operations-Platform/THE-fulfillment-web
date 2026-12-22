// Kênh liên lạc giữa các tab CÙNG trình duyệt, CÙNG origin (BroadcastChannel không
// bao giờ ra khỏi trình duyệt hay sang máy khác). Phiên nằm ở localStorage nên tab
// mới tự đọc được; kênh chỉ dùng cho:
//   - 'logout': một tab đăng xuất (hoặc hết hạn / 401) thì mọi tab đăng xuất theo.
//   - 'activity': thao tác ở tab nào cũng tính là "còn người dùng" cho đồng hồ idle
//     (chỉ có tác dụng khi bật tự thoát).
export type SessionMsg = { type: 'logout' } | { type: 'activity' }

let channel: BroadcastChannel | null | undefined

export function sessionChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel
  channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('the-fulfillment-session')
  return channel
}

export function postSession(msg: SessionMsg) {
  try {
    sessionChannel()?.postMessage(msg)
  } catch {
    // kênh đã đóng: bỏ qua. (Object reactive của Vue làm postMessage ném
    // DataCloneError ở đây — luôn gửi bản JSON thuần.)
  }
}
