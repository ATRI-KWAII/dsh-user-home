# 累计 Token 含缓存读取，界面上不单独解释

`usage.totalTokens` 在 DSH 里等于 `inputTokens + outputTokens + cacheReadTokens`，而缓存读取占绝对多数：本机实测 27.6 亿中 26.9 亿是 `cacheReadTokens`（97.7%），真正新生成的只有 6,358 万。**累计 Token**因此直接取 `totalTokens` 求和，与 DSH 自身字段保持一致；界面上也不再额外标注缓存占比。

## Considered Options

- **只算 input + output**：更接近「实际新生成量」，但数字会从 27.6 亿掉到 0.64 亿，与 DSH 任何界面上显示的用量差 43 倍，用户会直接判定数据错了。
- **含缓存、并加一行「其中缓存 26.9 亿」**：最不容易误读，但使用者明确否掉了这个方案，理由是个人主页不该堆解释性小字。

## Consequences

- 累计数字天然偏大，含义无法只从界面读懂，得回来看本 ADR。
- 若将来官方把 `totalTokens` 改成不含缓存，这里的数字会静默跳变，届时需要同时更新本 ADR 与取值口径。
