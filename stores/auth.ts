import { defineStore } from 'pinia'
import type { Role, User } from '~/types'
import { authApi } from '~/services/api'
import { TOKEN_KEY, USER_KEY, EXPIRES_KEY, purgeLegacyLocalSession } from '~/utils/storage'
import { postSession, sessionChannel, type SessionMsg } from '~/utils/sessionChannel'
import { firstAccessiblePath, userCan } from '~/utils/navigation'

interface AuthState {
  token: string | null
  user: User | null
  /** RFC3339 token expiry from the login response; null when the API omits it. */
  expiresAt: string | null
  loading: boolean
}

export const useAuthStore = defineStore('auth', {
  state: (): AuthState => ({
    token: null,
    user: null,
    expiresAt: null,
    loading: false,
  }),

  getters: {
    isAuthenticated: (s): boolean => !!s.token && !!s.user,
    role: (s): Role | null => s.user?.role ?? null,
    isSeller: (s): boolean => s.user?.role === 'SELLER',
    /**
     * Qua được các cửa "Admin/Owner" (xoá đơn / master data, hạ QC, huỷ đơn THE…).
     * Khớp Role.HasAdminRights ở backend: OWNER, ADMIN và Kỹ thuật viên.
     */
    hasAdminRights: (s): boolean => ['OWNER', 'ADMIN', 'TECHNICIAN'].includes(s.user?.role ?? ''),
    /** Kỹ thuật viên — chỉ role này thấy công cụ test (tạo đơn lẻ). */
    /** OWNER hoặc Kỹ thuật viên: không bị chặn bởi tick hay luật "chỉ OWNER" (khớp Role.IsSuper ở backend). */
    isSuper: (s): boolean => ['OWNER', 'TECHNICIAN'].includes(s.user?.role ?? ''),
    isTechnician: (s): boolean => s.user?.role === 'TECHNICIAN',
    fullName: (s): string => s.user?.full_name || s.user?.email || '',
    /**
     * Có quyền `perm` ("orders.manage", "qc.view"…) không. Chỉ để ẩn/hiện giao
     * diện — backend mới là chốt chặn thật.
     */
    can(): (perm: string) => boolean {
      return (perm: string) => userCan(this.user, perm)
    },
    /** Landing route after login: the first screen this account may open. */
    homeRoute(): string {
      if (this.user?.role === 'SELLER') return '/seller'
      // CS lands on their work queue — the orders already sent to THE that still
      // need a tracking number — not on the free-text lookup, which is what they
      // reach for only when a customer calls.
      if (this.user?.role === 'CS' && userCan(this.user, 'journeys.view')) return '/journeys'
      return firstAccessiblePath(this.user) ?? '/no-access'
    },
  },

  actions: {
    /**
     * True once the stored token is past its expiry. Returns false when no
     * expiry is known (older tokens / mock) so we never lock out a valid session
     * we simply can't date — the backend 401 remains the ultimate backstop.
     */
    isExpired(): boolean {
      if (!this.expiresAt) return false
      const t = Date.parse(this.expiresAt)
      return Number.isFinite(t) && Date.now() >= t
    },

    /**
     * Hydrate from sessionStorage on app start (SPA mode). sessionStorage chết
     * cùng tab/trình duyệt: đóng trình duyệt là mất phiên, máy khác không thấy gì.
     */
    hydrate() {
      if (import.meta.server) return
      purgeLegacyLocalSession()
      const token = sessionStorage.getItem(TOKEN_KEY)
      const rawUser = sessionStorage.getItem(USER_KEY)
      if (token && rawUser) {
        try {
          this.token = token
          this.user = JSON.parse(rawUser) as User
          this.expiresAt = sessionStorage.getItem(EXPIRES_KEY)
        } catch {
          this.clear(false)
          return
        }
        // Drop a session that already expired, so we start from /login instead
        // of flashing an authed UI that 401s at once.
        if (this.isExpired()) this.clear(false)
      }
    },

    /**
     * Tab mới (chưa có sessionStorage) hỏi các tab khác cùng trình duyệt xin phiên.
     * Trả true nếu nhận được. Không ai trả lời trong `timeoutMs` → coi như chưa đăng nhập.
     */
    adoptFromOtherTab(timeoutMs = 300): Promise<boolean> {
      const ch = sessionChannel()
      if (import.meta.server || !ch || this.isAuthenticated) return Promise.resolve(this.isAuthenticated)
      return new Promise((resolve) => {
        const done = (ok: boolean) => {
          clearTimeout(timer)
          ch.removeEventListener('message', onMsg)
          resolve(ok)
        }
        const onMsg = (ev: MessageEvent<SessionMsg>) => {
          const m = ev.data
          if (m?.type !== 'session' || !m.token || !m.user) return
          this.token = m.token
          this.user = m.user as User
          this.expiresAt = m.expiresAt ?? null
          this.persist()
          done(!this.isExpired() || (this.clear(false), false))
        }
        const timer = setTimeout(() => done(false), timeoutMs)
        ch.addEventListener('message', onMsg)
        postSession({ type: 'request' })
      })
    },

    persist() {
      if (import.meta.server) return
      if (this.token) sessionStorage.setItem(TOKEN_KEY, this.token)
      if (this.user) sessionStorage.setItem(USER_KEY, JSON.stringify(this.user))
      if (this.expiresAt) sessionStorage.setItem(EXPIRES_KEY, this.expiresAt)
      else sessionStorage.removeItem(EXPIRES_KEY)
    },

    /**
     * Xoá sạch phiên: store + sessionStorage (cả bộ lọc đã nhớ của người trước) +
     * khoá localStorage đời cũ. `broadcast` = báo các tab khác đăng xuất theo.
     */
    clear(broadcast = true) {
      const wasAuthed = !!this.token
      this.token = null
      this.user = null
      this.expiresAt = null
      if (import.meta.client) {
        try {
          sessionStorage.clear()
        } catch {
          // sessionStorage bị chặn: không có gì để dọn.
        }
        purgeLegacyLocalSession()
        if (broadcast && wasAuthed) postSession({ type: 'logout' })
      }
    },

    async login(email: string, password: string) {
      this.loading = true
      try {
        const { data } = await authApi.login(email, password)
        this.token = data.token
        this.user = data.user
        this.expiresAt = data.expires_at ?? null
        this.persist()
        return data.user
      } finally {
        this.loading = false
      }
    },

    /** Refresh the current user from /api/me (best-effort). */
    async refreshMe() {
      if (!this.token) return
      try {
        const { data } = await authApi.me()
        this.user = data
        this.persist()
      } catch {
        // token likely invalid; the 401 interceptor handles redirect.
      }
    },

    logout() {
      this.clear()
      navigateTo('/login')
    },
  },
})
