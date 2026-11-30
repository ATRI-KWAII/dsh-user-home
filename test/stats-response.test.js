import test from 'node:test'
import assert from 'node:assert/strict'

import { serializeStats } from '../lib/stats-response.js'

test('索引构建失败时返回 ok:false，而不是伪装成空数据', () => {
  const { status, body } = serializeStats(
    { status: 'error', progress: { done: 3, total: 10 }, error: '磁盘炸了', summary: null },
    'Asia/Shanghai',
  )

  assert.equal(status, 500)
  assert.equal(body.ok, false)
  assert.equal(body.error, '磁盘炸了')
  // 关键：不能出现 daily/lifetimeTokens 这类字段，否则页面会当成「真的没有活动」
  assert.equal(body.daily, undefined)
  assert.equal(body.lifetimeTokens, undefined)
})

test('首次构建中：ok 为 true、building 为 true、不带 summary', () => {
  const { status, body } = serializeStats(
    { status: 'building', progress: { done: 4, total: 648 }, error: null, summary: null },
    'Asia/Shanghai',
  )

  assert.equal(status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.building, true)
  assert.equal(body.status, 'building')
  assert.equal(body.daily, undefined)
})

test('就绪后：building 为 false，summary 平铺进响应', () => {
  const summary = { lifetimeTokens: 123, daily: { '2026-11-16': 100 }, peakDate: '2026-11-16' }
  const { status, body } = serializeStats(
    { status: 'ready', progress: { done: 648, total: 648 }, error: null, summary },
    'Asia/Shanghai',
  )

  assert.equal(status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.building, false)
  assert.equal(body.lifetimeTokens, 123)
  assert.deepEqual(body.daily, { '2026-11-16': 100 })
  assert.equal(body.timezone, 'Asia/Shanghai')
})

test('后台刷新时（有旧 summary、status 为 building）继续下发旧数据', () => {
  const summary = { lifetimeTokens: 9, daily: {} }
  const { body } = serializeStats(
    { status: 'building', progress: { done: 1, total: 2 }, error: null, summary },
    'Asia/Shanghai',
  )

  assert.equal(body.building, true)
  assert.equal(body.lifetimeTokens, 9)
})
