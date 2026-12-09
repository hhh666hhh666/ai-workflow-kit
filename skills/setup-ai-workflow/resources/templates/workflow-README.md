# AI 协作工作流索引

本目录存放本项目的 AI 协作手册与模板，与项目原有历史文档保持隔离；历史文档沿用原有结构与规范。总协作规则见 [AGENTS.md](../../AGENTS.md)。

## 目录地图

- [PR 评论与合并手册](handbook/pr-comments.md)
- [叠加 PR 手册](handbook/stacked-prs.md)
- 模板：[审阅](templates/review.md)、[回复](templates/review-reply.md)、[合并](templates/merge.md)、[决策记录](templates/adr.md){{EXTRA_TEMPLATE_LINKS}}

## 原有文档入口

{{EXISTING_DOCS_LINKS}}

## 本目录文档约定

- 本目录下除 `README.md` 外的文档开头带 3 字段 YAML 头（`type`、`status`、`updated`），且均需登记在本文件地图中。
- `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`CODEX.md` 与 `README.md` 不写 YAML 头。
- 校验命令：`node {{SCRIPTS_DIR}}/check-docs.mjs`（仅检查本目录与根入口，老项目历史文档不受影响；密钥扫描默认阻断本次新增命中、历史存量单列提示）。
