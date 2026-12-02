#!/usr/bin/env node
// Chạy bài tự kiểm Tổng quan — kỳ "Đã xuất kho" theo ngày VN + bảng chặng
// (tests/dashboardStages.selftest.ts): gói bằng esbuild như test:batch-stages rồi chạy
// trên node dưới 3 múi giờ máy — kết quả phải như nhau vì ngày là ngày của xưởng.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'dashboard-'))
const out = join(dir, 'selftest.mjs')
try {
  execFileSync('./node_modules/.bin/esbuild', [
    'tests/dashboardStages.selftest.ts', '--bundle', '--platform=node', '--format=esm',
    `--outfile=${out}`, '--log-level=warning',
  ], { stdio: 'inherit' })
  for (const tz of ['Asia/Ho_Chi_Minh', 'UTC', 'America/Los_Angeles']) {
    execFileSync('node', [out], { stdio: 'inherit', env: { ...process.env, TZ: tz } })
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
