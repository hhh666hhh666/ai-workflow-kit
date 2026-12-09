// ai-workflow-kit 全量自检：防泄露通用正则扫描、上游 LICENSE 与配套文件完整性、相对链接校验、三场景端到端仿真。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, SECRET_PATTERNS, links as extractLinks, run as runCheckDocs, runCli as runCheckDocsCli } from '../../skills/setup-ai-workflow/resources/scripts/check-docs.mjs';
import { runCli as runSyncCli } from '../../skills/setup-ai-workflow/resources/scripts/sync-skills.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILL_ROOT = path.join(ROOT, 'skills', 'setup-ai-workflow');
const RESOURCES_ROOT = path.join(SKILL_ROOT, 'resources');
const BASE_SKILLS_ROOT = path.join(RESOURCES_ROOT, 'base-skills');
const TEMPLATES_ROOT = path.join(RESOURCES_ROOT, 'templates');
const SCRIPTS_ROOT = path.join(RESOURCES_ROOT, 'scripts');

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
  return text;
}

function copyBaseSkills(targetSkillsDir) {
  fs.mkdirSync(targetSkillsDir, { recursive: true });
  for (const name of ['domain-modeling', 'grill-with-docs', 'grilling', 'writing-for-agents']) {
    fs.cpSync(path.join(BASE_SKILLS_ROOT, name), path.join(targetSkillsDir, name), { recursive: true });
  }
}

test('通用防泄露扫描：全仓文本不含本机绝对路径与硬编码密钥片段', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: ROOT })
    .toString('utf8')
    .split('\0')
    .filter(Boolean);

  // 用通用结构正则拦截真实本机用户路径与盘符路径（放行文档里的占位符写法如 <user> / example）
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

test('上游 4 个基础技能的 LICENSE 内容一致且配套文件与技能内部链接全部有效', () => {
  const expectedSkills = {
    'domain-modeling': ['SKILL.md', 'LICENSE', 'ADR-FORMAT.md', 'GLOSSARY-FORMAT.md'],
    'grill-with-docs': ['SKILL.md', 'LICENSE'],
    grilling: ['SKILL.md', 'LICENSE'],
    'writing-for-agents': ['SKILL.md', 'LICENSE', 'SKILL-MECHANICS.md'],
  };

  const licenseHashes = new Set();
  for (const [name, requiredFiles] of Object.entries(expectedSkills)) {
    const dir = path.join(BASE_SKILLS_ROOT, name);
    for (const f of requiredFiles) {
      assert.ok(fs.existsSync(path.join(dir, f)), `缺少上游技能配套文件：${name}/${f}`);
    }
    const licText = fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8');
    assert.ok(licText.includes('MIT License'), `${name}/LICENSE 缺少 MIT License 声明`);
    assert.ok(licText.includes('Matt Pocock'), `${name}/LICENSE 缺少上游版权人`);
    licenseHashes.add(sha256Lf(licText));

    // 解析每个上游 SKILL.md 的相对链接，确保引用的配套文件存在
    const skillText = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
    for (const { target } of extractLinks(skillText)) {
      if (/^[a-z]+:/i.test(target) || target.startsWith('#')) continue;
      const targetPath = target.split('#')[0];
      assert.ok(fs.existsSync(path.resolve(dir, targetPath)), `${name}/SKILL.md 链接目标不存在：${target}`);
    }
  }
  assert.equal(licenseHashes.size, 1, '4 份上游 LICENSE 正文应完全一致');

  // 检查 setup-ai-workflow 主 SKILL.md 与 4 份 references/*.md 的所有相对链接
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

  // 1. 构造老项目基线：SpringBoot + Vue、无头带断链的历史文档、超 8KB AGENTS.md、已有 .agents/skills.json、存量疑似密钥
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

  // 2. 模拟老项目隔离接入：增量合并 .agents/skills.json、落地 scripts/ai/、docs/ai-workflow/、skills/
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
    EXTRA_TEMPLATE_LINKS: '',
    EXISTING_DOCS_LINKS: '- [历史接口文档](../legacy-api.md)',
    REVIEW_CHECK_COMMANDS: '- `mvn test`\n- `npm --prefix frontend run build`',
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
  for (const [rel, content] of Object.entries(renderedFiles)) {
    assert.ok(!/\{\{[A-Z0-9_]+\}\}/.test(content), `${rel} 残留未替换占位符`);
    writeFile(repo, rel, content);
  }

  // 3. 子场景 A1（同名技能冲突态）：预置同名本地技能 grilling，首次同步保留本地内容且 --check 返回非零
  writeFile(repo, '.claude/skills/grilling/SKILL.md', '# local custom grilling\n');
  const aiScriptDir = path.join(repo, 'scripts', 'ai');
  assert.equal(runSyncCli([], aiScriptDir), 0);
  assert.equal(fs.readFileSync(path.join(repo, '.claude/skills/grilling/SKILL.md'), 'utf8'), '# local custom grilling\n');
  assert.equal(runSyncCli(['--check'], aiScriptDir), 1);

  // 4. 子场景 A2（解决冲突态）：显式 --adopt 接管后，sync-skills --check 与 check-docs 均返回 0
  assert.equal(runSyncCli(['--adopt', 'grilling'], aiScriptDir), 0);
  assert.equal(runSyncCli(['--check'], aiScriptDir), 0);
  const gitStatus = execFileSync('git', ['status', '--short'], { cwd: repo, encoding: 'utf8' });
  assert.ok(!gitStatus.includes('.claude/skills'), '.claude/skills 不应进入 git status');

  const docRes = runCheckDocs(repo, { scriptDir: aiScriptDir });
  assert.deepEqual(docRes.errors, []);
  assert.ok(docRes.warnings.some((w) => w.startsWith('AGENTS.md:')), '超 8KB 的老 AGENTS.md 应提醒不阻断');
  assert.equal(docRes.legacySecrets.length, 1, '历史存量密钥应单列报告');
  assert.equal(runCheckDocsCli([], aiScriptDir), 0);

  // 新增疑似密钥立即阻断
  const leaked = ['ghp', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('_');
  writeFile(repo, 'backend/new-secret.yml', `token: ${leaked}\n`);
  assert.equal(runCheckDocsCli([], aiScriptDir), 1);
  fs.unlinkSync(path.join(repo, 'backend/new-secret.yml'));
  assert.equal(runCheckDocsCli([], aiScriptDir), 0);

  // 5. 子场景 A3（增量升级基线）：无修改文件自动更新，本地修改文件识别冲突且人工合并后沿用新版干净基线
  const prRel = 'docs/ai-workflow/handbook/pr-comments.md';
  const stackRel = 'docs/ai-workflow/handbook/stacked-prs.md';
  const meta = {
    schemaVersion: 1,
    kitVersion: '0.1.0',
    mode: 'existing',
    managedFiles: {
      [prRel]: { baseSha256: sha256Lf(renderedFiles[prRel]) },
      [stackRel]: { baseSha256: sha256Lf(renderedFiles[stackRel]) },
    },
  };
  writeFile(repo, '.agents/ai-workflow-kit.json', `${JSON.stringify(meta, null, 2)}\n`);

  // 开发者本地定制了 stacked-prs.md，未动 pr-comments.md
  writeFile(repo, stackRel, `${renderedFiles[stackRel]}\n## 本地补充约定\n`);

  const newPrClean = `${renderedFiles[prRel]}\n<!-- v0.2.0 -->\n`;
  const newStackClean = `${renderedFiles[stackRel]}\n<!-- v0.2.0 -->\n`;

  // 校验 pr-comments.md 命中基线 → 可自动替换
  assert.equal(sha256Lf(fs.readFileSync(path.join(repo, prRel), 'utf8')), meta.managedFiles[prRel].baseSha256);
  writeFile(repo, prRel, newPrClean);
  meta.managedFiles[prRel].baseSha256 = sha256Lf(newPrClean);

  // 校验 stacked-prs.md 与基线不匹配 → 冲突不自动覆盖；人工合并后仍以 newStackClean 作新基线
  assert.notEqual(sha256Lf(fs.readFileSync(path.join(repo, stackRel), 'utf8')), meta.managedFiles[stackRel].baseSha256);
  writeFile(repo, stackRel, `${newStackClean}\n## 本地补充约定\n`);
  meta.managedFiles[stackRel].baseSha256 = sha256Lf(newStackClean);

  // 模拟下一次升级（v0.3.0）：因基线记的是干净新版，含本地定制的文件依然会被识别为已修改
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
    EXTRA_TEMPLATE_LINKS: '',
    GLOSSARY_ENTRY: 'GLOSSARY.md',
    PROJECT_EXTRA_SOURCES: '架构与接口规范',
    REVIEW_CHECK_COMMANDS: '- `npm test`\n- `node scripts/check-docs.mjs`',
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

  // 故意加一个缺 YAML 头、未入地图、带断链的文件
  writeFile(repo, 'docs/bad.md', '# 未登记文档\n\n见 [缺失](nope.md)\n');
  const scriptDir = path.join(repo, 'scripts');
  const badRes = runCheckDocs(repo, { scriptDir });
  assert.ok(badRes.errors.some((e) => e.includes('docs/bad.md: 缺 YAML 头')));
  assert.ok(badRes.errors.some((e) => e.includes('docs/bad.md: 没有出现在文档地图里')));
  assert.ok(badRes.errors.some((e) => e.includes('链接目标不存在：nope.md')));
  assert.equal(runCheckDocsCli([], scriptDir), 1);

  // 移除坏文档后应 0 报错通过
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
  };
  const agentsText = renderTemplate('AGENTS.md', vars);
  const codexText = renderTemplate('CODEX.md', vars);
  assert.ok(!/\{\{[A-Z0-9_]+\}\}/.test(agentsText));
  assert.ok(!/\{\{[A-Z0-9_]+\}\}/.test(codexText));

  writeFile(repo, 'AGENTS.md', agentsText);
  writeFile(repo, 'CODEX.md', codexText);
  writeFile(
    repo,
    '.ai-workflow-kit.json',
    JSON.stringify({ schemaVersion: 1, kitVersion: '0.1.0', mode: 'greenfield', agents: ['codex'], reviewMode: 'none' }, null, 2) + '\n',
  );

  // 验证未安装未启用组件
  assert.ok(!fs.existsSync(path.join(repo, 'scripts', 'sync-skills.mjs')));
  assert.ok(!fs.existsSync(path.join(repo, '.claude')));
  assert.ok(!fs.existsSync(path.join(repo, '.agents', 'skills.json')));

  // 验证 Codex 入口及组合技能依赖均存在
  assert.ok(fs.existsSync(path.join(repo, 'CODEX.md')));
  assert.ok(fs.existsSync(path.join(repo, 'skills/grill-with-docs/SKILL.md')));
  assert.ok(fs.existsSync(path.join(repo, 'skills/grilling/SKILL.md')));
  assert.ok(fs.existsSync(path.join(repo, 'skills/domain-modeling/SKILL.md')));
});
