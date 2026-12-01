/**
 * `dsh-user-home` — 浏览器半（client bundle）
 *
 * 必须是 `window.__ModuleLoader__.load({ id, factory })` 格式，不是纯 ESM。
 * 只 require `react`（宿主模块表提供），不加载任何 `@deepseek-ai/dsh-client-ui-*`
 * 包 —— 那些会随宿主版本变化，且 require 会直接让 slot 条目崩掉。
 *
 * 注册两处：
 *   - `settings.section`  id=user-home  设置面板里的「个人主页」分区
 *   - `settings.section.icon` only=user-home  导航行的图标
 *
 * 数据全部来自同源路由 `/dsh-user-home/*`（host 半）。本文件不扫磁盘、不解 zstd。
 */
window.__ModuleLoader__.load({
  id: 'dsh-user-home',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const PREFIX = '/dsh-user-home'
    const NS = 'userHome'
    const SECTION_ID = 'user-home'
    const STYLE_ID = 'dsh-user-home-style'

    /** apply 时绑定好的字典函数；组件拿不到 injected `t` 时用它兜底。 */
    let boundT = (key) => key

    /**
     * 编辑态共享总线。
     *
     * 「编辑」按钮挂在右上角的 `settings.action`，身份区挂在 `settings.section`，
     * 两处在不同 slot 上、拿不到彼此的 props，只能用一个模块级小发布订阅。
     */
    const editBus = {
      open: false,
      listeners: new Set(),
      get() { return this.open },
      set(open) {
        if (this.open === open) return
        this.open = open
        for (const fn of [...this.listeners]) fn(open)
      },
      subscribe(fn) {
        this.listeners.add(fn)
        return () => this.listeners.delete(fn)
      },
    }

    /**
     * 当前资料（昵称 / Handle / 头像）的共享值。
     *
     * 侧边栏底部的账号按钮要跟着个人主页的配置走，但它不在 React 树里，
     * 只能靠这个总线把「保存后的新配置」推过去。
     */
    const configBus = {
      value: { nickname: '', handle: '', avatarStamp: 0 },
      listeners: new Set(),
      setValue(next) {
        this.value = next
        for (const fn of [...this.listeners]) fn(next)
      },
      subscribe(fn) {
        this.listeners.add(fn)
        return () => this.listeners.delete(fn)
      },
    }

    // ── 字典 ────────────────────────────────────────────────────────────
    const zh = {
      nav: '个人主页',
      lifetime: '累计 Token 数',
      peak: 'Token 使用峰值',
      longestTask: '最长任务用时',
      longestStreak: '最长连续天数',
      currentStreak: '当前连续天数',
      activity: 'Token 活动',
      day: '每天',
      week: '每周',
      cumulative: '累计总量',
      months: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
      weekdays: ['一', '', '三', '', '五', '', ''],
      hours: '小时',
      minutes: '分',
      seconds: '秒',
      days: '天',
      weekOf: '当周',
      cumulativeLabel: '累计',
      noRecord: '无记录',
      yearSuffix: '年',
      ariaTemplate: '近一年 Token 活动：{days} 个有记录的日子，累计 {total} tokens',
      less: '少',
      more: '多',
      scanning: '正在扫描本机会话…',
      setup: '设置你的昵称与头像',
      edit: '编辑',
      setupTitle: '个人资料',
      nickname: '昵称',
      handle: 'Handle',
      nicknameHint: '例如 King',
      handleHint: '例如 @duanxiaodao6',
      pickAvatar: '选择头像图片',
      save: '保存',
      cancel: '取消',
      saved: '已保存',
      rows: '查看每日数据',
      date: '日期',
      tokens: 'Token',
      usage: '查询用量',
      topup: '充值',
      none: '还没有可统计的活动',
      failed: '统计数据加载失败',
      retry: '重试',
      balanceHint: '余额与充值见「账号与余额」',
      removeAvatar: '移除头像',
      avatarFail: '头像上传失败',
    }
    const en = {
      nav: 'Profile',
      lifetime: 'Lifetime tokens',
      peak: 'Peak daily tokens',
      longestTask: 'Longest task',
      longestStreak: 'Longest streak',
      currentStreak: 'Current streak',
      activity: 'Token activity',
      day: 'Daily',
      week: 'Weekly',
      cumulative: 'Cumulative',
      months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      weekdays: ['M', '', 'W', '', 'F', '', ''],
      hours: 'h ',
      minutes: 'm ',
      seconds: 's',
      days: 'd',
      weekOf: 'week of',
      cumulativeLabel: 'cumulative',
      noRecord: 'no record',
      yearSuffix: ' ',
      ariaTemplate: 'Token activity over the last year: {days} days with records, {total} tokens total',
      less: 'Less',
      more: 'More',
      scanning: 'Scanning local sessions…',
      setup: 'Set your name and avatar',
      edit: 'Edit',
      setupTitle: 'Profile details',
      nickname: 'Display name',
      handle: 'Handle',
      nicknameHint: 'e.g. King',
      handleHint: 'e.g. @duanxiaodao6',
      pickAvatar: 'Choose avatar image',
      save: 'Save',
      cancel: 'Cancel',
      saved: 'Saved',
      rows: 'Show daily data',
      date: 'Date',
      tokens: 'Tokens',
      usage: 'Usage',
      topup: 'Top up',
      none: 'No activity recorded yet',
      failed: 'Failed to load stats',
      retry: 'Retry',
      balanceHint: 'Balance and top-up live under Account',
      removeAvatar: 'Remove avatar',
      avatarFail: 'Avatar upload failed',
    }

    // ── 样式 ────────────────────────────────────────────────────────────
    const CSS = `
.uh-root{max-width:840px;margin:0 auto;padding:8px 0 48px;color:var(--dsw-alias-label-primary)}
.uh-inner{max-width:720px;margin:0 auto}
.uh-identity{display:flex;flex-direction:column;align-items:center;text-align:center}
.uh-avatar{width:96px;height:96px;border-radius:9999px;object-fit:cover;display:block;background:var(--dsw-alias-bg-skeleton);box-shadow:0 0 0 1px var(--dsw-alias-border-l2);cursor:pointer}
.uh-avatar-fallback{width:96px;height:96px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:600;background:var(--dsw-alias-bg-skeleton);color:var(--dsw-alias-label-tertiary);box-shadow:0 0 0 1px var(--dsw-alias-border-l2);cursor:pointer;user-select:none}
.uh-name{margin:16px 0 0;font-size:40px;line-height:50px;font-weight:600;letter-spacing:-.02em}
.uh-name-empty{color:var(--dsw-alias-label-tertiary);font-size:20px;line-height:28px;font-weight:500;letter-spacing:0}
.uh-handle{margin:4px 0 0;font-size:14px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.uh-action{display:inline-flex;align-items:center;gap:6px;font:13px/20px inherit;padding:4px 10px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-fill-l1);color:var(--dsw-alias-label-primary);cursor:pointer}
.uh-action:hover{background:var(--dsw-alias-interactive-bg-hover)}
.uh-action[data-open]{background:var(--dsw-alias-interactive-bg-active)}
.uh-action svg{display:block}
.uh-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:16px;margin:40px 0 0;padding:0}
.uh-stat{display:flex;flex-direction:column-reverse;gap:4px;align-items:center;text-align:center}
.uh-stat dt{font-size:11px;line-height:15px;font-weight:500;color:var(--dsw-alias-label-tertiary);white-space:nowrap;margin:0}
.uh-stat dd{margin:0;font-size:22px;line-height:26px;font-weight:600;letter-spacing:-.01em;font-variant-numeric:tabular-nums;white-space:nowrap}
.uh-rule{border:0;border-top:1px solid var(--dsw-alias-separator-primary);margin:32px 0}
.uh-activity-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:16px}
.uh-activity-head h3{margin:0;font-size:16px;line-height:24px;font-weight:600}
.uh-seg{display:inline-flex;gap:2px;padding:3px;background:var(--dsw-alias-fill-l1);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;position:relative}
.uh-seg label{font-size:13px;line-height:20px;font-weight:500;padding:2px 12px;border-radius:4px;color:var(--dsw-alias-label-tertiary);cursor:pointer;white-space:nowrap}
.uh-seg input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.uh-seg input:checked + label{background:var(--dsw-alias-bg-l2);color:var(--dsw-alias-label-primary)}
.uh-seg input:focus-visible + label{outline:2px solid var(--dsw-alias-border-l3);outline-offset:1px}
.uh-heat{display:block;max-width:100%;height:auto}
.uh-heat text{font-size:12px;font-weight:500;fill:var(--dsw-alias-label-tertiary)}
.uh-cell{transition:filter .12s}
.uh-cell:hover{filter:brightness(1.4)}
.uh-cell[data-level="0"]{fill:var(--dsw-alias-fill-l1)}
.uh-cell[data-level="1"]{fill:color-mix(in oklab, var(--dsw-alias-state-success-primary) 22%, var(--dsw-alias-bg-base))}
.uh-cell[data-level="2"]{fill:color-mix(in oklab, var(--dsw-alias-state-success-primary) 45%, var(--dsw-alias-bg-base))}
.uh-cell[data-level="3"]{fill:color-mix(in oklab, var(--dsw-alias-state-success-primary) 70%, var(--dsw-alias-bg-base))}
.uh-cell[data-level="4"]{fill:var(--dsw-alias-state-success-primary)}
.uh-legend{display:flex;align-items:center;gap:8px;justify-content:flex-end;margin-top:12px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.uh-swatches{display:flex;gap:3px}
.uh-sw{width:10px;height:10px;border-radius:3px;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2)}
.uh-sw[data-level="0"]{background:var(--dsw-alias-fill-l1)}
.uh-sw[data-level="1"]{background:color-mix(in oklab, var(--dsw-alias-state-success-primary) 22%, var(--dsw-alias-bg-base))}
.uh-sw[data-level="2"]{background:color-mix(in oklab, var(--dsw-alias-state-success-primary) 45%, var(--dsw-alias-bg-base))}
.uh-sw[data-level="3"]{background:color-mix(in oklab, var(--dsw-alias-state-success-primary) 70%, var(--dsw-alias-bg-base))}
.uh-sw[data-level="4"]{background:var(--dsw-alias-state-success-primary)}
.uh-details{margin-top:16px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.uh-details summary{cursor:pointer;width:fit-content}
.uh-tablebox{max-height:260px;overflow:auto;margin-top:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px}
.uh-tablebox table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
.uh-tablebox th,.uh-tablebox td{border-bottom:1px solid var(--dsw-alias-border-l2);padding:4px 10px;text-align:left}
.uh-tablebox tr:last-child td{border-bottom:0}
.uh-tablebox th{position:sticky;top:0;background:var(--dsw-alias-bg-l1);font-weight:500}
.uh-foot{margin-top:24px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);display:flex;gap:12px;flex-wrap:wrap}
.uh-foot a{color:var(--dsw-alias-link);text-decoration:none}
.uh-foot a:hover{text-decoration:underline}
.uh-skeleton{background:var(--dsw-alias-bg-skeleton);border-radius:6px;animation:uh-pulse 1.4s ease-in-out infinite}
@keyframes uh-pulse{0%,100%{opacity:.55}50%{opacity:.9}}
.uh-sk-avatar{width:96px;height:96px;border-radius:9999px;margin:0 auto}
.uh-sk-name{width:160px;height:36px;margin:20px auto 0}
.uh-sk-handle{width:110px;height:14px;margin:10px auto 0}
.uh-sk-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:16px;margin-top:40px}
.uh-sk-num{height:28px;border-radius:6px}
.uh-sk-label{height:10px;border-radius:4px;margin-top:8px;width:70%}
.uh-sk-block{height:110px;margin-top:32px;border-radius:6px}
.uh-editor{margin:20px auto 0;max-width:420px;padding:16px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-l1);text-align:left}
.uh-editor h4{margin:0 0 12px;font-size:14px;font-weight:600}
.uh-field{margin-bottom:10px}
.uh-field label{display:block;font-size:12px;color:var(--dsw-alias-label-tertiary);margin-bottom:4px}
.uh-field input{width:100%;box-sizing:border-box;font:13px/20px inherit;padding:6px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
.uh-field input:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:1px}
.uh-actions{display:flex;gap:8px;align-items:center;margin-top:12px}
.uh-btn{font:13px/20px inherit;padding:4px 12px;border-radius:6px;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-fill-l1);color:var(--dsw-alias-label-primary)}
.uh-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.uh-btn-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-inverted)}
.uh-btn-primary:hover{background:var(--dsw-alias-button-primary-hover)}
.uh-muted{font-size:12px;color:var(--dsw-alias-label-tertiary)}
@media (max-width:640px){
  .uh-name{font-size:32px;line-height:40px}
  .uh-stats,.uh-sk-stats{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 12px}
  .uh-stat dd{font-size:18px;line-height:22px}
  .uh-activity-head{flex-wrap:wrap}
  .uh-seg{width:100%;justify-content:stretch}
  .uh-seg label{flex:1;text-align:center}
}
@media (prefers-reduced-motion:reduce){
  .uh-cell{transition:none}
  .uh-skeleton{animation:none}
}
`

    // ── 数字格式化 ──────────────────────────────────────────────────────
    // 跟随页面语言（DSH 会设 documentElement.lang），退到浏览器语言。
    // 避免英文界面里出现「27.5亿」这种中英混排的紧凑数字。
    const UI_LOCALE = (typeof document !== 'undefined' && typeof document.documentElement?.lang === 'string' && document.documentElement.lang.length > 0)
      ? document.documentElement.lang
      : (typeof navigator !== 'undefined' && typeof navigator.language === 'string' && navigator.language.length > 0 ? navigator.language : 'zh-CN')
    const exactFmt = new Intl.NumberFormat(UI_LOCALE)
    const compactFmt = new Intl.NumberFormat(UI_LOCALE, { notation: 'compact', maximumFractionDigits: 1 })

    const exactText = (n) => (typeof n === 'number' && Number.isFinite(n) ? exactFmt.format(n) : '—')
    const compactText = (n) => {
      if (typeof n !== 'number' || !Number.isFinite(n) || n === 0) return '0'
      if (n < 10000) return exactFmt.format(n)
      return compactFmt.format(n)
    }
    const durationText = (ms, t) => {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '—'
      const totalSeconds = Math.round(ms / 1000)
      const hours = Math.floor(totalSeconds / 3600)
      const minutes = Math.floor((totalSeconds % 3600) / 60)
      const seconds = totalSeconds % 60
      if (hours > 0) return `${hours}${t('hours')}${minutes}${t('minutes')}`
      return `${minutes}${t('minutes')}${seconds}${t('seconds')}`
    }
    const dayText = (n, t) => (typeof n === 'number' && Number.isFinite(n) ? `${n}${t('days')}` : '—')

    // ── 日历 ────────────────────────────────────────────────────────────
    const CELL = 10
    const GAP = 3
    const STEP = CELL + GAP
    const LEFT = 28
    const TOP = 18
    const WEEKS = 53

    const ymd = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

    /**
     * 构建 53 周的日期网格（周一起始）。
     * @param {Record<string, number>} daily
     */
    function buildCalendar(daily, todayKey) {
      // 锚点必须用 host 按 Asia/Shanghai 算出的「今天」；浏览器本地时钟可能差一天。
      const [ty, tm, td] = String(todayKey ?? '').split('-').map(Number)
      const today = Number.isFinite(ty) && Number.isFinite(tm) && Number.isFinite(td)
        ? new Date(ty, tm - 1, td)
        : new Date()
      today.setHours(0, 0, 0, 0)
      const dow = (today.getDay() + 6) % 7
      const thisMonday = new Date(today)
      thisMonday.setDate(today.getDate() - dow)
      const start = new Date(thisMonday)
      start.setDate(thisMonday.getDate() - (WEEKS - 1) * 7)

      const cells = []
      const dayValues = new Map()
      const weekValues = new Map()
      const cumValues = new Map()

      for (let w = 0; w < WEEKS; w++) {
        for (let d = 0; d < 7; d++) {
          const date = new Date(start)
          date.setDate(start.getDate() + w * 7 + d)
          const key = ymd(date)
          const value = typeof daily?.[key] === 'number' ? daily[key] : 0
          cells.push({ key, week: w, weekday: d, future: date > today, month: date.getMonth(), date })
          dayValues.set(key, value)
          weekValues.set(w, (weekValues.get(w) ?? 0) + value)
        }
      }

      let acc = 0
      for (const cell of cells) {
        acc += dayValues.get(cell.key) ?? 0
        cumValues.set(cell.key, acc)
      }

      return { cells, dayValues, weekValues, cumValues, maxCum: acc }
    }

    function quantileLevels(values) {
      const nz = [...values].filter((v) => v > 0).sort((a, b) => a - b)
      if (nz.length === 0) return () => 0
      const q = (p) => nz[Math.min(nz.length - 1, Math.floor(nz.length * p))]
      const t = [q(0.2), q(0.4), q(0.6), q(0.8)]
      return (v) => (v <= 0 ? 0 : v <= t[0] ? 1 : v <= t[1] ? 2 : v <= t[2] ? 3 : 4)
    }

    function Heatmap({ daily, gran, t, todayKey }) {
      const calendar = useMemo(() => buildCalendar(daily ?? {}, todayKey), [daily, todayKey])
      const levelOf = useMemo(() => {
        if (gran === 'week') return quantileLevels(calendar.weekValues.values())
        if (gran === 'cum') {
          const max = calendar.maxCum
          return (v) => (v <= 0 ? 0 : Math.min(4, Math.floor((v / (max || 1)) * 5)))
        }
        return quantileLevels(calendar.dayValues.values())
      }, [calendar, gran])

      const width = LEFT + WEEKS * STEP - GAP
      const height = TOP + 7 * STEP - GAP

      const monthLabels = useMemo(() => {
        const out = []
        const names = t('months')
        let lastMonth = -1
        let lastWeek = -99
        for (let w = 0; w < WEEKS; w++) {
          const cell = calendar.cells[w * 7]
          if (cell === undefined) continue
          if (cell.month !== lastMonth && w - lastWeek >= 3) {
            lastMonth = cell.month
            lastWeek = w
            const label = out.length === 0 && cell.date.getFullYear() !== Number(String(todayKey).slice(0, 4))
              ? `${cell.date.getFullYear()}${t('yearSuffix')}${names[cell.month]}`
              : names[cell.month]
            out.push({ w, label })
          } else if (cell.month !== lastMonth) {
            lastMonth = cell.month
          }
        }
        return out
      }, [calendar, t, todayKey])

      const aria = useMemo(() => {
        const days = Object.keys(daily ?? {}).length
        const total = Object.values(daily ?? {}).reduce((a, b) => a + (typeof b === 'number' ? b : 0), 0)
        return t('ariaTemplate').replace('{days}', String(days)).replace('{total}', exactText(total))
      }, [daily, t])

      return h(
        'svg',
        {
          className: 'uh-heat',
          viewBox: `0 0 ${width} ${height}`,
          width,
          height,
          role: 'img',
          'aria-label': aria,
        },
        monthLabels.map(({ w, label }) =>
          h('text', { key: `m-${w}`, x: LEFT + w * STEP, y: TOP - 6 }, label),
        ),
        t('weekdays').map((label, d) =>
          label === ''
            ? null
            : h('text', { key: `w-${d}`, x: 0, y: TOP + d * STEP + CELL - 1 }, label),
        ),
        calendar.cells.map((cell) => {
          const value = gran === 'week' ? calendar.weekValues.get(cell.week) : gran === 'cum' ? calendar.cumValues.get(cell.key) : calendar.dayValues.get(cell.key)
          const level = cell.future ? 0 : levelOf(value)
          const title = gran === 'week'
            ? `${cell.key} ${t('weekOf')} · ${exactText(value)} tokens`
            : gran === 'cum'
              ? `${cell.key} · ${t('cumulativeLabel')} ${exactText(value)} tokens`
              : `${cell.key} · ${value > 0 ? `${exactText(value)} tokens` : t('noRecord')}`
          return h(
            'rect',
            {
              key: cell.key,
              className: 'uh-cell',
              'data-level': String(level),
              x: LEFT + cell.week * STEP,
              y: TOP + cell.weekday * STEP,
              width: CELL,
              height: CELL,
              rx: 3,
              stroke: 'var(--dsw-alias-border-l2)',
              strokeWidth: 0.5,
              opacity: cell.future ? 0.35 : 1,
            },
            h('title', null, title),
          )
        }),
      )
    }

    // ── 骨架屏（Q13：首扫期间整页占位，不用进度条式文案） ───────────────
    function Skeleton({ t }) {
      return h(
        'div',
        { className: 'uh-inner', 'aria-busy': 'true', 'aria-label': t('scanning') },
        h('div', { className: 'uh-identity' },
          h('div', { className: 'uh-skeleton uh-sk-avatar' }),
          h('div', { className: 'uh-skeleton uh-sk-name' }),
          h('div', { className: 'uh-skeleton uh-sk-handle' }),
        ),
        h('dl', { className: 'uh-stats uh-sk-stats' },
          ...Array.from({ length: 5 }, (_, i) =>
            h('div', { className: 'uh-stat', key: `sk-${i}` },
              h('div', { className: 'uh-skeleton uh-sk-label' }),
              h('div', { className: 'uh-skeleton uh-sk-num' }),
            ),
          ),
        ),
        h('div', { className: 'uh-skeleton uh-sk-block' }),
      )
    }

    // ── 身份区 ──────────────────────────────────────────────────────────
    function Identity({ config, onEdit, t }) {
      const [editing, setEditing] = useState(editBus.get())
      const [draft, setDraft] = useState({ nickname: config.nickname, handle: config.handle })
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState('')
      const fileRef = useRef(null)

      // 右上角的「编辑」动作与这里共享同一个开关。
      useEffect(() => editBus.subscribe(setEditing), [])

      useEffect(() => {
        setDraft({ nickname: config.nickname, handle: config.handle })
      }, [config.nickname, config.handle])

      const save = useCallback(async () => {
        setBusy(true)
        try {
          const res = await fetch(`${PREFIX}/config`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(draft),
          })
          const body = await res.json()
          if (!body.ok) throw new Error(body.error || 'save failed')
          setMessage(t('saved'))
          editBus.set(false)
          onEdit(body)
        } catch (error) {
          setMessage(String(error?.message ?? error))
        } finally {
          setBusy(false)
        }
      }, [draft, onEdit, t])

      const uploadAvatar = useCallback(async (file) => {
        setBusy(true)
        setMessage('')
        try {
          const res = await fetch(`${PREFIX}/avatar`, {
            method: 'POST',
            body: file,
          })
          const body = await res.json()
          if (!body.ok) throw new Error(body.error || t('avatarFail'))
          onEdit({ ...config, avatarStamp: body.stamp })
        } catch (error) {
          setMessage(String(error?.message ?? error))
        } finally {
          setBusy(false)
        }
      }, [config, onEdit, t])

      const removeAvatar = useCallback(async () => {
        setBusy(true)
        try {
          await fetch(`${PREFIX}/avatar`, { method: 'DELETE' })
          onEdit({ ...config, avatarStamp: 0 })
        } catch (error) {
          setMessage(String(error?.message ?? error))
        } finally {
          setBusy(false)
        }
      }, [config, onEdit])

      const hasAvatar = config.avatarStamp > 0
      const nickname = (config.nickname || '').trim()

      return h(
        'div',
        { className: 'uh-identity' },
        hasAvatar
          ? h('img', {
              className: 'uh-avatar',
              src: `${PREFIX}/avatar?t=${config.avatarStamp}`,
              alt: nickname || t('nav'),
              width: 96,
              height: 96,
              onClick: () => editBus.set(true),
            })
          : h('div', {
              className: 'uh-avatar-fallback',
              onClick: () => editBus.set(true),
              role: 'button',
              tabIndex: 0,
              'aria-label': t('setup'),
              onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') editBus.set(true) },
            }, nickname.length > 0 ? nickname.slice(0, 1).toUpperCase() : 'DSH'),

        nickname.length > 0
          ? h('h2', { className: 'uh-name' }, nickname)
          : h('h2', { className: 'uh-name uh-name-empty' }, t('setupTitle')),

        config.handle
          ? h('p', { className: 'uh-handle' }, config.handle.startsWith('@') ? config.handle : `@${config.handle}`)
          : null,

        editing
          ? h('div', { className: 'uh-editor' },
              h('h4', null, t('setupTitle')),
              h('div', { className: 'uh-field' },
                h('label', { htmlFor: 'uh-nick' }, t('nickname')),
                h('input', {
                  id: 'uh-nick',
                  value: draft.nickname,
                  placeholder: t('nicknameHint'),
                  maxLength: 64,
                  onChange: (e) => setDraft((prev) => ({ ...prev, nickname: e.target.value })),
                }),
              ),
              h('div', { className: 'uh-field' },
                h('label', { htmlFor: 'uh-handle' }, t('handle')),
                h('input', {
                  id: 'uh-handle',
                  value: draft.handle,
                  placeholder: t('handleHint'),
                  maxLength: 64,
                  onChange: (e) => setDraft((prev) => ({ ...prev, handle: e.target.value })),
                }),
              ),
              h('div', { className: 'uh-actions' },
                h('button', { type: 'button', className: 'uh-btn', onClick: () => fileRef.current?.click(), disabled: busy }, t('pickAvatar')),
                config.avatarStamp > 0
                  ? h('button', { type: 'button', className: 'uh-btn', onClick: () => void removeAvatar(), disabled: busy }, t('removeAvatar'))
                  : null,
                h('input', {
                  ref: fileRef,
                  type: 'file',
                  accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml',
                  style: { display: 'none' },
                  onChange: (e) => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f) },
                }),
              ),
              h('div', { className: 'uh-actions' },
                h('button', { type: 'button', className: 'uh-btn uh-btn-primary', onClick: () => void save(), disabled: busy }, t('save')),
                h('button', { type: 'button', className: 'uh-btn', onClick: () => editBus.set(false), disabled: busy }, t('cancel')),
                message ? h('span', { className: 'uh-muted' }, message) : null,
              ),
            )
          : null,
      )
    }

    // ── 主组件 ──────────────────────────────────────────────────────────
    function UserHome(props) {
      const t = typeof props?.t === 'function' ? props.t : boundT
      const [stats, setStats] = useState(null)
      const [config, setConfig] = useState({ nickname: '', handle: '', avatarStamp: 0 })
      const [gran, setGran] = useState('day')
      const [attempt, setAttempt] = useState(0)

      useEffect(() => {
        let alive = true
        let timer = null
        const tick = async () => {
          try {
            const res = await fetch(`${PREFIX}/stats`, { cache: 'no-store' })
            const body = await res.json()
            if (!alive) return
            setStats(body)
            // 只有「还在建索引」才继续轮询；error 不轮询，交给重试按钮。
            if (body.building === true && body.status !== 'error') timer = setTimeout(tick, 900)
          } catch (error) {
            if (alive) setStats({ ok: false, status: 'error', building: false, error: String(error?.message ?? error) })
          }
        }
        void tick()
        return () => { alive = false; if (timer !== null) clearTimeout(timer) }
      }, [attempt])

      useEffect(() => {
        let alive = true
        fetch(`${PREFIX}/config`, { cache: 'no-store' })
          .then((r) => r.json())
          .then((body) => {
            if (!alive || body?.ok !== true) return
            setConfig(body)
            configBus.setValue(body)
          })
          .catch(() => {})
        return () => { alive = false }
      }, [])

      // 配置一变就同步给侧边栏的账号按钮（它不在 React 树里，只能走总线）。
      const updateConfig = useCallback((next) => {
        setConfig(next)
        configBus.setValue(next)
      }, [])

      const hasData = stats !== null && typeof stats.daily === 'object'
      const failed = stats !== null && (stats.ok === false || stats.status === 'error')

      if (failed) {
        return h('div', { className: 'uh-root' },
          h('div', { className: 'uh-inner', role: 'alert' },
            h('p', { className: 'uh-muted' }, `${t('failed')}${stats.error ? `：${stats.error}` : ''}`),
            h('button', {
              type: 'button',
              className: 'uh-btn',
              style: { marginTop: 12 },
              onClick: () => { setStats(null); setAttempt((n) => n + 1) },
            }, t('retry')),
          ),
        )
      }

      // 有旧数据时（例如后台刷新索引），继续渲染旧数据，不闪回骨架屏。
      if (!hasData) return h(Skeleton, { t })

      const hasActivity = (stats.activeDays ?? 0) > 0
      const rows = Object.entries(stats.daily ?? {}).sort((a, b) => (a[0] < b[0] ? 1 : -1))

      return h(
        'div',
        { className: 'uh-root' },
        h('div', { className: 'uh-inner' },
          h(Identity, { config, onEdit: updateConfig, t }),

          h('dl', { className: 'uh-stats' },
            h('div', { className: 'uh-stat' },
              h('dt', null, t('lifetime')),
              h('dd', null, compactText(stats.lifetimeTokens)),
            ),
            h('div', { className: 'uh-stat' },
              h('dt', null, t('peak')),
              h('dd', { title: stats.peakDate ?? '' }, compactText(stats.peakDailyTokens)),
            ),
            h('div', { className: 'uh-stat' },
              h('dt', null, t('longestTask')),
              h('dd', { title: stats.longestTaskDate ?? '' }, durationText(stats.longestTaskMs, t)),
            ),
            h('div', { className: 'uh-stat' },
              h('dt', null, t('longestStreak')),
              h('dd', null, dayText(stats.longestStreak, t)),
            ),
            h('div', { className: 'uh-stat' },
              h('dt', null, t('currentStreak')),
              h('dd', null, dayText(stats.currentStreak, t)),
            ),
          ),

          h('hr', { className: 'uh-rule' }),

          h('div', { className: 'uh-activity-head' },
            h('h3', null, t('activity')),
            h('div', { className: 'uh-seg', role: 'radiogroup', 'aria-label': t('activity') },
              ...[['day', t('day')], ['week', t('week')], ['cum', t('cumulative')]].map(([value, label]) =>
                h(React.Fragment, { key: value },
                  h('input', {
                    type: 'radio',
                    name: 'uh-gran',
                    id: `uh-gran-${value}`,
                    value,
                    checked: gran === value,
                    onChange: () => setGran(value),
                  }),
                  h('label', { htmlFor: `uh-gran-${value}` }, label),
                ),
              ),
            ),
          ),

          hasActivity
            ? h(Heatmap, { daily: stats.daily, gran, t, todayKey: stats.today })
            : h('p', { className: 'uh-muted' }, t('none')),

          h('div', { className: 'uh-legend' },
            h('span', null, t('less')),
            h('span', { className: 'uh-swatches' },
              ...[0, 1, 2, 3, 4].map((level) => h('span', { key: level, className: 'uh-sw', 'data-level': String(level) })),
            ),
            h('span', null, t('more')),
          ),

          h('details', { className: 'uh-details' },
            h('summary', null, t('rows')),
            h('div', { className: 'uh-tablebox' },
              h('table', null,
                h('thead', null, h('tr', null, h('th', { scope: 'col' }, t('date')), h('th', { scope: 'col' }, t('tokens')))),
                h('tbody', null,
                  rows.map(([date, tokens]) =>
                    h('tr', { key: date },
                      h('th', { scope: 'row' }, date),
                      h('td', null, exactText(tokens)),
                    ),
                  ),
                ),
              ),
            ),
          ),

          h('div', { className: 'uh-foot' },
            h('span', null, t('balanceHint')),
            h('a', { href: 'https://platform.deepseek.com/usage', target: '_blank', rel: 'noreferrer' }, t('usage')),
            h('a', { href: 'https://platform.deepseek.com/top_up', target: '_blank', rel: 'noreferrer' }, t('topup')),
            h('span', null, stats.timezone ?? ''),
          ),
        ),
      )
    }

    // ── 右上角的「编辑」动作 ────────────────────────────────────────────
    function EditAction(props) {
      const t = typeof props?.t === 'function' ? props.t : boundT
      const [open, setOpen] = useState(editBus.get())
      useEffect(() => editBus.subscribe(setOpen), [])
      return h(
        'button',
        {
          type: 'button',
          className: 'uh-action',
          'data-open': open ? '' : undefined,
          onClick: () => editBus.set(!editBus.get()),
        },
        h(
          'svg',
          {
            viewBox: '0 0 16 16',
            width: 14,
            height: 14,
            'aria-hidden': true,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          },
          h('path', { d: 'M11.2 2.4a1.7 1.7 0 0 1 2.4 2.4L5.2 13.2l-3.2.8.8-3.2Z' }),
        ),
        h('span', null, t('edit')),
      )
    }

    // ── 图标 ────────────────────────────────────────────────────────────
    const GRID = []
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        GRID.push({ row, col, on: (row * 4 + col) % 3 !== 1 })
      }
    }

    function ProfileIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 16
      return h(
        'svg',
        { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true, fill: 'currentColor' },
        GRID.map(({ row, col, on }) =>
          h('rect', {
            key: `${row}-${col}`,
            x: 1 + col * 3.6,
            y: 1 + row * 3.6,
            width: 2.8,
            height: 2.8,
            rx: 0.7,
            opacity: on ? 0.95 : 0.3,
          }),
        ),
      )
    }

    // ── 插件入口 ────────────────────────────────────────────────────────
    function apply(ctx) {
      ctx.effect(() => {
        let el = document.getElementById(STYLE_ID)
        if (el === null) {
          el = document.createElement('style')
          el.id = STYLE_ID
          el.textContent = CSS
          document.head.appendChild(el)
        }
        return () => {
          const node = document.getElementById(STYLE_ID)
          if (node !== null) node.remove()
        }
      }, 'dsh-user-home: styles')

      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-user-home: dictionaries')

      // 启动时就预取资料。
      //
      // 之前 /config 只有「个人主页」分区在拉，于是侧边栏的账号按钮要等用户点开
      // 那个分区才拿到昵称与头像，期间显示的还是原生账号名。这里在插件加载时
      // 先读一次，host 还没就绪就退避重试几次。
      ctx.effect(() => {
        let alive = true
        let attempts = 0
        let timer = null

        const load = async () => {
          timer = null
          try {
            const res = await fetch(`${PREFIX}/config`, { cache: 'no-store' })
            const body = await res.json()
            if (!alive) return
            if (body?.ok === true) {
              configBus.setValue(body)
              return
            }
          } catch {
            // host 路由还没挂上，下面重试
          }
          if (!alive) return
          attempts += 1
          if (attempts < 4) timer = setTimeout(load, 1500 * attempts)
        }

        void load()
        return () => {
          alive = false
          if (timer !== null) clearTimeout(timer)
        }
      }, 'dsh-user-home: prime config')

      const t = ctx.locale.bind(NS)
      boundT = t

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: SECTION_ID,
        order: -20,
        label: () => t('nav'),
        locale: NS,
      }, UserHome))

      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: SECTION_ID,
        locale: NS,
      }, ProfileIcon))

      // 右上角的「编辑」按钮。settings.action 是 list slot，官方在那里放了「打开配置文件」。
      ctx.slots.inject('settings.action', () => ctx.slots.register({
        name: 'settings.action',
        id: 'user-home-edit',
        order: 10,
        locale: NS,
      }, EditAction))

      // 隐藏官方的「账号与余额」分区。
      //
      // 为什么只能靠导航文案定位：`slots.entries('settings.section')` 不按 id 去重
      // （只有渲染用的 `entriesOfSlot()` 去重），所以用同 id + priority 覆盖会得到
      // 两个同名导航项。这里退一步——保留自己的分区，把官方那一行的按钮藏起来。
      // 代价：DSH 改了这行文案就失效（届时会重新出现，不会崩）。
      ctx.effect(() => {
        const ACCOUNT_LABELS = new Set(['账号与余额', 'Account', 'Account & balance', 'Account and balance'])
        let frame = null

        const hide = () => {
          frame = null
          const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')
          const nav = dialog?.querySelector('nav')
          if (nav == null) return
          const buttons = [...nav.querySelectorAll('button')]
          let hid = false
          for (const button of buttons) {
            const label = (button.textContent ?? '').trim()
            if (ACCOUNT_LABELS.has(label) && button.style.display !== 'none') {
              button.style.display = 'none'
              button.setAttribute('data-uh-hidden', '')
              hid = true
            }
          }
          if (!hid) return
          // 当前选中的正是被藏起来的那一项时，切到第一个可见分区，避免停在不可达页。
          const visible = buttons.filter((button) => button.style.display !== 'none')
          const activeVisible = visible.some((button) => button.getAttribute('aria-current') === 'true')
          if (!activeVisible && visible.length > 0) visible[0].click()
        }

        const schedule = () => {
          if (frame === null) frame = requestAnimationFrame(hide)
        }
        const observer = new MutationObserver(schedule)
        observer.observe(document.body, { childList: true, subtree: true })
        hide()

        return () => {
          observer.disconnect()
          if (frame !== null) cancelAnimationFrame(frame)
          for (const button of document.querySelectorAll('[data-uh-hidden]')) {
            button.style.display = ''
            button.removeAttribute('data-uh-hidden')
          }
        }
      }, 'dsh-user-home: hide account nav')

      // 把侧边栏底部账号按钮的显示换成个人主页里的昵称与头像。
      //
      // 为什么用 DOM 装饰而不是 shadow 掉 `settings.launcher`：那个 single slot 虽然
      // 支持 priority 覆盖，但 AccountMenu 同时承载「退出登录 / 意见反馈 / 登录」，
      // 整块换掉会把这些功能一起弄丢。这里只改显示，点击行为原样保留。
      ctx.effect(() => {
        // 只认账号菜单本身。不要放宽到 `More` / `更多` —— 侧边栏顶部还有一个
        // 「···」菜单按钮用的是那两个词，误匹配会把它的名字和头像一起改掉。
        const MENU_LABELS = new Set(['账号菜单', 'Account menu'])
        let frame = null
        let cachedTrigger = null

        const findTrigger = () => {
          if (cachedTrigger !== null && cachedTrigger.isConnected) return cachedTrigger
          cachedTrigger = null
          const candidates = [...document.querySelectorAll('button[aria-haspopup="menu"]')]

          // 首选：无障碍文案精确匹配，最不容易误伤。
          for (const button of candidates) {
            if (MENU_LABELS.has(button.getAttribute('aria-label') ?? '')) {
              cachedTrigger = button
              return button
            }
          }

          // 兜底：DSH 改了文案时，账号菜单仍然固定在侧边栏最底部。
          let lowest = null
          for (const button of candidates) {
            const rect = button.getBoundingClientRect()
            if (rect.width === 0 || rect.top < window.innerHeight * 0.7) continue
            if (lowest === null || rect.top > lowest.top) lowest = { node: button, top: rect.top }
          }
          if (lowest !== null) {
            cachedTrigger = lowest.node
            return lowest.node
          }
          return null
        }

        /**
         * 把菜单卡片顶部的账号 id 换成昵称。
         *
         * 这一行由 `Menu` 组件渲染，且菜单位于 `body` 的 portal 里，不在侧边栏子树内。
         * 结构未知，所以不猜选择器：找菜单里**第一个不属于任何 `menuitem` 的文本节点**。
         * 找不到（例如菜单没有标题区）就什么都不做，绝不误改菜单项文案。
         */
        const relabelMenu = (nickname) => {
          for (const menu of document.querySelectorAll('[role="menu"]')) {
            const items = [...menu.querySelectorAll('[role="menuitem"]')]
            const walker = document.createTreeWalker(menu, NodeFilter.SHOW_TEXT)
            let node = walker.nextNode()
            while (node !== null) {
              const text = (node.nodeValue ?? '').trim()
              if (text.length > 0 && !items.some((item) => item.contains(node))) {
                if (text !== nickname) node.nodeValue = nickname
                break
              }
              node = walker.nextNode()
            }
          }
        }

        const paint = () => {
          frame = null
          const trigger = findTrigger()
          if (trigger === null) return
          const config = configBus.value

          const nickname = typeof config.nickname === 'string' ? config.nickname.trim() : ''
          if (nickname.length > 0) {
            const spans = trigger.querySelectorAll('span')
            const label = spans.length > 0 ? spans[spans.length - 1] : null
            // 只改叶子节点：图标外面还套着 span，清空它会连头像一起抹掉。
            if (label !== null && label.childElementCount === 0 && label.textContent !== nickname) {
              label.textContent = nickname
            }
          }

          if (typeof config.avatarStamp === 'number' && config.avatarStamp > 0) {
            const url = `${PREFIX}/avatar?t=${config.avatarStamp}`
            const existing = trigger.querySelector('img')
            if (existing !== null) {
              if (existing.getAttribute('src') !== url) existing.setAttribute('src', url)
            } else {
              // 账号资料不可用时，这里渲染的是 AccountAvatar 的 fallback（人形图标），
              // 它套在 `[data-avatar-status]` 容器里。只藏 svg 藏不掉，得藏整个容器。
              const slot = trigger.querySelector('[data-avatar-status]') ?? trigger.firstElementChild
              if (slot !== null && slot.tagName.toLowerCase() !== 'img') slot.style.display = 'none'
              const img = document.createElement('img')
              img.alt = ''
              img.setAttribute('data-uh-launcher', '')
              img.setAttribute('src', url)
              img.style.cssText = 'width:20px;height:20px;border-radius:9999px;object-fit:cover;flex:none'
              trigger.insertBefore(img, trigger.firstChild)
            }
          } else {
            // 没配头像：把我插入的换掉，恢复原生显示。
            for (const img of trigger.querySelectorAll('img[data-uh-launcher]')) img.remove()
            const slot = trigger.querySelector('[data-avatar-status]')
            if (slot !== null) slot.style.display = ''
          }

          if (nickname.length > 0) relabelMenu(nickname)
        }

        const schedule = () => {
          if (frame === null) frame = requestAnimationFrame(paint)
        }

        const unsubscribe = configBus.subscribe(schedule)
        const observer = new MutationObserver(schedule)
        observer.observe(document.body, { childList: true, subtree: true, characterData: true })
        paint()

        return () => {
          unsubscribe()
          observer.disconnect()
          if (frame !== null) cancelAnimationFrame(frame)
          for (const img of document.querySelectorAll('img[data-uh-launcher]')) img.remove()
        }
      }, 'dsh-user-home: launcher identity')

      ctx.logger?.info?.('[dsh-user-home] 已加载：设置里的「个人主页」分区')
    }

    return { name: 'dsh-user-home', inject: ['slots', 'locale'], apply }
  },
})
