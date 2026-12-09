# 增量升级参考（Upgrade Mode）

适用场景：目标仓库已存在安装元数据清单（`.agents/ai-workflow-kit.json` 或根目录 `.ai-workflow-kit.json`），需要将脚本、托管手册、模板或上游基础技能更新到新版本，同时严守项目专属内容不被覆盖。

## 1. 读取版本源、清单与核对现状

1. 从本技能目录同级的 [kit.json](../kit.json) 读取当前发行版本 `kitVersion` 与 `schemaVersion`（无需依赖仓库根目录 `package.json`，独立复制本技能目录挂载时同样可用）。
2. 读取目标仓库的安装元数据清单（`.agents/ai-workflow-kit.json` 或根目录 `.ai-workflow-kit.json`），获取：
   - `kitVersion`、`mode`（`existing` / `greenfield`）、`agents`、`reviewMode`；
   - `workflowDir`、`scriptsDir`、`skillsDir`、`repo`、`defaultBranch`；
   - `renderInputs`（`enableStackedPrs`、`extraTemplates`、`reviewCheckCommands`、`existingDocsLinks`、`agentEntryDocs`、`glossaryEntry`、`projectExtraSources`）；
   - `managedFiles`（逐文件 `{ baseSha256 }` 映射）与 `managedSkills`（逐技能目录哈希映射）。
3. 若清单缺少新版渲染所需的新字段（或旧清单未记录 `renderInputs`），先向开发者补齐并回写到 `renderInputs`；若有新引入的可选能力，仅就新增项向开发者确认。

## 2. 逐文件基线比对规则

计算任意文本文件 SHA-256 时，**统一将 `\r\n` 归一化为 `\n`**，避免跨系统行尾差异导致误判修改。

对 `managedFiles` 中的每个受管文件路径 `rel`：

1. 使用清单中记录的 `repo`、`defaultBranch`、`reviewMode`、`scriptsDir`、`workflowDir`、`skillsDir` 与 `renderInputs`（按 `references/agent-adapters.md` 的同一组开关裁剪），将新版本模板渲染为干净文本，算出新版基线哈希 `newBaseSha256`。
2. 判定目标仓库当前文件状态：
   - **可安全自动更新**：目标文件存在、清单中存在 `baseSha256`，且目标文件当前内容（统一 LF）的 SHA-256 **等于** `baseSha256`。直接写入新版渲染内容，并把 `managedFiles[rel].baseSha256` 更新为 `newBaseSha256`。
   - **冲突 / 本地已改动 / 已删除 / 缺少基线**：以下任一情况**严禁自动覆盖**：
     - 当前文件哈希与 `baseSha256` 不一致（说明开发者做过本地定制）；
     - 目标文件已被开发者删除；
     - 目标文件存在但清单中缺少 `baseSha256` 记录。
     此时必须向开发者展示差异（diff）或冲突原因，由开发者选择「保留本地」「人工合并」或「采纳新版」。
   - **人工合并后的基线写入规则**：无论开发者选择保留定制还是手工合并，只要完成本轮合并处理，清单中 `managedFiles[rel].baseSha256` **必须继续写入新版干净渲染结果的 `newBaseSha256`**（不要写成合并后的含定制哈希），这样下一次升级时，当前文件哈希仍与基线不同，系统便会继续识别出保留的本地定制并触发 diff 保护，不会静默覆盖。

## 3. 其他文件类别的升级边界

| 类别 | 涵盖文件 | 升级动作 |
| :--- | :--- | :--- |
| 上游基础技能 | `<skillsDir>/` 下登记在 `managedSkills` 中的技能目录 | 对比目录内容哈希与 `managedSkills[name]`：一致时直接更新并刷新哈希；检测到本地改动则展示 diff 征询确认。启用 Claude Code 时，更新后运行 `node <scriptsDir>/sync-skills.mjs` |
| 校验配置文件 | `<scriptsDir>/check-docs.config.json` | 仅增量补充新版本新增的配置键（如新增 `secretAllowlist`、`secretScanMode`），严禁覆盖用户既有的 `managedRoots`、`stalePhrases`、`exempt`、`secretAllowlist` 与 `extraSecretPatterns` |
| 项目专属文件（严禁覆盖） | `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`CODEX.md`、业务文档、`GLOSSARY*.md`、`docs/adr/*`、`.editorconfig`、`.gitattributes` | **绝不直接覆盖**。若新版本模板增加了推荐条款（例如新的合并安全要求），在升级报告中列出简洁差异摘要，由开发者决定是否手动合入 |

## 4. 升级验收

更新清单中的 `kitVersion` 与 `updatedAt`，然后按 `references/agent-adapters.md` 运行已启用组件对应的验收检查，输出「已自动更新 / 已人工合并 / 已跳过保护 / 建议手工同步到 `AGENTS.md`」四段清单。
