<script setup lang="ts">
// Danh mục "Đơn vị gửi" (THE, GKE…): đơn đi với hãng nào. Màn Quét in label hiện
// "ĐI <TÊN>" theo màu của đơn vị; màn Đơn hàng / Chờ gửi hàng lọc theo nó.
//
// Mỗi đơn tự có đơn vị theo luật: không có label ngoài → đơn vị "Mặc định cho đơn
// không có label" (THE); có label ngoài → đơn vị có tên miền khớp link label (link
// file.gkelogistics.com/... → GKE); không khớp → "Chưa rõ" (phải chọn khi quét in).
// Cột "Dịch vụ gửi" trong file import, hoặc chọn tay, thì đè luật đó.
//
// Xem: Master Data — Xem. Thêm / sửa / xoá: Master Data — Thao tác (API kiểm lại).
import type { ShippingChannel, ShippingChannelColor } from '~/types'
import { shippingChannelsApi } from '~/services/api'
import type { ShippingChannelInput } from '~/services/api'
import { CHANNEL_COLORS, CHANNEL_COLOR_KEYS, channelColorClasses } from '~/utils/shippingChannels'
import { useShippingChannels } from '~/composables/useShippingChannels'
import { errorMessage } from '~/utils/api-error'
import { useToastStore } from '~/stores/toast'
import { useAuthStore } from '~/stores/auth'
import { useConfirm } from '~/composables/useConfirm'

const toast = useToastStore()
const auth = useAuthStore()
const canEdit = computed(() => auth.can('master_data.manage'))
const shared = useShippingChannels()

const rows = ref<ShippingChannel[]>([])
const loading = ref(true)
const loadError = ref('')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const { data } = await shippingChannelsApi.list({ with_counts: true })
    rows.value = data ?? []
  } catch (e) {
    loadError.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

// Sau mỗi lần lưu: tải lại bảng này và danh mục dùng chung (các màn khác thấy ngay).
async function refreshAll() {
  await Promise.all([load(), shared.load(true)])
}

// ---- Thêm / sửa ----
const formOpen = ref(false)
const editing = ref<ShippingChannel | null>(null)
const saving = ref(false)
const form = reactive({
  name: '',
  color: 'slate' as ShippingChannelColor,
  domains: '',
  is_active: true,
  is_default_no_label: false,
  sort_order: 0,
})

function openCreate() {
  editing.value = null
  const maxSort = rows.value.reduce((m, c) => Math.max(m, c.sort_order), 0)
  const used = new Set(rows.value.map((c) => c.color))
  Object.assign(form, {
    name: '',
    color: CHANNEL_COLOR_KEYS.find((k) => !used.has(k)) ?? 'slate',
    domains: '',
    is_active: true,
    is_default_no_label: false,
    sort_order: maxSort + 10,
  })
  formOpen.value = true
}

function openEdit(c: ShippingChannel) {
  editing.value = c
  Object.assign(form, {
    name: c.name,
    color: (c.color as ShippingChannelColor) || 'slate',
    domains: (c.domains ?? []).join('\n'),
    is_active: c.is_active,
    is_default_no_label: c.is_default_no_label,
    sort_order: c.sort_order,
  })
  formOpen.value = true
}

// Ô tên miền: mỗi dòng một tên miền (dấu phẩy / khoảng trắng cũng được). Dán cả
// link cũng được — máy chủ tự lấy phần tên miền.
function parseDomains(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((d) => d.trim())
    .filter(Boolean)
}

async function save() {
  if (saving.value) return
  if (!form.name.trim()) {
    toast.error('Nhập tên đơn vị gửi')
    return
  }
  const body: ShippingChannelInput = {
    name: form.name.trim(),
    color: form.color,
    domains: parseDomains(form.domains),
    is_active: form.is_active,
    sort_order: Number(form.sort_order) || 0,
  }
  // Mặc định chỉ CHUYỂN được (tick ở đơn vị khác) — không gửi "bỏ tick" cho đơn vị đang là mặc định.
  if (!editing.value?.is_default_no_label) body.is_default_no_label = form.is_default_no_label
  saving.value = true
  try {
    const { data } = editing.value
      ? await shippingChannelsApi.update(editing.value.id, body)
      : await shippingChannelsApi.create(body)
    const extra = data.backfilled_orders > 0 ? ` — ${data.backfilled_orders} đơn chưa rõ vừa được gán đơn vị theo tên miền` : ''
    toast.success(`Đã lưu đơn vị gửi ${data.name}${extra}`)
    formOpen.value = false
    await refreshAll()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    saving.value = false
  }
}

// ---- Bật / tắt nhanh, xoá ----
const busyId = ref<number | null>(null)

async function toggleActive(c: ShippingChannel) {
  if (busyId.value) return
  busyId.value = c.id
  try {
    await shippingChannelsApi.update(c.id, { is_active: !c.is_active })
    toast.success(c.is_active ? `Đã ngừng dùng ${c.name}` : `Đã dùng lại ${c.name}`)
    await refreshAll()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    busyId.value = null
  }
}

async function remove(c: ShippingChannel) {
  if (busyId.value) return
  const ok = await useConfirm().confirm({
    title: 'Xoá đơn vị gửi',
    message: `Xoá đơn vị gửi ${c.name}? Chỉ xoá được khi chưa đơn nào dùng — đơn vị đã có đơn thì bỏ tick "Đang dùng" để ngừng dùng.`,
    confirmText: 'Xoá',
    tone: 'danger',
  })
  if (!ok) return
  busyId.value = c.id
  try {
    await shippingChannelsApi.remove(c.id)
    toast.success(`Đã xoá đơn vị gửi ${c.name}`)
    await refreshAll()
  } catch (e) {
    toast.error(errorMessage(e))
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <div class="card overflow-hidden" data-testid="shipping-channels-card">
    <div class="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
      <h3 class="flex items-center gap-2 text-sm font-semibold text-foreground">
        <UiIcon name="shipping" :size="16" /> Đơn vị gửi
      </h3>
      <button v-if="canEdit" type="button" class="btn-secondary px-3 py-1.5 text-xs" @click="openCreate">
        <UiIcon name="plus" :size="14" /> Thêm đơn vị
      </button>
    </div>

    <div class="space-y-3 p-5">
      <p class="text-xs text-muted-foreground">
        Đơn đi với hãng nào. Đơn <b class="text-foreground">không có label ngoài</b> đi đơn vị
        <b class="text-foreground">mặc định</b>; đơn <b class="text-foreground">có label ngoài</b> đi đơn vị có
        <b class="text-foreground">tên miền</b> khớp link label (vd. <span class="font-mono">gkelogistics.com</span>
        khớp link <span class="font-mono">file.gkelogistics.com/…</span>). Không khớp đơn vị nào thì đơn là
        <span class="rounded bg-red-600 px-1 font-semibold text-white">Chưa rõ</span> và màn Quét in label bắt chọn
        đơn vị trước khi in. Cột <b class="text-foreground">Dịch vụ gửi</b> trong file import (ghi đúng tên ở đây)
        thì chọn hẳn, không theo link label nữa.
      </p>

      <UiStateBlock :loading="loading" :error="loadError" :empty="!loading && !loadError && rows.length === 0" empty-text="Chưa có đơn vị gửi nào." @retry="load">
        <ul class="divide-y divide-border rounded-md border border-border">
          <li v-for="c in rows" :key="c.id" class="flex flex-wrap items-center gap-3 px-3 py-2.5" :class="c.is_active ? '' : 'opacity-60'">
            <span class="inline-flex min-w-[4.5rem] items-center justify-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold" :class="channelColorClasses(c.color)">
              <UiIcon name="shipping" :size="13" /> {{ c.name }}
            </span>
            <div class="min-w-0 flex-1 text-xs">
              <div class="flex flex-wrap items-center gap-1.5">
                <span
                  v-if="c.is_default_no_label"
                  class="rounded-md bg-primary/10 px-1.5 py-0.5 font-semibold text-primary"
                  title="Đơn không có label ngoài đi đơn vị này"
                >Mặc định cho đơn không có label</span>
                <span v-if="!c.is_active" class="rounded-md bg-muted px-1.5 py-0.5 font-medium text-muted-foreground">Ngừng dùng</span>
                <span class="text-muted-foreground">{{ c.order_count ?? 0 }} đơn</span>
              </div>
              <p class="mt-0.5 break-all text-muted-foreground">
                <template v-if="c.domains?.length">Tên miền: <span class="font-mono text-foreground">{{ c.domains.join(', ') }}</span></template>
                <template v-else-if="!c.is_default_no_label">Không có tên miền — chỉ nhận đơn ghi rõ ở cột Dịch vụ gửi / chọn tay</template>
              </p>
            </div>
            <div v-if="canEdit" class="flex shrink-0 items-center gap-1.5">
              <button
                v-if="!c.is_default_no_label"
                type="button"
                class="btn-secondary px-2.5 py-1 text-xs"
                :disabled="busyId === c.id"
                :title="c.is_active ? 'Ngừng dùng: không tự nhận đơn mới, không hiện trong ô chọn; đơn cũ giữ nguyên' : 'Dùng lại'"
                @click="toggleActive(c)"
              >
                {{ c.is_active ? 'Ngừng dùng' : 'Dùng lại' }}
              </button>
              <button type="button" class="btn-secondary px-2.5 py-1 text-xs" @click="openEdit(c)">
                <UiIcon name="pencil" :size="13" /> Sửa
              </button>
              <button
                v-if="!c.is_default_no_label && !c.order_count"
                type="button"
                class="btn-secondary px-2.5 py-1 text-xs text-rose-600 dark:text-rose-400"
                :disabled="busyId === c.id"
                @click="remove(c)"
              >
                <UiIcon name="trash" :size="13" />
              </button>
            </div>
          </li>
        </ul>
      </UiStateBlock>
      <p v-if="!canEdit" class="text-xs text-muted-foreground">Tài khoản chỉ có quyền xem Master Data — không sửa được danh mục này.</p>
    </div>

    <UiModal v-model="formOpen" :title="editing ? `Sửa đơn vị gửi ${editing.name}` : 'Thêm đơn vị gửi'">
      <form class="space-y-4" @submit.prevent="save">
        <div>
          <label class="label" for="ch-name">Tên (ghi đúng tên này ở cột Dịch vụ gửi của file import)</label>
          <input id="ch-name" v-model="form.name" class="input" maxlength="60" placeholder="GKE" autocomplete="off" />
        </div>
        <div>
          <span class="label">Màu (banner "ĐI …" ở màn Quét in label)</span>
          <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Màu">
            <button
              v-for="k in CHANNEL_COLOR_KEYS"
              :key="k"
              type="button"
              role="radio"
              :aria-checked="form.color === k"
              class="rounded-md px-2.5 py-1 text-xs font-semibold ring-offset-2 ring-offset-card"
              :class="[CHANNEL_COLORS[k].classes, form.color === k ? 'ring-2 ring-foreground' : 'opacity-80 hover:opacity-100']"
              @click="form.color = k"
            >
              {{ CHANNEL_COLORS[k].label }}
            </button>
          </div>
          <p class="mt-2 inline-flex items-center gap-2 text-xs text-muted-foreground">
            Xem trước:
            <span class="rounded-md px-3 py-1 text-sm font-black tracking-wide" :class="channelColorClasses(form.color)">ĐI {{ (form.name || 'TÊN').toUpperCase() }}</span>
          </p>
        </div>
        <div>
          <label class="label" for="ch-domains">Tên miền link label để tự nhận (mỗi dòng một tên miền, có thể để trống)</label>
          <textarea id="ch-domains" v-model="form.domains" rows="3" class="input font-mono text-xs" placeholder="gkelogistics.com" />
          <p class="mt-1 text-xs text-muted-foreground">
            Khớp cả tên miền con: <span class="font-mono">gkelogistics.com</span> nhận
            <span class="font-mono">file.gkelogistics.com</span>, không nhận <span class="font-mono">evilgkelogistics.com</span>.
          </p>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="ch-sort">Thứ tự hiển thị</label>
            <input id="ch-sort" v-model.number="form.sort_order" type="number" class="input" />
          </div>
          <div class="flex flex-col justify-end gap-2 text-sm">
            <label class="inline-flex items-center gap-2" :title="editing?.is_default_no_label ? 'Đơn vị mặc định luôn phải đang dùng' : ''">
              <input v-model="form.is_active" type="checkbox" class="h-4 w-4 rounded border-border" :disabled="editing?.is_default_no_label" />
              Đang dùng
            </label>
            <label class="inline-flex items-center gap-2" :title="editing?.is_default_no_label ? 'Muốn đổi: đánh dấu mặc định ở đơn vị khác' : ''">
              <input v-model="form.is_default_no_label" type="checkbox" class="h-4 w-4 rounded border-border" :disabled="editing?.is_default_no_label" />
              Mặc định cho đơn không có label
            </label>
          </div>
        </div>
        <p v-if="form.is_default_no_label && !editing?.is_default_no_label" class="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          Đơn vị mặc định hiện tại sẽ thôi là mặc định. Đơn cũ giữ nguyên đơn vị đang có; chỉ đơn mới không có label đi đơn vị này.
        </p>
      </form>
      <template #footer>
        <button class="btn-secondary" :disabled="saving" @click="formOpen = false">Huỷ</button>
        <button class="btn-primary" :disabled="saving" @click="save">
          <UiSpinner v-if="saving" :size="16" /> Lưu
        </button>
      </template>
    </UiModal>
  </div>
</template>
