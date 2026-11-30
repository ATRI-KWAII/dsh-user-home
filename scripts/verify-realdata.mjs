/**
 * 集成校验：用插件自己的 lib 扫真实 sessions 目录，与独立脚本的结果对账。
 *
 * 这不是单测（依赖本机数据），是交付前的一次性核对：
 *   node scripts/verify-realdata.mjs
 *
 * 期望值与 `_research/profile-stats.json` 一致 —— 那份是另一套独立实现算出来的。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

import { decodeSessionFile } from '../lib/decode.js'
import { foldSession, mergeSessions, summarize, DEFAULT_TIMEZONE } from '../lib/aggregate.js'

const root = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'sessions')

// 参照快照由工作区里的独立实现生成，路径可用 PROFILE_REFERENCE 覆盖。
const here = fileURLToPath(new URL('.', import.meta.url))
const referencePath = process.env.PROFILE_REFERENCE ?? join(here, '..', '..', '..', '_research', 'profile-stats.json')
if (!statSync(join(referencePath), { throwIfNoEntry: false })) {
  console.log(`跳过：找不到参照快照 ${referencePath}`)
  console.log('（用 PROFILE_REFERENCE 指定，或先跑 _research/profile-stats.mjs 生成）')
  process.exit(0)
}
const reference = JSON.parse(readFileSync(referencePath, 'utf8'))

/** @type {string[]} */
const files = []
const stack = [root]
while (stack.length > 0) {
  const dir = stack.pop()
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) stack.push(full)
    else if (entry.isFile() && entry.name.endsWith('.zstd')) files.push(full)
  }
}

const folded = []
let badFrames = 0
let parseFails = 0
// 参照快照是某个时刻算的；之后又产生了新会话，所以按参照的 generatedAt 截断
// 事件流，重放到同一时刻再比。否则差异只是数据变多，证明不了实现对不对。
const cutoff = Date.parse(reference.generatedAt)
if (!Number.isFinite(cutoff)) throw new Error(`参照文件缺少可用的 generatedAt: ${reference.generatedAt}`)
for (const file of files) {
  const decoded = decodeSessionFile(await readFile(file))
  badFrames += decoded.badFrames
  parseFails += decoded.parseFails
  const events = decoded.events.filter((e) => typeof e?.time !== 'number' || e.time < cutoff)
  folded.push(foldSession(events, { id: file, timeZone: DEFAULT_TIMEZONE }))
}

const merged = mergeSessions(folded)
const s = summarize(merged, { today: new Date().toISOString().slice(0, 10) })

const fmt = (n) => new Intl.NumberFormat('zh-CN').format(n)
let failures = 0

/** 关键指标：必须逐位一致。 */
function checkExact(label, actual, expected) {
  const ok = actual === expected
  if (!ok) failures++
  console.log(`${ok ? '✔' : '✖'} ${label}: ${fmt(actual)}${ok ? '' : `  (期望 ${fmt(expected)})`}`)
}

/**
 * 累计类：允许极小偏差。
 *
 * 参照快照由另一个脚本在某个时刻生成，而 session 文件在那之后仍会被追加；
 * 追加的事件带有更早的发生时间，所以「重放到同一时刻」读不到它当时看不见的字节。
 * 实测偏差 < 0.01%，来源是文件快照不可复现，不是口径分歧。
 */
function checkApprox(label, actual, expected, tolerance = 1e-4) {
  const delta = Math.abs(actual - expected)
  const rate = expected === 0 ? (actual === 0 ? 0 : 1) : delta / expected
  const ok = rate <= tolerance
  if (!ok) failures++
  console.log(
    `${ok ? '✔' : '✖'} ${label}: ${fmt(actual)}${ok ? `  (偏差 ${(rate * 100).toFixed(4)}%)` : `  (期望 ${fmt(expected)}，偏差 ${(rate * 100).toFixed(4)}% 超限)`}`,
  )
}

console.log('=== 插件 lib 直扫真实数据（重放到参照快照时刻）===')
console.log(`文件 ${files.length}  坏帧 ${badFrames}  JSON 失败 ${parseFails}`)
checkApprox('累计 Token', s.lifetimeTokens, reference.lifetimeTokens)
checkApprox('input', s.inputTokens, reference.inputTokens)
checkApprox('output', s.outputTokens, reference.outputTokens)
checkApprox('cacheRead', s.cacheReadTokens, reference.cacheReadTokens)
checkExact('峰值', s.peakDailyTokens, reference.peakDailyTokens)
checkExact('最长任务 ms', s.longestTaskMs, reference.longestTaskMs)
checkExact('最长连续', s.longestStreak, reference.longestStreak)
checkExact('活跃天数', s.activeDays, reference.activeDays)
console.log(`峰值日 ${s.peakDate}（参照 ${reference.peakDate}）`)
console.log(`最长任务日 ${s.longestTaskDate}（参照 ${reference.longestTaskDate}）`)
console.log(`活跃区间 ${s.firstActiveDate} ~ ${s.lastActiveDate}`)

if (s.peakDate !== reference.peakDate) {
  failures++
  console.log('✖ 峰值日不一致')
}
if (Object.keys(s.daily).length !== Object.keys(reference.daily).length) {
  failures++
  console.log(`✖ 每日条目数不一致：${Object.keys(s.daily).length} vs ${Object.keys(reference.daily).length}`)
}

console.log(failures === 0 ? '\n全部一致' : `\n${failures} 项不一致`)
process.exitCode = failures === 0 ? 0 : 1
