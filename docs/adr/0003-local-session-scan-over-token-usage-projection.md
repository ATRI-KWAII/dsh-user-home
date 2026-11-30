# 为什么自己扫会话日志，而不用宿主的 `tokenUsage` 投影

DSH 的宿主侧确有一个现成的 `tokenUsage` 会话投影：`.dsh/storages/session_projcache/sessions/*.json` 里每个会话一条记录，装 `{uncachedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens}`。全量解析 644 条只要 468 ms，比本插件自己解压 zstd 快一个数量级。

**但它只有「每个会话的累计四桶」，没有时间分桶。** 拿它算每日分布，只能把整个会话的用量砸在会话创建日那一天：一个跨三天的长会话会把三天的工作量全记到第一天，**峰值日**和**连续天数**直接失真，而且错得很安静——页面上的数字看着完全正常。

「个人主页」的核心是时间维度（每日热力图、峰值日、连续天数），这三样都要求事件级时间戳，所以本插件走会话事件：`assistant/message` 的 `usage` 与 `turn/start`、`turn/end` 的 `time`。

## 代价

- 首次要通读全部会话文件，本机实测约 8 秒。所以有索引缓存：按「文件大小 + mtime」判定，只重算新增或变化的会话，之后打开是毫秒级。
- 解压时必须按 zstd magic 切帧——`session.v4.jsonl.zstd` 是多帧拼接，`zstdDecompressSync` 只解第一帧。

## 如果将来宿主把每日分桶做成投影

那应该换掉这里的手写扫描，直接消费投影。届时本 ADR 作废。
