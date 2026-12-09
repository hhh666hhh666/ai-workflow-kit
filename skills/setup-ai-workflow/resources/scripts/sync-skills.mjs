#!/usr/bin/env node
/**
 * 将仓库 skills/ 下的技能同步到 Claude Code 项目级目录 .claude/skills/（该目录不进仓库）。
 * Antigravity 通过 .agents/skills.json 直接读取 skills/；Codex 按需直接读取 skills/<名>/SKILL.md。
 *
 * 用法：
 *   node <scriptsDir>/sync-skills.mjs                    同步技能（保留同名未托管本地技能）
 *   node <scriptsDir>/sync-skills.mjs --check            仅校验一致性，有待同步/删除/冲突时返回退出码 1
 *   node <scriptsDir>/sync-skills.mjs --adopt <技能名>   显式接管同名本地技能（可多次指定）
 *   node <scriptsDir>/sync-skills.mjs --root <目录>      非 Git 目录下显式指定仓库根目录
 *
 * 目标目录内的 .repo-skills.json 记录本脚本托管的技能及内容 SHA-256：
 * - 仅更新、删除已托管的合法单层技能目录；
 * - 遇到同名但未登记在 .repo-skills.json 中的本地技能时，记入 clash 并保留本地内容不覆盖；
 * - 发现清单损坏、格式非法或路径越界时中止同步并报错。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MANIFEST = '.repo-skills.json';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

/** 优先以 Git 工作树根目录定位（兼容关联 worktree 的 .git 文件，不被 scripts/skills/ 误导）。 */
export function findRepoRoot(startDir = SCRIPT_DIR, explicitRoot = null) {
  if (explicitRoot) return path.resolve(explicitRoot);
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: startDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (out) return path.resolve(out);
  } catch {
    // 非 Git 目录时回退到脚本上级目录
  }
  return path.resolve(startDir, '..');
}

/** 校验技能名必须是合法的单层目录名，不含路径分隔符、相对跳转或控制字符。 */
export function isSafeSkillName(name) {
  if (typeof name !== 'string' || !name.length) return false;
  if (name === '.' || name === '..' || name === MANIFEST) return false;
  if (/[\\/\0\r\n]/.test(name)) return false;
  if (/[\x00-\x1f]/.test(name)) return false;
  if (path.basename(name) !== name || path.posix.basename(name) !== name) return false;
  return true;
}

/** 校验目标技能路径严格落在 target 直接子目录内，防止清单篡改导致越界写入或递归删除。 */
export function resolveSafeSkillPath(target, name) {
  if (!isSafeSkillName(name)) {
    throw new Error(`非法技能名（仅允许单层目录名）：${JSON.stringify(name)}`);
  }
  const base = path.resolve(target);
  const dest = path.resolve(base, name);
  if (dest === base || !within(base, dest) || path.dirname(dest) !== base) {
    throw new Error(`技能目标路径越界：${name} -> ${dest}`);
  }
  return dest;
}

/** 源目录下含 SKILL.md 的子目录；按小写查重（兼容大小写不敏感文件系统）。 */
export function listSkills(source) {
  if (!fs.existsSync(source)) return [];
  const names = fs
    .readdirSync(source, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(source, d.name, 'SKILL.md')))
    .map((d) => d.name)
    .sort();
  const seen = new Map();
  for (const n of names) {
    if (!isSafeSkillName(n)) throw new Error(`源目录包含非法技能名：${JSON.stringify(n)}`);
    const key = n.toLowerCase();
    if (seen.has(key)) throw new Error(`技能名仅差大小写：${seen.get(key)}、${n}`);
    seen.set(key, n);
  }
  return names;
}

function filesOf(dir, base = dir) {
  const out = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...filesOf(p, base));
    else if (d.isFile()) out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.sort();
}

/** 目录内容哈希：路径统一用 /，文本换行统一成 \n；含 NUL 字节按二进制原样计算。 */
export function hashDir(dir) {
  const h = createHash('sha256');
  for (const rel of filesOf(dir)) {
    const buf = fs.readFileSync(path.join(dir, rel));
    const data = buf.includes(0) ? buf : buf.toString('utf8').replace(/\r\n/g, '\n');
    h.update(rel).update('\0').update(data).update('\0');
  }
  return h.digest('hex');
}

/**
 * 严格读取并验证 .repo-skills.json 清单：
 * - 文件不存在时返回空无原型字典（Object.create(null)）；
 * - JSON 损坏、结构非法、包含不安全技能名或越界路径时抛出明确错误并中止同步。
 */
export function readManifest(target) {
  const manifestPath = path.join(target, MANIFEST);
  if (!fs.existsSync(manifestPath)) return Object.create(null);

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    throw new Error(`清单 ${MANIFEST} JSON 解析失败：${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`清单 ${MANIFEST} 格式无效：根节点必须是对象`);
  }
  const rawSkills = parsed.skills;
  if (!rawSkills || typeof rawSkills !== 'object' || Array.isArray(rawSkills)) {
    throw new Error(`清单 ${MANIFEST} 格式无效：skills 字段必须是对象`);
  }

  const clean = Object.create(null);
  for (const [name, hash] of Object.entries(rawSkills)) {
    resolveSafeSkillPath(target, name);
    if (typeof hash !== 'string' || !hash.length) {
      throw new Error(`清单 ${MANIFEST} 记录无效：技能 ${JSON.stringify(name)} 缺少合法哈希`);
    }
    clean[name] = hash;
  }
  return clean;
}

/** 删除目录；Windows 文件锁或只读属性时自动重试。 */
function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (err) {
    if (err.code !== 'EPERM' && err.code !== 'EACCES') throw err;
    for (const rel of filesOf(dir)) fs.chmodSync(path.join(dir, rel), 0o666);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/** b 等于 a 或在 a 里面。不同盘符时 path.relative 返回绝对路径，视为不在里面。 */
export function within(a, b, p = path) {
  const rel = p.relative(a, b);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${p.sep}`) && !p.isAbsolute(rel));
}

/**
 * 计算同步计划（清单与哈希映射均使用无原型对象 + Object.hasOwn，避免 constructor 等原型键误判）：
 * - copy：需要新建、更新或显式接管（adopt）的技能；
 * - remove：仓库已移除但仍在清单中托管的旧技能；
 * - clash：与仓库技能同名、但未登记在清单中的本地技能（保留本地内容，不自动覆盖）；
 * - adopted：本次通过 options.adopt 显式接管的同名本地技能。
 */
export function planSync(source, target, options = {}) {
  if (within(source, target) || within(target, source)) throw new Error(`目标目录与源目录重叠：${target}`);
  const adoptList = options.adopt ?? [];
  for (const name of adoptList) resolveSafeSkillPath(target, name);
  const adoptSet = new Set(adoptList);

  const manifest = readManifest(target);
  const skills = listSkills(source);
  const hashes = Object.create(null);
  for (const n of skills) {
    resolveSafeSkillPath(target, n);
    hashes[n] = hashDir(path.join(source, n));
  }

  const copy = [];
  const clash = [];
  const adopted = [];
  for (const n of skills) {
    const dest = resolveSafeSkillPath(target, n);
    if (!fs.existsSync(dest)) {
      copy.push(n);
    } else if (!Object.hasOwn(manifest, n)) {
      if (adoptSet.has(n)) {
        adopted.push(n);
        copy.push(n);
      } else {
        clash.push(n);
      }
    } else if (manifest[n] !== hashes[n] || hashDir(dest) !== hashes[n]) {
      copy.push(n);
    }
  }
  const remove = Object.keys(manifest).filter((n) => !Object.hasOwn(hashes, n));
  return { copy, remove, clash, adopted, hashes };
}

export function applySync(source, target, plan) {
  // 执行删除与复制前再次校验所有目标路径边界
  const targetsToRemove = [...plan.copy, ...plan.remove].map((n) => resolveSafeSkillPath(target, n));
  const copyPairs = plan.copy.map((n) => [path.join(source, n), resolveSafeSkillPath(target, n)]);

  fs.mkdirSync(target, { recursive: true });
  for (const dest of targetsToRemove) removeDir(dest);
  for (const [srcDir, destDir] of copyPairs) fs.cpSync(srcDir, destDir, { recursive: true });

  const clashSet = new Set(plan.clash);
  const managed = Object.create(null);
  for (const n of Object.keys(plan.hashes)) {
    if (!clashSet.has(n)) managed[n] = plan.hashes[n];
  }
  fs.writeFileSync(path.join(target, MANIFEST), `${JSON.stringify({ skills: managed }, null, 2)}\n`);
}

function parseArgs(argv) {
  const args = { check: false, adopt: [], root: null, skillsDir: 'skills' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') args.check = true;
    else if (a === '--adopt' && argv[i + 1]) args.adopt.push(argv[++i]);
    else if (a === '--root' && argv[i + 1]) args.root = argv[++i];
    else if (a === '--skills-dir' && argv[i + 1]) args.skillsDir = argv[++i];
  }
  return args;
}

export function runCli(argv, startDir = SCRIPT_DIR) {
  try {
    const args = parseArgs(argv);
    const root = findRepoRoot(startDir, args.root);
    const source = path.resolve(root, args.skillsDir);
    const target = path.join(root, '.claude', 'skills');
    const plan = planSync(source, target, { adopt: args.adopt });
    const shown = path.relative(root, target).split(path.sep).join('/');

    for (const n of plan.adopted) console.warn(`已按 --adopt 显式接管同名本地技能：${shown}/${n}`);
    for (const n of plan.clash) {
      console.warn(`发现同名未托管本地技能，已保留本地内容不覆盖：${shown}/${n}（如需接管请运行 --adopt ${n}）`);
    }

    if (args.check) {
      if (!plan.copy.length && !plan.remove.length && !plan.clash.length) {
        console.log(`${shown} 与 ${args.skillsDir}/ 一致（${Object.keys(plan.hashes).length} 个技能）`);
        return 0;
      }
      console.error(
        `${shown} 未对齐：待更新 ${plan.copy.join('、') || '无'}；待删除 ${plan.remove.join('、') || '无'}；本地冲突 ${plan.clash.join('、') || '无'}。`,
      );
      return 1;
    }

    applySync(source, target, plan);
    const managedCount = Object.keys(plan.hashes).length - plan.clash.length;
    console.log(
      `已同步到 ${shown}：更新 ${plan.copy.length} 个，删除 ${plan.remove.length} 个，冲突保留 ${plan.clash.length} 个，已托管 ${managedCount} 个技能`,
    );
    return 0;
  } catch (err) {
    console.error(`✗ 技能同步中止：${err.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = runCli(process.argv.slice(2));
}
