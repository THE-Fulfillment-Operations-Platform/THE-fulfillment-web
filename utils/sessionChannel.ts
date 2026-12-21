// Kênh liên lạc giữa các tab CÙNG trình duyệt, CÙNG origin (BroadcastChannel không
// bao giờ ra khỏi trình duyệt hay sang máy khác). Dùng cho 3 việc:
//   - 'request' / 'session': tab mới mở (link mở tab mới, chuột giữa, Ctrl+click)
//     không có sessionStorage → hỏi tab đang đăng nhập, nhận lại phiên.
//   - 'logout': một tab đăng xuất (hoặc hết hạn / 401) thì mọi tab đăng xuất theo.
//   - 'activity': thao tác ở tab nào cũng tính là "còn người dùng" cho đồng hồ idle.
// Đóng hết tab thì không còn ai trả lời → mở lại phải đăng nhập.
export type SessionMsg =
  | { type: 'request' }
  | { type: 'session'; token: string; user: unknown; expiresAt: string | null }
  | { type: 'logout' }
  | { type: 'activity' }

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
