# 新项目全量初始化参考（Greenfield Repository）

适用场景：空白仓库或尚无历史文档包袱的新建项目。目标是开箱即用建立完整的文档地图、跨平台行尾规范与全量文档/密钥检查。

## 1. 目录与文件落点

- **文档体系**：落入 `docs/`：
  - `docs/README.md`（由 `resources/templates/docs-README.md` 渲染，包含文档地图、唯一来源、文风、YAML 头、命名与检查说明）；
  - `docs/handbook/pr-comments.md`（当 `reviewMode !== "none"`）、`docs/handbook/stacked-prs.md`（当启用叠加 PR）；
  - `docs/templates/`：默认安装 `review.md`、`review-reply.md`、`merge.md`、`adr.md`，按访谈开关决定是否安装 `gate.md`、`test-task.md`、`test-result.md`；
  - `docs/adr/`：创建目录供后续记录重大取舍。
- **术语表**：单模块项目在根目录生成 `GLOSSARY.md`（由 `resources/templates/GLOSSARY.md` 渲染）；多模块项目在根目录生成 `GLOSSARY-MAP.md`（由 `resources/templates/GLOSSARY-MAP.md` 渲染）。
- **脚本目录**：默认放 `scripts/`；若根目录已有 `package.json`，将 `sync:skills`（启用 Claude Code 时）与 `check:docs`（启用校验时）合并到 `scripts` 字段。

## 2. 跨平台格式规范（仅在缺失时写入）

若目标仓尚未配置 `.editorconfig` 或 `.gitattributes`，询问确认后补齐（强制源码与文档采用 UTF-8 + LF，避免 Windows 与 Linux 协作产生脏 diff）；若已存在则保留原文件不覆盖。

## 3. `check-docs.config.json` 新项目推荐配置

写入 `scripts/check-docs.config.json`：

- 单模块仓库：`"managedRoots": ["docs"]`；
- 多模块仓库（如 `packages/` 或 `apps/`）：`"managedRoots": ["docs", "packages/*/docs"]`（按实际子目录名填写）；
- `"checkLinksScope": "all"`（检查全仓 Markdown 相对链接与锚点）；
- `"secretScanMode": "all"`（全仓疑似密钥均阻断）；
- `"secretScanSkip": []`（不默认整文件跳过校验脚本、配置和测试文件；个别误报走 `secretAllowlist` 精细匹配 `{ rule, path, fingerprint }`）。

## 4. 新项目完整验收

除通用验收外，确认：
- `docs/README.md` 已收录 `docs/` 下所有新创建的受管文档；
- `node scripts/check-docs.mjs` 退出码为 0，且无断链、无缺 YAML 头报错；
- `AGENTS.md` 字节数在 `agentsMaxBytes`（默认 8192）以内。
