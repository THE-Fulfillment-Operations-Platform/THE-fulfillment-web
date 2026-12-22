export const TOKEN_KEY = 'the_token'
export const USER_KEY = 'the_user'
// RFC3339 expiry the backend returns with the token, kept so the client can
// proactively end an expired session instead of waiting for the next 401.
export const EXPIRES_KEY = 'the_expires'

// Phiên đăng nhập nằm ở localStorage: bền qua đóng trình duyệt, dùng chung giữa các tab
// (anh Kiên 22/12: mỗi máy giữ mặc định tài khoản của chức năng, không tự đăng xuất).
// Chỉ nút Đăng xuất, hết hạn token (EXPIRES_KEY) hoặc 401 mới xoá phiên.
export const SESSION_KEYS = [TOKEN_KEY, USER_KEY, EXPIRES_KEY] as const

export function removeStoredSession() {
  try {
    SESSION_KEYS.forEach((k) => localStorage.removeItem(k))
  } catch {
    // localStorage bị chặn: không có gì để dọn.
  }
}
