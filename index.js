/**
 * `dsh-user-home` — 宿主半（Node / Cordis）
 *
 * 职责三件：
 *   1. 扫 `.dsh/sessions/**\/*.zstd`，把每个会话折叠成「每日 token + 任务时长」；
 *   2. 把这堆折叠结果缓存成索引，只对**文件大小或 mtime 变了**的会话重算；
 *   3. 通过同源 HTTP 路由把汇总指标与用户配置交给浏览器半。
 *
 * 为什么不用宿主现成的 `tokenUsage` 会话投影：那个投影只有「每个会话的累计四桶」，
 * 没有时间分桶，算不出每日分布、峰值日和连续天数。详 docs/adr/0003。
 *
 * @module dsh-user-home
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { decodeSessionFile } from './lib/decode.js'
import { foldSession, mergeSessions, summarize, DEFAULT_TIMEZONE } from './lib/aggregate.js'
import { serializeStats } from './lib/stats-response.js'

export const name = 'dsh-user-home'

const ROUTE_PREFIX = '/dsh-user-home'
const STATS_PATH = `${ROUTE_PREFIX}/stats`
const CONFIG_PATH = `${ROUTE_PREFIX}/config`
const AVATAR_PATH = `${ROUTE_PREFIX}/avatar`

/** 落盘目录名（位于 dsh home 下）。 */
const STORE_DIR = 'dsh-user-home'
/** 索引结构版本：折叠语义一变就 +1，旧索引自动丢弃。 */
const INDEX_VERSION = 2
/** 头像上限。够放 GIF，又不至于把页面拖死。 */
const MAX_AVATAR_BYTES = 24 * 1024 * 1024
/** 配置 POST 的 body 上限。 */
const MAX_CONFIG_BYTES = 64 * 1024
/** 每扫几个文件让一次事件循环，避免首扫 8 秒卡住宿主的 webserver。 */
const YIELD_EVERY = 4
/** 索引超过这个时长就后台重扫一次，避免长期开着的窗口一直显示旧数据。 */
const STATS_TTL_MS = 5 * 60 * 1000

// ── 路径 ──────────────────────────────────────────────────────────────

function harnessPath(ctx, ...segments) {
  const resolve = typeof ctx?.get === 'function' ? ctx.get('dshHomePath') : undefined
  if (typeof resolve === 'function') return resolve(...segments)
  return join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), ...segments)
}

const storeDir = ctx => harnessPath(ctx, STORE_DIR)
const indexPath = ctx => join(storeDir(ctx), 'index.json')
const configPath = ctx => join(storeDir(ctx), 'config.json')
const avatarFile = ctx => join(storeDir(ctx), 'avatar.bin')
const avatarMeta = ctx => join(storeDir(ctx), 'avatar.meta.json')
const sessionsRoot = ctx => harnessPath(ctx, 'sessions')

function ensureStore(ctx) {
  const dir = storeDir(ctx)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 })
  renameSync(tmp, file)
}

// ── 配置 ──────────────────────────────────────────────────────────────

/**
 * @returns {{ nickname: string, handle: string, avatarStamp: number, colorMode: 'host' | 'warm' }}
 */
function readConfig(ctx) {
  const raw = readJson(configPath(ctx), null)
  const cfg = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    nickname: typeof cfg.nickname === 'string' ? cfg.nickname.slice(0, 64) : '',
    handle: typeof cfg.handle === 'string' ? cfg.handle.slice(0, 64) : '',
    avatarStamp: typeof cfg.avatarStamp === 'number' ? cfg.avatarStamp : 0,
    colorMode: cfg.colorMode === 'warm' ? 'warm' : 'host',
  }
}

function writeConfig(ctx, patch) {
  const current = readConfig(ctx)
  const next = {
    nickname: typeof patch.nickname === 'string' ? patch.nickname.slice(0, 64) : current.nickname,
    handle: typeof patch.handle === 'string' ? patch.handle.slice(0, 64) : current.handle,
    avatarStamp: current.avatarStamp,
    colorMode: patch.colorMode === 'host' || patch.colorMode === 'warm' ? patch.colorMode : current.colorMode,
  }
  ensureStore(ctx)
  writeJsonAtomic(configPath(ctx), next)
  return next
}

// ── 会话扫描与索引 ────────────────────────────────────────────────────

/** 递归收集会话文件，带 size/mtime 用于增量判定。 */
function listSessionFiles(ctx) {
  const root = sessionsRoot(ctx)
  const out = []
  if (!existsSync(root)) return out
  /** @type {string[]} */
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.isFile() && entry.name.endsWith('.zstd')) {
        try {
          const st = statSync(full)
          out.push({ path: full, size: st.size, mtimeMs: Math.round(st.mtimeMs) })
        } catch {
          // 文件在枚举与 stat 之间被删掉是正常的
        }
      }
    }
  }
  return out
}

/** 折叠结果 → 可序列化的索引条目。 */
function toEntry(folded, file) {
  const daily = {}
  for (const [date, tokens] of folded.daily) daily[date] = tokens
  return {
    size: file.size,
    mtimeMs: file.mtimeMs,
    daily,
    tasks: folded.tasks,
    usage: folded.usage,
    messages: folded.messages,
    firstTs: folded.firstTs,
    lastTs: folded.lastTs,
  }
}

/** 索引条目 → foldSession 的形状（daily 还原成 Map）。 */
function fromEntry(entry) {
  const daily = new Map()
  for (const [date, tokens] of Object.entries(entry.daily ?? {})) daily.set(date, tokens)
  return {
    id: '',
    daily,
    tasks: Array.isArray(entry.tasks) ? entry.tasks : [],
    usage: entry.usage ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0 },
    messages: entry.messages ?? 0,
    firstTs: entry.firstTs ?? null,
    lastTs: entry.lastTs ?? null,
  }
}

/**
 * 全量构建（或增量刷新）索引，分片让出事件循环。
 * @param {{ status: string, progress: { done: number, total: number }, error: string | null, entries: Map<string, object>, summary: object | null }} state
 */
async function refreshIndex(ctx, state) {
  if (state.status === 'building') return
  state.status = 'building'
  state.error = null
  state.progress = { done: 0, total: 0 }

  try {
    ensureStore(ctx)
    const cached = readJson(indexPath(ctx), null)
    const usable = cached !== null && cached.version === INDEX_VERSION && cached.files !== null && typeof cached.files === 'object'
    const previous = usable ? cached.files : {}
    const timeZone = usable && typeof cached.timezone === 'string' ? cached.timezone : DEFAULT_TIMEZONE

    const files = listSessionFiles(ctx)
    state.progress = { done: 0, total: files.length }

    /** @type {Map<string, object>} */
    const next = new Map()
    let parsed = 0
    let reused = 0
    let badFrames = 0

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const hit = previous[file.path]
      if (hit !== undefined && hit.size === file.size && hit.mtimeMs === file.mtimeMs) {
        next.set(file.path, hit)
        reused += 1
      } else {
        try {
          const buffer = await readFile(file.path)
          const decoded = decodeSessionFile(buffer)
          badFrames += decoded.badFrames
          const folded = foldSession(decoded.events, { id: file.path, timeZone })
          next.set(file.path, toEntry(folded, file))
          parsed += 1
        } catch (error) {
          ctx.logger?.warn?.(`${name}: 读取会话失败 ${file.path}: ${error?.message ?? error}`)
        }
      }
      state.progress = { done: i + 1, total: files.length }
      if (i % YIELD_EVERY === YIELD_EVERY - 1) await new Promise(resolve => setImmediate(resolve))
    }

    state.entries = next
    state.summary = summarize(mergeSessions([...next.values()].map(fromEntry)), { timeZone })
    state.status = 'ready'
    state.builtAt = Date.now()

    writeJsonAtomic(indexPath(ctx), {
      version: INDEX_VERSION,
      timezone: timeZone,
      builtAt: new Date().toISOString(),
      files: Object.fromEntries(next),
    })

    ctx.logger?.info?.(
      `${name}: 索引就绪 ${next.size} 个会话（重算 ${parsed} / 复用 ${reused} / 坏帧 ${badFrames}）`,
    )
  } catch (error) {
    state.status = 'error'
    state.error = String(error?.message ?? error)
    ctx.logger?.error?.(`${name}: 索引构建失败: ${state.error}`)
  }
}

// ── HTTP 工具 ─────────────────────────────────────────────────────────

function isLoopbackPeer(address) {
  if (address === undefined) return false
  const plain = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address
  return plain === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(plain)
}

/** 同源围栏：优先用宿主 connection 服务的判定，退化到手写检查。 */
function refusalOf(ctx, req) {
  const connection = typeof ctx?.get === 'function' ? ctx.get('connection') : undefined
  if (typeof connection?.requestRejection === 'function') return connection.requestRejection(req)
  if (!isLoopbackPeer(req.socket?.remoteAddress)) return 403
  const host = req.headers?.host
  if (host !== undefined) {
    if (!URL.canParse(`http://${host}`)) return 403
    const hostname = new URL(`http://${host}`).hostname
    if (hostname !== 'localhost' && hostname !== '[::1]' && !/^127\.\d+\.\d+\.\d+$/.test(hostname)) return 403
  }
  const site = req.headers?.['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return 403
  const origin = req.headers?.origin
  if (origin === undefined) return undefined
  if (!URL.canParse(origin)) return 403
  return new URL(origin).host === host ? undefined : 403
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store' })
  res.end(body)
}

function methodNotAllowed(res, allowed) {
  res.writeHead(405, { allow: allowed.join(', '), 'content-type': 'text/plain; charset=utf-8' })
  res.end(`method not allowed, use ${allowed.join('/')}`)
}

async function readBody(req, limit) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > limit) {
      const error = new Error(`请求体超过 ${limit} 字节上限`)
      error.code = 'TOO_LARGE'
      throw error
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function sniffImageType(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 6 && buf.toString('latin1', 0, 6).startsWith('GIF8')) return 'image/gif'
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  if (buf.length >= 512 && /<svg[\s>]/i.test(buf.subarray(0, 512).toString('utf8').replace(/^\uFEFF/, ''))) return 'image/svg+xml'
  return null
}

// ── 路由 ──────────────────────────────────────────────────────────────

function registerRoutes(ctx, scope) {
  scope.effect(() => {
    const disposers = []
    const report = (message, error) => ctx.logger?.warn?.(`${name}: ${message}: ${error?.message ?? String(error)}`)

    const server = scope.webServer
    if (server === undefined || server === null) {
      report('web server unavailable', new Error('宿主没有 webServer 服务，统计路由注册不上'))
      return
    }

    /** @type {{ status: string, progress: { done: number, total: number }, error: string | null, entries: Map<string, object>, summary: object | null, builtAt: number }} */
    const state = { status: 'idle', progress: { done: 0, total: 0 }, error: null, entries: new Map(), summary: null, builtAt: 0 }

    const register = (label, route) => {
      try {
        const dispose = server.register(route)
        if (typeof dispose === 'function') disposers.push(dispose)
      } catch (error) {
        report(`${label} route unavailable`, error)
      }
    }

    // GET /stats —— 首访触发建索引，之后返回缓存快照
    register('stats', {
      kind: 'exact',
      path: STATS_PATH,
      handler: (req, res) => {
        if (req.method !== 'GET') return methodNotAllowed(res, ['GET'])
        const refusal = refusalOf(ctx, req)
        if (refusal !== undefined) {
          res.writeHead(refusal)
          res.end()
          return
        }
        try {
          const now = Date.now()
          const stale = state.status === 'ready' && now - state.builtAt > STATS_TTL_MS
          if (state.status === 'idle' || state.status === 'error' || stale) void refreshIndex(ctx, state)
          // 失败必须显式告诉页面，构造规则见 lib/stats-response.js。
          const { status, body } = serializeStats(state, DEFAULT_TIMEZONE)
          sendJson(res, status, body)
        } catch (error) {
          sendJson(res, 500, { ok: false, status: 'error', building: false, error: String(error?.message ?? error) })
        }
      },
    })

    // GET/POST /config
    register('config', {
      kind: 'exact',
      path: CONFIG_PATH,
      handler: (req, res) => {
        const refusal = refusalOf(ctx, req)
        if (refusal !== undefined) {
          res.writeHead(refusal)
          res.end()
          return
        }
        if (req.method === 'GET') {
          sendJson(res, 200, { ok: true, ...readConfig(ctx) })
          return
        }
        if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST'])
        void readBody(req, MAX_CONFIG_BYTES)
          .then((raw) => {
            let patch
            try {
              patch = JSON.parse(raw.toString('utf8') || '{}')
            } catch {
              sendJson(res, 400, { ok: false, error: '配置不是合法 JSON' })
              return
            }
            const next = writeConfig(ctx, patch ?? {})
            sendJson(res, 200, { ok: true, ...next })
          })
          .catch((error) => {
            sendJson(res, error?.code === 'TOO_LARGE' ? 413 : 500, { ok: false, error: String(error?.message ?? error) })
          })
      },
    })

    // GET/POST/DELETE /avatar
    register('avatar', {
      kind: 'exact',
      path: AVATAR_PATH,
      handler: (req, res) => {
        const refusal = refusalOf(ctx, req)
        if (refusal !== undefined) {
          res.writeHead(refusal)
          res.end()
          return
        }
        if (req.method === 'GET' || req.method === 'HEAD') {
          const file = avatarFile(ctx)
          if (!existsSync(file)) {
            res.writeHead(404)
            res.end()
            return
          }
          try {
            const meta = readJson(avatarMeta(ctx), null)
            const body = readFileSync(file)
            res.writeHead(200, {
              'content-type': typeof meta?.type === 'string' ? meta.type : 'application/octet-stream',
              'content-length': body.length,
              'cache-control': 'no-store',
            })
            res.end(req.method === 'HEAD' ? undefined : body)
          } catch (error) {
            sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
          }
          return
        }
        if (req.method === 'DELETE') {
          rmSync(avatarFile(ctx), { force: true })
          rmSync(avatarMeta(ctx), { force: true })
          sendJson(res, 200, { ok: true, has: false })
          return
        }
        if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'HEAD', 'POST', 'DELETE'])
        void readBody(req, MAX_AVATAR_BYTES)
          .then((raw) => {
            const type = sniffImageType(raw)
            if (type === null) {
              sendJson(res, 415, { ok: false, error: '不认识的图片格式（支持 PNG/JPEG/GIF/WebP/SVG）' })
              return
            }
            ensureStore(ctx)
            const tmp = `${avatarFile(ctx)}.tmp-${process.pid}`
            writeFileSync(tmp, raw, { mode: 0o600 })
            renameSync(tmp, avatarFile(ctx))
            const stamp = Date.now()
            writeJsonAtomic(avatarMeta(ctx), { type, size: raw.byteLength, stamp })
            const config = readConfig(ctx)
            writeJsonAtomic(configPath(ctx), { ...config, avatarStamp: stamp })
            sendJson(res, 200, { ok: true, has: true, type, size: raw.byteLength, stamp })
          })
          .catch((error) => {
            sendJson(res, error?.code === 'TOO_LARGE' ? 413 : 500, { ok: false, error: String(error?.message ?? error) })
          })
      },
    })

    ctx.logger?.info?.(`${name}: 路由已注册 ${STATS_PATH} / ${CONFIG_PATH} / ${AVATAR_PATH}`)

    return () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch (error) {
          report('route disposal failed', error)
        }
      }
    }
  }, `${name}: host routes`)
}

/**
 * Cordis 入口。
 *
 * `ctx.inject(['webServer'], ...)` 而不是直接读 `ctx.webServer`：webServer 由别的
 * 提供者给出，注入式等待保证本插件在它之后才挂路由。
 */
export function apply(ctx) {
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], scope => registerRoutes(ctx, scope))
  } else {
    registerRoutes(ctx, ctx)
  }
}
