/**
 * 会话文件解码：`session.v4.jsonl.zstd` → 事件数组。
 *
 * 关键事实：这个文件是**多帧 zstd 拼接**的（每帧一个或多个 JSONL 事件）。
 * `zlib.zstdDecompressSync` 只解第一帧，直接把整块丢进去只会得到会话头那一行，
 * 看起来「只存了 1 个事件」——本机 6 MB 的文件就只解出 223 字节。所以必须按
 * zstd magic 切帧逐帧解再拼接。
 *
 * 这是 Seam B（见 test/decode.test.js）：只负责字节 → 事件，不理解任何指标语义。
 */
import zlib from 'node:zlib'

/** zstd 帧起始 magic：0xFD2FB528（小端写出即 28 B5 2F FD）。 */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

/**
 * 把多帧 zstd 内容解压并拼接成一段文本。
 * @param {Buffer} buffer
 * @returns {{ text: string, frames: number, badFrames: number }}
 */
export function decompressFrames(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return { text: '', frames: 0, badFrames: 0 }

  const offsets = []
  let cursor = -1
  while ((cursor = buffer.indexOf(ZSTD_MAGIC, cursor + 1)) !== -1) offsets.push(cursor)
  if (offsets.length === 0) return { text: '', frames: 0, badFrames: 0 }

  const parts = []
  let badFrames = 0
  for (let i = 0; i < offsets.length; i++) {
    const end = i + 1 < offsets.length ? offsets[i + 1] : buffer.length
    try {
      parts.push(zlib.zstdDecompressSync(buffer.subarray(offsets[i], end)))
    } catch {
      badFrames += 1
    }
  }
  return { text: Buffer.concat(parts).toString('utf8'), frames: offsets.length, badFrames }
}

/**
 * 解码一个会话文件字节串。
 *
 * 容忍坏帧与坏行：单帧解不开、单行不是 JSON，都只计数跳过，不抛。
 * 理由是这些文件由宿主持续追加，读到半截是正常现象，不该让整页统计失败。
 *
 * @param {Buffer} buffer
 * @returns {{ events: Array<object>, frames: number, badFrames: number, parseFails: number }}
 */
export function decodeSessionFile(buffer) {
  const { text, frames, badFrames } = decompressFrames(buffer)
  const events = []
  let parseFails = 0
  if (text.length > 0) {
    for (const line of text.split('\n')) {
      if (line.length === 0) continue
      try {
        events.push(JSON.parse(line))
      } catch {
        parseFails += 1
      }
    }
  }
  return { events, frames, badFrames, parseFails }
}
