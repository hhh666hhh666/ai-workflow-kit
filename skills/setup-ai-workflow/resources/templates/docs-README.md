# 文档地图与写法

查找文档看「文档地图」；写或改受管文档前读「文风」；新建文档时看「类型、头部、命名」。协作与提交规范见 [AGENTS.md](../AGENTS.md)。

## 文档地图

全仓：

| 文档 | 内容 |
| :--- | :--- |
| [AGENTS.md](../AGENTS.md) | 协作规则，agent 每次会话读入 |
| {{AGENT_ENTRY_DOCS}} | 各客户端本地环境与专属做法 |
| [{{SKILLS_DIR}}/README.md](../{{SKILLS_DIR}}/README.md) | agent 技能清单与加载方式 |
| [handbook/pr-comments.md](handbook/pr-comments.md) | PR 审阅、评论与合并命令 |
| [handbook/stacked-prs.md](handbook/stacked-prs.md) | 叠加 PR：适用时机、开法、合并顺序与常见坑 |

决策记录（`docs/adr/`，只记同时满足三条的决定：难以撤回、不说明会让人困惑、确实做过取舍）：

| 编号 | 决定 |
| :--- | :--- |
| _暂无_ | 新增后在此登记 |

模板（`docs/templates/`）：[审阅](templates/review.md)、[回复](templates/review-reply.md)、[合并](templates/merge.md)、[决策记录](templates/adr.md){{EXTRA_TEMPLATE_LINKS}}。

## 每件事记在哪里

每件事只记一处，别处放链接。

| 事 | 唯一来源 |
| :--- | :--- |
| 协作、提交、安全规则与文风底线 | `AGENTS.md` |
| PR 审阅与合并命令 | `docs/handbook/pr-comments.md` |
| 叠加 PR 流程 | `docs/handbook/stacked-prs.md` |
| 文档地图、文风全文、头部与命名 | 本文件 |
| 架构与重大技术取舍 | `docs/adr/` |
| 领域术语 | [{{GLOSSARY_ENTRY}}](../{{GLOSSARY_ENTRY}}) |
| {{PROJECT_EXTRA_SOURCES}} | 按项目补充 |

## 文风

目标：人一读就懂，AI 检索准，篇幅短。适用于仓库文档、PR 评论和提交说明。

1. **结论先行**：每份文档、每一节开头一两句说清结论或用途。
2. **一句一意**：删掉不改变读者做法的句子；不写客套、口号与自我评价。
3. **用数字代替程度词**：写具体实测值与变化量，不用模糊程度词。
4. **同一事物一个名字**：以术语表为准；缩写首次出现写全称；代码名、路径、命令放反引号。
5. **区分现状与规划**：写到模块、文件、功能时标明「已实现」或「计划中」。
6. **结构帮人跳读**：标题分层；步骤编号并写明完成标准；对比用表格，单元格只放短句。
7. **每节能单独读懂**：跨节引用直接链接到具体小节锚点。
8. **规则能照做、能检查**：用肯定句写条件与动作；禁止项同时给出替代做法。
9. **不抄环境**：构建脚本、目录树、`--help` 能查到的不抄，只记查不到的约定、原因与坑。
10. **篇幅有上限**：入口文档控制在一屏；规范文档超约 300 行按主题拆分；`AGENTS.md` 超过 8KB 时检查脚本提醒。

## 类型、头部、命名

| 类型 | `type` | 维护方式 |
| :--- | :--- | :--- |
| 规范 | `spec` | 长期有效；改动代码行为或数值时同一次提交更新 |
| 方案 | `plan` | 结束后改为 `status: archived` |
| 记录 | `record` | 只追加，不修改历史结论 |
| 快照 | `snapshot` | 文件名带日期，不维护 |
| 手册 | `guide` | 随脚本或流程同步更新 |

受管文档（`README.md` 除外）开头写 3 字段 YAML 头：

```yaml
---
type: spec          # spec | plan | record | snapshot | guide
status: active      # draft | active | archived
updated: 2026-12-09
---
```

入口文件（`README.md`、`AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`CODEX.md`）不写 YAML 头。文件名用英文小写加连字符，标题用中文。

## 检查

提交前运行 `node {{SCRIPTS_DIR}}/check-docs.mjs`（配置见 `{{SCRIPTS_DIR}}/check-docs.config.json`）。
