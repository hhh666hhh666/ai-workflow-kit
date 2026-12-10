## Antigravity (Gemini) 专属

本文件仅记录 Antigravity 本机环境与专属差异；通用协作规则由 `AGENTS.md` 自动读入。

- 技能：Antigravity 通过 `.agents/skills.json` 直接读取 `{{SKILLS_DIR}}/`，无需复制副本。
- 复用本地未跟踪配置文件（如 `{{LOCAL_IGNORED_CONFIGS}}`）前，先对目标路径运行 `git check-ignore` 确认仍被忽略，且不覆盖目标目录已有文件。
- Windows PowerShell 5.1 提示（如适用）：不支持 `&&`，命令用 `;` 串联并每步检查 `$LASTEXITCODE`；`gh --body-file` 需存为无 BOM UTF-8（`[System.IO.File]::WriteAllText($path, $text, [System.Text.UTF8Encoding]::new($false))`）；`gh pr view` 偶发 EOF 时改用 `gh api`。
{{GEMINI_EXTRA_NOTES}}
