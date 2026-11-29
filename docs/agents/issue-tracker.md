# Issue tracker: GitHub

本仓库的 issue 与 spec 都存在 GitHub Issues 中，仓库是 **`ATRI-KWAII/dsh-user-home`**。所有操作走 `gh` CLI。

`gh` 在 clone 内会自动从 `git remote -v` 推断仓库。在第一次 `gh issue create` 之前，先用 `gh repo view --json nameWithOwner` 核对目标仓库是不是 `ATRI-KWAII/dsh-user-home`；不是就先跟用户确认。

## 约定

- **新建 issue**：`gh issue create --title "..." --body "..."`。多行正文用 heredoc。
- **读取 issue**：`gh issue view <number> --json number,title,body,labels,comments`。
- **列出 issue**：`gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`，配合合适的 `--label` 与 `--state` 过滤。
- **把 issue 设为某个父 issue 的 sub-issue**：`gh issue create --parent <parent> ...`，或在事后 `gh issue edit <parent> --add-sub-issue <child>`（需要 `gh` 2.94+）。旧版 `gh` 用 `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`（注意是数据库 id，不是 `#number`）。如果 sub-issue 不可用，就在子 issue 正文顶部写 `Part of #<parent>`。
- **阻塞关系**：用 GitHub 原生的 issue dependencies（UI 可见，最规范）。加边：`gh issue create --blocked-by <n>,<n> ...`，或 `gh issue edit <child> --add-blocked-by <blocker>`（`gh` 2.94+）。旧版用 `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`，其中 `<blocker-db-id>` 是阻塞方的数字**数据库 id**（`gh api repos/<owner>/<repo>/issues/<n> --jq .id`，不是 `#number`，也不是 `node_id`）。如果 dependencies 不可用，退回在子 issue 正文顶部写一行 `Blocked by: #<n>, #<n>`。所有阻塞项都关闭时，该 ticket 才算 unblocked。
- **统计未关闭的阻塞项**：`gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by`（只算未关闭的，0 表示可以开工）。注意 `gh issue view <n> --json blockedBy` 会连已关闭的也列出来，要过滤：`--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`。
- **评论**：`gh issue comment <number> --body "..."`
- **加/移除标签**：`gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **关闭**：先用 `gh issue comment <number> --body "..."` 贴说明，再 `gh issue close <number>`。注意在已关闭的 issue 上执行 `gh issue close --comment` 会丢掉评论但依然退出码 0。

只往用户自己的仓库里提 issue。永远不要往 `mattpocock/skills`（这些技能的来源仓库）提，除非用户就是它的 owner。在 fork 里 `gh` 可能默认指向上游父仓库，所以会话里第一次 `gh issue create` 前务必核对。

## Pull request 作为分诊入口

**PR 作为需求入口：否。** _（如果把这个仓库的外部 PR 当作功能请求，改成 `yes`；`/triage` 会读这个开关。）_

设为 `yes` 时，PR 走与 issue 相同的标签和状态，用对应的 `gh pr` 命令：

- **读取 PR**：`gh pr view <number>`；再看评论用 `gh pr view <number> --comments`（非 TTY 下 `--comments` 只打印评论、不打印正文）；看 diff 用 `gh pr diff <number>`。
- **列出待分诊的外部 PR**：`gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`。
- **评论 / 打标签 / 关闭**：`gh pr comment`、`gh pr edit --add-label`/`--remove-label`、`gh pr close`。

GitHub 的 issue 和 PR 共用一个编号空间，所以裸写 `#42` 可能是其中任意一个：先用 `gh pr view 42` 解析，失败再退回 `gh issue view 42`。

## 当技能说「发布到 issue tracker」

新建一个 GitHub issue。

## 当技能说「取回相关 ticket」

按上面 **读取 issue** 的方式读。

## Wayfinding 操作

`/wayfinder` 使用。**map** 是一个 issue，**子 issue** 是各个 ticket。

- **Map**：单个 issue，打 `wayfinder:map` 标签，正文承载 Notes / Decisions-so-far / Fog。`gh issue create --label wayfinder:map`。
- **子 ticket**：作为 map 的 GitHub sub-issue 关联（见上文 **把 issue 设为某个父 issue 的 sub-issue**）。如果 sub-issue 未启用，就把子 issue 挂进 map 正文的任务列表，并在子 issue 正文顶部写 `Part of #<map>`。标签：`wayfinder:<type>`（`research`/`prototype`/`grilling`/`task`）。一旦 claimed，就把 ticket assign 给负责的开发。
- **阻塞**：见约定里的 **阻塞关系**。
- **Frontier 查询**：列出 map 的未关闭子 issue（`gh issue list --state open`，限定在 map 的 sub-issue / 任务列表内），丢掉任何带未关闭阻塞项（见 **统计未关闭的阻塞项**，或 `Blocked by` 行里有未关闭 issue）或已有 assignee 的；按 map 顺序取第一个。
- **Claim**：`gh issue edit <n> --add-assignee @me`，这是本次会话的第一个写操作。
- **Resolve**：`gh issue comment <n> --body "<答案>"`，然后 `gh issue close <n>`，再把上下文指针（要点 + 链接）追加到 map 的 Decisions-so-far。
