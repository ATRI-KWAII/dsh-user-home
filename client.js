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
     * 当前资料（昵称 / Handle / 头像）的共享值。
     *
     * 侧边栏底部的账号按钮要跟着个人主页的配置走，但它不在 React 树里，
     * 只能靠这个总线把「保存后的新配置」推过去。
     */
    const configBus = {
      value: { nickname: '', handle: '', avatarStamp: 0, colorMode: 'host' },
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
      lifetime: '累计 Token',
      peak: '峰值日',
      longestTask: '最长任务用时',
      longestStreak: '最长连续天数',
      currentStreak: '当前连续天数',
      activity: 'Token 活动',
      recent: '近 12 周',
      year: '近一年',
      range: '活动范围',
      granularity: '统计方式',
      history: '历史纪录',
      rangeEmpty: '这个范围内没有活动记录',
      day: '每天',
      week: '每周',
      cumulative: '累计总量',
      months: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
      weekdays: ['一', '', '三', '', '五', '', ''],
      hours: '小时',
      minutes: '分',
      seconds: '秒',
      days: '天',
      weekOf: '周起始日',
      cumulativeLabel: '累计',
      less: '少',
      more: '多',
      scanning: '正在扫描本机会话…',
      editAvatar: '编辑头像和资料',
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
      allRows: '查看全部每日数据',
      date: '日期',
      shanghaiTime: '上海时间（UTC+8）',
      tokens: 'Token',
      usage: '查询用量',
      topup: '充值',
      none: '还没有可统计的活动',
      failed: '统计数据加载失败',
      retry: '重试',
      removeAvatar: '移除头像',
      avatarFail: '头像上传失败',
      colors: '配色',
      followHost: '主页跟随设置',
      followProfile: '设置跟随主页',
      colorsFailed: '配色保存失败，请重试',
    }
    const en = {
      nav: 'Profile',
      lifetime: 'Lifetime tokens',
      peak: 'Peak daily tokens',
      longestTask: 'Longest task',
      longestStreak: 'Longest streak',
      currentStreak: 'Current streak',
      activity: 'Token activity',
      recent: 'Last 12 weeks',
      year: 'Past year',
      range: 'Activity range',
      granularity: 'Activity aggregation',
      history: 'Records',
      rangeEmpty: 'No activity recorded in this range',
      day: 'Daily',
      week: 'Weekly',
      cumulative: 'Cumulative',
      months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      weekdays: ['M', '', 'W', '', 'F', '', ''],
      hours: 'h ',
      minutes: 'm ',
      seconds: 's',
      days: 'd',
      weekOf: 'Week of',
      cumulativeLabel: 'cumulative',
      less: 'Less',
      more: 'More',
      scanning: 'Scanning local sessions…',
      editAvatar: 'Edit avatar and profile',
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
      allRows: 'Show all daily data',
      date: 'Date',
      shanghaiTime: 'Shanghai time (UTC+8)',
      tokens: 'Tokens',
      usage: 'Usage',
      topup: 'Top up',
      none: 'No activity recorded yet',
      failed: 'Failed to load stats',
      retry: 'Retry',
      removeAvatar: 'Remove avatar',
      avatarFail: 'Avatar upload failed',
      colors: 'Colors',
      followHost: 'Profile follows Settings',
      followProfile: 'Settings follows Profile',
      colorsFailed: 'Could not save colors. Try again.',
    }

    // ── 样式 ────────────────────────────────────────────────────────────
    const CSS = `
[data-uh-warm-settings]{
  --uh-settings-bg:light-dark(#f6f0e6,#2b2520);
  --uh-settings-raised:light-dark(#fcf8f0,#342c25);
  --uh-settings-hover:light-dark(#eee4d6,#3d332b);
  --uh-settings-active:light-dark(#e7d9c9,#493a30);
  --uh-settings-line:light-dark(#dbcec0,#55473c);
  --uh-settings-accent:light-dark(#9c563c,#dc9d80);
  --dsw-alias-bg-base:var(--uh-settings-bg);
  --dsw-alias-bg-layer-1:var(--uh-settings-bg);
  --dsw-alias-bg-layer-2:var(--uh-settings-raised);
  --dsw-alias-bg-layer-3:var(--uh-settings-raised);
  --dsw-alias-bg-l1:var(--uh-settings-bg);
  --dsw-alias-bg-l2:var(--uh-settings-raised);
  --dsw-alias-bg-overlay:var(--uh-settings-raised);
  --dsw-alias-bg-skeleton:var(--uh-settings-hover);
  --dsw-alias-card-fill:var(--uh-settings-raised);
  --dsw-alias-card-tile-fill:var(--uh-settings-raised);
  --dsw-alias-fill-l1:var(--uh-settings-hover);
  --dsw-alias-interactive-bg-hover:var(--uh-settings-hover);
  --dsw-alias-interactive-bg-hover-solid:var(--uh-settings-hover);
  --dsw-alias-interactive-bg-active:var(--uh-settings-active);
  --dsw-alias-border-l1:var(--uh-settings-line);
  --dsw-alias-border-l2:var(--uh-settings-line);
  --dsw-alias-border-l2-darkmode-thin:var(--uh-settings-line);
  --dsw-alias-separator-primary:var(--uh-settings-line);
  --dsw-alias-brand-primary:var(--uh-settings-accent);
  --dsw-alias-link:var(--uh-settings-accent);
  background-color:var(--uh-settings-bg) !important;
}
[data-uh-warm-settings] nav button[aria-current="true"],[data-uh-warm-settings] nav button[aria-current="page"]{background-color:var(--uh-settings-active)}
.uh-root{max-width:840px;margin:0 auto;padding:8px 0 32px;color:var(--dsw-alias-label-primary);--uh-paper:var(--uh-settings-bg,var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-l2,Canvas)));--uh-inactive:color-mix(in srgb,var(--dsw-alias-label-primary,CanvasText) 12%,var(--uh-paper));--uh-accent:var(--uh-settings-accent,var(--dsw-alias-brand-primary,var(--dsw-alias-state-success-primary,#6481ba)))}
.uh-inner{max-width:720px;margin:0 auto;padding:clamp(14px,3vw,26px)}
.uh-identity{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;align-items:center}
.uh-avatar-button{padding:0;border:0;background:none;cursor:pointer;border-radius:14px}
.uh-avatar,.uh-avatar-fallback,.uh-sk-avatar{width:54px;height:54px;border-radius:14px;background:var(--uh-inactive);display:block}
.uh-avatar{object-fit:cover}
.uh-avatar-fallback{display:grid;place-items:center;font:22px Georgia,serif;color:var(--dsw-alias-label-primary)}
.uh-name{margin:0;font:400 clamp(26px,5vw,38px)/1.08 Georgia,"Songti SC",serif;letter-spacing:-.025em;overflow-wrap:anywhere}
.uh-name-empty{font-family:inherit;font-size:18px;letter-spacing:normal}
.uh-handle{margin:3px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;overflow-wrap:anywhere}
.uh-action{padding:4px 9px;font:inherit;font-size:12px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;cursor:pointer;white-space:nowrap}
.uh-action:hover,.uh-action[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover)}
.uh-profile-actions{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px}
.uh-color-mode{display:flex;align-items:center;flex-wrap:wrap;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.uh-color-select{max-width:100%;padding:3px 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:var(--uh-paper);color:inherit;font:inherit;cursor:pointer}
.uh-color-error{margin:5px 0 0;text-align:end}
.uh-activity{margin-top:22px}
.uh-activity-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 14px;margin-bottom:10px}
.uh-activity-head h3{margin:0;font-size:15px;font-weight:600}
.uh-options,.uh-range{display:flex;align-items:center;flex-wrap:wrap;gap:3px}
.uh-range button,.uh-gran{padding:3px 7px;border:1px solid transparent;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.uh-range button[aria-pressed="true"],.uh-range button:hover,.uh-gran{background:var(--uh-inactive);color:var(--dsw-alias-label-primary)}
.uh-heat-layout{display:flex;align-items:center;flex-wrap:wrap;gap:10px 20px}
.uh-heat-layout[data-range="year"] .uh-chart{flex-basis:100%}
.uh-chart{flex:0 1 320px;max-width:100%;min-width:0;display:grid;grid-template-columns:17px minmax(0,1fr);gap:3px}
.uh-months{grid-column:2;position:relative;height:17px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.uh-months span{position:absolute;white-space:nowrap}
.uh-weekdays{display:grid;grid-template-rows:repeat(7,1fr);align-items:center;font-size:10px;color:var(--dsw-alias-label-secondary)}
.uh-calendar{display:grid;grid-auto-flow:column;grid-template:repeat(7,1fr)/repeat(var(--uh-weeks),minmax(0,1fr));gap:3px}
.uh-heat-layout[data-range="year"] .uh-calendar{gap:2px}
.uh-cell,.uh-sw{border:0;border-radius:2px;padding:0;background:var(--uh-inactive)}
.uh-cell{width:100%;min-width:0;aspect-ratio:1;cursor:pointer}
.uh-cell[data-future]{visibility:hidden}
.uh-cell:hover,.uh-cell[aria-pressed="true"]{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px;z-index:1}
.uh-cell:focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:2px;z-index:2}
.uh-cell[data-level="1"],.uh-sw[data-level="1"]{background:color-mix(in srgb,var(--uh-accent) 33%,var(--uh-paper))}
.uh-cell[data-level="2"],.uh-sw[data-level="2"]{background:color-mix(in srgb,var(--uh-accent) 58%,var(--uh-paper))}
.uh-cell[data-level="3"],.uh-sw[data-level="3"]{background:color-mix(in srgb,var(--uh-accent) 82%,var(--uh-paper))}
.uh-cell[data-level="4"],.uh-sw[data-level="4"]{background:var(--uh-accent)}
.uh-selection{display:grid;gap:2px;border-inline-start:1px solid var(--dsw-alias-separator-primary);padding-inline-start:12px;color:var(--dsw-alias-label-secondary);font-size:12px}
.uh-selection strong{font-size:16px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
.uh-heat-layout[data-range="year"] .uh-selection{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;border:0;padding:0}
.uh-activity-foot{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:9px}
.uh-legend,.uh-swatches{display:flex;align-items:center;gap:4px}
.uh-legend{font-size:11px;color:var(--dsw-alias-label-secondary)}
.uh-sw{width:9px;height:9px}
.uh-stats{display:flex;align-items:flex-start;flex-wrap:wrap;gap:8px 32px;margin:16px 0 0;padding:14px 0 0;border-top:1px solid var(--dsw-alias-separator-primary)}
.uh-stat dt,.uh-stat-note{font:12px/1.45 system-ui,sans-serif;color:var(--dsw-alias-label-secondary)}
.uh-stat dd{margin:1px 0 0;font:400 29px/1.12 Georgia,"Songti SC",serif;font-variant-numeric:tabular-nums}
.uh-stat-note{display:block;margin-top:2px}
.uh-details{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.uh-details summary{cursor:pointer;width:fit-content}
.uh-daily[open]{flex:0 0 100%}
.uh-history{margin-top:12px}
.uh-history dl{display:flex;flex-wrap:wrap;gap:8px 24px;margin:7px 0 0}
.uh-history dd{margin:0;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.uh-tablebox{max-height:244px;overflow:auto;margin-top:7px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px}
.uh-tablebox table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
.uh-tablebox th,.uh-tablebox td{border-bottom:1px solid var(--dsw-alias-border-l2);padding:4px 8px;text-align:left}
.uh-tablebox th:last-child,.uh-tablebox td:last-child{text-align:right}
.uh-tablebox thead th{position:sticky;top:0;background:var(--uh-paper);font-weight:500}
.uh-foot{margin-top:12px;font-size:12px;line-height:18px;display:flex;gap:12px;flex-wrap:wrap}
.uh-foot a{color:var(--dsw-alias-link,var(--uh-accent));text-decoration:none;text-underline-offset:2px}
.uh-foot a:hover,.uh-foot a:focus-visible{text-decoration:underline}
.uh-skeleton{background:var(--uh-inactive);border-radius:6px;animation:uh-pulse 1.4s ease-in-out infinite}
@keyframes uh-pulse{0%,100%{opacity:.55}50%{opacity:.9}}
.uh-sk-name{width:126px;max-width:100%;height:25px}
.uh-sk-handle{width:80px;max-width:100%;height:11px;margin-top:5px}
.uh-sk-num{width:70px;height:24px}
.uh-sk-block{width:320px;max-width:100%;height:165px;margin-top:22px}
.uh-editor{margin:12px 0 0;max-width:420px;padding:12px 0;border-top:1px solid var(--dsw-alias-separator-primary)}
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
@media (prefers-reduced-motion:reduce){.uh-skeleton{animation:none}}
@media (max-width:550px){.uh-profile-actions{grid-column:2;justify-content:flex-start}.uh-color-error{text-align:start}}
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
    const YEAR_WEEKS = 53
    const RECENT_WEEKS = 12
    const shanghaiDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
    const activityDate = new Intl.DateTimeFormat(UI_LOCALE, { dateStyle: 'medium', timeZone: 'UTC' })

    // Host 提供按上海时间分好的日期。用 UTC 做日历算术，避免浏览器的时区影响格子。
    function calendarStart(today, weeks) {
      const start = new Date(`${today}T00:00:00Z`)
      start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7 - (weeks - 1) * 7)
      return start
    }

    function buildCalendar(daily, today) {
      const start = calendarStart(today, YEAR_WEEKS)
      const cells = []
      const weekly = Array(YEAR_WEEKS).fill(0)
      let cumulative = 0
      for (let week = 0; week < YEAR_WEEKS; week++) {
        for (let weekday = 0; weekday < 7; weekday++) {
          const key = start.toISOString().slice(0, 10)
          const future = key > today
          const value = future ? 0 : (daily[key] ?? 0)
          weekly[week] += value
          cumulative += value
          cells.push({ key, week, future, day: value, cumulative })
          start.setUTCDate(start.getUTCDate() + 1)
        }
      }
      return { cells, weekly, cumulative }
    }

    function quantileLevels(values) {
      const positive = values.filter((value) => value > 0).sort((a, b) => a - b)
      const thresholds = [0.2, 0.4, 0.6, 0.8].map((p) => positive[Math.floor(positive.length * p)])
      return (value) => {
        if (value <= 0) return 0
        const level = thresholds.findIndex((threshold) => value <= threshold)
        return level === -1 ? 4 : Math.min(4, level + 1)
      }
    }

    function Heatmap({ daily, gran, range, t, today, timezone }) {
      const [preferredDay, setPreferredDay] = useState(today)
      const grid = useRef(null)
      const calendar = useMemo(() => buildCalendar(daily, today), [daily, today])
      const weeks = range === 'recent' ? RECENT_WEEKS : YEAR_WEEKS
      const visibleCells = calendar.cells.slice(-weeks * 7)
      const selectedDay = visibleCells.some((cell) => cell.key === preferredDay && !cell.future) ? preferredDay : today
      const valueOf = (cell) => gran === 'week' ? calendar.weekly[cell.week] : gran === 'cum' ? cell.cumulative : cell.day
      const levelOf = gran === 'cum'
        ? (value) => Math.min(4, Math.floor(value / (calendar.cumulative || 1) * 5))
        : quantileLevels(gran === 'week' ? calendar.weekly : calendar.cells.map((cell) => cell.day))
      const months = t('months')
      const monthLabels = visibleCells.flatMap((cell, index) => {
        if (index % 7 !== 0 || index >= visibleCells.length - 7 || Number(cell.key.slice(8)) > 7) return []
        const month = Number(cell.key.slice(5, 7)) - 1
        if (range === 'year' && month % 2 !== 0) return []
        return [h('span', { key: cell.key, style: { left: `${index / visibleCells.length * 100}%` } }, months[month])]
      })
      const offsets = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }
      const selected = visibleCells.find((cell) => cell.key === selectedDay)
      const noActivity = !visibleCells.some((cell) => !cell.future && Object.hasOwn(daily, cell.key))
      const period = gran === 'cum' ? t('cumulativeLabel') : ''
      const dateLabel = (cell) => {
        const key = gran === 'week' ? calendar.cells[cell.week * 7].key : cell.key
        const date = activityDate.format(new Date(`${key}T00:00:00Z`))
        return gran === 'week' ? `${t('weekOf')} ${date}` : date
      }
      return h('div', { className: 'uh-heat-layout', 'data-range': range },
        h('div', { className: 'uh-chart' },
          h('div', { className: 'uh-months', 'aria-hidden': true }, monthLabels),
          h('div', { className: 'uh-weekdays', 'aria-hidden': true },
            t('weekdays').map((label, index) => h('span', { key: index }, label)),
          ),
          h('div', { ref: grid, className: 'uh-calendar', role: 'group', 'aria-label': `${t('activity')} · ${t(range)}`, style: { '--uh-weeks': weeks } },
            visibleCells.map((cell, index) => {
              if (cell.future) return h('span', { key: cell.key, className: 'uh-cell', 'data-future': '', 'aria-hidden': true })
              const value = valueOf(cell)
              const label = [dateLabel(cell), period, `${exactText(value)} ${t('tokens')}`].filter(Boolean).join(' · ')
              return h('button', {
                key: cell.key,
                type: 'button',
                className: 'uh-cell',
                'data-date': cell.key,
                'data-level': levelOf(value),
                'aria-label': label,
                'aria-pressed': cell.key === selectedDay,
                title: label,
                tabIndex: cell.key === selectedDay ? 0 : -1,
                onClick: () => setPreferredDay(cell.key),
                onKeyDown: (event) => {
                  const offset = offsets[event.key]
                  if (typeof offset !== 'number') return
                  event.preventDefault()
                  const next = visibleCells[index + offset]
                  if (!next || next.future) return
                  setPreferredDay(next.key)
                  grid.current?.querySelector(`[data-date="${next.key}"]`)?.focus()
                },
              })
            }),
          ),
        ),
        h('div', { className: 'uh-selection', 'aria-live': 'polite' },
          h('span', null, [dateLabel(selected), timezone].filter(Boolean).join(' · ')),
          h('strong', null, [period, exactText(valueOf(selected))].filter(Boolean).join(' ')),
          h('span', null, t('tokens')),
          noActivity ? h('span', null, t(Object.keys(daily).length ? 'rangeEmpty' : 'none')) : null,
        ),
      )
    }

    function Skeleton({ t, colors }) {
      return h('div', { className: 'uh-root' },
        h('div', { className: 'uh-inner', 'aria-busy': 'true', 'aria-label': t('scanning') },
          h('div', { className: 'uh-identity' },
            h('div', { className: 'uh-skeleton uh-sk-avatar' }),
            h('div', null,
              h('div', { className: 'uh-skeleton uh-sk-name' }),
              h('div', { className: 'uh-skeleton uh-sk-handle' }),
            ),
            h('div', { className: 'uh-profile-actions' }, colors),
          ),
          h('div', { className: 'uh-skeleton uh-sk-block' }),
          h('div', { className: 'uh-stats' },
            h('div', { className: 'uh-skeleton uh-sk-num' }),
            h('div', { className: 'uh-skeleton uh-sk-num' }),
          ),
        ),
      )
    }

    // ── 身份区 ──────────────────────────────────────────────────────────
    function Identity({ config, onEdit, t, colors }) {
      const [editing, setEditing] = useState(false)
      const [draft, setDraft] = useState({ nickname: config.nickname, handle: config.handle })
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState('')
      const fileRef = useRef(null)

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
          setEditing(false)
          onEdit({ nickname: body.nickname, handle: body.handle })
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
          onEdit({ avatarStamp: body.stamp })
        } catch (error) {
          setMessage(String(error?.message ?? error))
        } finally {
          setBusy(false)
        }
      }, [onEdit, t])

      const removeAvatar = useCallback(async () => {
        setBusy(true)
        try {
          await fetch(`${PREFIX}/avatar`, { method: 'DELETE' })
          onEdit({ avatarStamp: 0 })
        } catch (error) {
          setMessage(String(error?.message ?? error))
        } finally {
          setBusy(false)
        }
      }, [onEdit])

      const hasAvatar = config.avatarStamp > 0
      const nickname = (config.nickname || '').trim()

      return h(React.Fragment, null,
        h('div', { className: 'uh-identity' },
          h('button', { type: 'button', className: 'uh-avatar-button', 'aria-label': t('editAvatar'), onClick: () => setEditing(true) },
            hasAvatar
              ? h('img', { className: 'uh-avatar', src: `${PREFIX}/avatar?t=${config.avatarStamp}`, alt: '', width: 54, height: 54 })
              : h('span', { className: 'uh-avatar-fallback' }, nickname ? Array.from(nickname)[0].toUpperCase() : 'DSH'),
          ),
          h('div', null,
            h('h2', { className: nickname ? 'uh-name' : 'uh-name uh-name-empty' }, nickname || t('setupTitle')),
            config.handle ? h('p', { className: 'uh-handle' }, config.handle.startsWith('@') ? config.handle : `@${config.handle}`) : null,
          ),
          h('div', { className: 'uh-profile-actions' },
            colors,
            h('button', { type: 'button', className: 'uh-action', 'aria-expanded': editing, onClick: () => setEditing(!editing) }, t('edit')),
          ),
        ),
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
                h('button', { type: 'button', className: 'uh-btn', onClick: () => setEditing(false), disabled: busy }, t('cancel')),
                message ? h('span', { className: 'uh-muted' }, message) : null,
              ),
            )
          : null,
      )
    }

    function ColorPreference({ mode, onEdit, t }) {
      const [saving, setSaving] = useState(false)
      const [failed, setFailed] = useState(false)
      const save = async (event) => {
        const colorMode = event.target.value
        setSaving(true)
        setFailed(false)
        try {
          const res = await fetch(`${PREFIX}/config`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ colorMode }),
          })
          const body = await res.json()
          if (body.ok !== true || body.colorMode !== colorMode) throw new Error(t('colorsFailed'))
          onEdit({ colorMode })
        } catch {
          setFailed(true)
        } finally {
          setSaving(false)
        }
      }
      return h('div', null,
        h('label', { className: 'uh-color-mode' },
          t('colors'),
          h('select', { className: 'uh-color-select', value: mode, disabled: saving, onChange: save },
            h('option', { value: 'host' }, t('followHost')),
            h('option', { value: 'warm' }, t('followProfile')),
          ),
        ),
        failed ? h('p', { className: 'uh-muted uh-color-error', role: 'alert' }, t('colorsFailed')) : null,
      )
    }

    // ── 主组件 ──────────────────────────────────────────────────────────
    function UserHome(props) {
      const t = typeof props?.t === 'function' ? props.t : boundT
      const [stats, setStats] = useState(null)
      const [config, setConfig] = useState(() => configBus.value)
      const [range, setRange] = useState('recent')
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
        const baseline = configBus.value
        const unsubscribe = configBus.subscribe(setConfig)
        setConfig(baseline)
        fetch(`${PREFIX}/config`, { cache: 'no-store' })
          .then((r) => r.json())
          .then((body) => {
            if (!alive || body?.ok !== true || configBus.value !== baseline) return
            configBus.setValue(body)
          })
          .catch(() => {})
        return () => { alive = false; unsubscribe() }
      }, [])

      // 配置一变就同步给侧边栏的账号按钮（它不在 React 树里，只能走总线）。
      const updateConfig = useCallback((next) => {
        configBus.setValue({ ...configBus.value, ...next })
      }, [])
      const colors = h(ColorPreference, { mode: config.colorMode === 'warm' ? 'warm' : 'host', onEdit: updateConfig, t })

      const hasData = stats !== null && typeof stats.daily === 'object'
      const failed = stats !== null && (stats.ok === false || stats.status === 'error')

      if (failed) {
        return h('div', { className: 'uh-root' },
          h('div', { className: 'uh-inner' },
            h('div', { className: 'uh-profile-actions' }, colors),
            h('p', { className: 'uh-muted', role: 'alert' }, `${t('failed')}${stats.error ? `：${stats.error}` : ''}`),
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
      if (!hasData) return h(Skeleton, { t, colors })

      const daily = stats.daily ?? {}
      const hostDay = new Date(`${stats.today}T00:00:00Z`)
      const today = Number.isFinite(hostDay.getTime()) && hostDay.toISOString().slice(0, 10) === stats.today
        ? stats.today
        : shanghaiDate.format()
      const timezone = !stats.timezone || stats.timezone === 'Asia/Shanghai' ? t('shanghaiTime') : stats.timezone
      const firstDate = range === 'recent' ? calendarStart(today, RECENT_WEEKS).toISOString().slice(0, 10) : ''
      const rows = Object.entries(daily).filter(([date]) => date >= firstDate && date <= today)
        .sort(([a], [b]) => b.localeCompare(a))
      const rowsLabel = t(range === 'recent' ? 'rows' : 'allRows')

      return h('div', { className: 'uh-root' },
        h('div', { className: 'uh-inner' },
          h(Identity, { config, onEdit: updateConfig, t, colors }),
          h('section', { className: 'uh-activity', 'aria-label': t('activity') },
            h('div', { className: 'uh-activity-head' },
              h('h3', null, t('activity')),
              h('div', { className: 'uh-options' },
                h('div', { className: 'uh-range', role: 'group', 'aria-label': t('range') },
                  ['recent', 'year'].map((value) => h('button', {
                    key: value, type: 'button', 'aria-pressed': range === value, onClick: () => setRange(value),
                  }, t(value))),
                ),
                range === 'year' ? h('select', { className: 'uh-gran', 'aria-label': t('granularity'), value: gran, onChange: (event) => setGran(event.target.value) },
                  h('option', { value: 'day' }, t('day')),
                  h('option', { value: 'week' }, t('week')),
                  h('option', { value: 'cum' }, t('cumulative')),
                ) : null,
              ),
            ),
            h(Heatmap, { daily, gran: range === 'recent' ? 'day' : gran, range, t, today, timezone }),
            h('div', { className: 'uh-activity-foot' },
              h('details', { className: 'uh-details uh-daily' },
                h('summary', null, rowsLabel),
                rows.length ? h('div', { className: 'uh-tablebox', tabIndex: 0, role: 'region', 'aria-label': rowsLabel },
                  h('table', null,
                    h('thead', null, h('tr', null,
                      h('th', { scope: 'col' }, `${t('date')} · ${timezone}`),
                      h('th', { scope: 'col' }, t('tokens')),
                    )),
                    h('tbody', null, rows.map(([date, tokens]) => h('tr', { key: date },
                      h('th', { scope: 'row' }, date),
                      h('td', null, exactText(tokens)),
                    ))),
                  ),
                ) : h('p', { className: 'uh-muted' }, t(Object.keys(daily).length ? 'rangeEmpty' : 'none')),
              ),
              h('div', { className: 'uh-legend' },
                h('span', null, t('less')),
                h('span', { className: 'uh-swatches', 'aria-hidden': true },
                  [0, 1, 2, 3, 4].map((level) => h('span', { key: level, className: 'uh-sw', 'data-level': level })),
                ),
                h('span', null, t('more')),
              ),
            ),
          ),
          h('dl', { className: 'uh-stats' },
            h('div', { className: 'uh-stat' },
              h('dt', null, t('lifetime')),
              h('dd', { title: exactText(stats.lifetimeTokens) }, compactText(stats.lifetimeTokens)),
            ),
            h('div', { className: 'uh-stat' },
              h('dt', null, t('currentStreak')),
              h('dd', null, dayText(stats.currentStreak, t),
                h('span', { className: 'uh-stat-note' }, `${t('longestStreak')} ${dayText(stats.longestStreak, t)}`),
              ),
            ),
          ),
          h('details', { className: 'uh-details uh-history' },
            h('summary', null, t('history')),
            h('dl', null,
              h('div', null, h('dt', null, t('peak')), h('dd', null,
                [stats.peakDate, `${compactText(stats.peakDailyTokens)} ${t('tokens')}`].filter(Boolean).join(' · '),
              )),
              h('div', null, h('dt', null, t('longestTask')), h('dd', { title: stats.longestTaskDate ?? '' }, durationText(stats.longestTaskMs, t))),
            ),
          ),
          h('div', { className: 'uh-foot' },
            h('a', { href: 'https://platform.deepseek.com/usage', target: '_blank', rel: 'noreferrer' }, t('usage')),
            h('a', { href: 'https://platform.deepseek.com/top_up', target: '_blank', rel: 'noreferrer' }, t('topup')),
          ),
        ),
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
          const baseline = configBus.value
          try {
            const res = await fetch(`${PREFIX}/config`, { cache: 'no-store' })
            const body = await res.json()
            if (!alive) return
            if (body?.ok === true) {
              if (configBus.value === baseline) configBus.setValue(body)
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

      // 设置窗口由宿主管理。在各分区切换时继续使用同一个窗口的配色。
      //
      // 为什么只能靠导航文案定位：`slots.entries('settings.section')` 不按 id 去重
      // （只有渲染用的 `entriesOfSlot()` 去重），所以用同 id + priority 覆盖会得到
      // 两个同名导航项。这里退一步——保留自己的分区，把官方那一行的按钮藏起来。
      // 代价：DSH 改了这行文案就失效（届时会重新出现，不会崩）。
      ctx.effect(() => {
        const ACCOUNT_LABELS = new Set(['账号与余额', 'Account', 'Account & balance', 'Account and balance'])
        let frame = null
        let themedDialog = null

        const updateSettings = () => {
          frame = null
          const dialog = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].find((candidate) =>
            [...candidate.querySelectorAll('nav button')].some((button) => button.textContent.trim() === t('nav')),
          )
          const warmDialog = configBus.value.colorMode === 'warm' ? dialog : null
          if (themedDialog !== warmDialog) {
            themedDialog?.removeAttribute('data-uh-warm-settings')
            warmDialog?.setAttribute('data-uh-warm-settings', '')
            themedDialog = warmDialog
          }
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
          if (frame === null) frame = requestAnimationFrame(updateSettings)
        }
        const observer = new MutationObserver(schedule)
        observer.observe(document.body, { childList: true, subtree: true })
        const unsubscribe = configBus.subscribe(schedule)
        updateSettings()

        return () => {
          unsubscribe()
          observer.disconnect()
          if (frame !== null) cancelAnimationFrame(frame)
          themedDialog?.removeAttribute('data-uh-warm-settings')
          for (const button of document.querySelectorAll('[data-uh-hidden]')) {
            button.style.display = ''
            button.removeAttribute('data-uh-hidden')
          }
        }
      }, 'dsh-user-home: settings window')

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
