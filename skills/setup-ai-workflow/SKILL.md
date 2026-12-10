---
name: setup-ai-workflow
description: 为新项目初始化 AI 协作工作流与文档校验、为已有业务代码和历史文档的老项目（如 SpringBoot + Vue）低侵入隔离接入多端 AI 工作流，或对已接入项目增量升级模板、脚本与基础技能。支持 Claude Code、Antigravity (Gemini)、Codex 任意组合。
---

# `setup-ai-workflow`

本技能在任意目标仓库中搭建或升级跨 agent 协作工作流（入口规则、技能同步、PR 审阅与叠加 PR 手册、配置驱动的文档与密钥检查）。所有模板与脚本均位于本技能目录的 `resources/` 下。

## 分支路由

按步骤 1 侦察结果，加载**且仅加载**对应分支的参考文档，避免无关规则干扰：

- 已检测到安装元数据清单（`.agents/ai-workflow-kit.json` 或根目录 `.ai-workflow-kit.json`）→ 读取 [references/upgrade.md](references/upgrade.md)（增量升级分支）。
- 首次接入且仓库已有业务代码或历史文档（如已有 `src/`、`backend/`、`frontend/`、`docs/` 等）→ 读取 [references/existing-repo.md](references/existing-repo.md)（老项目隔离分支）。
- 首次接入且为空仓库或刚起步的新项目 → 读取 [references/greenfield-repo.md](references/greenfield-repo.md)（新项目全量分支）。
- 无论哪个分支，在步骤 3 装配客户端与步骤 4 验收前，均读取 [references/agent-adapters.md](references/agent-adapters.md)。

---

## 步骤 1：自动侦察（能查出的不问用户）

在目标仓库根目录执行只读检查，收集以下事实：

1. **是否已接入**：检查 `.agents/ai-workflow-kit.json`、`.ai-workflow-kit.json`，以及现有 `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `CODEX.md`。
2. **项目形态与技术栈**：检查顶层目录与构建文件（`pom.xml`、`build.gradle`、`package.json`、`pyproject.toml`、`go.mod`、`Cargo.toml` 等），判断单模块还是多模块（如前后端分离）、根目录是否有 `package.json`。
3. **Git 与远端信息**：检查默认分支（`main` / `master`）和 `git remote` 仓库名（`<owner>/<repo>`）。
4. **既有文档与格式配置**：检查 `docs/`、`docs/README.md`、`.gitignore`、`.editorconfig`、`.gitattributes`、`.agents/skills.json`。
5. **潜在同名冲突**：检查目标落地目录（如 `scripts/ai/` 或 `scripts/`、`docs/ai-workflow/` 或 `docs/`、`skills/`、`.claude/skills/`）中是否已有同名文件或技能。

**完成标准**：向开发者列出探测事实摘要、判定的执行分支（`upgrade` / `existing` / `greenfield`）以及已发现的同名冲突清单。

---

## 步骤 2：精简访谈（仅确认无法自动推导的决策）

向开发者逐项确认（增量升级分支仅确认本轮新增选项；所有选项保持中立，不预设固定工具分工）：

1. **参与的 agent 组合与分工**：从 Claude Code、Antigravity (Gemini)、Codex 中勾选实际使用的子集，并明确各端职责。
2. **文档接入策略**：新项目默认完整 `docs/`；老项目默认隔离在 `docs/ai-workflow/`，不改动历史文档。
3. **提交前与审阅检查命令**：各模块实际要跑的编译、单测、lint、构建命令。
4. **PR 审阅与合并模式（`reviewMode`）**：
   - `multi-account`：多账号原生 GitHub PR Review；
   - `shared-account`：共用账号评论审阅（首行身份标识 + 绑定完整 head SHA + 表情仅标已阅 + `--match-head-commit` 合并校验）；
   - `none`：单人单端不做 PR 评论往来；
   - 同时确认是否启用叠加 PR 手册。
5. **worktree 本地配置与交换目录（按需）**：列出需在新 worktree 复用的本地忽略配置（如 `application-local.yml`、`.env.local`）；是否需要跨端大文件交换目录说明。
6. **可选组件开关**：是否安装 4 个 MIT 基础技能（`resources/base-skills/`）、是否启用 `check-docs.mjs` 文档与密钥校验、是否包含 `gate` / `test-task` / `test-result` 模板。

**完成标准**：上述 6 项均获明确答复，不存在待定的占位符或模糊分工。

---

## 步骤 3：按分支落地与写入保护

加载对应分支文档与 [references/agent-adapters.md](references/agent-adapters.md) 后执行写入，严格遵守以下**通用写入保护红线**：

1. **同名文件保护**：写入任何脚本、手册、模板或配置前，先核查目标路径是否已有同名文件；首次接入遇到冲突时暂停并提示开发者，保留本地内容不静默覆盖。
2. **配置安全合并**：
   - 已有 `.agents/skills.json` 时，保留原有字段与全部条目，仅增量合并所需 `skills` 入口；
   - 已有 `.gitignore` 时，仅增量追加缺失条目，不覆盖原有忽略规则。
3. **占位符全量替换**：将模板中的 `{{...}}` 占位符替换为真实值；文档示例使用环境变量占位符（如 `${DB_PASSWORD}`），绝不写入逼真密钥样例。
4. **校验脚本与默认配置**：启用 `check-docs.mjs` 时，`secretScanSkip` 默认保持 `[]`（不默认整文件跳过校验脚本、配置和测试文件）；老项目默认 `secretScanMode: "changed"`，新项目默认 `"all"`。
5. **写入逐文件基线清单与渲染输入**：从本技能目录同级的 [kit.json](kit.json) 读取当前 `kitVersion` 与 `schemaVersion`（支持仅复制 `skills/setup-ai-workflow/` 独立挂载时也能确定版本）。启用 `.agents/` 时写入 `.agents/ai-workflow-kit.json`，否则写入根目录 `.ai-workflow-kit.json`，记录：
   - 元数据：`schemaVersion`、`kitVersion`、`installedAt`、`mode`、`agents`、`reviewMode`、`workflowDir`、`scriptsDir`、`skillsDir`、`repo`、`defaultBranch`；
   - `renderInputs`：保存重新渲染托管手册与模板所需的全部安装选择（`enableStackedPrs`、`extraTemplates`、`reviewCheckCommands`、`existingDocsLinks`、`agentEntryDocs`、`glossaryEntry`、`projectExtraSources`），供后续升级无损复用；
   - `managedFiles`：对每个托管文件（脚本、手册、模板）记录在目标项目中渲染后的干净内容（统一 LF）SHA-256 到 `managedFiles["<相对路径>"].baseSha256`；
   - `managedSkills`：若安装了上游基础技能，记录各技能目录基线哈希。

**完成标准**：所有选定文件已落盘，所有同名本地文件、历史文档与既有配置均未被静默覆盖，元数据清单已写入且 JSON 可解析。

---

## 步骤 4：按启用组件动态验收

**只执行本次实际启用组件与适配器对应的检查**（详见 [references/agent-adapters.md](references/agent-adapters.md)）：

1. **占位符检查（限定范围）**：扫描本次生成或修改的文件，确认无未替换的 `{{...}}` 占位符。
2. **客户端适配器验收**：
   - 仅当启用 Claude Code 且安装了 `sync-skills.mjs` 时，运行 `node <scriptsDir>/sync-skills.mjs` 与 `--check`，确认 `.claude/skills/` 未进入 `git status`；若存在同名未托管本地技能导致 `clash`，确认本地内容完整保留并向开发者报告 `--adopt <技能名>` 处理方式（此时 `--check` 预期返回非零，直到开发者解决冲突）；
   - 仅当启用 Antigravity 时，核对 `.agents/skills.json` JSON 合法、包含目标技能目录且原有条目完整；
   - 仅当启用 Codex 时，核对 `CODEX.md` 与引用的技能路径均存在，并提醒在新会话中验证加载（含 `grill-with-docs` 的组合依赖）。
3. **校验脚本验收（仅在启用 `check-docs.mjs` 时）**：运行 `node <scriptsDir>/check-docs.mjs`，确认退出码为 0。若老项目原本已有超过 8KB 的 `AGENTS.md`，沿用篇幅提醒不阻断接入。
4. **人工核对提示**：
   - 若启用叠加 PR，提醒开发者确认 GitHub 仓库未勾选「Automatically delete head branches（合并后自动删分支）」；
   - 若选用 `shared-account` 模式且仓库启用分支保护要求原生批准，提醒需由具备权限的其他账号提交原生 Review；
   - 提醒复用本地未跟踪配置前，对目标路径执行 `git check-ignore` 确认仍被忽略且不覆盖目标目录已有配置。

**完成标准**：本次启用的全部自动化检查符合预期退出码，并已向开发者交付变更摘要与人工核对清单。
