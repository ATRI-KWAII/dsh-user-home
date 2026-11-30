import test from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'

import { decodeSessionFile, decompressFrames } from '../lib/decode.js'

/** 把若干行 JSON 压成一帧 zstd。 */
function frame(objects) {
  const text = objects.map((o) => JSON.stringify(o)).join('\n') + '\n'
  return zlib.zstdCompressSync(Buffer.from(text, 'utf8'))
}

test('多帧 zstd 拼接的文件每一帧都要解出来', () => {
  const a = frame([{ type: 'session', id: 's1', time: 1000 }])
  const b = frame([{ type: 'assistant/message', time: 2000 }])
  const c = frame([{ type: 'turn/end', time: 3000 }])

  const { events, frames } = decodeSessionFile(Buffer.concat([a, b, c]))

  assert.equal(frames, 3)
  assert.equal(events.length, 3)
  assert.deepEqual(events.map((e) => e.type), ['session', 'assistant/message', 'turn/end'])
})

test('单帧里含多条 JSONL 时全部解析', () => {
  const one = frame([
    { type: 'turn/start', time: 1 },
    { type: 'turn/end', time: 2 },
  ])
  const { events } = decodeSessionFile(one)
  assert.equal(events.length, 2)
})

test('坏行只计数跳过，不影响其它行', () => {
  const payload = Buffer.from(
    '{"type":"session","time":1}\n不是JSON\n{"type":"turn/end","time":2}\n',
    'utf8',
  )
  const compressed = zlib.zstdCompressSync(payload)
  const { events, parseFails } = decodeSessionFile(compressed)

  assert.equal(events.length, 2)
  assert.equal(parseFails, 1)
})

test('坏帧只计数跳过，其它帧照常解出', () => {
  const good = frame([{ type: 'session', time: 1 }])
  // 帧头 magic 正确但后续字节是垃圾：解压必然失败。注意不能用「截断一帧」来
  // 构造坏帧——zstd 对缺尾部校验和的内容仍会解出部分数据，反而不报错。
  const broken = Buffer.concat([Buffer.from([0x28, 0xb5, 0x2f, 0xfd]), Buffer.alloc(32, 0xff)])

  const { events, badFrames } = decodeSessionFile(Buffer.concat([broken, good]))

  assert.equal(events.length, 1)
  assert.equal(badFrames, 1)
})

test('空输入与非法输入返回空结果，不抛', () => {
  assert.deepEqual(decodeSessionFile(Buffer.alloc(0)), { events: [], frames: 0, badFrames: 0, parseFails: 0 })
  assert.deepEqual(decodeSessionFile(Buffer.from('not zstd')), { events: [], frames: 0, badFrames: 0, parseFails: 0 })
})

test('decompressFrames 拼回原始文本', () => {
  const a = frame([{ k: 1 }])
  const b = frame([{ k: 2 }])
  const { text, frames } = decompressFrames(Buffer.concat([a, b]))

  assert.equal(frames, 2)
  const lines = text.split('\n').filter(Boolean).map((l) => JSON.parse(l))
  assert.deepEqual(lines, [{ k: 1 }, { k: 2 }])
})
