# dsh-user-home

DSH 插件：在设置面板里加入一个 Codex 风格的个人主页——大头像、昵称、五个用量指标、token 活动热力图。

数据来自本机会话日志，全部留在本机。功能与限制见 `docs/DETAIL.md`。

## 结构

```
index.js              Host 半：扫会话、建索引、提供 /dsh-user-home/* 路由
client.js             浏览器半：注册 settings.section，渲染页面
lib/decode.js         session.v4.jsonl.zstd → 事件（多帧 zstd 切帧）
lib/aggregate.js      纯聚合：事件 → 五个指标 + 每日分布
test/                 node:test 接缝测试
scripts/verify-realdata.mjs  用真实会话数据与独立实现对账
docs/DETAIL.md        插件详情页
docs/adr/             口径与架构决策
GLOSSARY.md           领域术语
```

## 开发

```bash
node --test                                  # 接缝测试
node scripts/verify-realdata.mjs             # 真实数据对账（需要本机 sessions）
```

## 安装

插件目前不进 npm，安装走本地目录：

1. DSH → **插件** → **添加插件**，选择本目录；
2. 重启后在**设置**左侧看到「个人主页」。

## 口径

见 `GLOSSARY.md` 与 `docs/adr/`。改动统计口径前先读 `docs/adr/0001`（时区）与 `0002`（含缓存）。
