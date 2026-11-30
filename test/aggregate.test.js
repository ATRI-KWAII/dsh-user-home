import test from 'node:test'
import assert from 'node:assert/strict'

import {
  foldSession,
  mergeSessions,
  summarize,
  dayKeyOf,
  addDays,
} from '../lib/aggregate.js'

/** 一条带 usage 的助手消息。 */
function message(time, usage) {
  return { type: 'assistant/message', time, data: { usage } }
}

/** 一条 usage，四桶齐全。 */
function usage(input, output, cacheRead, cacheWrite = 0) {
  return {
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    totalTokens: input + output + cacheRead + cacheWrite,
  }
}

test('累计 Token 含缓存读取（adr/0002）', () => {
  const folded = foldSession([
    message(Date.UTC(2026, 10, 10, 2, 0), usage(100, 50, 900)),
    message(Date.UTC(2026, 10, 10, 3, 0), usage(10, 5, 90)),
  ])
  const merged = mergeSessions([folded])
  const s = summarize(merged, { today: '2026-11-10' })

  // 1050 + 105。若有人把 cacheRead 摘掉，这里会立刻变成 165。
  assert.equal(s.lifetimeTokens, 1155)
  assert.equal(s.cacheReadTokens, 990)
  assert.equal(s.inputTokens, 110)
  assert.equal(s.outputTokens, 55)
})

test('分日固定 Asia/Shanghai：UTC 深夜归到上海的第二天', () => {
  // UTC 2026-11-15 16:30 == 上海 2026-11-16 00:30
  assert.equal(dayKeyOf(Date.UTC(2026, 10, 15, 16, 30)), '2026-11-16')
  // UTC 2026-11-15 15:30 == 上海 2026-11-15 23:30
  assert.equal(dayKeyOf(Date.UTC(2026, 10, 15, 15, 30)), '2026-11-15')
})

test('跨时区边界的两条消息分到两个不同的日', () => {
  const folded = foldSession([
    message(Date.UTC(2026, 10, 15, 15, 30), usage(1, 1, 0)), // 11-15 23:30 上海
    message(Date.UTC(2026, 10, 15, 16, 30), usage(2, 2, 0)), // 11-16 00:30 上海
  ])
  const s = summarize(mergeSessions([folded]), { today: '2026-11-16' })

  assert.deepEqual(Object.keys(s.daily).sort(), ['2026-11-15', '2026-11-16'])
  assert.equal(s.daily['2026-11-15'], 2)
  assert.equal(s.daily['2026-11-16'], 4)
})

test('峰值取按日聚合后的最大值，并带回日期', () => {
  const a = foldSession([
    message(Date.UTC(2026, 10, 10, 2, 0), usage(100, 0, 0)),
    message(Date.UTC(2026, 10, 10, 5, 0), usage(200, 0, 0)),
  ])
  const b = foldSession([
    message(Date.UTC(2026, 10, 11, 2, 0), usage(50, 0, 0)),
  ])
  const s = summarize(mergeSessions([a, b]), { today: '2026-11-11' })

  // 11-10 两天合计 300，11-11 只有 50。
  assert.equal(s.peakDailyTokens, 300)
  assert.equal(s.peakDate, '2026-11-10')
})

test('最长任务用时取 turn/end − turn/start 的最大值', () => {
  const start = Date.UTC(2026, 10, 10, 2, 0)
  const folded = foldSession([
    { type: 'turn/start', time: start, data: { turn: 1 } },
    { type: 'turn/end', time: start + 60_000, data: { turn: 1 } },
    { type: 'turn/start', time: start, data: { turn: 2 } },
    { type: 'turn/end', time: start + 5_400_000, data: { turn: 2 } }, // 90 分钟
    // 只有开始没有结束，不能算进任务
    { type: 'turn/start', time: start, data: { turn: 3 } },
  ])
  const s = summarize(mergeSessions([folded]), { today: '2026-11-10' })

  assert.equal(s.longestTaskMs, 5_400_000)
  assert.equal(s.longestTaskDate, '2026-11-10')
})

test('连续天数：当前连续软判定，今日未活跃不清零', () => {
  const days = [
    message(Date.UTC(2026, 10, 10, 2, 0), usage(1, 0, 0)),
    message(Date.UTC(2026, 10, 11, 2, 0), usage(1, 0, 0)),
    message(Date.UTC(2026, 10, 12, 2, 0), usage(1, 0, 0)),
  ]
  const merged = mergeSessions([foldSession(days)])

  // 今天就是最后一个活跃日
  assert.equal(summarize(merged, { today: '2026-11-12' }).currentStreak, 3)
  // 今天没活跃，昨天活跃 → 不清零
  assert.equal(summarize(merged, { today: '2026-11-13' }).currentStreak, 3)
  // 昨天也没活跃 → 归零
  assert.equal(summarize(merged, { today: '2026-11-14' }).currentStreak, 0)
  // 最长连续始终是 3，不受 today 影响
  assert.equal(summarize(merged, { today: '2026-11-14' }).longestStreak, 3)
})

test('连续天数：中间断一天，最长与当前分开算', () => {
  const days = [
    message(Date.UTC(2026, 10, 10, 2, 0), usage(1, 0, 0)),
    message(Date.UTC(2026, 10, 11, 2, 0), usage(1, 0, 0)),
    // 11-12 缺席
    message(Date.UTC(2026, 10, 13, 2, 0), usage(1, 0, 0)),
  ]
  const s = summarize(mergeSessions([foldSession(days)]), { today: '2026-11-13' })

  assert.equal(s.longestStreak, 2)
  assert.equal(s.currentStreak, 1)
})

test('没有任何数据时全部为 0，不抛异常', () => {
  const s = summarize(mergeSessions([foldSession([])]), { today: '2026-11-10' })

  assert.equal(s.lifetimeTokens, 0)
  assert.equal(s.peakDailyTokens, 0)
  assert.equal(s.peakDate, null)
  assert.equal(s.longestTaskMs, 0)
  assert.equal(s.longestStreak, 0)
  assert.equal(s.currentStreak, 0)
  assert.deepEqual(s.daily, {})
})

test('日期加减跨月跨年都正确', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2026-03-01', -1), '2026-02-28')
})
