import { useAuthStore } from '~/stores/auth'

// Khôi phục phiên từ localStorage trước khi route đầu tiên render (đóng trình
// duyệt mở lại vẫn còn đăng nhập; token hết hạn thì hydrate() tự bỏ).
export default defineNuxtPlugin(() => {
  useAuthStore().hydrate()
})
