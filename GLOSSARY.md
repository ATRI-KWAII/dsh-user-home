# dsh-user-home

一个 DSH 客户端插件，在设置面板里新增一个 Codex 风格的「个人主页」分区，展示 token 用量与活跃度。

## Language

### 页面与归属

**个人主页（Profile）**：
本插件在设置面板里新增的分区，排在**账号页**之前。
_Avoid_: 用户主页、个人中心、Dashboard

**账号页（Account page）**：
DSH 官方插件 `dsh-client-ui-settings-account` 提供的分区，含登录态与余额充值。本插件**不接管**它，两者并存。
_Avoid_: 账号设置、账户页

### 指标

**累计 Token（Lifetime tokens）**：
所有**任务步**的 `usage.totalTokens` 之和，含缓存读取。
_Avoid_: 总用量、消耗量、token 消耗

**峰值日（Peak day）**：
按**活跃日**聚合后 token 总量最大的那一天的数值。
_Avoid_: 峰值、最高用量、峰值 token

**任务用时（Task duration）**：
一个**任务**从开始到结束的墙钟跨度，包含等待工具执行与等待批准的时间。
_Avoid_: 使用时长、在线时长、耗时

**活跃日（Active day）**：
在 `Asia/Shanghai` 时区下，产生过至少一条带 usage 的助手消息的日历日。
_Avoid_: 使用日、登录日

**连续天数（Streak）**：
一段首尾相接的**活跃日**序列的长度。分「当前连续」（到今天为止仍存续的序列）与「最长连续」（历史最大值，只增不减）。
_Avoid_: 打卡天数、连击

**Token 活动（Token activity）**：
以日历热力图呈现的**活跃日**序列，每格一个自然日。
_Avoid_: 贡献图、热区图

### 取值口径

**任务（Task）**：
一次 `turn/start` 到对应 `turn/end` 的执行单元，是**任务用时**的计量单位。
_Avoid_: 会话、对话、请求

**任务步（Step）**：
一次模型往返，是 `usage` 的计量单位，一个**任务**里有多步。
_Avoid_: 轮次、调用
