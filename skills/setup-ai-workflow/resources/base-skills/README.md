# Agent 技能

本目录存放项目级 agent 技能源文件，随仓库版本管理。各客户端的加载方式如下（按本项目实际启用的客户端保留对应条目）：

- **Antigravity**：通过 `.agents/skills.json` 直接读取本目录，无需复制，拉取新提交即生效。
- **Claude Code**：运行 `node {{SCRIPTS_DIR}}/sync-skills.mjs`，将本目录同步到 `.claude/skills/`（已加入 `.gitignore`，不进仓库）；拉到本目录变更后重新运行并新开会话。`--check` 仅校验一致性；遇到同名本地技能默认保留并告警，需显式接管时加 `--adopt <技能名>`。
- **Codex**：按需直接读取 `{{SKILLS_DIR}}/<技能名>/SKILL.md`；读取 `grill-with-docs` 时连带读取它依赖的 `grilling` 与 `domain-modeling`。

## 清单

| 技能 | 来源 | 谁触发 | 用途 |
| :--- | :--- | :--- | :--- |
| `grill-with-docs` | 上游 `skills/engineering/grill-with-docs` | 人（`/grill-with-docs`） | 追问方案并联动记录术语表与 ADR |
| `grilling` | 上游 `skills/productivity/grilling` | 模型 | 逐轮追问方案，每题给出推荐答案 |
| `domain-modeling` | 上游 `skills/engineering/domain-modeling` | 模型 | 维护术语表 `GLOSSARY.md` 与决策记录 `docs/adr/` |
| `writing-for-agents` | 上游 `skills/productivity/writing-for-agents` | 模型 | 编写与精简技能、`AGENTS.md` 及上下文指针 |

- 上游来源：[mattpocock/skills](https://github.com/mattpocock/skills)，提交 `6f7f783`，MIT License（Copyright (c) 2026 Matt Pocock），每个技能目录均随附原样 `LICENSE`。
- 上游文件原样保留；本项目专属语言与格式约定写在根目录 `AGENTS.md`，优先于技能自带规则。
- 升级方式：取上游新提交替换整目录并更新提交号，再同步副本。自写技能也放本目录并在上表登记。
