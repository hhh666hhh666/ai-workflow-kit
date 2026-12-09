---
type: guide
status: active
updated: {{DATE}}
---

# 决策记录（ADR）模板

仅记录同时满足以下三条的决定：难以撤回、不说明会让人困惑、确实做过方案取舍。放于 `docs/adr/`，文件名采用 `编号-英文短名.md`（如 `0001-api-contract-source.md`），编号递增。

````markdown
---
type: record
status: active
updated: <YYYY-MM-DD>
---

# <一句话概括决定>

<一到三句说明背景、决定与取舍原因；如有代价一并写明。>

依据：<相关 PR 或文档链接>。<决策者、日期>。
````
