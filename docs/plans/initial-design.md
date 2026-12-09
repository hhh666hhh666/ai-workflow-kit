---
type: plan
status: draft
updated: 2026-12-09
---

# `ai-workflow-kit` 与 `setup-ai-workflow` 初始设计方案

> 执笔：Gemini (Google Antigravity)　分支：`docs/initial-design`　状态：待审阅

本方案定义公开仓库 `ai-workflow-kit`（MIT 协议）的整体架构，核心提供一个可跨项目复用的通用技能 `setup-ai-workflow`，用于为 **新项目（greenfield）** 与 **已有业务和历史文档的老项目（existing）** 初始化及增量升级 AI 协作工作流。审阅通过后再分步落地实现代码、模板与测试。

---

## 一、背景与设计目标

多个仓库需要引入统一的 AI 协作规范（入口规则、跨 agent 技能同步、PR 审阅与叠加 PR 手册、文档与密钥校验），但不同项目差异显著：

1. **项目形态不同**：新项目可以从零建立完整文档体系；已有业务代码与历史文档的老项目（如 SpringBoot + Vue 等前后端分离项目）不能推翻现有文档结构，也不能全仓强刷换行或格式化规范。
2. **工具组合不同**：使用者可能只用单一 agent，也可能组合使用 Claude Code、Antigravity (Gemini)、Codex 中的任意两到三个，各自机器环境与职责分工各异。
3. **演进需求不同**：首次接入之后，模板、脚本与上游基础技能会持续迭代，需要一种不覆盖目标项目专属业务规则的增量升级机制。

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
│       └── kit.test.mjs                    # 脱敏正则扫描、上游许可校验、链接检查、双场景仿真
└── skills/
    └── setup-ai-workflow/                  # 核心技能目录（供各 agent 全局挂载）
        ├── SKILL.md                        # 主执行流程（约 150 行内，渐进披露）
        ├── references/
        │   ├── existing-repo.md            # 老项目分支：新老文档隔离、格式零破坏、worktree 本地配置
        │   ├── greenfield-repo.md          # 新项目分支：完整文档体系、全量 check-docs、LF 规范
        │   ├── upgrade.md                  # 增量升级分支：读清单、受管文件更新、严禁覆盖项目规则
        │   └── agent-adapters.md           # Claude / Antigravity / Codex 任意子集装配规则
        └── resources/
            ├── base-skills/                # 4 个 MIT 上游基础技能（原样保留 + 各自 LICENSE）
            │   ├── README.md               # 目标项目 skills/README.md 模板
            │   ├── domain-modeling/
            │   ├── grill-with-docs/
            │   ├── grilling/
            │   └── writing-for-agents/
            ├── scripts/
            │   ├── sync-skills.mjs         # 根目录自适应技能同步脚本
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
                │   ├── pr-comments.md      # 脱敏版 PR 评论与审阅命令手册（双模式）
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

遵循渐进披露原则：主 `SKILL.md` 只保留跨分支共用步骤、完成标准以及指向 `references/` 的上下文指针，不在主文件中堆砌单一场景细节。

### 1. Frontmatter 与触发机制

- 采用模型可触发模式（省略 `disable-model-invocation`），`description` 用简洁中文覆盖 3 个明确触发分支：
  1. 新项目初始化 AI 协作规则、文档体系与技能同步；
  2. 已有代码和历史文档的老项目低侵入接入 AI 工作流；
  3. 已接入项目增量升级模板、脚本与基础技能。

### 2. 四步执行流

| 步骤 | 动作 | 完成标准 |
| :--- | :--- | :--- |
| 1. 自动侦察 | 探测目标仓是否有代码与历史 `docs/`、构建文件（`pom.xml`/`build.gradle`/`package.json`/`pyproject.toml`/`go.mod`/`Cargo.toml`）、`git remote` 仓库名、默认分支（`main`/`master`）、已有 `.gitignore`/`.editorconfig`/`.gitattributes`、以及是否已存在安装元数据清单 | 列出探测事实清单，确定分支（`upgrade` / `existing` / `greenfield`）；能自动查出的信息不再向开发者重复提问 |
| 2. 精简访谈 | 仅询问无法自动推导的 6 项决策（见下表），所有选项均中立呈现 | 每一项均有明确决策，无悬空占位符 |
| 3. 按分支落地 | 加载对应 `references/*.md` 与 `agent-adapters.md`，按规则生成或增量合并文件，替换全部 `{{...}}` 占位符，写入/更新安装元数据清单 | 目标文件全部落盘，原有 `.gitignore` / 老文档 / 老格式配置未被覆盖破坏 |
| 4. 验收收尾 | 执行同步脚本、校验脚本（若启用）、占位符与字节数检查、输出人类核对提示 | 所有自动检查退出码为 0，`AGENTS.md` 无残留 `{{...}}` 且不超过配置上限（默认 8KB），`.claude/skills/` 未进入 `git status` |

**步骤 2 访谈决策清单**（增量升级时仅就新增能力提问）：

1. **参与的 agent 组合与分工**：从 Claude Code / Antigravity / Codex 中勾选实际使用的子集，并说明各端职责（工具分工完全由使用者决定）。
2. **文档接入策略**：新项目默认完整 `docs/`；老项目默认隔离在 `docs/ai-workflow/`（不改动历史文档）。
3. **提交前与审阅检查命令**：后端、前端或各模块实际执行的编译、单测、lint、构建命令。
4. **PR 审阅与合并模式**：
   - 模式 1（多账号）：使用原生 GitHub PR Review（`--approve` / `--request-changes`）；
   - 模式 2（共用账号）：通过评论首行身份标识（`## [<Agent> 审阅]`）+ Reaction 表情标记已阅，审阅结论写入评论正文；
   - 是否启用叠加 PR 手册。
5. **worktree 本地配置与交换目录（按需）**：被 `.gitignore` 忽略的本地配置（如 `application-local.yml`、`.env.local`）在新 worktree 中的复用方法；是否需要大文件本地交换目录说明。
6. **可选组件开关**：是否安装 4 个基础技能、是否启用 `check-docs.mjs` 文档/密钥校验脚本、是否需要 `gate` / `test-task` / `test-result` 模板。

### 3. 老项目分支（`references/existing-repo.md`）保护红线

面向已有代码和文档的成熟仓库（如 SpringBoot + Vue 前后端分离项目）：

- **文档隔离**：协作手册与模板落入 `docs/ai-workflow/`；若已有 `docs/README.md`，仅追加一条入口链接，不改写原文档体例。
- **格式零破坏**：不覆盖已有 `.editorconfig`、`.gitattributes`、Prettier / ESLint / Checkstyle 配置；在 `AGENTS.md` 中明文约定不顺手格式化未触及的历史文件。
- **非 Node 根目录兼容**：根目录无 `package.json` 时，脚本落入 `scripts/ai/`，直接以 `node scripts/ai/...` 调用，不在根目录新建多余的 `package.json`。
- **老项目易漏规则提示**：引导在 `AGENTS.md` 中写明前后端接口契约唯一来源（如 OpenAPI / 后端 DTO / 现有接口文档）、数据库变更方式（Flyway / Liquibase / SQL 脚本）以及本地未跟踪配置文件的 worktree 复用方式。

### 4. 增量升级机制（`references/upgrade.md`）

首次初始化完成后，在目标仓库写入安装元数据清单（启用 `.agents/` 时放 `.agents/ai-workflow-kit.json`，否则放根目录 `.ai-workflow-kit.json`）：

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
  "managedFiles": [
    "scripts/ai/sync-skills.mjs",
    "scripts/ai/check-docs.mjs",
    "docs/ai-workflow/handbook/pr-comments.md",
    "docs/ai-workflow/handbook/stacked-prs.md"
  ]
}
```

升级时的文件保护边界：

| 类别 | 涵盖文件 | 升级动作 |
| :--- | :--- | :--- |
| 托管脚本与上游技能 | `sync-skills.mjs`、`check-docs.mjs`、`skills/` 下的上游基础技能 | 对比哈希后直接更新并同步副本 |
| 托管手册与模板 | `managedFiles` 中登记的手册与模板 | 若目标文件无本地自定义修改则直接更新并重新填入 `repo` / `defaultBranch`；若有本地修改则先展示 diff 经开发者确认再合并 |
| 配置文件 | `check-docs.config.json` | 仅增量补充新版本新增的配置键，保留用户已有的 `managedRoots`、`stalePhrases`、`exempt` 等自定义项 |
| 项目专属文件（严禁覆盖） | `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`CODEX.md`、业务文档、`GLOSSARY*.md`、`docs/adr/*` | **绝不覆盖**；若新版本模板增加了推荐规则，仅在汇报中列出差异摘要供开发者选择性合入 |

### 5. 单/多 agent 裁剪（`references/agent-adapters.md`）

| 选中的 agent | 生成的入口文件 | 技能加载方式 | `AGENTS.md` 裁剪 |
| :--- | :--- | :--- | :--- |
| Claude Code | `CLAUDE.md`（首行 `@AGENTS.md`） | 复制 `sync-skills.mjs`，`.gitignore` 忽略 `.claude/skills/` | 保留 `sync-skills` 同步提醒 |
| Antigravity | `GEMINI.md` | 生成 `.agents/skills.json` 指向 `skills` | 不需要复制副本 |
| Codex | `CODEX.md` | 按需直读 `skills/<名>/SKILL.md` | `AGENTS.md` 顶部提示新会话先读 `CODEX.md` |
| 仅 1 个 agent | 只生成对应 1 份入口 + `AGENTS.md` | 同上 | 删去多 agent 分工表、共用账号表情已阅与跨端交换目录段落 |

---

## 四、通用化脚本接口设计

### 1. `sync-skills.mjs`

- **根目录自适应**：新增 `findRepoRoot(startDir)`，从脚本所在目录向上查找含 `skills/` 或 `.git` 的目录，使脚本无论放在 `scripts/` 还是 `scripts/ai/` 均可零修改直接运行。
- **安全增量管理**：目标目录内维护 `.repo-skills.json`（记录托管技能名与 SHA-256 哈希，统一换行符与路径分隔符），只更新/删除本脚本托管的技能，不碰开发者手工放入的本地技能；保留 Windows 文件锁与只读属性删除重试机制；提供 `--check` 校验模式（不一致返回退出码 1）。

### 2. `check-docs.mjs` 与 `check-docs.config.json`

从固定写死特定子目录升级为完全配置驱动：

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
  "secretScanSkip": [
    "scripts/check-docs.mjs",
    "scripts/check-docs.config.json",
    "scripts/tests/check-docs.test.mjs"
  ],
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
3. **配置文件定位**：自动查找与 `check-docs.mjs` 同级的 `check-docs.config.json`（无则回退到仓库根 `scripts/check-docs.config.json`），支持放在 `scripts/ai/` 下零改动运行。
4. **密钥扫描增强**：内置规则覆盖私钥头（`BEGIN ... PRIVATE KEY`）、GitHub 令牌（`gh[pousr]_`、`github_pat_`）、`sk-` 长串、AWS Access Key（`AKIA[0-9A-Z]{16}`）、带显式密码的数据库连接串片段（如 `jdbc:...password=` / `redis://:...@`）及 `ark-` UUID；同时支持通过 `extraSecretPatterns` 扩展正则。

---

## 五、上游基础技能与开源合规

`skills/setup-ai-workflow/resources/base-skills/` 随仓库打包 4 个上游基础技能：

| 技能 | 用途 | 许可与来源 |
| :--- | :--- | :--- |
| `grill-with-docs` | 追问方案并联动记录术语表与 ADR | MIT，`mattpocock/skills`（`6f7f783`） |
| `grilling` | 逐轮追问方案并附推荐答案 | MIT，`mattpocock/skills`（`6f7f783`） |
| `domain-modeling` | 维护术语表 `GLOSSARY.md` 与决策记录 `docs/adr/` | MIT，`mattpocock/skills`（`6f7f783`） |
| `writing-for-agents` | 编写与裁剪技能、`AGENTS.md` 与上下文指针 | MIT，`mattpocock/skills`（`6f7f783`） |

合规约定：
- 上游文件原样保留，每个技能目录完整保留各自的 `LICENSE` 文件；
- 仓库根目录 `README.md` 与 `base-skills/README.md` 注明上游仓库地址、提交号与 MIT 版权声明；
- 项目专属语言与格式约定写在目标仓库的 `AGENTS.md`，不直接篡改上游技能正文。

---

## 六、验证与测试策略

仓库通过 `npm test`（`node --test`）运行三组自动化测试：

1. **脚本单元测试**：
   - `resources/scripts/tests/sync-skills.test.mjs`：覆盖首次同步、增量更新、删除旧托管技能、保护本地未托管技能、同名覆盖提示、嵌套子目录 `scripts/ai/` 自动定位根目录、`--check` 退出码。
   - `resources/scripts/tests/check-docs.test.mjs`：覆盖 `managedRoots` 四种配置（单仓、通配符多模块、老项目隔离子目录、空数组）、`checkLinksScope`（`all` 与 `managed`）、YAML 头/锚点/断链、废弃口径与夸张词豁免、内置及 `extraSecretPatterns` 密钥拦截、`AGENTS.md` 超限提醒。
2. **工具包自检测试（`scripts/tests/kit.test.mjs`）**：
   - **通用防泄露扫描**：使用通用正则扫描全仓文本文件，拦截本地绝对路径（如 `C:\Users\`、`/home/<user>/`、`/Users/<user>/`、Windows 盘符路径）、硬编码密钥片段，确保公开仓库不带私人环境痕迹（不使用私人词原文硬编码黑名单，避免黑名单本身造成隐私暴露）。
   - **许可与链接完整性**：断言 4 个上游技能目录均含 `SKILL.md` 与 `LICENSE`；校验 `SKILL.md` 与 `references/*.md` 中所有相对链接目标文件均存在。
   - **双场景端到端仿真**：
     - **老项目场景**：临时目录构造含 `backend/pom.xml`、`frontend/package.json` 与无 YAML 头且带历史断链的 `docs/legacy-api.md` 的 git 仓库，按隔离模式落地 `docs/ai-workflow/` 与 `scripts/ai/`，断言 `sync-skills.mjs` 与 `check-docs.mjs` 均返回 0，写入模拟密钥时能准确拦截；
     - **新项目场景**：临时目录构造空 git 仓库，落地完整 `docs/` 与 `scripts/`，断言缺 YAML 头、断链、未入文档地图均被准确检出，补齐后返回 0。

---

## 七、分步实施计划（本方案审阅通过后执行）

1. **步骤 1（脚本与单测）**：实现通用化 `sync-skills.mjs`、`check-docs.mjs`、`check-docs.config.json` 及各自单元测试，先跑通脚本层单测。
2. **步骤 2（模板与上游技能）**：整理并写入全部中立模板（`AGENTS.md`、三端入口、`handbook/`、`doc-templates/`、文档地图与术语表）及 4 个 MIT 上游技能。
3. **步骤 3（核心技能与参考文档）**：编写 `SKILL.md` 与 4 个 `references/*.md` 分支参考文件。
4. **步骤 4（仓库入口与自检测试）**：完善根目录 `README.md`、`package.json` 与 `scripts/tests/kit.test.mjs`，运行 `npm test` 验证全量通过。
5. **步骤 5（真实挂载与试跑）**：在本地全局挂载 `setup-ai-workflow`，并拿一个真实老项目做试跑验收。

---

## 八、请审阅方重点把关

1. **老项目隔离边界是否够安全**：`managedRoots: ["docs/ai-workflow"]` + `checkLinksScope: "managed"` + 不碰 `.editorconfig`/`.gitattributes` + 脚本放 `scripts/ai/`，是否还有老项目（尤其是 SpringBoot + Vue 或其他多语言单仓）容易踩坑的场景未覆盖？
2. **增量升级元数据清单设计**：`.agents/ai-workflow-kit.json`（或根目录 `.ai-workflow-kit.json`）的字段与“严禁覆盖文件清单”是否合理，是否需要记录受管文件的初始哈希以判断本地是否修改过？
3. **`SKILL.md` 的上下文负担**：4 个 `references/` 的拆分粒度是否恰当，是否存在应合并或进一步拆分的分支？
4. **PR 审阅双模式**：在公开模板中同时兼容「原生多账号 Review」和「共用账号 + 首行标识 + 表情已阅」两种模式，切换与裁剪方式是否足够清晰？
5. **密钥扫描误报风险**：新增数据库连接串 / 云密钥正则时，如何避免在示例文档或单元测试里误报？
