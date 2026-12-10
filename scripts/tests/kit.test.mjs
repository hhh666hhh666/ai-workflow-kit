// ai-workflow-kit 全量自检：防泄露通用正则扫描、上游 LICENSE 固定摘要与配套文件、独立版本一致、多场景与组件裁剪仿真。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_CONFIG,
  SECRET_PATTERNS,
  links as extractLinks,
  run as runCheckDocs,
  runCli as runCheckDocsCli,
} from '../../skills/setup-ai-workflow/resources/scripts/check-docs.mjs';
import { runCli as runSyncCli } from '../../skills/setup-ai-workflow/resources/scripts/sync-skills.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILL_ROOT = path.join(ROOT, 'skills', 'setup-ai-workflow');
const RESOURCES_ROOT = path.join(SKILL_ROOT, 'resources');
const BASE_SKILLS_ROOT = path.join(RESOURCES_ROOT, 'base-skills');
const TEMPLATES_ROOT = path.join(RESOURCES_ROOT, 'templates');
const SCRIPTS_ROOT = path.join(RESOURCES_ROOT, 'scripts');

// mattpocock/skills@6f7f783 根 LICENSE（统一 LF）的固定 SHA-256 摘要
const UPSTREAM_LICENSE_SHA256 = '0e7ac423bf2c6e223b7c5b156f8cf72da49d748e56a1641402c31f22ad07dbb5';

function sha256Lf(text) {
  return createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
}

function writeFile(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

function initGitRepo(root, branch = 'main') {
  execFileSync('git', ['init', '-q', '-b', branch], { cwd: root });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: root });
}

function renderTemplate(templateRel, vars) {
  let text = fs.readFileSync(path.join(TEMPLATES_ROOT, templateRel), 'utf8');
  for (const [k, v] of Object.entries(vars)) {
    text = text.split(`{{${k}}}`).join(v);
  }
  assert.ok(!/\{\{[A-Z0-9_]+\}\}/.test(text), `模板 ${templateRel} 残留未替换占位符`);
  return text;
}

function copyBaseSkills(targetSkillsDir) {
  fs.mkdirSync(targetSkillsDir, { recursive: true });
  for (const name of ['domain-modeling', 'grill-with-docs', 'grilling', 'writing-for-agents']) {
    fs.cpSync(path.join(BASE_SKILLS_ROOT, name), path.join(targetSkillsDir, name), { recursive: true });
  }
}

/** 按同一组组件开关生成裁剪变量，确保手册、地图与入口引用完全一致。 */
function buildSwitchVars({ reviewMode, enableStackedPrs, workflowDir = 'docs' }) {
  const hasReview = reviewMode !== 'none';
  const stackedNote = enableStackedPrs
    ? '叠加 PR 的下层分支改用「创建合并提交」并保留分支，步骤见 [stacked-prs.md](stacked-prs.md)。'
    : '';
  const stackedRule = enableStackedPrs
    ? `新工作依赖未合并分支时开叠加 PR，步骤见 [stacked-prs.md](${workflowDir}/handbook/stacked-prs.md)。`
    : '';

  const handbookRows = [];
  const sourceRows = [];
  const workflowHandbookLinks = [];
  if (hasReview) {
    handbookRows.push('| [handbook/pr-comments.md](handbook/pr-comments.md) | PR 审阅、评论与合并命令 |');
    sourceRows.push(`| PR 审阅与合并命令 | \`${workflowDir}/handbook/pr-comments.md\` |`);
    workflowHandbookLinks.push('- [PR 评论与合并手册](handbook/pr-comments.md)');
  }
  if (enableStackedPrs) {
    handbookRows.push('| [handbook/stacked-prs.md](handbook/stacked-prs.md) | 叠加 PR：适用时机、开法、合并顺序与常见坑 |');
    sourceRows.push(`| 叠加 PR 流程 | \`${workflowDir}/handbook/stacked-prs.md\` |`);
    workflowHandbookLinks.push('- [叠加 PR 手册](handbook/stacked-prs.md)');
  }

  const templateLinks = hasReview
    ? '[审阅](templates/review.md)、[回复](templates/review-reply.md)、[合并](templates/merge.md)、[决策记录](templates/adr.md)'
    : '[决策记录](templates/adr.md)';

  return {
    STACKED_PR_NOTE: stackedNote,
    STACKED_PR_RULE: stackedRule,
    HANDBOOK_MAP_ROWS: handbookRows.join('\n'),
    WORKFLOW_SOURCE_ROWS: sourceRows.join('\n'),
    TEMPLATE_MAP_LINKS: templateLinks,
    WORKFLOW_HANDBOOK_LINKS: workflowHandbookLinks.join('\n'),
    WORKFLOW_TEMPLATE_LINKS: templateLinks,
  };
}

test('通用防泄露扫描：全仓文本不含本机绝对路径与硬编码密钥片段', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: ROOT })
    .toString('utf8')
    .split('\0')
    .filter(Boolean);

  const absPathPatterns = [
    new RegExp('[A-Za-z]:\\\\Users\\\\(?!<user>|example)[A-Za-z0-9._-]+', 'i'),
    new RegExp('[A-Za-z]:\\\\(?:storage|develop|projects|work)\\\\', 'i'),
    new RegExp('(?:/home|/Users)/(?!<user>|example)[A-Za-z0-9._-]+/'),
  ];

  const hits = [];
  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch {
      continue;
    }
    if (!st.isFile() || st.size > 2 * 1024 * 1024) continue;
    const buf = fs.readFileSync(abs);
    if (buf.includes(0)) continue;
    const lines = buf.toString('utf8').split('\n');
    lines.forEach((line, idx) => {
      for (const re of absPathPatterns) {
        if (re.test(line)) hits.push(`${rel}:${idx + 1}: 疑似本机绝对路径`);
      }
      for (const re of SECRET_PATTERNS) {
        if (re.test(line)) hits.push(`${rel}:${idx + 1}: 疑似硬编码密钥`);
      }
    });
  }
  assert.deepEqual(hits, [], `检测到潜在隐私或密钥泄露：\n${hits.join('\n')}`);
});

test('独立技能版本文件 kit.json 与根 package.json 版本一致，上游 LICENSE 匹配固定摘要且内部链接有效', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const kitMeta = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'kit.json'), 'utf8'));
  assert.equal(kitMeta.name, 'setup-ai-workflow');
  assert.equal(kitMeta.kitVersion, pkg.version, 'skills/setup-ai-workflow/kit.json 版本必须与根 package.json 一致');
  assert.equal(kitMeta.schemaVersion, 1);

  const expectedSkills = {
    'domain-modeling': ['SKILL.md', 'LICENSE', 'ADR-FORMAT.md', 'GLOSSARY-FORMAT.md'],
    'grill-with-docs': ['SKILL.md', 'LICENSE'],
    grilling: ['SKILL.md', 'LICENSE'],
    'writing-for-agents': ['SKILL.md', 'LICENSE', 'SKILL-MECHANICS.md'],
  };

  for (const [name, requiredFiles] of Object.entries(expectedSkills)) {
    const dir = path.join(BASE_SKILLS_ROOT, name);
    for (const f of requiredFiles) {
      assert.ok(fs.existsSync(path.join(dir, f)), `缺少上游技能配套文件：${name}/${f}`);
    }
    const licText = fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8');
    assert.equal(sha256Lf(licText), UPSTREAM_LICENSE_SHA256, `${name}/LICENSE 摘要与固定上游提交 6f7f783 不一致`);

    const skillText = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
    for (const { target } of extractLinks(skillText)) {
      if (/^[a-z]+:/i.test(target) || target.startsWith('#')) continue;
      const targetPath = target.split('#')[0];
      assert.ok(fs.existsSync(path.resolve(dir, targetPath)), `${name}/SKILL.md 链接目标不存在：${target}`);
    }
  }

  const refFiles = ['SKILL.md', ...fs.readdirSync(path.join(SKILL_ROOT, 'references')).map((f) => path.posix.join('references', f))];
  assert.equal(refFiles.length, 5);
  for (const rel of refFiles) {
    const abs = path.join(SKILL_ROOT, rel);
    const text = fs.readFileSync(abs, 'utf8');
    for (const { target } of extractLinks(text)) {
      if (/^[a-z]+:/i.test(target) || target.startsWith('#')) continue;
      const targetPath = target.split('#')[0];
      assert.ok(fs.existsSync(path.resolve(path.dirname(abs), targetPath)), `${rel} 链接目标不存在：${target}`);
    }
  }
});

test('场景 A（老项目 SpringBoot + Vue 隔离模式）：同名冲突态、解决冲突态、存量/增量密钥分层与升级基线', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-scene-a-'));
  initGitRepo(repo, 'main');

  writeFile(repo, 'backend/pom.xml', '<project><artifactId>demo-api</artifactId></project>\n');
  writeFile(repo, 'frontend/package.json', '{"name":"demo-web","scripts":{"build":"vite build"}}\n');
  writeFile(repo, 'docs/legacy-api.md', '# 历史接口文档\n\n见失效文档 [旧页](deleted.md)\n');
  writeFile(repo, 'AGENTS.md', `# 老项目既有规则\n\n${'历史约定说明。'.repeat(500)}\n`);
  writeFile(repo, '.agents/skills.json', JSON.stringify({ entries: [{ path: 'custom-skills' }], customFlag: true }, null, 2) + '\n');
  writeFile(repo, '.gitignore', '.claude/skills/\n.agents/skills/\n.claude/settings.local.json\n');
  const legacyKey = ['ark', '11112222', '3333', '4444', '5555', '666677778888'].join('-');
  writeFile(repo, 'backend/legacy.yml', `old_token: ${legacyKey}\n`);
  execFileSync('git', ['add', '.'], { cwd: repo });
  execFileSync('git', ['commit', '-qm', 'legacy baseline'], { cwd: repo });

  const existingSkillsJson = JSON.parse(fs.readFileSync(path.join(repo, '.agents/skills.json'), 'utf8'));
  existingSkillsJson.entries.push({ path: 'skills' });
  writeFile(repo, '.agents/skills.json', `${JSON.stringify(existingSkillsJson, null, 2)}\n`);
  const mergedSkillsJson = JSON.parse(fs.readFileSync(path.join(repo, '.agents/skills.json'), 'utf8'));
  assert.equal(mergedSkillsJson.customFlag, true);
  assert.deepEqual(mergedSkillsJson.entries, [{ path: 'custom-skills' }, { path: 'skills' }]);

  copyBaseSkills(path.join(repo, 'skills'));
  fs.cpSync(path.join(SCRIPTS_ROOT, 'sync-skills.mjs'), path.join(repo, 'scripts/ai/sync-skills.mjs'));
  fs.cpSync(path.join(SCRIPTS_ROOT, 'check-docs.mjs'), path.join(repo, 'scripts/ai/check-docs.mjs'));
  writeFile(
    repo,
    'scripts/ai/check-docs.config.json',
    JSON.stringify(
      {
        ...DEFAULT_CONFIG,
        managedRoots: ['docs/ai-workflow'],
        checkLinksScope: 'managed',
        exempt: { 'docs/ai-workflow/README.md': ['stale', 'hype'] },
        secretScanMode: 'changed',
        secretScanSkip: [],
      },
      null,
      2,
    ) + '\n',
  );

  const vars = {
    DATE: '2026-12-09',
    REPO: 'example/springboot-vue-app',
    DEFAULT_BRANCH: 'main',
    REVIEW_MODE: 'shared-account',
    SCRIPTS_DIR: 'scripts/ai',
    SKILLS_DIR: 'skills',
    EXISTING_DOCS_LINKS: '- [历史接口文档](../legacy-api.md)',
    REVIEW_CHECK_COMMANDS: '- `mvn test`\n- `npm --prefix frontend run build`',
    ...buildSwitchVars({ reviewMode: 'shared-account', enableStackedPrs: true, workflowDir: 'docs/ai-workflow' }),
  };
  const renderedFiles = {
    'docs/ai-workflow/README.md': renderTemplate('workflow-README.md', vars),
    'docs/ai-workflow/handbook/pr-comments.md': renderTemplate('handbook/pr-comments.md', vars),
    'docs/ai-workflow/handbook/stacked-prs.md': renderTemplate('handbook/stacked-prs.md', vars),
    'docs/ai-workflow/templates/review.md': renderTemplate('doc-templates/review.md', vars),
    'docs/ai-workflow/templates/review-reply.md': renderTemplate('doc-templates/review-reply.md', vars),
    'docs/ai-workflow/templates/merge.md': renderTemplate('doc-templates/merge.md', vars),
    'docs/ai-workflow/templates/adr.md': renderTemplate('doc-templates/adr.md', vars),
  };
  for (const [rel, content] of Object.entries(renderedFiles)) writeFile(repo, rel, content);

  // 子场景 A1：同名技能冲突态
  writeFile(repo, '.claude/skills/grilling/SKILL.md', '# local custom grilling\n');
  const aiScriptDir = path.join(repo, 'scripts', 'ai');
  assert.equal(runSyncCli([], aiScriptDir), 0);
  assert.equal(fs.readFileSync(path.join(repo, '.claude/skills/grilling/SKILL.md'), 'utf8'), '# local custom grilling\n');
  assert.equal(runSyncCli(['--check'], aiScriptDir), 1);

  // 子场景 A2：解决冲突态 & 完整验收
  assert.equal(runSyncCli(['--adopt', 'grilling'], aiScriptDir), 0);
  assert.equal(runSyncCli(['--check'], aiScriptDir), 0);
  const gitStatus = execFileSync('git', ['status', '--short'], { cwd: repo, encoding: 'utf8' });
  assert.ok(!gitStatus.includes('.claude/skills'), '.claude/skills 不应进入 git status');

  const docRes = runCheckDocs(repo, { scriptDir: aiScriptDir });
  assert.deepEqual(docRes.errors, []);
  assert.ok(docRes.warnings.some((w) => w.startsWith('AGENTS.md:')));
  assert.equal(docRes.legacySecrets.length, 1);
  assert.equal(runCheckDocsCli([], aiScriptDir), 0);

  const leaked = ['ghp', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('_');
  writeFile(repo, 'backend/new-secret.yml', `token: ${leaked}\n`);
  assert.equal(runCheckDocsCli([], aiScriptDir), 1);
  fs.unlinkSync(path.join(repo, 'backend/new-secret.yml'));
  assert.equal(runCheckDocsCli([], aiScriptDir), 0);

  // 子场景 A3：增量升级基线与 renderInputs 复用
  const kitMeta = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'kit.json'), 'utf8'));
  const prRel = 'docs/ai-workflow/handbook/pr-comments.md';
  const stackRel = 'docs/ai-workflow/handbook/stacked-prs.md';
  const meta = {
    schemaVersion: kitMeta.schemaVersion,
    kitVersion: kitMeta.kitVersion,
    mode: 'existing',
    renderInputs: {
      enableStackedPrs: true,
      extraTemplates: [],
      reviewCheckCommands: ['- `mvn test`', '- `npm --prefix frontend run build`'],
      existingDocsLinks: ['- [历史接口文档](../legacy-api.md)'],
    },
    managedFiles: {
      [prRel]: { baseSha256: sha256Lf(renderedFiles[prRel]) },
      [stackRel]: { baseSha256: sha256Lf(renderedFiles[stackRel]) },
    },
  };
  writeFile(repo, '.agents/ai-workflow-kit.json', `${JSON.stringify(meta, null, 2)}\n`);

  writeFile(repo, stackRel, `${renderedFiles[stackRel]}\n## 本地补充约定\n`);
  const newPrClean = `${renderedFiles[prRel]}\n<!-- v0.2.0 -->\n`;
  const newStackClean = `${renderedFiles[stackRel]}\n<!-- v0.2.0 -->\n`;

  assert.equal(sha256Lf(fs.readFileSync(path.join(repo, prRel), 'utf8')), meta.managedFiles[prRel].baseSha256);
  writeFile(repo, prRel, newPrClean);
  meta.managedFiles[prRel].baseSha256 = sha256Lf(newPrClean);

  assert.notEqual(sha256Lf(fs.readFileSync(path.join(repo, stackRel), 'utf8')), meta.managedFiles[stackRel].baseSha256);
  writeFile(repo, stackRel, `${newStackClean}\n## 本地补充约定\n`);
  meta.managedFiles[stackRel].baseSha256 = sha256Lf(newStackClean);
  assert.notEqual(sha256Lf(fs.readFileSync(path.join(repo, stackRel), 'utf8')), meta.managedFiles[stackRel].baseSha256);
});

test('场景 B（新项目全量模式）：检出缺头、断链、未入地图，补齐后返回 0', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-scene-b-'));
  initGitRepo(repo, 'main');
  fs.cpSync(path.join(SCRIPTS_ROOT, 'check-docs.mjs'), path.join(repo, 'scripts/check-docs.mjs'));
  fs.cpSync(path.join(SCRIPTS_ROOT, 'check-docs.config.json'), path.join(repo, 'scripts/check-docs.config.json'));

  const vars = {
    DATE: '2026-12-09',
    REPO: 'example/greenfield-app',
    DEFAULT_BRANCH: 'main',
    REVIEW_MODE: 'multi-account',
    SCRIPTS_DIR: 'scripts',
    SKILLS_DIR: 'skills',
    AGENT_ENTRY_DOCS: '[CLAUDE.md](../CLAUDE.md)、[GEMINI.md](../GEMINI.md)',
    GLOSSARY_ENTRY: 'GLOSSARY.md',
    PROJECT_EXTRA_SOURCES: '架构与接口规范',
    REVIEW_CHECK_COMMANDS: '- `npm test`\n- `node scripts/check-docs.mjs`',
    ...buildSwitchVars({ reviewMode: 'multi-account', enableStackedPrs: true, workflowDir: 'docs' }),
  };
  writeFile(repo, 'AGENTS.md', '# 新项目协作规则\n');
  writeFile(repo, 'CLAUDE.md', '@AGENTS.md\n');
  writeFile(repo, 'GEMINI.md', '## Antigravity 专属\n');
  writeFile(repo, 'GLOSSARY.md', renderTemplate('GLOSSARY.md', vars));
  writeFile(repo, 'skills/README.md', renderTemplate('../base-skills/README.md', vars));
  writeFile(repo, 'docs/README.md', renderTemplate('docs-README.md', vars));
  writeFile(repo, 'docs/handbook/pr-comments.md', renderTemplate('handbook/pr-comments.md', vars));
  writeFile(repo, 'docs/handbook/stacked-prs.md', renderTemplate('handbook/stacked-prs.md', vars));
  writeFile(repo, 'docs/templates/review.md', renderTemplate('doc-templates/review.md', vars));
  writeFile(repo, 'docs/templates/review-reply.md', renderTemplate('doc-templates/review-reply.md', vars));
  writeFile(repo, 'docs/templates/merge.md', renderTemplate('doc-templates/merge.md', vars));
  writeFile(repo, 'docs/templates/adr.md', renderTemplate('doc-templates/adr.md', vars));

  writeFile(repo, 'docs/bad.md', '# 未登记文档\n\n见 [缺失](nope.md)\n');
  const scriptDir = path.join(repo, 'scripts');
  const badRes = runCheckDocs(repo, { scriptDir });
  assert.ok(badRes.errors.some((e) => e.includes('docs/bad.md: 缺 YAML 头')));
  assert.ok(badRes.errors.some((e) => e.includes('docs/bad.md: 没有出现在文档地图里')));
  assert.ok(badRes.errors.some((e) => e.includes('链接目标不存在：nope.md')));
  assert.equal(runCheckDocsCli([], scriptDir), 1);

  fs.unlinkSync(path.join(repo, 'docs/bad.md'));
  assert.equal(runCheckDocsCli([], scriptDir), 0);
});

test('场景 C（仅选 Codex 单端模式且 reviewMode: none）：不安装 Claude/Antigravity 组件并验收通过', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-scene-c-'));
  initGitRepo(repo, 'main');
  copyBaseSkills(path.join(repo, 'skills'));

  const vars = {
    PROJECT_NAME: 'codex-only-demo',
    PROJECT_SUMMARY: '单端 Codex 示例仓库',
    CODEX_BOOTSTRAP_LINE: 'Codex 每次开启新会话时先读 [CODEX.md](CODEX.md)，再开始任务。',
    AGENT_ROLES_BULLETS: '- Codex：负责本地开发、测试与重构。',
    DEFAULT_BRANCH: 'main',
    WORKFLOW_DIR: 'docs',
    PRE_COMMIT_CHECKS: '- `npm test`',
    DOC_INDEX_LABEL: 'README.md',
    DOC_INDEX_PATH: 'README.md',
    CODE_BOUNDARIES: '- 仅修改当前任务涉及的模块。',
    REVIEW_SECTION: '- 提交、推送与合并前由维护者确认。',
    EXCHANGE_DIR_SECTION: '',
    SKILLS_SECTION: '- 技能源文件位于 `skills/`，Codex 按需直接读取对应 `SKILL.md`。',
    SKILLS_DIR: 'skills',
    LOCAL_IGNORED_CONFIGS: '.env.local',
    CODEX_EXTRA_NOTES: '',
    ...buildSwitchVars({ reviewMode: 'none', enableStackedPrs: false, workflowDir: 'docs' }),
  };
  writeFile(repo, 'AGENTS.md', renderTemplate('AGENTS.md', vars));
  writeFile(repo, 'CODEX.md', renderTemplate('CODEX.md', vars));
  writeFile(
    repo,
    '.ai-workflow-kit.json',
    JSON.stringify({ schemaVersion: 1, kitVersion: '0.1.0', mode: 'greenfield', agents: ['codex'], reviewMode: 'none' }, null, 2) + '\n',
  );

  assert.ok(!fs.existsSync(path.join(repo, 'scripts', 'sync-skills.mjs')));
  assert.ok(!fs.existsSync(path.join(repo, '.claude')));
  assert.ok(!fs.existsSync(path.join(repo, '.agents', 'skills.json')));
  assert.ok(fs.existsSync(path.join(repo, 'CODEX.md')));
  assert.ok(fs.existsSync(path.join(repo, 'skills/grill-with-docs/SKILL.md')));
  assert.ok(fs.existsSync(path.join(repo, 'skills/grilling/SKILL.md')));
  assert.ok(fs.existsSync(path.join(repo, 'skills/domain-modeling/SKILL.md')));
});

test('可选组件裁剪组合：保留审阅关闭叠加 PR、关闭审阅启用 check-docs 均零断链通过', () => {
  // 组合 1：保留审阅、关闭叠加 PR
  const repo1 = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-combo-no-stack-'));
  initGitRepo(repo1, 'main');
  fs.cpSync(path.join(SCRIPTS_ROOT, 'check-docs.mjs'), path.join(repo1, 'scripts/check-docs.mjs'));
  fs.cpSync(path.join(SCRIPTS_ROOT, 'check-docs.config.json'), path.join(repo1, 'scripts/check-docs.config.json'));

  const vars1 = {
    DATE: '2026-12-09',
    REPO: 'example/no-stacked-pr',
    DEFAULT_BRANCH: 'main',
    REVIEW_MODE: 'shared-account',
    SCRIPTS_DIR: 'scripts',
    SKILLS_DIR: 'skills',
    AGENT_ENTRY_DOCS: '[CLAUDE.md](../CLAUDE.md)',
    GLOSSARY_ENTRY: 'GLOSSARY.md',
    PROJECT_EXTRA_SOURCES: '架构规范',
    REVIEW_CHECK_COMMANDS: '- `npm test`',
    ...buildSwitchVars({ reviewMode: 'shared-account', enableStackedPrs: false, workflowDir: 'docs' }),
  };
  writeFile(repo1, 'AGENTS.md', '# 规则\n');
  writeFile(repo1, 'CLAUDE.md', '@AGENTS.md\n');
  writeFile(repo1, 'GLOSSARY.md', renderTemplate('GLOSSARY.md', vars1));
  writeFile(repo1, 'skills/README.md', renderTemplate('../base-skills/README.md', vars1));
  writeFile(repo1, 'docs/README.md', renderTemplate('docs-README.md', vars1));
  writeFile(repo1, 'docs/handbook/pr-comments.md', renderTemplate('handbook/pr-comments.md', vars1));
  writeFile(repo1, 'docs/templates/review.md', renderTemplate('doc-templates/review.md', vars1));
  writeFile(repo1, 'docs/templates/review-reply.md', renderTemplate('doc-templates/review-reply.md', vars1));
  writeFile(repo1, 'docs/templates/merge.md', renderTemplate('doc-templates/merge.md', vars1));
  writeFile(repo1, 'docs/templates/adr.md', renderTemplate('doc-templates/adr.md', vars1));
  // 确认未安装 stacked-prs.md，且 check-docs 零断链返回 0
  assert.ok(!fs.existsSync(path.join(repo1, 'docs/handbook/stacked-prs.md')));
  assert.equal(runCheckDocsCli([], path.join(repo1, 'scripts')), 0);

  // 组合 2：关闭审阅（reviewMode: none）、启用文档校验（新项目与老项目索引均验证）
  const repo2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-combo-no-review-'));
  initGitRepo(repo2, 'main');
  fs.cpSync(path.join(SCRIPTS_ROOT, 'check-docs.mjs'), path.join(repo2, 'scripts/check-docs.mjs'));
  fs.cpSync(path.join(SCRIPTS_ROOT, 'check-docs.config.json'), path.join(repo2, 'scripts/check-docs.config.json'));

  const vars2 = {
    DATE: '2026-12-09',
    REPO: 'example/no-review',
    DEFAULT_BRANCH: 'main',
    REVIEW_MODE: 'none',
    SCRIPTS_DIR: 'scripts',
    SKILLS_DIR: 'skills',
    AGENT_ENTRY_DOCS: '[CODEX.md](../CODEX.md)',
    GLOSSARY_ENTRY: 'GLOSSARY.md',
    PROJECT_EXTRA_SOURCES: '架构规范',
    ...buildSwitchVars({ reviewMode: 'none', enableStackedPrs: false, workflowDir: 'docs' }),
  };
  writeFile(repo2, 'AGENTS.md', '# 规则\n');
  writeFile(repo2, 'CODEX.md', '# Codex\n');
  writeFile(repo2, 'GLOSSARY.md', renderTemplate('GLOSSARY.md', vars2));
  writeFile(repo2, 'skills/README.md', renderTemplate('../base-skills/README.md', vars2));
  writeFile(repo2, 'docs/README.md', renderTemplate('docs-README.md', vars2));
  writeFile(repo2, 'docs/templates/adr.md', renderTemplate('doc-templates/adr.md', vars2));
  assert.ok(!fs.existsSync(path.join(repo2, 'docs/handbook/pr-comments.md')));
  assert.ok(!fs.existsSync(path.join(repo2, 'docs/templates/review.md')));
  assert.equal(runCheckDocsCli([], path.join(repo2, 'scripts')), 0);
});
