@AGENTS.md

## Claude Code 专属

- 主仓库目录保留在 `{{DEFAULT_BRANCH}}`；每个任务分支在同级目录新建 git worktree。
- 新建 worktree 或拉取 `{{SKILLS_DIR}}/` 变更后，运行 `node {{SCRIPTS_DIR}}/sync-skills.mjs` 同步本地技能，再新开会话使技能生效。
- 复用本地未跟踪配置文件（如 `{{LOCAL_IGNORED_CONFIGS}}`）前，先对目标路径运行 `git check-ignore` 确认仍被忽略，且不覆盖目标目录已有文件。
{{CLAUDE_EXTRA_NOTES}}
