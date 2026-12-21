<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { useToastStore } from '~/stores/toast'
import { ApiError, errorMessage } from '~/utils/api-error'
import { useApiDocsUrl } from '~/composables/useApiDocsUrl'

definePageMeta({ layout: 'auth' })

const auth = useAuthStore()
const toast = useToastStore()
const route = useRoute()
const apiDocsUrl = useApiDocsUrl()

// Tên ô ngẫu nhiên mỗi lần mở trang + ô mật khẩu KHÔNG phải type=password:
// Chrome không có gì để tự điền / hỏi "Lưu mật khẩu?" (máy xưởng dùng chung).
const rnd = Math.random().toString(36).slice(2, 8)
const emailName = `u_${rnd}`
const passwordName = `p_${rnd}`
// readonly tới khi bấm vào ô: chặn Chrome điền trước khi người dùng chạm vào.
const armed = ref(false)
const email = ref('')
const password = ref('')
const submitting = ref(false)
const errorMsg = ref<string | null>(null)

onMounted(() => {
  // Luôn trắng khi mở (kể cả khi trình duyệt khôi phục trang từ cache lùi/tiến).
  email.value = ''
  password.value = ''
  window.addEventListener('pageshow', (e) => {
    if ((e as PageTransitionEvent).persisted) {
      email.value = ''
      password.value = ''
    }
  })
})

async function submit() {
  submitting.value = true
  errorMsg.value = null
  try {
    const user = await auth.login(email.value.trim(), password.value)
    toast.success(`Xin chào ${user.full_name || user.email}`)
    const redirect = (route.query.redirect as string) || auth.homeRoute
    // Sellers always go to the seller area regardless of redirect target.
    await navigateTo(user.role === 'SELLER' ? '/seller' : redirect)
  } catch (e) {
    // During login a 401 always means the email/password combo was rejected —
    // show that plainly instead of the generic "session expired" copy.
    errorMsg.value =
      e instanceof ApiError && (e.code === 'UNAUTHORIZED' || e.status === 401)
        ? 'Sai email hoặc mật khẩu.'
        : errorMessage(e)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="card w-full max-w-md p-6 shadow-soft sm:p-8">
    <div class="mb-6 text-center">
      <div class="mb-4 flex justify-center">
        <AppLogo variant="mark" />
      </div>
      <h1 class="sr-only">BGDecor Fulfillment</h1>
      <p class="text-sm text-muted-foreground">Đăng nhập hệ thống vận hành xưởng</p>
    </div>

    <form class="space-y-4" autocomplete="off" @submit.prevent="submit">
      <div>
        <label class="label" for="email">Email / tên đăng nhập</label>
        <input
          id="email"
          v-model="email"
          :name="emailName"
          type="text"
          class="input"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          data-lpignore="true"
          data-1p-ignore
          :readonly="!armed"
          required
          @focus="armed = true"
        />
      </div>
      <div>
        <label class="label" for="password">Mật khẩu</label>
        <input
          id="password"
          v-model="password"
          :name="passwordName"
          type="text"
          class="input pw-mask"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          data-lpignore="true"
          data-1p-ignore
          :readonly="!armed"
          required
          @focus="armed = true"
        />
      </div>

      <p v-if="errorMsg" class="rounded-md bg-red-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-red-700 dark:text-rose-300">
        {{ errorMsg }}
      </p>

      <button type="submit" class="btn-primary w-full" :disabled="submitting">
        <UiSpinner v-if="submitting" :size="16" />
        {{ submitting ? 'Đang đăng nhập…' : 'Đăng nhập' }}
      </button>
    </form>

    <!-- Lối vào hướng dẫn cài app: đặt ở màn đăng nhập vì đây là trang mọi nhân
         viên đều nhìn thấy khi mở hệ thống lần đầu trên điện thoại. -->
    <NuxtLink
      to="/install"
      class="mt-5 flex items-center justify-center gap-2 border-t border-border pt-4 text-sm text-primary hover:underline"
    >
      <UiIcon name="download" :size="16" />
      Cài app vào màn hình chính điện thoại
    </NuxtLink>
    <!-- Người ngoài (đội kỹ thuật của đối tác) chưa có tài khoản vẫn phải tìm
         được tài liệu kết nối từ trang đầu tiên họ thấy. -->
    <a
      :href="apiDocsUrl"
      target="_blank"
      rel="noopener"
      class="mt-3 flex items-center justify-center gap-2 text-sm text-primary hover:underline"
    >
      <UiIcon name="link" :size="16" />
      Tài liệu kết nối API cho đối tác
    </a>
  </div>
</template>

<style scoped>
/* Che ký tự như ô mật khẩu mà không dùng type=password (xem ghi chú ở script). */
.pw-mask {
  -webkit-text-security: disc;
}
</style>
