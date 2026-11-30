/**
 * `/stats` 的响应构造（纯函数，便于回归测试）。
 *
 * 这条规则值得单独成文件：**构建失败必须返回 `ok:false`**。曾经这里是
 * `ok:true` + `status:'error'`，页面于是把「统计失败」渲染成「没有活动」——
 * 五个数字全是 0/—，看着像真实结论，而且不再重试。数字静默造假比报错更糟。
 */

/**
 * @param {{
 *   status: string,
 *   progress: { done: number, total: number },
 *   error: string | null,
 *   summary: object | null,
 * }} state
 * @param {string} timezone
 * @returns {{ status: number, body: object }}
 */
export function serializeStats(state, timezone) {
  if (state.status === 'error') {
    return {
      status: 500,
      body: { ok: false, status: 'error', building: false, error: state.error, timezone },
    }
  }

  const building = state.summary === null || state.status === 'building' || state.status === 'idle'
  return {
    status: 200,
    body: {
      ok: true,
      building,
      status: state.status,
      progress: state.progress,
      timezone,
      ...(state.summary === null ? {} : state.summary),
    },
  }
}
