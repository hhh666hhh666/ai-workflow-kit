---
type: plan
status: draft
updated: 2026-12-09
---

# `ai-workflow-kit` 与 `setup-ai-workflow` 初始设计方案

> 执笔：Gemini (Google Antigravity)　分支：`docs/initial-design`　状态：第 3 版（已按 ChatGPT 第 2 轮复审修订，待复审）

本方案定义公开仓库 `ai-workflow-kit`（MIT 协议）的整体架构，核心提供一个可跨项目复用的通用技能 `setup-ai-workflow`，用于为 **新项目（greenfield）** 与 **已有业务和历史文档的老项目（existing）** 初始化及增量升级 AI 协作工作流。审阅通过后再分步落地实现代码、模板与测试。

---

## 一、背景与设计目标

多个仓库需要引入统一的 AI 协作规范（入口规则、跨 agent 技能同步、PR 审阅与叠加 PR 手册、文档与密钥校验），但不同项目差异显著：

1. **项目形态不同**：新项目可以从零建立完整文档体系；已有业务代码与历史文档的老项目（如 SpringBoot + Vue 等前后端分离项目）不能推翻现有文档结构，也不能全仓强刷换行或格式化规范。
2. **工具组合不同**：使用者可能只用单一 agent，也可能组合使用 Claude Code、Antigravity (Gemini)、Codex 中的任意两到三个，各自机器环境与职责分工各异。
3. **演进需求不同**：首次接入之后，模板、脚本与上游基础技能会持续迭代，需要一种不覆盖目标项目专属业务规则、且能识别本地定制改动的增量升级机制。

因此，本仓库的设计目标为：

- **一套全局技能覆盖多项目**：通过用户级全局挂载，打开任意项目即可触发 `setup-ai-workflow`。
- **中立与零私人信息**：仓库内不包含特定个人账号、本机绝对路径、私人称呼习惯或固定工具分工；所有差异均通过自动侦察与初始化访谈决定。
- **配置驱动、零外部依赖**：打包的 Node 脚本（要求 `Node >= 22.12`）不依赖第三方 npm 包，可在纯 Node、Java、Python、Go 等任意技术栈仓库直接运行。

---

## 二、仓库目录结构

```text
ai-workflow-kit/
├── README.md                               # 仓库总览、三端全局挂载方式、使用与升级指南
├── LICENSE                                 # MIT License
├── .gitignore
├── .editorconfig
├── .gitattributes
├── package.json                            # kit 自检与测试脚本（node --test）
├── docs/
│   └── plans/
│       └── initial-design.md               # 本设计方案（实施完成后归档）
├── scripts/
│   └── tests/
│       └── kit.test.mjs                    # 脱敏正则扫描、上游许可与配套文件校验、链接检查、多场景仿真
└── skills/
    └── setup-ai-workflow/                  # 核心技能目录（供各 agent 全局挂载）
        ├── SKILL.md                        # 主执行流程（约 150 行内，渐进披露）
        ├── references/
        │   ├── existing-repo.md            # 老项目分支：新老文档隔离、格式零破坏、worktree 本地配置
        │   ├── greenfield-repo.md          # 新项目分支：完整文档体系、全量 check-docs、LF 规范
        │   ├── upgrade.md                  # 增量升级分支：逐文件基线比对、冲突展示、严禁覆盖项目规则
        │   └── agent-adapters.md           # Claude / Antigravity / Codex 任意子集装配与验收规则
        └── resources/
            ├── base-skills/                # 4 个 MIT 上游基础技能（原样保留 + 各自 LICENSE）
            │   ├── README.md               # 目标项目 skills/README.md 模板
            │   ├── domain-modeling/
            │   ├── grill-with-docs/
            │   ├── grilling/
            │   └── writing-for-agents/
            ├── scripts/
            │   ├── sync-skills.mjs         # Git 工作树定位的技能同步脚本
            │   ├── check-docs.mjs          # 配置驱动文档与密钥校验脚本
            │   ├── check-docs.config.json  # 通用默认配置
            │   └── tests/
            │       ├── sync-skills.test.mjs
            │       └── check-docs.test.mjs
            └── templates/
                ├── AGENTS.md               # 中立协作规则骨架
                ├── CLAUDE.md               # 中立 Claude Code 入口模板
                ├── GEMINI.md               # 中立 Antigravity 入口模板
                ├── CODEX.md                # 中立 Codex 入口模板
                ├── agents-skills.json      # 目标项目 .agents/skills.json 模板
                ├── docs-README.md          # 新项目文档地图与文风模板
                ├── workflow-README.md      # 老项目独立子目录 docs/ai-workflow/README.md 模板
                ├── GLOSSARY.md             # 单模块术语表模板
                ├── GLOSSARY-MAP.md         # 多模块术语表地图模板
                ├── handbook/
                │   ├── pr-comments.md      # 脱敏版 PR 评论与审阅命令手册（按 reviewMode 裁剪）
                │   └── stacked-prs.md      # 脱敏版叠加 PR 手册
                └── doc-templates/
                    ├── review.md           # 通用审阅评论模板
                    ├── review-reply.md     # 通用回复评论模板
                    ├── merge.md            # 通用合并评论模板
                    ├── adr.md              # 通用决策记录模板
                    ├── gate.md             # 可选：阶段关口记录模板
                    ├── test-task.md        # 可选：跨环境测试任务模板
                    └── test-result.md      # 可选：测试结果模板
```

---

## 三、核心技能 `setup-ai-workflow` 设计

遵循渐进披露原则：保留 4 个 `references/` 拆分，主 `SKILL.md` 集中放置跨分支共用的分支判定、写入保护与验收标准，不在主文件中堆砌单一场景细节。

### 1. Frontmatter 与触发机制

- 采用模型可触发模式（省略 `disable-model-invocation`），`description` 用简洁中文覆盖 3 个明确触发分支：
  1. 新项目初始化 AI 协作规则、文档体系与技能同步；
  2. 已有代码和历史文档的老项目低侵入接入 AI 工作流；
  3. 已接入项目增量升级模板、脚本与基础技能。

### 2. 四步执行流

| 步骤 | 动作 | 完成标准 |
| :--- | :--- | :--- |
| 1. 自动侦察 | 探测目标仓是否有代码与历史 `docs/`、构建文件（`pom.xml`/`build.gradle`/`package.json`/`pyproject.toml`/`go.mod`/`Cargo.toml`）、`git remote` 仓库名、默认分支（`main`/`master`）、已有 `.gitignore`/`.editorconfig`/`.gitattributes`、已有 `.agents/skills.json`、`scripts/` 或 `docs/` 下同名冲突文件、以及是否已存在安装元数据清单 | 列出探测事实清单与潜在同名冲突清单，确定分支（`upgrade` / `existing` / `greenfield`）；能自动查出的信息不再向开发者重复提问 |
| 2. 精简访谈 | 仅询问无法自动推导的 6 项决策（见下表），所有选项均中立呈现 | 每一项均有明确决策，无悬空占位符 |
| 3. 按分支落地 | 加载对应 `references/*.md` 与 `agent-adapters.md`；**写入前逐个检查同名本地文件**（冲突先提示、保留本地内容，已有 `.agents/skills.json` 保留原配置并增量合并所需条目）；替换全部 `{{...}}` 占位符；按实际 `scriptsDir` 生成精确的校验配置；写入/更新安装元数据清单（含每个托管文件的渲染基线 SHA-256） | 目标文件全部落盘，原有 `.gitignore` / 老文档 / 老格式配置 / 同名本地文件未被静默覆盖 |
| 4. 验收收尾 | **按启用的组件与适配器执行对应验收**：检查本次生成或修改的文件无残留 `{{...}}` 占位符；按 `agent-adapters.md` 仅执行所选 agent 的专属检查（如仅在启用 Claude Code 时运行同步脚本并核对 `.claude/skills/` 未进 `git status`）；若启用校验脚本则运行并核对退出码（老项目原有 `AGENTS.md` 超 8KB 沿用篇幅提醒、不阻断安装）；输出人类核对提示 | 本次启用的全部自动检查退出码为 0，本次生成/修改的文件无残留占位符且符合对应适配器验收条件 |

**步骤 2 访谈决策清单**（增量升级时仅就新增能力提问）：

1. **参与的 agent 组合与分工**：从 Claude Code / Antigravity / Codex 中勾选实际使用的子集，并说明各端职责（工具分工完全由使用者决定）。
2. **文档接入策略**：新项目默认完整 `docs/`；老项目默认隔离在 `docs/ai-workflow/`（不改动历史文档）。
3. **提交前与审阅检查命令**：后端、前端或各模块实际执行的编译、单测、lint、构建命令。
4. **PR 审阅与合并模式（`reviewMode`）**：
   - `multi-account`（原生多账号 Review）：使用原生 GitHub PR Review（`--approve` / `--request-changes`）；
   - `shared-account`（共用账号评论审阅）：审阅、回复与合并评论统一使用首行身份标识（`## [<Agent> 审阅]`、`## [<Agent> 回复]`、`## [<Agent> 合并]`），便于按首行筛选未读与配对表情；评论正文必须写明审阅者身份、审阅结论与**完整 head SHA**；表情（Reaction）仅用于标记已阅，不代替审批；合并前必须复核当前头提交并使用 `--match-head-commit <受审完整 SHA>`；若目标仓库开启分支保护强制要求原生批准，手册明确说明须由具备权限的其他账号提交 Review；
   - `none`（单人单端不做 PR 评论往来）：裁剪多端审阅手册与表情规则；
   - 是否启用叠加 PR 手册（启用时在手册中明确：下层合入后改上层 PR 目标分支时，须同时复核比较基线与变更集）。
5. **worktree 本地配置与交换目录（按需）**：列出需在新 worktree 复用的本地配置文件（如 `application-local.yml`、`.env.local`）；复用前须先对明确列出的路径执行 `git check-ignore` 确认仍被忽略，且保留目标目录里已有的配置不覆盖；是否需要大文件本地交换目录说明。
6. **可选组件开关**：是否安装 4 个基础技能、是否启用 `check-docs.mjs` 文档/密钥校验脚本、是否需要 `gate` / `test-task` / `test-result` 模板。

### 3. 老项目分支（`references/existing-repo.md`）保护红线

面向已有代码和文档的成熟仓库（如 SpringBoot + Vue 前后端分离项目）：

- **同名文件与配置保护**：写入 `scripts/ai/`、`docs/ai-workflow/` 前先逐个检查是否存在同名文件，存在冲突则保留本地文件并交由开发者决定；已有 `.agents/skills.json` 时保留原有字段与条目，仅合并新增的 `skills` 入口；若老项目已有超过 8KB 的 `AGENTS.md`，保留原内容并沿用校验器篇幅提醒，不阻断接入。
- **文档隔离**：协作手册与模板落入 `docs/ai-workflow/`；若已有 `docs/README.md`，仅追加一条入口链接，不改写原文档体例。
- **格式零破坏**：不覆盖已有 `.editorconfig`、`.gitattributes`、Prettier / ESLint / Checkstyle 配置；在 `AGENTS.md` 中明文约定不顺手格式化未触及的历史文件。
- **非 Node 根目录兼容**：根目录无 `package.json` 时，脚本落入 `scripts/ai/`，直接以 `node scripts/ai/...` 调用，不在根目录新建多余的 `package.json`。
- **老项目易漏规则提示**：引导在 `AGENTS.md` 中写明前后端接口契约唯一来源（如 OpenAPI / 后端 DTO / 现有接口文档）、数据库变更方式（Flyway / Liquibase / SQL 脚本），以及 worktree 复用本地忽略配置前先执行 `git check-ignore` 校验且不覆盖目标目录已有配置。

### 4. 增量升级机制（`references/upgrade.md`）

首次初始化完成后，在目标仓库写入安装元数据清单（启用 `.agents/` 时放 `.agents/ai-workflow-kit.json`，否则放根目录 `.ai-workflow-kit.json`）。`managedFiles` 按仓库相对路径逐文件记录**上一版本在目标项目中渲染出的干净内容（统一 LF）的 SHA-256 基线**：

```json
{
  "schemaVersion": 1,
  "kitVersion": "0.1.0",
  "installedAt": "2026-12-09",
  "mode": "existing",
  "agents": ["claude", "antigravity", "codex"],
  "reviewMode": "shared-account",
  "workflowDir": "docs/ai-workflow",
  "scriptsDir": "scripts/ai",
  "skillsDir": "skills",
  "repo": "<owner>/<repo>",
  "defaultBranch": "main",
  "managedFiles": {
    "scripts/ai/sync-skills.mjs": {
      "baseSha256": "<sha256-of-rendered-clean-file>"
    },
    "scripts/ai/check-docs.mjs": {
      "baseSha256": "<sha256-of-rendered-clean-file>"
    },
    "docs/ai-workflow/handbook/pr-comments.md": {
      "baseSha256": "<sha256-of-rendered-clean-file>"
    },
    "docs/ai-workflow/handbook/stacked-prs.md": {
      "baseSha256": "<sha256-of-rendered-clean-file>"
    }
  }
}
```

升级时的文件保护边界与基线更新规则：

| 类别 | 涵盖文件 | 升级动作 |
| :--- | :--- | :--- |
| 托管脚本、手册与模板 | `managedFiles` 中登记的文件 | 计算目标文件当前内容（统一 LF）SHA-256：仅当文件存在且当前 SHA-256 等于 `baseSha256` 时，才自动替换为新版干净渲染内容并更新 `baseSha256`。若当前内容与基线不匹配、文件已删除或缺少基线记录，一律不自动覆盖，先展示差异或提示冲突交由开发者确认；人工合并后**继续以新版干净渲染结果的 SHA-256 写入 `baseSha256`**，确保下一次升级仍识别出保留的本地定制内容 |
| 上游基础技能 | `skills/` 下的上游基础技能目录 | 逐目录按文件树基线哈希比对：与基线一致时更新；若检测到本地修改则展示 diff 征询确认；启用 Claude Code 时更新后再跑 `sync-skills.mjs` |
| 配置文件 | `check-docs.config.json` | 仅增量补充新版本新增的配置键，保留用户已有的 `managedRoots`、`stalePhrases`、`exempt`、`secretAllowlist` 等自定义项 |
| 项目专属文件（严禁覆盖） | `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`CODEX.md`、业务文档、`GLOSSARY*.md`、`docs/adr/*` | **绝不覆盖**；若新版本模板增加了推荐规则，仅在汇报中列出差异摘要供开发者选择性合入 |

### 5. 单/多 agent 装配与验收（`references/agent-adapters.md`）

| 选中的 agent / 模式 | 生成与合并的文件 | 技能加载方式 | 对应验收动作 |
| :--- | :--- | :--- | :--- |
| Claude Code | `CLAUDE.md`（首行 `@AGENTS.md`）、`sync-skills.mjs`；`.gitignore` 追加 `.claude/skills/`、`.claude/settings.local.json` | 运行 `sync-skills.mjs` 复制到 `.claude/skills/` | 运行 `sync-skills.mjs` 与 `--check` 退出码为 0，确认 `.claude/skills/` 未进入 `git status` |
| Antigravity | `GEMINI.md`；新建或**增量合并** `.agents/skills.json`（保留原有条目） | 通过 `.agents/skills.json` 直读 `skills/` | 核对 `.agents/skills.json` JSON 合法且包含 `skills` 路径，原有配置未丢失 |
| Codex | `CODEX.md`；`AGENTS.md` 顶部提示新会话先读 `CODEX.md` | 按需直读 `skills/<名>/SKILL.md`；手册明确读到上游组合技能 `grill-with-docs` 时连带加载 `skills/grilling/SKILL.md` 与 `skills/domain-modeling/SKILL.md` | 确认 `CODEX.md` 与所引用技能路径均存在，提醒在新会话中验证技能与组合依赖读取 |
| `reviewMode` 裁剪 | 按 `multi-account` / `shared-account` / `none` 决定手册与模板输出 | 与 agent 组合解耦 | 单 agent 且 `reviewMode: "none"` 时，删去多 agent 分工表、PR 评论表情已阅与跨端交换目录段落；不强制安装未启用组件 |

---

## 四、通用化脚本接口设计

### 1. `sync-skills.mjs`

- **以 Git 工作树确定根目录**：`findRepoRoot(startDir)` 优先在脚本所在目录调用 `git rev-parse --show-toplevel` 获取工作树根目录，既能正确识别关联 worktree（`.git` 为文件而非目录），也避免被仓库内已有的 `scripts/skills/` 等同名目录误导；仅当目录不在 Git 仓库中时，回退到显式 `--root <路径>` 参数或脚本上级目录。
- **保护同名未托管本地技能**：目标目录 `.claude/skills/` 内维护 `.repo-skills.json`（记录托管技能名与内容 SHA-256，统一换行符与路径分隔符）。`planSync` 遇到与仓库技能同名、但**未登记在 `.repo-skills.json` 中的本地技能**时，**记入 `clash` 告警并保留本地内容，不列入 `copy` 覆盖**；仅当开发者显式传入接管参数（如 `--adopt <技能名>`）或手动移走本地副本后，才交由本脚本托管。
- **跨平台可靠性**：保留 Windows 文件锁与只读属性删除重试机制；提供 `--check` 校验模式（存在待更新、待删除或未解决 `clash` 时返回非零退出码）。

### 2. `check-docs.mjs` 与 `check-docs.config.json`

从固定写死特定子目录升级为配置驱动，且根目录定位同样优先采用 `git rev-parse --show-toplevel`：

```json
{
  "managedRoots": ["docs"],
  "checkLinksScope": "all",
  "stalePhrases": ["本分支", "本轮"],
  "hypeWords": ["彻底", "极致", "铁律", "爆款"],
  "agentsMaxBytes": 8192,
  "exempt": {
    "docs/README.md": ["stale", "hype"]
  },
  "secretScanMode": "all",
  "secretScanSkip": [],
  "secretAllowlist": [],
  "extraSecretPatterns": []
}
```

关键扩展点：

1. **`managedRoots`（受管文档目录数组）**：
   - 新项目单仓：`["docs"]`（顶层地图 `docs/README.md`）；
   - 新项目多模块：`["docs", "packages/*/docs"]`（支持 `*` 单级目录通配，顶层地图对应 `packages/<名>/README.md`）；
   - 老项目隔离模式：`["docs/ai-workflow"]`（顶层地图 `docs/ai-workflow/README.md`，历史老文档完全豁免 YAML 头与文档地图检查）；
   - 老项目最小模式：`[]`（跳过 YAML 头和文档地图检查，仅执行入口文件校验、密钥扫描和 `AGENTS.md` 篇幅提醒）。
2. **`checkLinksScope`（链接检查范围）**：
   - `"all"`（新项目默认）：检查全仓 Markdown 的相对链接与锚点；
   - `"managed"`（老项目隔离模式默认）：仅检查 `managedRoots` 下的 Markdown 及根入口文件（`AGENTS.md` 等），避免历史文档中的旧断链阻断提交。
3. **脚本与配置文件定位**：自动读取与 `check-docs.mjs` 同级的 `check-docs.config.json`（无则回退到仓库根 `scripts/check-docs.config.json`）；安装时按目标仓实际 `scriptsDir`（例如 `scripts/ai`）写入必要配置，**不默认整文件跳过校验脚本、配置和测试文件**（`secretScanSkip` 默认为 `[]`）。
4. **密钥扫描与误报治理**：
   - 内置规则覆盖私钥头（`BEGIN ... PRIVATE KEY`）、GitHub 令牌（`gh[pousr]_`、`github_pat_`）、`sk-` 长串、AWS Access Key（`AKIA[0-9A-Z]{16}`）、带显式密码的连接串片段及 `ark-` UUID，支持 `extraSecretPatterns` 扩展；
   - **示例与测试规范**：文档示例一律使用环境变量占位符（如 `${DB_PASSWORD}`），不放逼真密钥样例；单元测试的阳性样本在临时目录动态生成；校验脚本自身通过正则字面量或分段拼接表达规则，不触发自身扫描；
   - **精细误报豁免（`secretAllowlist`）**：移除针对校验脚本、配置和测试文件的默认整文件豁免；确需豁免的个别误报按实际相对路径与 `{ "rule": "<规则名>", "path": "<相对路径>", "fingerprint": "<命中指纹 sha256 前 12 位>" }` 精确匹配，避免整文件跳过掩盖新增真实泄露；
   - **老项目存量与增量分层（`secretScanMode`）**：新项目默认 `"all"`（全仓命中均阻断）；老项目接入时默认 `"changed"`（或支持 CLI 参数 `--diff-base <ref>`），**仅对本次改动新增的命中阻断（退出码 1），历史存量命中单列报告提示**，避免历史遗留问题卡死日常提交，同时不掩盖存量风险。

---

## 五、上游基础技能与开源合规

`skills/setup-ai-workflow/resources/base-skills/` 随仓库打包 4 个上游基础技能：

| 技能 | 用途 | 配套文件 | 许可与来源 |
| :--- | :--- | :--- | :--- |
| `grill-with-docs` | 追问方案并联动记录术语表与 ADR | `SKILL.md`、`LICENSE` | MIT，`mattpocock/skills`（`6f7f783`） |
| `grilling` | 逐轮追问方案并附推荐答案 | `SKILL.md`、`LICENSE` | MIT，`mattpocock/skills`（`6f7f783`） |
| `domain-modeling` | 维护术语表 `GLOSSARY.md` 与决策记录 `docs/adr/` | `SKILL.md`、`ADR-FORMAT.md`、`GLOSSARY-FORMAT.md`、`LICENSE` | MIT，`mattpocock/skills`（`6f7f783`） |
| `writing-for-agents` | 编写与裁剪技能、`AGENTS.md` 与上下文指针 | `SKILL.md`、`SKILL-MECHANICS.md`、`LICENSE` | MIT，`mattpocock/skills`（`6f7f783`） |

合规约定：
- 沿用已验证的打包方式：上游固定提交 `6f7f783` 的根 `LICENSE` 随每个可独立安装的技能目录复制一份，原样保留不改写；
- 仓库根目录 `README.md` 与 `base-skills/README.md` 注明上游仓库地址、提交号与 MIT 版权声明；
- 项目专属语言与格式约定写在目标仓库的 `AGENTS.md`，不直接篡改上游技能正文。

---

## 六、验证与测试策略

仓库通过 `npm test`（`node --test`）运行三组自动化测试：

1. **脚本单元测试**：
   - `resources/scripts/tests/sync-skills.test.mjs`：覆盖首次同步、增量更新、删除旧托管技能、**同名未托管本地技能记入 `clash` 并保留本地内容不覆盖**、显式接管参数、`--check` 退出码，以及两种根目录布局（① `scripts/ai/` 下存在干扰目录 `scripts/skills/`；② 关联 `git worktree` 中 `.git` 为文件）。
   - `resources/scripts/tests/check-docs.test.mjs`：覆盖 `managedRoots` 四种配置、`checkLinksScope`（`all` 与 `managed`）、YAML 头/锚点/断链、废弃口径与夸张词豁免、**默认配置（`secretScanSkip: []`）下位于 `scripts/` 或 `scripts/ai/` 的校验脚本、配置及测试文件出现新增疑似密钥命中仍能阻断提交**、关联 worktree 根目录定位、临时目录生成的阳性密钥样本、`secretAllowlist` 精细豁免（`rule + path + fingerprint`）、老项目 `secretScanMode: "changed"`（阻断新增、单列存量），以及 `AGENTS.md` 超限提醒。
2. **工具包自检测试（`scripts/tests/kit.test.mjs`）**：
   - **通用防泄露扫描**：使用通用正则扫描全仓文本文件，拦截本地绝对路径（如 `C:\Users\`、`/home/<user>/`、`/Users/<user>/`、Windows 盘符路径）与硬编码密钥片段，不在测试代码里硬编码私人敏感词原文。
   - **上游许可与配套文件完整性**：核对 4 个上游技能目录的 `LICENSE` 均存在且正文与上游固定提交 MIT 原文完全一致；解析每个技能 `SKILL.md` 中的相对链接，验证引用的配套文件（`ADR-FORMAT.md`、`GLOSSARY-FORMAT.md`、`SKILL-MECHANICS.md`）完整存在；同时校验 `setup-ai-workflow` 的 `SKILL.md` 与 `references/*.md` 所有相对链接有效。
   - **三场景端到端仿真**：
     - **场景 A（老项目 SpringBoot + Vue 隔离模式）**：临时目录构造含 `backend/pom.xml`、`frontend/package.json`、无 YAML 头且带历史断链的 `docs/legacy-api.md`、已有超 8KB `AGENTS.md`、已有 `.agents/skills.json` 的 git 仓库：
       1. **同名技能冲突态**：预置同名本地技能后执行首次接入，断言本地技能内容完整保留、`.agents/skills.json` 正确合并、输出 `clash` 告警且 `sync-skills --check` 返回非零退出码；
       2. **无冲突 / 解决冲突态**：在无同名冲突或开发者移走 / `--adopt` 显式接管后，`scripts/ai/` 下的 `sync-skills --check` 与 `check-docs` 均返回 0、原有超 8KB `AGENTS.md` 只发提醒不阻断、新增密钥阻断且历史存量单列，并模拟一次无修改自动升级与一次本地修改冲突升级；
     - **场景 B（新项目全量模式）**：临时目录构造空 git 仓库，落地完整 `docs/` 与 `scripts/`，断言缺 YAML 头、断链、未入文档地图均被准确检出，补齐后返回 0；
     - **场景 C（仅选 Codex 单端模式）**：临时目录模拟只选 Codex 且 `reviewMode: "none"` 的安装，断言不生成 `sync-skills.mjs`、`.claude/` 与 `.agents/skills.json`，验收流程跳过未启用组件并返回 0。

---

## 七、分步实施计划（本方案审阅通过后执行）

1. **步骤 1（脚本与单测）**：实现通用化 `sync-skills.mjs`、`check-docs.mjs`、`check-docs.config.json` 及各自单元测试，先跑通脚本层单测。
2. **步骤 2（模板与上游技能）**：整理并写入全部中立模板（`AGENTS.md`、三端入口、`handbook/`、`doc-templates/`、文档地图与术语表）及 4 个 MIT 上游技能。
3. **步骤 3（核心技能与参考文档）**：编写 `SKILL.md` 与 4 个 `references/*.md` 分支参考文件。
4. **步骤 4（仓库入口与自检测试）**：完善根目录 `README.md`、`package.json` 与 `scripts/tests/kit.test.mjs`，运行 `npm test` 验证全量通过。
5. **步骤 5（真实挂载与试跑）**：在本地全局挂载 `setup-ai-workflow`，并拿一个真实老项目做试跑验收。

---

## 修订记录

- **2026-12-09 第 3 版**：按 ChatGPT 在 PR #1 的第 2 轮复审意见修订：
  1. 将场景 A 拆清为「同名技能冲突态」（保留本地内容、输出 `clash` 且 `sync-skills --check` 返回非零）与「无冲突 / 解决冲突态」（完整验收返回 0），消除预期与适配器规则的矛盾；
  2. 移除默认配置中对校验脚本、配置和测试文件的 3 项整文件 `secretScanSkip` 豁免（默认改为 `[]`），统一按实际路径与 `{ rule, path, fingerprint }` 走 `secretAllowlist`，并在单测补测默认配置下这 3 类文件的新增命中仍能阻断提交；
  3. 采纳建议：在 `shared-account` 模式中明确审阅/回复/合并评论的首行身份标识约定（`## [<Agent> 审阅]`、`## [<Agent> 回复]`、`## [<Agent> 合并]`）。
- **2026-12-09 第 2 版**：按 ChatGPT 在 PR #1 的审阅意见修订：
  1. 首次接入保护 `scripts/ai/`、`docs/ai-workflow/` 同名文件，`.agents/skills.json` 改为增量合并，`sync-skills.mjs` 改为同名未托管技能记入 `clash` 并保留本地内容不覆盖；
  2. `managedFiles` 升级为逐文件 `{ baseSha256 }` 基线映射，明确自动更新、冲突展示与人工合并后继续写入新版干净渲染基线的规则；
  3. 脚本根目录定位改用 `git rev-parse --show-toplevel`，补齐 `scripts/skills/` 干扰目录与关联 worktree（`.git` 文件）用例；
  4. 验收按启用组件与适配器动态执行，老项目原有超 8KB `AGENTS.md` 沿用提醒不阻断，补充仅选 Codex 单端仿真用例；
  5. 补齐 `reviewMode` 驱动裁剪、共享账号评论绑定完整 head SHA + `--match-head-commit` 校验、叠加 PR 改 base 复核比较基线及分支保护原生审批说明；
  6. 安装时按实际 `scriptsDir` 生成精确 `secretScanSkip`，补齐环境变量占位符与临时目录阳性样本约定、精细 `secretAllowlist`（`rule + path + fingerprint`）与老项目 `secretScanMode: "changed"` 增量阻断策略；
  7. 采纳全部 3 条建议：Codex 读取 `grill-with-docs` 时连带加载依赖技能与新会话验证、自检核对 4 份上游 LICENSE 原文与配套文件、worktree 复用本地配置前执行 `git check-ignore` 且保留目标目录已有配置。
- **2026-12-09 第 1 版**：初稿提交 PR #1。
