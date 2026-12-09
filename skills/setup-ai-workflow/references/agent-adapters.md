# 客户端适配与 `reviewMode` 裁剪参考

本文件定义 Claude Code、Antigravity (Gemini)、Codex 任意子集的精确装配与验收规则，以及按 `reviewMode` 裁剪手册和模板的规则。**未选中的客户端与组件一律不安装、不检查。**

## 1. 按所选 agent 装配与验收

### Claude Code（选中 `claude` 时）

- **生成文件**：
  - 根目录 `CLAUDE.md`（由 `resources/templates/CLAUDE.md` 渲染，首行 `@AGENTS.md`）；
  - `<scriptsDir>/sync-skills.mjs`（由 `resources/scripts/sync-skills.mjs` 复制，并登记到 `managedFiles`）。
- **`.gitignore` 追加**：确保包含 `.claude/skills/` 与 `.claude/settings.local.json`。
- **专属验收**：
  1. 运行 `node <scriptsDir>/sync-skills.mjs`；
  2. 若输出存在同名未托管本地技能 `clash`：确认本地同名技能内容原样保留，此时 `node <scriptsDir>/sync-skills.mjs --check` **预期返回非零退出码**，向开发者明确列出冲突技能名及 `--adopt <技能名>` 接管命令；
  3. 若无冲突（或开发者已解决冲突）：运行 `node <scriptsDir>/sync-skills.mjs --check` 确认退出码为 0，并运行 `git status --short` 确认 `.claude/skills/` 未进入跟踪列表。

### Antigravity / Gemini（选中 `antigravity` 时）

- **生成与合并**：
  - 根目录 `GEMINI.md`（由 `resources/templates/GEMINI.md` 渲染）；
  - `.agents/skills.json`：若不存在则由 `resources/templates/agents-skills.json` 生成；若已存在则解析原 JSON，保留所有原有字段和 `entries`，仅当缺少 `{ "path": "<skillsDir>" }` 时追加。
- **`.gitignore` 追加**：确保包含 `.agents/skills/`（防止手动副本误提交）。
- **专属验收**：
  1. 解析 `.agents/skills.json`，确认 JSON 合法、原有条目未丢失且包含目标 `<skillsDir>`；
  2. 确认不依赖 `.claude/skills/` 或 `sync-skills.mjs`。

### Codex（选中 `codex` 时）

- **生成与联动**：
  - 根目录 `CODEX.md`（由 `resources/templates/CODEX.md` 渲染）；
  - 在 `AGENTS.md` 开头写入提示：Codex 每次开启新会话时先读取 `CODEX.md`。
- **组合技能加载约定**：
  - Codex 不复制技能副本，按需直接读取 `<skillsDir>/<技能名>/SKILL.md`；
  - 若目标项目安装了上游组合技能 `grill-with-docs`，在 `CODEX.md` 中明确写明：读取 `<skillsDir>/grill-with-docs/SKILL.md` 时，必须连带读取它依赖的 `<skillsDir>/grilling/SKILL.md` 与 `<skillsDir>/domain-modeling/SKILL.md`。
- **专属验收**：
  1. 确认 `CODEX.md` 与所引用技能路径（含 `grill-with-docs`、`grilling`、`domain-modeling`）均存在；
  2. 若仅选了 Codex（未选 Claude Code），确认**没有**生成 `sync-skills.mjs` 与 `.claude/`，验收流程不调用 `sync-skills.mjs`；
  3. 提醒开发者在 Codex 新会话中实测一次 `CODEX.md` 与组合技能依赖读取。

---

## 2. 按 `reviewMode` 与单/多 agent 裁剪规则

`reviewMode` 独立于所选 agent 数量，直接控制审阅手册、模板与 `AGENTS.md` 段落输出：

| `reviewMode` | 手册与模板输出 | `AGENTS.md`「审阅与回复」裁剪 | 关键约束 |
| :--- | :--- | :--- | :--- |
| `shared-account` | 安装 `handbook/pr-comments.md` 与 `review.md`、`review-reply.md`、`merge.md`（保留共享账号章节） | 写入首行身份标识（`## [<Agent> 审阅]`、`## [<Agent> 回复]`、`## [<Agent> 合并]`）、Reaction 仅标已阅映射、合并前 `--match-head-commit` 校验与分支保护提示 | 评论必须带审阅者、结论与完整 40 位 head SHA；表情不代替审批；若仓库开启分支保护要求原生批准，须由具备权限的其他账号提交原生 Review |
| `multi-account` | 安装 `handbook/pr-comments.md` 与 `review.md`、`review-reply.md`、`merge.md`（精简掉共用账号 Reaction 查未读命令，保留原生 `gh pr review` 与 `--match-head-commit`） | 写入原生 PR Review 规范与合并前校验受审头提交要求 | 合并仍建议校验受审 head SHA，防止审阅后新增提交被静默合入 |
| `none` | 不安装 `pr-comments.md` 与 `review.md` / `review-reply.md` / `merge.md`（除非开发者额外勾选） | 仅保留「提交、推送与合并前由维护者确认」一条，删去多端评论、Reaction 表情已阅与跨端交换目录段落 | 适配单人单端极简开发场景 |

### 叠加 PR 开关（`enableStackedPrs`）与跨产物统一裁剪

`reviewMode` 与 `enableStackedPrs` 这组开关必须**同步驱动所有模板中的条件占位符**，严禁只删文件却留下手册或文档地图中的悬空链接：

| 模板文件 | 占位符 | `reviewMode !== "none"` 且 `enableStackedPrs = true` | `reviewMode !== "none"` 且 `enableStackedPrs = false` | `reviewMode === "none"`（关闭审阅） |
| :--- | :--- | :--- | :--- | :--- |
| `AGENTS.md` | `{{STACKED_PR_RULE}}` | 填入叠加 PR 规则与 `stacked-prs.md` 链接 | 置空 | 置空 |
| `handbook/pr-comments.md` | `{{STACKED_PR_NOTE}}` | 填入「叠加 PR 的下层分支改用创建合并提交并保留分支，步骤见 `[stacked-prs.md](stacked-prs.md)`。」 | 置空（绝不保留 `stacked-prs.md` 链接） | 不安装本文件 |
| `docs-README.md` | `{{HANDBOOK_MAP_ROWS}}`、`{{WORKFLOW_SOURCE_ROWS}}`、`{{TEMPLATE_MAP_LINKS}}` | 均含 `pr-comments.md`、`stacked-prs.md` 及 `review`/`review-reply`/`merge`/`adr` | 仅含 `pr-comments.md` 及 `review`/`review-reply`/`merge`/`adr`，移除 `stacked-prs.md` 行 | 移除审阅与叠加手册行，模板行仅保留 `adr.md`（及实际安装的额外模板） |
| `workflow-README.md` | `{{WORKFLOW_HANDBOOK_LINKS}}`、`{{WORKFLOW_TEMPLATE_LINKS}}` | 均含 `pr-comments.md`、`stacked-prs.md` 及审阅+ADR 模板 | 仅含 `pr-comments.md` 及审阅+ADR 模板 | 省略审阅与叠加手册链接，模板仅列实际安装的 `adr.md` 等 |

- 启用叠加 PR 时在 `handbook/stacked-prs.md` 中强调：下层以合并提交合入且保留分支、修改上层 PR 目标分支（base）至 `{{DEFAULT_BRANCH}}` 时必须复核比较基线与受影响 diff、改完 base 后再删下层分支。
