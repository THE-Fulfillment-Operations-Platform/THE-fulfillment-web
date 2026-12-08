<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { ROLE_LABEL } from '~/utils/enums'
import { useSidebar } from '~/composables/useSidebar'
import { usePwaInstall } from '~/composables/usePwaInstall'
import { productionSiteName } from '~/utils/productionSite'

const auth = useAuthStore()
const { toggle } = useSidebar()

// Lối tắt tới hướng dẫn cài app — ẩn khi đang chạy trong app đã cài.
const { installed } = usePwaInstall()
</script>

<template>
  <header class="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4 lg:px-6">
    <div class="flex min-w-0 items-center gap-2 sm:gap-3">
      <!-- Hamburger (mobile / tablet) -->
      <button
        class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring/30 lg:hidden"
        aria-label="Mở menu"
        @click="toggle"
      >
        <UiIcon name="menu" :size="22" />
      </button>
      <span class="hidden truncate text-sm font-medium text-muted-foreground md:block">
        BGDecor - Nền tảng điều hành xưởng
      </span>
      <span class="truncate text-sm font-semibold text-foreground md:hidden">BGDecor Fulfillment</span>
    </div>

    <div class="flex shrink-0 items-center gap-2 sm:gap-3">
      <!-- Tài khoản bị giới hạn nơi sản xuất (anh Kiên 08/12): nhắc rõ đang xem
           dữ liệu của xưởng nào, kẻo tưởng thiếu batch / đơn. -->
      <span
        v-if="auth.user?.production_site"
        class="inline-flex items-center rounded-md bg-fuchsia-100 px-2 py-0.5 text-xs font-semibold text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300"
        :title="`Tài khoản này chỉ thấy batch, đơn, QC, xuất kho của xưởng ${productionSiteName(auth.user.production_site)}`"
      >
        Xưởng {{ auth.user.production_site }}
      </span>
      <div class="hidden max-w-[12rem] text-right lg:block">
        <p class="truncate text-sm font-medium text-foreground">{{ auth.fullName }}</p>
        <p class="truncate text-xs text-muted-foreground">{{ auth.role ? ROLE_LABEL[auth.role] : '' }}</p>
      </div>
      <NuxtLink
        v-if="!installed"
        to="/install"
        class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring/30"
        title="Cài app vào màn hình chính"
        aria-label="Cài app vào màn hình chính"
      >
        <UiIcon name="download" :size="18" />
      </NuxtLink>
      <ThemeToggle />
      <button
        class="btn-secondary h-10 px-2.5 sm:h-auto sm:py-1.5"
        title="Đăng xuất"
        @click="auth.logout()"
      >
        <UiIcon name="logout" :size="16" />
        <span class="hidden sm:inline">Đăng xuất</span>
      </button>
    </div>
  </header>
</template>
