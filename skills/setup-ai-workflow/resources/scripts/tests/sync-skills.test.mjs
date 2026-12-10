// sync-skills.mjs 单元测试：同步、增量更新、删除、同名未托管保护、显式接管、Git 工作树与干扰目录定位。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { MANIFEST, applySync, findRepoRoot, hashDir, listSkills, planSync, runCli, within } from '../sync-skills.mjs';

function makeTmpDir(prefix = 'sync-skills-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

function initGitRepo(root) {
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: root });
}

test('首次同步、无改动跳过、内容变更更新、仓库删除后清理', () => {
  const dir = makeTmpDir();
  const src = path.join(dir, 'skills');
  const dst = path.join(dir, '.claude', 'skills');
  writeFile(src, 'alpha/SKILL.md', '# alpha v1\n');
  writeFile(src, 'beta/SKILL.md', '# beta v1\n');

  const p1 = planSync(src, dst);
  assert.deepEqual(p1.copy, ['alpha', 'beta']);
  assert.deepEqual(p1.remove, []);
  assert.deepEqual(p1.clash, []);
  applySync(src, dst, p1);

  assert.equal(fs.readFileSync(path.join(dst, 'alpha/SKILL.md'), 'utf8'), '# alpha v1\n');
  assert.ok(fs.existsSync(path.join(dst, MANIFEST)));

  const p2 = planSync(src, dst);
  assert.deepEqual(p2.copy, []);
  assert.deepEqual(p2.remove, []);
  assert.deepEqual(p2.clash, []);

  // 修改 alpha，删除 beta
  writeFile(src, 'alpha/SKILL.md', '# alpha v2\n');
  fs.rmSync(path.join(src, 'beta'), { recursive: true, force: true });
  const p3 = planSync(src, dst);
  assert.deepEqual(p3.copy, ['alpha']);
  assert.deepEqual(p3.remove, ['beta']);
  applySync(src, dst, p3);

  assert.equal(fs.readFileSync(path.join(dst, 'alpha/SKILL.md'), 'utf8'), '# alpha v2\n');
  assert.ok(!fs.existsSync(path.join(dst, 'beta')));
});

test('同名未托管本地技能记入 clash 且保留本地内容不覆盖；--adopt 可显式接管', () => {
  const dir = makeTmpDir();
  const src = path.join(dir, 'skills');
  const dst = path.join(dir, '.claude', 'skills');
  writeFile(src, 'alpha/SKILL.md', '# repo alpha\n');
  writeFile(src, 'beta/SKILL.md', '# repo beta\n');
  // 预置未登记在清单中的同名本地技能 alpha，及独立本地技能 manual-only
  writeFile(dst, 'alpha/SKILL.md', '# local custom alpha\n');
  writeFile(dst, 'manual-only/SKILL.md', '# manual only\n');

  const p1 = planSync(src, dst);
  assert.deepEqual(p1.clash, ['alpha']);
  assert.deepEqual(p1.copy, ['beta']);
  applySync(src, dst, p1);

  // 本地同名技能和独立手工技能均完整保留，且 alpha 未进入托管清单
  assert.equal(fs.readFileSync(path.join(dst, 'alpha/SKILL.md'), 'utf8'), '# local custom alpha\n');
  assert.equal(fs.readFileSync(path.join(dst, 'manual-only/SKILL.md'), 'utf8'), '# manual only\n');
  assert.equal(fs.readFileSync(path.join(dst, 'beta/SKILL.md'), 'utf8'), '# repo beta\n');
  const manifest = JSON.parse(fs.readFileSync(path.join(dst, MANIFEST), 'utf8')).skills;
  assert.ok(!('alpha' in manifest));
  assert.ok('beta' in manifest);

  // --check 在未解决 clash 时返回非零退出码
  initGitRepo(dir);
  assert.equal(runCli(['--check'], path.join(dir, 'scripts')), 1);

  // 显式 --adopt 接管后，alpha 归脚本托管且 --check 返回 0
  assert.equal(runCli(['--adopt', 'alpha'], path.join(dir, 'scripts')), 0);
  assert.equal(fs.readFileSync(path.join(dst, 'alpha/SKILL.md'), 'utf8'), '# repo alpha\n');
  assert.equal(runCli(['--check'], path.join(dir, 'scripts')), 0);
});

test('根目录定位：scripts/ai/ 下存在干扰目录 scripts/skills/ 时仍定位到 Git 根目录', () => {
  const root = makeTmpDir('sync-root-');
  initGitRepo(root);
  writeFile(root, 'skills/gamma/SKILL.md', '# gamma\n');
  // 干扰目录：scripts/skills/
  writeFile(root, 'scripts/skills/decoy/SKILL.md', '# decoy\n');
  const aiScriptsDir = path.join(root, 'scripts', 'ai');
  fs.mkdirSync(aiScriptsDir, { recursive: true });

  assert.equal(fs.realpathSync(findRepoRoot(aiScriptsDir)), fs.realpathSync(root));
  assert.equal(runCli([], aiScriptsDir), 0);
  assert.ok(fs.existsSync(path.join(root, '.claude', 'skills', 'gamma', 'SKILL.md')));
  assert.ok(!fs.existsSync(path.join(root, '.claude', 'skills', 'decoy')));
  assert.equal(runCli(['--check'], aiScriptsDir), 0);
});

test('根目录定位：关联 git worktree（.git 为文件）中正确定位到 worktree 根目录', () => {
  const mainRepo = makeTmpDir('sync-main-');
  const wtRepo = path.join(makeTmpDir('sync-wt-parent-'), 'wt-branch');
  initGitRepo(mainRepo);
  writeFile(mainRepo, 'skills/delta/SKILL.md', '# delta\n');
  writeFile(mainRepo, 'scripts/ai/.keep', '');
  execFileSync('git', ['add', '.'], { cwd: mainRepo });
  execFileSync('git', ['commit', '-qm', 'init'], { cwd: mainRepo });
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'feat-wt', wtRepo], { cwd: mainRepo });

  // 确认 worktree 里的 .git 是文件而非目录
  assert.ok(fs.statSync(path.join(wtRepo, '.git')).isFile());
  const wtScriptsDir = path.join(wtRepo, 'scripts', 'ai');
  assert.equal(fs.realpathSync(findRepoRoot(wtScriptsDir)), fs.realpathSync(wtRepo));
  assert.equal(runCli([], wtScriptsDir), 0);
  assert.ok(fs.existsSync(path.join(wtRepo, '.claude', 'skills', 'delta', 'SKILL.md')));
  assert.ok(!fs.existsSync(path.join(mainRepo, '.claude', 'skills', 'delta', 'SKILL.md')));
});

test('换行符归一化哈希、大小写重名拦截与重叠路径防护', () => {
  const dir = makeTmpDir();
  writeFile(dir, 'a/SKILL.md', 'line1\nline2\n');
  writeFile(dir, 'b/SKILL.md', 'line1\r\nline2\r\n');
  assert.equal(hashDir(path.join(dir, 'a')), hashDir(path.join(dir, 'b')));
  assert.deepEqual(listSkills(dir), ['a', 'b']);
  assert.ok(within('/a/b', '/a/b/c', path.posix));
  assert.ok(!within('/a/b', '/a/bc', path.posix));
  assert.throws(() => planSync(path.join(dir, 'a'), path.join(dir, 'a', 'sub')));
});

test('异常或越界清单中止同步并保护目标目录外文件不被删除', () => {
  const dir = makeTmpDir('sync-manifest-');
  initGitRepo(dir);
  const src = path.join(dir, 'skills');
  const dst = path.join(dir, '.claude', 'skills');
  writeFile(src, 'alpha/SKILL.md', '# alpha\n');
  writeFile(dir, '.claude/precious.txt', 'keep me safe\n');

  // 场景 1：清单包含 ../precious.txt 越界路径
  writeFile(dst, MANIFEST, JSON.stringify({ skills: { '../precious.txt': 'deadbeef' } }));
  assert.throws(() => planSync(src, dst), /非法技能名|越界/);
  assert.equal(runCli([], path.join(dir, 'scripts')), 1);
  assert.equal(fs.readFileSync(path.join(dir, '.claude/precious.txt'), 'utf8'), 'keep me safe\n');

  // 场景 2：清单包含多级子路径 a/b
  writeFile(dst, MANIFEST, JSON.stringify({ skills: { 'a/b': 'deadbeef' } }));
  assert.throws(() => planSync(src, dst), /非法技能名/);

  // 场景 3：清单 JSON 损坏或结构非法
  writeFile(dst, MANIFEST, '{ invalid json');
  assert.throws(() => planSync(src, dst), /JSON 解析失败/);
  writeFile(dst, MANIFEST, JSON.stringify({ skills: ['not-an-object'] }));
  assert.throws(() => planSync(src, dst), /格式无效/);
  assert.equal(fs.readFileSync(path.join(dir, '.claude/precious.txt'), 'utf8'), 'keep me safe\n');
});

test('原型属性同名技能（constructor）按自有键判定：未登记进 clash、接管后正常托管与删除', () => {
  const dir = makeTmpDir('sync-proto-');
  initGitRepo(dir);
  const src = path.join(dir, 'skills');
  const dst = path.join(dir, '.claude', 'skills');
  writeFile(src, 'constructor/SKILL.md', '# repo constructor\n');
  writeFile(dst, 'constructor/SKILL.md', '# local custom constructor\n');

  // 无清单记录时：必须进 clash 且保留本地内容不覆盖
  const p1 = planSync(src, dst);
  assert.deepEqual(p1.clash, ['constructor']);
  assert.deepEqual(p1.copy, []);
  applySync(src, dst, p1);
  assert.equal(fs.readFileSync(path.join(dst, 'constructor/SKILL.md'), 'utf8'), '# local custom constructor\n');
  assert.equal(runCli(['--check'], path.join(dir, 'scripts')), 1);

  // 显式 --adopt 接管后登记进清单，且 --check 返回 0
  assert.equal(runCli(['--adopt', 'constructor'], path.join(dir, 'scripts')), 0);
  assert.equal(fs.readFileSync(path.join(dst, 'constructor/SKILL.md'), 'utf8'), '# repo constructor\n');
  assert.equal(runCli(['--check'], path.join(dir, 'scripts')), 0);

  // 仓库删除 constructor 后，应能正常识别并从目标目录清理
  fs.rmSync(path.join(src, 'constructor'), { recursive: true, force: true });
  const p2 = planSync(src, dst);
  assert.deepEqual(p2.remove, ['constructor']);
  applySync(src, dst, p2);
  assert.ok(!fs.existsSync(path.join(dst, 'constructor')));
});

test('真实路径重叠（Windows junction / symlink）中止同步且绝不删除源技能或外部目录', () => {
  const dir = makeTmpDir('sync-junction-');
  initGitRepo(dir);
  const src = path.join(dir, 'skills');
  const claudeDir = path.join(dir, '.claude');
  const dst = path.join(claudeDir, 'skills');
  writeFile(src, 'alpha/SKILL.md', '# precious source skill\n');
  fs.mkdirSync(claudeDir, { recursive: true });

  // 场景 1：.claude/skills 为指向源 skills/ 的 junction/symlink
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(src, dst, linkType);
  assert.throws(() => planSync(src, dst), /真实路径重叠/);
  assert.throws(() => planSync(src, dst, { adopt: ['alpha'] }), /真实路径重叠/);
  assert.equal(runCli(['--adopt', 'alpha'], path.join(dir, 'scripts')), 1);
  assert.equal(fs.readFileSync(path.join(src, 'alpha/SKILL.md'), 'utf8'), '# precious source skill\n');

  // 场景 2：目标子技能目录本身是 junction 指向外部目录，禁止删除外部目录内容
  fs.unlinkSync(dst);
  fs.mkdirSync(dst, { recursive: true });
  const outside = path.join(dir, 'outside-dir');
  writeFile(outside, 'keep.txt', 'do not delete\n');
  fs.symlinkSync(outside, path.join(dst, 'alpha'), linkType);
  assert.throws(() => planSync(src, dst, { adopt: ['alpha'] }), /越过目标目录边界|符号链接/);
  assert.equal(runCli(['--adopt', 'alpha'], path.join(dir, 'scripts')), 1);
  assert.equal(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8'), 'do not delete\n');
});

test('父目录 .claude 为指向仓外的 Windows junction / symlink 时中止同步且不写入仓外目录', () => {
  const dir = makeTmpDir('sync-parent-junction-');
  const outsideConfig = makeTmpDir('sync-outside-cfg-');
  initGitRepo(dir);
  const src = path.join(dir, 'skills');
  const claudeDir = path.join(dir, '.claude');
  const dst = path.join(claudeDir, 'skills');
  writeFile(src, 'alpha/SKILL.md', '# alpha\n');

  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(outsideConfig, claudeDir, linkType);

  assert.throws(() => planSync(src, dst, { root: dir }), /越过项目根目录边界|符号链接/);
  assert.equal(runCli([], path.join(dir, 'scripts')), 1);
  assert.ok(!fs.existsSync(path.join(outsideConfig, 'skills')), '不得向仓外目录写入任何技能');
});

test('纯大小写重命名技能（notes -> Notes）一次同步即可收敛且不丢失副本', () => {
  const dir = makeTmpDir('sync-case-rename-');
  initGitRepo(dir);
  const src = path.join(dir, 'skills');
  const dst = path.join(dir, '.claude', 'skills');
  const scriptsDir = path.join(dir, 'scripts');
  writeFile(src, 'notes/SKILL.md', '# notes v1\n');

  // 首次同步 notes
  assert.equal(runCli([], scriptsDir), 0);
  assert.equal(runCli(['--check'], scriptsDir), 0);

  // 仅修改源技能大小写：notes -> Notes（两步重命名保证大小写不敏感文件系统准确落盘）
  const tmpRename = path.join(src, 'notes_tmp_rename');
  fs.renameSync(path.join(src, 'notes'), tmpRename);
  fs.renameSync(tmpRename, path.join(src, 'Notes'));

  // 计划应将 Notes 归入 copy、notes 归入 remove，且 clash 为空
  const plan = planSync(src, dst, { root: dir });
  assert.deepEqual(plan.clash, []);
  assert.deepEqual(plan.copy, ['Notes']);
  assert.deepEqual(plan.remove, ['notes']);

  // 一次同步后副本完整保留、磁盘真实目录名为 Notes，且 --check 立即返回 0
  assert.equal(runCli([], scriptsDir), 0);
  assert.ok(fs.readdirSync(dst).includes('Notes'), '磁盘实际目录名应为 Notes');
  assert.equal(fs.readFileSync(path.join(dst, 'Notes', 'SKILL.md'), 'utf8'), '# notes v1\n');
  assert.equal(runCli(['--check'], scriptsDir), 0);
});
