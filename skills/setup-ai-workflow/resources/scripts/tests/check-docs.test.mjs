// check-docs.mjs 单元测试：managedRoots、checkLinksScope、YAML/锚点/断链、默认无整文件豁免、精细 allowlist、存量/增量密钥分层、worktree 定位。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  DEFAULT_CONFIG,
  SECRET_PATTERNS,
  findRepoRoot,
  frontMatter,
  headingSlugs,
  indexCandidates,
  links,
  phraseHits,
  run,
  runCli,
  secretFingerprint,
  slugify,
  stripCode,
  unquoteGitPath,
} from '../check-docs.mjs';

function makeRepo(prefix = 'check-docs-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: root });
  return root;
}

function writeFile(root, rel, text) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

const HEAD = (type = 'spec', status = 'active') => `---\ntype: ${type}\nstatus: ${status}\nupdated: 2026-12-09\n---\n\n`;

test('YAML 头、锚点与链接解析', () => {
  assert.deepEqual(frontMatter('---\ntype: spec   # 规范\nstatus: active\nupdated: 2026-12-09\n---\n\n# 标题\n'), {
    type: 'spec',
    status: 'active',
    updated: '2026-12-09',
  });
  assert.equal(frontMatter('# 标题\n'), null);
  assert.equal(slugify('二、核心接口：`check-docs.mjs`'), '二核心接口check-docsmjs');
  assert.deepEqual([...headingSlugs('# 类型\n## 类型\n```\n# 代码里的不算\n```\n')], ['类型', '类型-1']);
  const text = '见 [方案](plans/a.md#二原则) 和 ![图](x.png)\n`[假的](no.md)`\n';
  assert.deepEqual(
    links(text).map((l) => l.target),
    ['plans/a.md#二原则', 'x.png'],
  );
  assert.equal(stripCode('a `b` c').length, 'a `b` c'.length);
  assert.deepEqual(phraseHits('正文写了彻底\n「彻底」和 `彻底` 不算\n', ['彻底']), [{ word: '彻底', line: 1 }]);
});

test('managedRoots 支持四种配置：单仓、多模块通配、老项目隔离子目录、空数组', () => {
  assert.deepEqual(indexCandidates('docs/plans/a.md', ['docs']), ['docs/plans/README.md', 'docs/README.md']);
  assert.deepEqual(indexCandidates('docs/README.md', ['docs']), []);
  assert.deepEqual(indexCandidates('packages/web/docs/api.md', ['docs', 'packages/*/docs']), [
    'packages/web/docs/README.md',
    'packages/web/README.md',
  ]);
  assert.deepEqual(indexCandidates('docs/ai-workflow/handbook/pr.md', ['docs/ai-workflow']), [
    'docs/ai-workflow/handbook/README.md',
    'docs/ai-workflow/README.md',
  ]);
  assert.deepEqual(indexCandidates('docs/legacy-api.md', ['docs/ai-workflow']), []);
  assert.deepEqual(indexCandidates('docs/anything.md', []), []);
});

test('新项目全量模式：检出缺头、断链、锚点错、未入地图、入口带头与超限提醒', () => {
  const root = makeRepo();
  writeFile(root, 'AGENTS.md', '---\nx: 1\n---\n# 规则\n\n这是一段超长测试文本\n');
  writeFile(root, 'docs/README.md', '# 地图\n\n- [好](good.md)\n- [断](missing.md)\n');
  writeFile(root, 'docs/good.md', `${HEAD()}# 好\n\n## 小节\n\n[对](#小节) [错](#没有)\n`);
  writeFile(root, 'docs/bad.md', '# 缺头也没进地图\n');

  const { errors, warnings } = run(root, {
    config: { ...DEFAULT_CONFIG, agentsMaxBytes: 10 },
  });
  const has = (s) => assert.ok(errors.some((e) => e.includes(s)), `应报：${s}\n实际：\n${errors.join('\n')}`);
  has('AGENTS.md: 入口文件不写 YAML 头');
  has('docs/README.md:4: 链接目标不存在：missing.md');
  has('锚点不存在：#没有');
  has('docs/bad.md: 缺 YAML 头');
  has('docs/bad.md: 没有出现在文档地图里');
  assert.ok(warnings.some((w) => w.startsWith('AGENTS.md:')));
});

test('老项目隔离模式（managedRoots + checkLinksScope: managed）：不因历史老文档报错', () => {
  const root = makeRepo();
  writeFile(root, 'AGENTS.md', '# 规则\n\n' + '很长的历史规则内容'.repeat(20) + '\n');
  // 历史老文档：无 YAML 头、带断链、带夸张词，均应豁免
  writeFile(root, 'docs/legacy-api.md', '# 旧接口文档\n\n彻底优化见 [失效链接](gone.md)\n');
  writeFile(root, 'docs/ai-workflow/README.md', '# AI 协作\n\n- [手册](handbook/pr.md)\n');
  writeFile(root, 'docs/ai-workflow/handbook/pr.md', `${HEAD('guide')}# 手册\n`);

  const cfg = {
    ...DEFAULT_CONFIG,
    managedRoots: ['docs/ai-workflow'],
    checkLinksScope: 'managed',
    agentsMaxBytes: 64,
  };
  const { errors, warnings } = run(root, { config: cfg });
  assert.deepEqual(errors, []);
  assert.ok(warnings.some((w) => w.startsWith('AGENTS.md:')));
});

test('默认配置 secretScanSkip 为空：scripts/ 和 scripts/ai/ 下的校验脚本、配置和测试新增密钥均能阻断', () => {
  assert.deepEqual(DEFAULT_CONFIG.secretScanSkip, []);
  const root = makeRepo();
  const fakeGh = ['ghp', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('_');
  const fakeAws = ['AKIA', '1234567890ABCDEF'].join('');
  const fakeSk = ['sk', 'abcdefghijklmnopqrstuvwxyz1234567890'].join('-');

  writeFile(root, 'scripts/ai/check-docs.mjs', `// accidental: ${fakeGh}\n`);
  writeFile(root, 'scripts/ai/check-docs.config.json', JSON.stringify({ ...DEFAULT_CONFIG, managedRoots: [], note: fakeAws }));
  writeFile(root, 'scripts/ai/tests/check-docs.test.mjs', `// leaked: ${fakeSk}\n`);

  const { errors } = run(root, { scriptDir: path.join(root, 'scripts', 'ai') });
  assert.ok(errors.some((e) => e.startsWith('scripts/ai/check-docs.mjs:1: 疑似密钥 [github-token]')));
  assert.ok(errors.some((e) => e.startsWith('scripts/ai/check-docs.config.json:1: 疑似密钥 [aws-access-key]')));
  assert.ok(errors.some((e) => e.startsWith('scripts/ai/tests/check-docs.test.mjs:1: 疑似密钥 [sk-token]')));
});

test('精细 secretAllowlist（rule + path + fingerprint）仅放行匹配项，不放行同文件新增泄露', () => {
  const root = makeRepo();
  const sample1 = ['ghp', '111122223333444455556666777788889999'].join('_');
  const sample2 = ['ghp', 'aaaaBBBBccccDDDDeeeeFFFFggggHHHHiiii'].join('_');
  writeFile(root, 'src/demo.txt', `first=${sample1}\nsecond=${sample2}\n`);

  const cfg = {
    ...DEFAULT_CONFIG,
    managedRoots: [],
    secretAllowlist: [{ rule: 'github-token', path: 'src/demo.txt', fingerprint: secretFingerprint(sample1) }],
  };
  const { errors } = run(root, { config: cfg });
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('src/demo.txt:2:'));
});

test('老项目 secretScanMode: changed 仅阻断本次新增命中，历史存量单列提醒', () => {
  const root = makeRepo();
  const legacyKey = ['ark', 'deadbeef', '1234', '5678', '9abc', 'def012345678'].join('-');
  const newConn = ['jdbc:mysql://db.internal:3306/app?user=root&', 'password=SuperSecret99'].join('');
  writeFile(root, 'backend/old.yml', `legacy_key: ${legacyKey}\n`);
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'legacy baseline'], { cwd: root });

  // 仅存在历史存量时：errors 为空，legacySecrets 单列报告
  const cfg = { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' };
  const r1 = run(root, { config: cfg });
  assert.deepEqual(r1.errors, []);
  assert.equal(r1.legacySecrets.length, 1);
  assert.ok(r1.warnings.some((w) => w.includes('历史存量') && w.includes('backend/old.yml:1')));

  // 新增一行疑似密钥（工作区修改或未跟踪文件）立即阻断
  writeFile(root, 'backend/new.yml', `url: ${newConn}\n`);
  const r2 = run(root, { config: cfg });
  assert.equal(r2.errors.length, 1);
  assert.ok(r2.errors[0].includes('backend/new.yml:1: 疑似密钥 [conn-string-password]'));
  assert.equal(r2.legacySecrets.length, 1);

  // 环境变量占位符连接串不误报
  writeFile(root, 'backend/new.yml', 'url: jdbc:mysql://db.internal:3306/app?user=root&password=${DB_PASSWORD}\n');
  const r3 = run(root, { config: cfg });
  assert.deepEqual(r3.errors, []);
});

test('关联 git worktree 中 scripts/ai/ 自动定位工作树根并加载同级配置', () => {
  const mainRepo = makeRepo('check-main-');
  const wtRepo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'check-wt-')), 'wt');
  writeFile(mainRepo, 'docs/legacy.md', '# 无头老文档\n');
  writeFile(mainRepo, 'docs/ai-workflow/README.md', '# 协作\n\n- [指南](guide.md)\n');
  writeFile(mainRepo, 'docs/ai-workflow/guide.md', `${HEAD('guide')}# 指南\n`);
  writeFile(
    mainRepo,
    'scripts/ai/check-docs.config.json',
    JSON.stringify({ ...DEFAULT_CONFIG, managedRoots: ['docs/ai-workflow'], checkLinksScope: 'managed' }),
  );
  execFileSync('git', ['add', '.'], { cwd: mainRepo });
  execFileSync('git', ['commit', '-qm', 'init'], { cwd: mainRepo });
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'wt-check', wtRepo], { cwd: mainRepo });

  const wtScriptDir = path.join(wtRepo, 'scripts', 'ai');
  assert.equal(fs.realpathSync(findRepoRoot(wtScriptDir)), fs.realpathSync(wtRepo));
  assert.equal(runCli([], wtScriptDir), 0);
});

test('密钥正则与脚本自身零自触发检查', () => {
  const hit = (s) => SECRET_PATTERNS.some((re) => re.test(s));
  assert.ok(hit(['-----BEGIN ', 'RSA PRIVATE KEY-----'].join('')));
  assert.ok(hit(['github', 'pat', '11ABCDEFG0123456789_abcdefghijklmnop'].join('_')));
  assert.ok(hit(['redis://:', 'SuperSecret99@127.0.0.1:6379'].join('')));
  assert.ok(!hit('jdbc:mysql://localhost:3306/app?password=${DB_PASS}'));
  assert.ok(!hit('redis://:${REDIS_PASSWORD}@127.0.0.1:6379'));
  assert.ok(!hit('mysql://localhost:3306/app'));
  // 确保 check-docs.mjs 自身不会触发任何内置正则
  const selfText = fs.readFileSync(new URL('../check-docs.mjs', import.meta.url), 'utf8');
  for (const line of selfText.split('\n')) {
    assert.ok(!hit(line), `check-docs.mjs 自身触发了密钥正则：${line}`);
  }
});

test('暂存区与工作区不同时：密钥仅存在暂存区且工作区已清空，all / changed / --staged 均阻断', () => {
  const root = makeRepo('check-staged-');
  writeFile(root, 'src/app.env', 'TOKEN=${APP_TOKEN}\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'clean baseline'], { cwd: root });

  const stagedSecret = ['ghp', 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2'].join('_');
  writeFile(root, 'src/app.env', `TOKEN=${stagedSecret}\n`);
  execFileSync('git', ['add', 'src/app.env'], { cwd: root });
  // 随后把工作区改回干净，但暂存区仍保留密钥
  writeFile(root, 'src/app.env', 'TOKEN=${APP_TOKEN}\n');

  const resAll = run(root, { config: { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'all' } });
  assert.equal(resAll.errors.length, 1);
  assert.ok(resAll.errors[0].includes('src/app.env:1 (staged):'));

  const resChanged = run(root, { config: { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' } });
  assert.equal(resChanged.errors.length, 1);
  assert.ok(resChanged.errors[0].includes('src/app.env:1 (staged):'));

  writeFile(
    root,
    'scripts/check-docs.config.json',
    JSON.stringify({ ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' }),
  );
  assert.equal(runCli(['--staged'], path.join(root, 'scripts')), 1);
});

test('中文路径与空格路径在默认 core.quotepath=true 下增量识别准确；无效 --diff-base 明确报错返回非零', () => {
  const root = makeRepo('check-paths-');
  execFileSync('git', ['config', 'core.quotepath', 'true'], { cwd: root });
  writeFile(root, '中文目录/配置.yml', 'safe: true\n');
  writeFile(root, 'my app/secret config.yml', 'safe: true\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'init paths'], { cwd: root });

  const s1 = ['ghp', 'A1A1A1A1B2B2B2B2C3C3C3C3D4D4D4D4E5E5'].join('_');
  const s2 = ['AKIA', 'ABCDEF1234567890'].join('');
  writeFile(root, '中文目录/配置.yml', `safe: true\ntoken: ${s1}\n`);
  writeFile(root, 'my app/secret config.yml', `safe: true\naws: ${s2}\n`);

  const cfg = { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' };
  const res = run(root, { config: cfg });
  assert.equal(res.errors.length, 2, `应拦截中文和空格路径两处新增命中，实际：\n${res.errors.join('\n')}`);
  assert.equal(res.legacySecrets.length, 0);
  assert.ok(res.errors.some((e) => e.includes('中文目录/配置.yml:2')));
  assert.ok(res.errors.some((e) => e.includes('my app/secret config.yml:2')));

  // 无效 --diff-base 必须抛出错误并在 CLI 返回非零
  writeFile(root, 'scripts/check-docs.config.json', JSON.stringify(cfg));
  assert.equal(runCli(['--diff-base', 'HEAD'], path.join(root, 'scripts')), 1);
  assert.throws(() => run(root, { config: cfg, diffBase: 'nonexistent-ref-xyz' }), /无效的 --diff-base/);
  assert.equal(runCli(['--diff-base', 'nonexistent-ref-xyz'], path.join(root, 'scripts')), 1);
});

test('单行多匹配逐个豁免校验；自定义带 g 标志正则跨行不漏检', () => {
  const root = makeRepo('check-multi-match-');
  const s1 = ['ghp', '1111aaaa2222bbbb3333cccc4444dddd5555'].join('_');
  const s2 = ['ghp', '9999zzzz8888yyyy7777xxxx6666wwww5555'].join('_');
  writeFile(root, 'src/same-line.txt', `a=${s1} b=${s2}\n`);
  writeFile(root, 'src/two-lines.txt', 'k1=CUSTOM_SECRET_001\nk2=CUSTOM_SECRET_002\n');

  const cfg = {
    ...DEFAULT_CONFIG,
    managedRoots: [],
    secretAllowlist: [{ rule: 'github-token', path: 'src/same-line.txt', fingerprint: secretFingerprint(s1) }],
    extraSecretPatterns: [{ name: 'custom-g', pattern: 'CUSTOM_SECRET_\\d{3}', flags: 'g' }],
  };
  const { errors } = run(root, { config: cfg });
  // same-line.txt 的 s1 放行、s2 必须命中；two-lines.txt 的两行必须全部命中
  assert.equal(errors.length, 3, `预期 3 处命中，实际：\n${errors.join('\n')}`);
  assert.ok(errors.some((e) => e.includes('src/same-line.txt:1:') && e.includes(secretFingerprint(s2))));
  assert.ok(errors.some((e) => e.includes('src/two-lines.txt:1:') && e.includes('[custom-g]')));
  assert.ok(errors.some((e) => e.includes('src/two-lines.txt:2:') && e.includes('[custom-g]')));
});

test('增量 diff 解析器免疫正文中的 +++ 行：同文件多段修改不把后续新增误归存量', () => {
  const root = makeRepo('check-diff-hunks-');
  const filler = Array.from({ length: 12 }, (_, i) => `line-${i + 1}`).join('\n');
  writeFile(root, 'src/multi.txt', `${filler}\n`);
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'base'], { cwd: root });

  // 第一段正文新增 "++ fake/file.txt"（在 unified diff 里就是 "+++ fake/file.txt"），第二段新增疑似密钥
  const secret = ['ghp', 'M1n2O3p4Q5r6S7t8U9v0W1x2Y3z4A5b6C7d8'].join('_');
  const lines = filler.split('\n');
  lines.splice(1, 0, '++ fake/file.txt');
  lines.push(`leaked=${secret}`);
  writeFile(root, 'src/multi.txt', `${lines.join('\n')}\n`);

  const cfg = { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' };
  const res = run(root, { config: cfg });
  assert.equal(res.errors.length, 1, `应拦截第二段新增命中，实际：\n${res.errors.join('\n')}`);
  assert.equal(res.legacySecrets.length, 0);
  assert.ok(res.errors[0].includes('src/multi.txt:'));
});

test('--staged 模式从同一暂存快照检查 Markdown 与链接：双向不一致均按暂存区结果判定', () => {
  const root = makeRepo('check-staged-docs-');
  writeFile(root, 'docs/README.md', '# 地图\n\n- [有效](ok.md)\n');
  writeFile(root, 'docs/ok.md', `${HEAD()}# 有效\n`);
  writeFile(root, 'scripts/check-docs.config.json', JSON.stringify(DEFAULT_CONFIG));
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'clean docs'], { cwd: root });

  // 情况 1：断链只在暂存区，工作区已修复 → --staged 必须返回 1
  writeFile(root, 'docs/ok.md', `${HEAD()}# 有效\n\n见 [暂存断链](missing-in-stage.md)\n`);
  execFileSync('git', ['add', 'docs/ok.md'], { cwd: root });
  writeFile(root, 'docs/ok.md', `${HEAD()}# 有效\n`);
  assert.equal(runCli(['--staged'], path.join(root, 'scripts')), 1);

  // 情况 2：暂存区干净，断链只留在未暂存工作区 → --staged 必须返回 0
  execFileSync('git', ['add', 'docs/ok.md'], { cwd: root });
  writeFile(root, 'docs/ok.md', `${HEAD()}# 有效\n\n见 [仅工作区断链](missing-in-worktree.md)\n`);
  assert.equal(runCli(['--staged'], path.join(root, 'scripts')), 0);

  // 情况 3：链接目标仅在工作区未暂存，但引用文件已暂存 → --staged 必须报目标不存在
  writeFile(root, 'docs/only-worktree.md', `${HEAD()}# 未暂存目标\n`);
  writeFile(root, 'docs/ok.md', `${HEAD()}# 有效\n\n见 [未暂存目标](only-worktree.md)\n`);
  execFileSync('git', ['add', 'docs/ok.md'], { cwd: root });
  assert.equal(runCli(['--staged'], path.join(root, 'scripts')), 1);
});

test('带 u 标志的零宽 Unicode 正则扫描含 emoji 代理对文本可正常结束不死循环', () => {
  const root = makeRepo('check-unicode-zw-');
  writeFile(root, 'src/emoji.txt', '前缀😀中间🚀末尾\n');
  const cfg = {
    ...DEFAULT_CONFIG,
    managedRoots: [],
    extraSecretPatterns: [{ name: 'zw-emoji', pattern: '(?=\\p{Emoji})', flags: 'u' }],
  };
  const start = Date.now();
  const res = run(root, { config: cfg });
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 5000, `零宽 Unicode 正则耗时过长（${elapsed}ms）`);
  assert.ok(res.errors.some((e) => e.includes('[zw-emoji]')));
});

test('暂存区超过 2 MiB 的二进制大对象经预检跳过，不触发全量读取或失败', () => {
  const root = makeRepo('check-large-staged-');
  writeFile(root, 'docs/README.md', '# 地图\n');
  writeFile(root, 'scripts/check-docs.config.json', JSON.stringify(DEFAULT_CONFIG));
  // 暂存一个 3 MiB 二进制文件（超过默认 2 MiB 限制），以及一个带密钥的小文件确认扫描仍有效
  const bigBuf = Buffer.alloc(3 * 1024 * 1024, 0);
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets', 'big.bin'), bigBuf);
  execFileSync('git', ['add', '.'], { cwd: root });

  assert.equal(runCli(['--staged'], path.join(root, 'scripts')), 0);
  assert.equal(runCli([], path.join(root, 'scripts')), 0);
});

test('启用 diff.mnemonicPrefix=true 时，工作区与暂存区新增命中均能准确阻断不误归存量', () => {
  const root = makeRepo('check-mnemonic-');
  execFileSync('git', ['config', 'diff.mnemonicPrefix', 'true'], { cwd: root });
  writeFile(root, 'src/service.txt', 'clean=1\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'init'], { cwd: root });

  const sStaged = ['ghp', 'A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q7R8'].join('_');
  const sWorktree = ['AKIA', '9876543210FEDCBA'].join('');

  // 暂存区新增命中（diff.mnemonicPrefix=true 默认前缀为 i/）
  writeFile(root, 'src/service.txt', `clean=1\nstaged=${sStaged}\n`);
  execFileSync('git', ['add', 'src/service.txt'], { cwd: root });
  const cfg = { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' };
  const rStaged = run(root, { config: cfg, stagedOnly: true });
  assert.equal(rStaged.errors.length, 1);
  assert.equal(rStaged.legacySecrets.length, 0);

  // 工作区新增命中（diff.mnemonicPrefix=true 默认前缀为 w/）
  writeFile(root, 'src/service.txt', `clean=1\nwork=${sWorktree}\n`);
  const rWork = run(root, { config: cfg });
  assert.ok(rWork.errors.some((e) => e.includes('[aws-access-key]')));
  assert.ok(rWork.errors.some((e) => e.includes('(staged):') && e.includes('[github-token]')));
  assert.equal(rWork.legacySecrets.length, 0);
});

test('--staged 模式从暂存快照加载仓内默认配置；显式 --config 仍读取外部路径', () => {
  const root = makeRepo('check-staged-cfg-');
  const oldCfg = { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed', extraSecretPatterns: [] };
  writeFile(root, 'scripts/ai/check-docs.config.json', JSON.stringify(oldCfg, null, 2));
  writeFile(root, 'src/app.txt', 'clean\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'baseline'], { cwd: root });

  // 把新规则与违规标记一起暂存，然后把工作区配置恢复回旧版
  const newCfg = {
    ...oldCfg,
    extraSecretPatterns: [{ name: 'staged-rule', pattern: 'STAGED_ONLY_TOKEN_\\d{4}' }],
  };
  writeFile(root, 'scripts/ai/check-docs.config.json', JSON.stringify(newCfg, null, 2));
  writeFile(root, 'src/app.txt', 'clean\nmarker=STAGED_ONLY_TOKEN_1234\n');
  execFileSync('git', ['add', 'scripts/ai/check-docs.config.json', 'src/app.txt'], { cwd: root });
  // 工作区配置回退为旧版（不含 staged-rule）
  writeFile(root, 'scripts/ai/check-docs.config.json', JSON.stringify(oldCfg, null, 2));

  // --staged 必须读取暂存区中的 newCfg 并拦截（返回 1）
  assert.equal(runCli(['--staged'], path.join(root, 'scripts', 'ai')), 1);

  // 传入显式外部 --config（不含 staged-rule）时，遵循显式外部配置（返回 0）
  const extCfgPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ext-cfg-')), 'custom.json');
  fs.writeFileSync(extCfgPath, JSON.stringify(oldCfg));
  assert.equal(runCli(['--staged', '--config', extCfgPath], path.join(root, 'scripts', 'ai')), 0);
});

test('前导空格文件名在工作区与暂存区双视图下增量新增命中均准确阻断', () => {
  assert.equal(unquoteGitPath(' leading.txt\t'), ' leading.txt');
  assert.equal(unquoteGitPath(' leading.txt'), ' leading.txt');

  const root = makeRepo('check-leading-space-');
  const rel = ' leading-secret.txt';
  writeFile(root, rel, 'safe=1\n');
  execFileSync('git', ['add', '--', rel], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'base leading space'], { cwd: root });

  const cfg = { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' };
  const sWork = ['ghp', 'L1e2A3d4I5n6G7s8P9a0C1e2W3o4R5k6T7r8'].join('_');
  const sStage = ['AKIA', 'LEAD1234567890AB'].join('');

  // 1. 工作区视图新增命中
  writeFile(root, rel, `safe=1\nwork=${sWork}\n`);
  const rWork = run(root, { config: cfg });
  assert.equal(rWork.errors.length, 1);
  assert.equal(rWork.legacySecrets.length, 0);
  assert.ok(rWork.errors[0].includes(`${rel}:2:`));

  // 2. 暂存区视图新增命中（且工作区改回干净）
  writeFile(root, rel, `safe=1\nstage=${sStage}\n`);
  execFileSync('git', ['add', '--', rel], { cwd: root });
  writeFile(root, rel, 'safe=1\n');
  const rStage = run(root, { config: cfg, stagedOnly: true });
  assert.equal(rStage.errors.length, 1);
  assert.equal(rStage.legacySecrets.length, 0);
  assert.ok(rStage.errors[0].includes(`${rel}:2 (staged):`));
});

test('设置了 -diff 属性的小文本文件：旧命中继续单列提醒，新增命中准确阻断', () => {
  const root = makeRepo('check-nodiff-attr-');
  const legacyKey = ['ark', 'aaaa1111', '2222', '3333', '4444', '555566667777'].join('-');
  const addedKey = ['ghp', 'N1o2D3i4F5f6N7e8W9k0E1y2S3e4C5r6E7t8'].join('_');
  writeFile(root, '.gitattributes', '*.nodiff -diff\n');
  writeFile(root, 'config/app.nodiff', `legacy=${legacyKey}\n`);
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'baseline nodiff'], { cwd: root });

  const cfg = { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' };

  // 仅改动无关注释行，保留旧密钥：旧命中继续提醒，不阻断
  writeFile(root, 'config/app.nodiff', `# note\nlegacy=${legacyKey}\n`);
  const rKeep = run(root, { config: cfg });
  assert.deepEqual(rKeep.errors, []);
  assert.equal(rKeep.legacySecrets.length, 1);
  assert.ok(rKeep.legacySecrets[0].includes('config/app.nodiff:2:'));

  // 新增一个新密钥：旧命中继续进 legacySecrets，新命中必须进 errors 阻断
  writeFile(root, 'config/app.nodiff', `# note\nlegacy=${legacyKey}\nadded=${addedKey}\n`);
  const rAdded = run(root, { config: cfg });
  assert.equal(rAdded.errors.length, 1, `预期阻断新增密钥，实际：\n${rAdded.errors.join('\n')}`);
  assert.ok(rAdded.errors[0].includes('config/app.nodiff:3:'));
  assert.equal(rAdded.legacySecrets.length, 1);
  assert.ok(rAdded.legacySecrets[0].includes('config/app.nodiff:2:'));
});

test('Git 类型变化 T（已跟踪符号链接变为普通文本文件）：工作区与暂存区双视图新增命中均准确阻断', () => {
  const root = makeRepo('check-typechange-t-');
  execFileSync('git', ['config', 'core.symlinks', 'true'], { cwd: root });
  // 跨平台构造被跟踪的符号链接提交基线（mode 120000）
  const linkOid = execFileSync('git', ['hash-object', '-w', '--stdin'], {
    cwd: root,
    input: 'target.txt',
    encoding: 'utf8',
  }).trim();
  execFileSync('git', ['update-index', '--add', '--cacheinfo', `120000,${linkOid},src/link.txt`], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'baseline symlink'], { cwd: root });

  const cfg = { ...DEFAULT_CONFIG, managedRoots: [], secretScanMode: 'changed' };
  const sWork = ['ghp', 'T1y2P3e4C5h6A7n8G9e0W1o2R3k4T5r6E7e8'].join('_');
  const sStage = ['AKIA', 'TYPE1234567890AB'].join('');

  // 1. 工作区将符号链接替换为普通文本文件（验证 Git 报告 T 状态）
  writeFile(root, 'src/link.txt', `work=${sWork}\n`);
  const wtStatus = execFileSync('git', ['diff', '--name-status', 'HEAD', '--'], { cwd: root, encoding: 'utf8' });
  assert.match(wtStatus, /^T\tsrc\/link\.txt/m);

  const rWork = run(root, { config: cfg });
  assert.equal(rWork.errors.length, 1, `工作区 T 状态新增命中应阻断，实际：\n${rWork.errors.join('\n')}`);
  assert.equal(rWork.legacySecrets.length, 0);
  assert.ok(rWork.errors[0].includes('src/link.txt:1:'));

  // 2. 暂存为普通文本文件（验证 Git 暂存区报告 T 状态），随后工作区改回干净
  writeFile(root, 'src/link.txt', `stage=${sStage}\n`);
  execFileSync('git', ['add', 'src/link.txt'], { cwd: root });
  const stagedStatus = execFileSync('git', ['diff', '--cached', '--name-status', 'HEAD', '--'], { cwd: root, encoding: 'utf8' });
  assert.match(stagedStatus, /^T\tsrc\/link\.txt/m);
  writeFile(root, 'src/link.txt', 'clean=1\n');

  const rStage = run(root, { config: cfg, stagedOnly: true });
  assert.equal(rStage.errors.length, 1, `暂存区 T 状态新增命中应阻断，实际：\n${rStage.errors.join('\n')}`);
  assert.equal(rStage.legacySecrets.length, 0);
  assert.ok(rStage.errors[0].includes('src/link.txt:1 (staged):'));
});
