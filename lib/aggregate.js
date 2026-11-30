/**
 * 纯聚合层：把已解析的 session 事件折叠成个人主页指标。
 *
 * 刻意不碰文件系统、HTTP、React —— 这是 Seam A（见 test/aggregate.test.js），
 * 指标口径的全部规则都集中在这一个文件里，改口径只改这里。
 *
 * 口径依据 GLOSSARY.md 与 docs/adr/：
 *   - 累计 Token 含缓存读取（adr/0002）
 *   - 分日固定 Asia/Shanghai，冻结不重算（adr/0001）
 *   - 活跃日 = 当天至少一条带 usage 的助手消息
 *   - 连续天数软判定：今日未活跃不清零，昨日也未活跃才归零
 */

/** 分日时区。刻意写死，不读运行时本地时区 —— 宿主 OS 时区与实际所在地不一致。 */
export const DEFAULT_TIMEZONE = 'Asia/Shanghai'

const formatterCache = new Map()

/** @returns {Intl.DateTimeFormat} 按 en-CA 输出的 YYYY-MM-DD 格式化器（带时区）。 */
function formatterFor(timeZone) {
  let f = formatterCache.get(timeZone)
  if (f === undefined) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    formatterCache.set(timeZone, f)
  }
  return f
}

/**
 * 某毫秒时间戳在指定时区下的日历日。
 * @param {number} ms
 * @param {string} [timeZone]
 * @returns {string} `YYYY-MM-DD`
 */
export function dayKeyOf(ms, timeZone = DEFAULT_TIMEZONE) {
  return formatterFor(timeZone).format(new Date(ms))
}

/**
 * 纯日期加减，不做时区换算（入参出参都是 `YYYY-MM-DD` 字符串）。
 * @param {string} key
 * @param {number} n
 * @returns {string}
 */
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/**
 * 折叠单个会话的事件。
 *
 * 只认三类事件：会话头（拿不到时间也无所谓）、带 usage 的助手消息、turn 起止。
 * 其它事件一律忽略——这不是「过滤器漏了」，是口径只依赖这三类。
 *
 * @param {Array<{type?: string, time?: number, data?: any}>} events
 * @param {{ id?: string, timeZone?: string }} [options]
 * @returns {{
 *   id: string,
 *   daily: Map<string, number>,
 *   tasks: Array<{ ms: number, date: string }>,
 *   usage: { inputTokens: number, outputTokens: number, cacheReadTokens: number, cacheWriteTokens: number, totalTokens: number },
 *   messages: number,
 *   firstTs: number | null,
 *   lastTs: number | null,
 * }}
 */
export function foldSession(events, options = {}) {
  const id = options.id ?? ''
  const timeZone = options.timeZone ?? DEFAULT_TIMEZONE

  const daily = new Map()
  const tasks = []
  const usage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
  }
  let messages = 0
  let firstTs = null
  let lastTs = null
  /** @type {Map<number, { start?: number, end?: number }>} */
  const turns = new Map()

  for (const event of events) {
    if (event === null || typeof event !== 'object') continue
    const time = event.time
    if (typeof time === 'number' && Number.isFinite(time)) {
      if (firstTs === null || time < firstTs) firstTs = time
      if (lastTs === null || time > lastTs) lastTs = time
    }

    if (event.type === 'assistant/message' && event.data?.usage) {
      const u = event.data.usage
      const input = num(u.inputTokens)
      const output = num(u.outputTokens)
      const cacheRead = num(u.cacheReadTokens)
      const cacheWrite = num(u.cacheWriteTokens)
      // totalTokens 缺省时按四桶相加兜底；有就用它，保证与 DSH 字段一致。
      const total = typeof u.totalTokens === 'number' ? u.totalTokens : input + output + cacheRead + cacheWrite
      usage.inputTokens += input
      usage.outputTokens += output
      usage.cacheReadTokens += cacheRead
      usage.cacheWriteTokens += cacheWrite
      usage.totalTokens += total
      messages += 1
      if (typeof time === 'number') {
        const key = dayKeyOf(time, timeZone)
        daily.set(key, (daily.get(key) ?? 0) + total)
      }
      continue
    }

    if (event.type === 'turn/start' || event.type === 'turn/end') {
      const n = event.data?.turn
      if (typeof n !== 'number') continue
      const slot = turns.get(n) ?? {}
      if (event.type === 'turn/start') slot.start = time
      else slot.end = time
      turns.set(n, slot)
    }
  }

  for (const slot of turns.values()) {
    if (typeof slot.start === 'number' && typeof slot.end === 'number' && slot.end > slot.start) {
      tasks.push({ ms: slot.end - slot.start, date: dayKeyOf(slot.start, timeZone) })
    }
  }

  return { id, daily, tasks, usage, messages, firstTs, lastTs }
}

/** 四舍五入到安全整数，非有限数按 0 处理。 */
function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

/**
 * 合并多个会话的折叠结果。
 *
 * 会话之间只有这几样是可加的；`firstTs`/`lastTs` 取极值。
 * @param {Array<ReturnType<typeof foldSession>>} sessions
 * @param {{ timeZone?: string }} [options]
 */
export function mergeSessions(sessions, options = {}) {
  const timeZone = options.timeZone ?? DEFAULT_TIMEZONE
  const daily = new Map()
  const tasks = []
  const usage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
  }
  let messages = 0
  let firstTs = null
  let lastTs = null

  for (const session of sessions) {
    for (const [key, tokens] of session.daily) {
      daily.set(key, (daily.get(key) ?? 0) + tokens)
    }
    for (const task of session.tasks) tasks.push(task)
    usage.inputTokens += session.usage.inputTokens
    usage.outputTokens += session.usage.outputTokens
    usage.cacheReadTokens += session.usage.cacheReadTokens
    usage.cacheWriteTokens += session.usage.cacheWriteTokens
    usage.totalTokens += session.usage.totalTokens
    messages += session.messages
    if (session.firstTs !== null && (firstTs === null || session.firstTs < firstTs)) firstTs = session.firstTs
    if (session.lastTs !== null && (lastTs === null || session.lastTs > lastTs)) lastTs = session.lastTs
  }

  return { daily, tasks, usage, messages, firstTs, lastTs, timeZone }
}

/**
 * 派生五个指标 + 热力图数据。
 *
 * @param {ReturnType<typeof mergeSessions>} merged
 * @param {{ today?: string }} [options] `today` 必传才能测软判定；缺省取当前时刻。
 * @returns {{
 *   lifetimeTokens: number,
 *   inputTokens: number, outputTokens: number, cacheReadTokens: number, cacheWriteTokens: number,
 *   peakDailyTokens: number, peakDate: string | null,
 *   longestTaskMs: number, longestTaskDate: string | null,
 *   longestStreak: number, currentStreak: number,
 *   activeDays: number, firstActiveDate: string | null, lastActiveDate: string | null,
 *   daily: Record<string, number>,
 * }}
 */
export function summarize(merged, options = {}) {
  const today = options.today ?? dayKeyOf(Date.now(), merged.timeZone ?? DEFAULT_TIMEZONE)

  const entries = [...merged.daily.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))

  let peakDailyTokens = 0
  let peakDate = null
  for (const [date, tokens] of entries) {
    if (tokens > peakDailyTokens) {
      peakDailyTokens = tokens
      peakDate = date
    }
  }

  let longestTaskMs = 0
  let longestTaskDate = null
  for (const task of merged.tasks) {
    if (task.ms > longestTaskMs) {
      longestTaskMs = task.ms
      longestTaskDate = task.date
    }
  }

  const activeDays = new Set(entries.map(([date]) => date))

  // 最长连续：扫一遍活跃日，断一天就重开
  let longestStreak = 0
  let run = 0
  let previous = null
  for (const [date] of entries) {
    run = previous !== null && addDays(previous, 1) === date ? run + 1 : 1
    if (run > longestStreak) longestStreak = run
    previous = date
  }

  // 当前连续：软判定——今天没活跃不清零，昨天也没活跃才归零
  let currentStreak = 0
  const anchor = activeDays.has(today)
    ? today
    : activeDays.has(addDays(today, -1))
      ? addDays(today, -1)
      : null
  if (anchor !== null) {
    let cursor = anchor
    while (activeDays.has(cursor)) {
      currentStreak += 1
      cursor = addDays(cursor, -1)
    }
  }

  const daily = {}
  for (const [date, tokens] of entries) daily[date] = tokens

  return {
    lifetimeTokens: merged.usage.totalTokens,
    inputTokens: merged.usage.inputTokens,
    outputTokens: merged.usage.outputTokens,
    cacheReadTokens: merged.usage.cacheReadTokens,
    cacheWriteTokens: merged.usage.cacheWriteTokens,
    peakDailyTokens,
    peakDate,
    longestTaskMs,
    longestTaskDate,
    longestStreak,
    currentStreak,
    activeDays: activeDays.size,
    firstActiveDate: entries.length > 0 ? entries[0][0] : null,
    lastActiveDate: entries.length > 0 ? entries[entries.length - 1][0] : null,
    // 「今天」必须由这里给出：浏览器半的本地时钟可能与 Asia/Shanghai 差一天，
    // 让它自己取 new Date() 会让热力图的日历锚点错位。
    today,
    daily,
  }
}
