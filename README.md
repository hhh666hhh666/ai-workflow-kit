# ai-workflow-kit

面向单人单端至多 agent 协作（Claude Code、Antigravity / Gemini、Codex 任意组合）的通用 AI 工作流工具包。核心提供可跨项目全局挂载的 `setup-ai-workflow` 技能，一套骨架同时覆盖**新项目初始化**、**老项目低侵入隔离接入**与**后续增量升级**。

## 核心特性

- **新老项目通吃**：新项目建立完整 `docs/` 文档体系与全量检查；已有业务代码和历史文档的老项目（如 SpringBoot + Vue 等）默认隔离在 `docs/ai-workflow/`，不改动历史文档与已有格式配置，无根 `package.json` 时脚本放 `scripts/ai/`。
- **工具分工中立**：不预设固定角色、私人习惯或特定账号；单端到三端按初始化访谈动态装配，未启用组件不安装、不检查。
- **逐文件基线增量升级**：在安装元数据清单中保存每个托管文件干净渲染结果的 SHA-256 基线；升级时未改动文件自动更新，本地定制文件展示 diff 保护，`AGENTS.md` 等项目专属文件绝不覆盖。
- **零外部依赖脚本**（`Node >= 22.12`）：
  - `sync-skills.mjs`：通过 `git rev-parse --show-toplevel` 定位工作树根，同名未托管本地技能默认保留并告警（`--adopt` 显式接管）。
  - `check-docs.mjs`：通过 `managedRoots`、`checkLinksScope`、`secretScanMode`（全量 / 增量阻断存量单列）与 `{ rule, path, fingerprint }` 精细 `secretAllowlist` 适配任意仓库形态，默认 `secretScanSkip: []` 不整文件放行任何脚本或测试。

## 全局挂载方式

先将本仓库克隆到本机任意目录（下称 `<kit-path>`），再按实际使用的客户端挂载 `skills/setup-ai-workflow`：

### Antigravity (Gemini)

方式一：复制到用户级全局技能目录 `~/.gemini/config/skills/setup-ai-workflow/`。

方式二：在 `~/.gemini/config/skills.json` 中登记本仓库的 `skills` 目录（拉取仓库更新即生效）：

```json
{
  "entries": [
    { "path": "<kit-path>/skills" }
  ]
}
```

### Claude Code

将 `<kit-path>/skills/setup-ai-workflow` 复制或软链到用户级技能目录 `~/.claude/skills/setup-ai-workflow`，然后新开会话。

### Codex

将 `<kit-path>/skills/setup-ai-workflow` 放入用户级技能目录，或在目标项目会话中直接指示 Codex 读取 `<kit-path>/skills/setup-ai-workflow/SKILL.md`。

## 使用方法

在任意目标项目中打开会话并触发 `setup-ai-workflow`（例如输入「用 `setup-ai-workflow` 为本项目接入 AI 协作工作流」或「升级本项目的 AI 工作流模板」）：

1. **自动侦察**：自动识别新/老项目形态、技术栈、默认分支、远端仓库名、既有配置与同名冲突。
2. **精简访谈**：仅确认参与的 agent 组合、分工、检查命令、PR 审阅模式（`multi-account` / `shared-account` / `none`）和可选开关。
3. **安全落地**：保护同名本地文件，增量合并 `.agents/skills.json` 与 `.gitignore`，写入逐文件基线清单。
4. **动态验收**：只运行本次启用组件对应的同步与校验检查，输出人类核对提示。

## 目录结构

```text
ai-workflow-kit/
├── docs/plans/initial-design.md                  # 初始设计方案
├── scripts/tests/kit.test.mjs                    # 工具包自检与三场景端到端仿真测试
└── skills/setup-ai-workflow/
    ├── SKILL.md                                  # 主执行流程
    ├── kit.json                                  # 技能独立版本与清单 schema 版本（支持单目录挂载）
    ├── references/                               # existing / greenfield / upgrade / agent-adapters
    └── resources/
        ├── base-skills/                          # 4 个 MIT 上游基础技能
        ├── scripts/                              # sync-skills.mjs、check-docs.mjs 及单元测试
        └── templates/                            # 入口、文档地图、术语表、PR 手册与评论模板
```

## 运行测试

要求 `Node >= 22.12` 与 `git`：

```bash
npm test
```

将依次执行 `scripts/tests/kit.test.mjs`（脱敏防泄露扫描、上游许可与配套文件校验、链接检查、新/老/单端三场景仿真）以及 `sync-skills.mjs`、`check-docs.mjs` 单元测试。

## 许可与致谢

- 本仓库主体采用 [MIT License](LICENSE)。
- `skills/setup-ai-workflow/resources/base-skills/` 打包了来自 [mattpocock/skills](https://github.com/mattpocock/skills)（提交 `6f7f783`）的 4 个上游技能（`domain-modeling`、`grill-with-docs`、`grilling`、`writing-for-agents`），均原样保留并随各目录附带原始 MIT `LICENSE`。
