# 老项目隔离接入参考（Existing Repository）

适用场景：已开发一段时间的业务仓库（如 SpringBoot + Vue 前后端分离项目、已有历史 `docs/` 或已有代码格式规范的仓库）。核心原则是 **新老文档隔离、既有格式零破坏、本地文件不覆盖**。

## 1. 目录与脚本落点

- **协作文档目录**：默认使用 `docs/ai-workflow/`（放置 `README.md`、`handbook/`、`templates/`），不改写老项目原有的文档目录结构与历史文件。
  - 若仓库已有 `docs/README.md`，保留原内容不变，仅在合适位置追加一条链接指向 `[AI 协作工作流](ai-workflow/README.md)`。
  - 若仓库原本没有 `docs/README.md`，直接以 `docs/ai-workflow/README.md` 作为 AI 协作目录入口（基于 `resources/templates/workflow-README.md` 渲染），并在其中列出老项目原有文档入口链接。
- **脚本目录**：
  - 若仓库根目录已有 `package.json` 且适合存放仓库级脚本，可放 `scripts/` 并按需合并脚本命令；
  - 若根目录**没有 `package.json`**（如 `backend/` 为 Maven/Gradle、`frontend/` 为 Vue），脚本一律放入 `scripts/ai/`，直接以 `node scripts/ai/sync-skills.mjs` 和 `node scripts/ai/check-docs.mjs` 调用，**不在根目录强行创建 `package.json`**，避免干扰后端 CI 或构建识别。

## 2. 同名冲突与既有文件保护

- 写入 `scripts/ai/`、`docs/ai-workflow/`、`skills/` 前，逐个检查是否存在同名文件或目录：
  - 发现同名文件时暂停并展示冲突列表，保留本地文件，由开发者决定改路径、跳过还是手工合并；
  - 已有 `.agents/skills.json` 时，解析原 JSON，保留所有原有字段与 `entries`，仅在缺失时追加 `{ "path": "<skillsDir>" }`；
  - 已有 `AGENTS.md` 时，绝不覆盖；若老项目原有 `AGENTS.md` 已超过 8KB，保留原内容，接入验收时仅保留校验器篇幅提醒，不阻断安装，并将占位符检查限定在本次新增或修改的文件范围内。

## 3. 格式规范零破坏

- **不覆盖**已有的 `.editorconfig`、`.gitattributes`、Prettier、ESLint、Checkstyle、Spotless 等配置，避免在旧仓库引入大面积 CRLF → LF 或缩进脏 diff。
- 在生成的 `AGENTS.md`「代码边界」一节中明确写入：
  - 禁止顺手大面积格式化或重构未触及的历史老文件；
  - 写明前后端接口契约唯一来源（如 OpenAPI/Swagger、后端 DTO 或现有接口文档），接口字段变更须同一次提交同步更新；
  - 写明数据库表结构变更红线（如 Flyway / Liquibase / 编号 SQL 脚本），禁止仅手工改库不留迁移脚本。

## 4. `check-docs.config.json` 老项目推荐配置

从 `resources/scripts/check-docs.config.json` 生成到 `<scriptsDir>/check-docs.config.json`，调整为隔离与增量模式：

```json
{
  "managedRoots": ["docs/ai-workflow"],
  "checkLinksScope": "managed",
  "stalePhrases": ["本分支", "本轮"],
  "hypeWords": ["彻底", "极致", "铁律", "爆款"],
  "agentsMaxBytes": 8192,
  "exempt": {
    "docs/ai-workflow/README.md": ["stale", "hype"]
  },
  "secretScanMode": "changed",
  "secretScanSkip": [],
  "secretAllowlist": [],
  "extraSecretPatterns": []
}
```

- `managedRoots: ["docs/ai-workflow"]` + `checkLinksScope: "managed"`：确保老项目历史文档（缺 YAML 头、历史断链、旧措辞）完全不阻断提交；
- `secretScanMode: "changed"`：默认阻断本次新增的疑似密钥，历史存量命中单列报告提示；
- `secretScanSkip: []`：不默认整文件跳过任何文件（包括校验脚本、配置和测试）；确需放行的个别误报使用 `secretAllowlist` 按 `{ rule, path, fingerprint }` 精确豁免。

## 5. worktree 本地配置安全复用

老项目常有被 `.gitignore` 忽略的本地运行配置（如 SpringBoot 的 `application-local.yml`、Vue 的 `.env.local`）。在入口文件中明确写清：

1. 复用（复制或软链）到新 worktree 前，先对明确列出的每个目标路径执行 `git check-ignore -v <路径>`，确认在新 worktree 中仍处于忽略状态；
2. 若目标 worktree 中已存在同名配置文件，保留目标目录里的现有配置，不覆盖。
