# {{PROJECT_NAME}} AI 协作规则

{{PROJECT_SUMMARY}}。本文件每次会话都会读入，细节按上下文指针读取对应文档。

{{CODEX_BOOTSTRAP_LINE}}

## 分工与决策

- 维护者拍板；同一时间只有一个执行方修改同一分支。
{{AGENT_ROLES_BULLETS}}

## 每次改动

1. 从最新的 `{{DEFAULT_BRANCH}}` 新开分支，在 git worktree 里开发；主仓库目录留在 `{{DEFAULT_BRANCH}}`。新工作依赖未合并分支时开叠加 PR，步骤见 [stacked-prs.md]({{WORKFLOW_DIR}}/handbook/stacked-prs.md)。
2. 一件事一个分支、一个 PR；文档大改与功能代码分开提。
3. 提交前必须运行并通过以下检查：
{{PRE_COMMIT_CHECKS}}
4. 提交说明写成 `类型(范围): 中文说明`（类型取 `feat`、`fix`、`docs`、`refactor`、`test`、`chore`），正文说明改动原因与影响。
5. 提交、推送、开 PR、合并均等维护者确认后再执行；推送一律普通推送。
6. 改动接口、数值、行为或约定口径时，同一次提交更新其唯一来源（见 [{{DOC_INDEX_LABEL}}]({{DOC_INDEX_PATH}})）。
7. 涉及界面改动时附截图对比；涉及环境或真机验证时写明已测与未测范围。

## 代码边界

{{CODE_BOUNDARIES}}

## 审阅与回复

{{REVIEW_SECTION}}

{{EXCHANGE_DIR_SECTION}}

## 安全

- 密钥与凭证只走环境变量（如 `${DB_PASSWORD}`），禁止写入仓库文件；私钥与本地敏感配置加入 `.gitignore`。
- 新建 worktree 复用被忽略的本地配置文件前，先对目标路径执行 `git check-ignore` 确认仍被忽略，且保留目标目录已有配置不覆盖。

## 写作与文档

- 写或改受管文档前，先读 [{{DOC_INDEX_LABEL}}]({{DOC_INDEX_PATH}})；结论先行，用数字代替程度词，同一事物保持同一叫法（以术语表为准）。
- PR 评论末尾的总结不超过五句。
- 共用经验写入本文件或对应手册，各客户端本机环境差异写入各自入口文件；随时可查的 PR 与分支状态不写进长期记忆。

## 技能

{{SKILLS_SECTION}}
