export const TOKEN_KEY = 'the_token'
export const USER_KEY = 'the_user'
// RFC3339 expiry the backend returns with the token, kept so the client can
// proactively end an expired session instead of waiting for the next 401.
export const EXPIRES_KEY = 'the_expires'

// Phiên đăng nhập CHỈ nằm trong sessionStorage (mất khi đóng tab/trình duyệt) —
// máy xưởng dùng chung, không được để tài khoản vận hành "dính" lại ở máy.
// Trước 21/12 phiên nằm ở localStorage (72h): vẫn xoá khoá cũ ở đây để máy đã
// từng đăng nhập bản cũ không còn token nào sót lại (KHÔNG chuyển sang phiên mới).
export const SESSION_KEYS = [TOKEN_KEY, USER_KEY, EXPIRES_KEY] as const

export function purgeLegacyLocalSession() {
  try {
    SESSION_KEYS.forEach((k) => localStorage.removeItem(k))
  } catch {
    // localStorage bị chặn: không có gì để dọn.
  }
}
