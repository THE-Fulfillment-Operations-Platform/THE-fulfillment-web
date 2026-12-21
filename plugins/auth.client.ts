import { useAuthStore } from '~/stores/auth'

// Restore the session before the first route renders: first from this tab's
// sessionStorage (reload), otherwise — tab mở mới trong cùng trình duyệt — xin
// phiên từ tab đang đăng nhập qua BroadcastChannel (chờ tối đa ~300 ms, chỉ khi
// tab này chưa có phiên). Mở trình duyệt mới / máy khác: không ai trả lời → /login.
export default defineNuxtPlugin(async () => {
  const auth = useAuthStore()
  auth.hydrate()
  if (!auth.isAuthenticated) await auth.adoptFromOtherTab()
})
