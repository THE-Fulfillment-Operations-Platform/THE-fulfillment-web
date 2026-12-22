import { useAuthStore } from '~/stores/auth'
import { useToastStore } from '~/stores/toast'
import { postSession, sessionChannel, type SessionMsg } from '~/utils/sessionChannel'

// Session lifecycle guard (client-only). Runs after auth.client.ts has restored
// the session and covers:
//   1. Idle timeout   — sign out after N minutes of no user activity (mouse, key,
//      scanner keydown, touch, scroll). N = NUXT_PUBLIC_IDLE_LOGOUT_MINUTES (mặc
//      định 30). Một phút trước đó hiện thông báo "Sắp tự đăng xuất".
//   2. Expiry sweep   — sign out the moment the stored token passes expires_at.
//   3. Cross-tab sync — đăng xuất ở tab nào thì mọi tab đăng xuất; tab mới mở xin
//      phiên từ tab cũ; thao tác ở tab nào cũng tính là còn hoạt động (BroadcastChannel,
//      vì sessionStorage không chia sẻ giữa các tab).
// It also revalidates the restored token against /api/me once on boot.

const CHECK_INTERVAL_MS = 5 * 1000
const WARN_BEFORE_MS = 60 * 1000
const ME_REFRESH_MS = 60 * 1000
const ACTIVITY_BROADCAST_MS = 5 * 1000
// Genuine user-interaction events only. Deliberately excludes 'visibilitychange'
// so merely tabbing back to the app does not reset the idle countdown.
const ACTIVITY_EVENTS = ['mousedown', 'mousemove', 'wheel', 'keydown', 'scroll', 'touchstart'] as const

export default defineNuxtPlugin(() => {
  const auth = useAuthStore()
  const toast = useToastStore()
  const router = useRouter()
  const config = useRuntimeConfig()

  const minutes = Number(config.public.idleLogoutMinutes)
  const idleLimitMs = (Number.isFinite(minutes) && minutes > 0 ? minutes : 720) * 60 * 1000
  // Giới hạn rất ngắn (test) thì báo trước tối đa một nửa thời gian.
  const warnMs = Math.min(WARN_BEFORE_MS, idleLimitMs / 2)

  let lastActivity = Date.now()
  let lastBroadcast = 0
  let warnToast: number | null = null

  function dismissWarn() {
    if (warnToast !== null) toast.dismiss(warnToast)
    warnToast = null
  }

  const markActive = () => {
    const now = Date.now()
    lastActivity = now
    if (warnToast !== null) dismissWarn()
    if (auth.isAuthenticated && now - lastBroadcast >= ACTIVITY_BROADCAST_MS) {
      lastBroadcast = now
      postSession({ type: 'activity' })
    }
  }
  ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, markActive, { passive: true }))

  function toLogin(withRedirect: boolean) {
    const current = router.currentRoute.value
    if (current.path === '/login') return
    router.push(withRedirect ? { path: '/login', query: { redirect: current.fullPath } } : { path: '/login' })
  }

  function endSession(reason: 'idle' | 'expired') {
    if (!auth.isAuthenticated) return
    dismissWarn()
    auth.clear()
    toast.info(
      reason === 'idle'
        ? 'Đã tự đăng xuất do không hoạt động. Vui lòng đăng nhập lại.'
        : 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    )
    toLogin(true)
  }

  function tick() {
    if (!auth.isAuthenticated) return dismissWarn()
    if (auth.isExpired()) return endSession('expired')
    const idle = Date.now() - lastActivity
    if (idle >= idleLimitMs) return endSession('idle')
    if (idle >= idleLimitMs - warnMs && warnToast === null) {
      warnToast = toast.info('Sắp tự đăng xuất do không hoạt động. Thao tác bất kỳ để ở lại.', idleLimitMs - idle)
    }
  }
  const timer = setInterval(tick, CHECK_INTERVAL_MS)

  // Liên lạc giữa các tab (xem utils/sessionChannel.ts).
  const ch = sessionChannel()
  const onMsg = (ev: MessageEvent<SessionMsg>) => {
    const m = ev.data
    if (!m) return
    if (m.type === 'request' && auth.isAuthenticated) {
      postSession({ type: 'session', token: auth.token!, user: JSON.parse(JSON.stringify(auth.user)), expiresAt: auth.expiresAt })
    } else if (m.type === 'logout' && auth.isAuthenticated) {
      dismissWarn()
      auth.clear(false)
      toLogin(false)
    } else if (m.type === 'activity') {
      lastActivity = Date.now()
      if (warnToast !== null) dismissWarn()
    }
  }
  ch?.addEventListener('message', onMsg)

  // Boot revalidation: confirm the restored token is still accepted. A rejected
  // token 401s inside refreshMe → the api.client interceptor clears + redirects.
  if (auth.isAuthenticated) void auth.refreshMe()

  // Quyền có thể được quản trị đổi giữa ca: quay lại tab thì làm mới /me (tối đa
  // mỗi phút một lần) để menu và nút khớp quyền mới. Cũng kiểm hạn idle ngay vì
  // timer của tab nền bị trình duyệt bóp.
  let lastMeRefresh = Date.now()
  const onVisible = () => {
    if (document.visibilityState !== 'visible' || !auth.isAuthenticated) return
    tick()
    if (!auth.isAuthenticated) return
    if (Date.now() - lastMeRefresh < ME_REFRESH_MS) return
    lastMeRefresh = Date.now()
    void auth.refreshMe()
  }
  document.addEventListener('visibilitychange', onVisible)

  // Tidy up listeners/timer across HMR reloads in dev.
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      clearInterval(timer)
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, markActive))
      ch?.removeEventListener('message', onMsg)
      document.removeEventListener('visibilitychange', onVisible)
    })
  }
})
