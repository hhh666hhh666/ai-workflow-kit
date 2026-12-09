#!/usr/bin/env node
/**
 * 配置驱动的文档与密钥检查脚本（零外部依赖，Node >= 22.12）。
 *
 * 用法：
 *   node <scriptsDir>/check-docs.mjs
 *   node <scriptsDir>/check-docs.mjs --config <配置文件>
 *   node <scriptsDir>/check-docs.mjs --diff-base <git-ref>   按相对 ref 的新增改动做增量密钥阻断
 *   node <scriptsDir>/check-docs.mjs --root <仓库根目录>
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const TYPES = ['spec', 'plan', 'record', 'snapshot', 'guide'];
export const STATUSES = ['draft', 'active', 'archived'];
const ENTRY_FILES = new Set(['README.md', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'CODEX.md']);

export const DEFAULT_CONFIG = {
  managedRoots: ['docs'],
  checkLinksScope: 'all',
  stalePhrases: ['本分支', '本轮'],
  hypeWords: ['彻底', '极致', '铁律', '爆款'],
  agentsMaxBytes: 8192,
  exempt: {},
  secretScanMode: 'all',
  secretScanSkip: [],
  secretAllowlist: [],
  extraSecretPatterns: [],
};

/** 优先通过 Git 工作树定位仓库根目录（兼容关联 worktree 的 .git 文件）。 */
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
    // 非 Git 目录回退
  }
  return path.resolve(startDir, '..');
}

/** 仓库里的 Markdown（已跟踪 + 未被忽略的新文件），路径统一用 /。 */
export function listMarkdown(root) {
  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', '*.md'], { cwd: root });
  return out
    .toString('utf8')
    .split('\0')
    .filter((f) => f && fs.existsSync(path.join(root, f)))
    .sort();
}

export function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

/** 解析开头的 YAML 头（只认 key: value 一行一项）；没有时返回 null。 */
export function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*?)\s*(#.*)?$/.exec(line);
    if (kv) fields[kv[1]] = kv[2];
  }
  return fields;
}

/** 把代码块和行内代码换成空格（保留行号）。 */
export function stripCode(text) {
  const blanks = (s) => s.replace(/[^\n]/g, ' ');
  return text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, blanks).replace(/`[^`\n]*`/g, blanks);
}

/** GitHub 标题锚点规则：小写、去标点符号、空格变连字符、重名依次加 -1、-2。 */
export function slugify(heading) {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

export function headingSlugs(text) {
  const seen = new Map();
  const slugs = new Set();
  const plain = text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
  for (const m of plain.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = slugify(m[1]);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    slugs.add(n ? `${base}-${n}` : base);
  }
  return slugs;
}

/** 行内链接与图片：[文字](目标) 和 ![替代文字](目标)。 */
export function links(text) {
  const out = [];
  const lines = stripCode(text).split('\n');
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/!?\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g)) {
      out.push({ target: m[1].replace(/^<|>$/g, ''), line: i + 1 });
    }
  });
  return out;
}

function isExternal(target) {
  return /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//');
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 将 managedRoots 配置条目编译为匹配器：
 * - 精确路径（如 "docs"、"docs/ai-workflow"）：顶层地图为 "<root>/README.md"；
 * - 单级通配路径（如 "packages/<star>/docs"）：顶层地图为模块根 "packages/<name>/README.md"（也允许模块内 docs/README.md 作二级索引）。
 */
export function compileManagedRoots(managedRoots = ['docs']) {
  return managedRoots
    .map((raw) => raw.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .map((spec) => {
      const hasWildcard = spec.includes('*');
      const parts = spec.split('/').map((seg) => (seg === '*' ? '([^/]+)' : escapeRegex(seg)));
      const regex = new RegExp(`^(${parts.join('/')})/`);
      return { spec, hasWildcard, regex };
    });
}

/** 若 rel 属于某个受管目录（排除精确受管根自身的 README.md 顶层地图），返回 { top }；否则返回 null。 */
export function matchManaged(rel, compiledRoots) {
  for (const r of compiledRoots) {
    const m = r.regex.exec(rel);
    if (!m) continue;
    const matchedRoot = m[1];
    if (!r.hasWildcard) {
      if (rel === `${matchedRoot}/README.md`) return null;
      return { top: matchedRoot };
    }
    // 通配如 packages/*/docs：顶层地图取通配模块根（如 packages/web）
    const top = path.posix.dirname(matchedRoot);
    return { top };
  }
  return null;
}

export function isManaged(rel, managedRoots = ['docs']) {
  return matchManaged(rel, compileManagedRoots(managedRoots)) !== null;
}

/** 判断 rel 是否属于受管范围的顶层地图（如 docs/README.md 或 docs/ai-workflow/README.md）。 */
function isManagedTopIndex(rel, compiledRoots) {
  for (const r of compiledRoots) {
    if (!r.hasWildcard && rel === `${r.spec}/README.md`) return true;
    if (r.hasWildcard) {
      const topSpec = path.posix.dirname(r.spec);
      const parts = topSpec.split('/').map((seg) => (seg === '*' ? '[^/]+' : escapeRegex(seg)));
      if (new RegExp(`^${parts.join('/')}/README\\.md$`).test(rel)) return true;
    }
  }
  return false;
}

/** 从受管文档所在目录往上列举可收录它的各级 README.md，直到顶层地图。 */
export function indexCandidates(rel, managedRoots = ['docs']) {
  const hit = matchManaged(rel, compileManagedRoots(managedRoots));
  if (!hit) return [];
  const out = [];
  let dir = path.posix.dirname(rel);
  for (;;) {
    const index = `${dir}/README.md`;
    if (index !== rel) out.push(index);
    if (dir === hit.top || dir === '.') break;
    dir = path.posix.dirname(dir);
  }
  return out;
}

export function shouldCheckLinks(rel, config, compiledRoots) {
  if ((config.checkLinksScope ?? 'all') !== 'managed') return true;
  if (!rel.includes('/') && ENTRY_FILES.has(rel)) return true;
  if (isManagedTopIndex(rel, compiledRoots)) return true;
  return matchManaged(rel, compiledRoots) !== null;
}

export function checkFile(root, rel, text, cache, config = DEFAULT_CONFIG, compiledRoots = compileManagedRoots(config.managedRoots)) {
  const errors = [];
  const name = path.posix.basename(rel);
  const fm = frontMatter(text);
  const managed = matchManaged(rel, compiledRoots) !== null;

  const isEntryChecked =
    (config.checkLinksScope ?? 'all') === 'all'
      ? ENTRY_FILES.has(name)
      : (!rel.includes('/') && ENTRY_FILES.has(name)) || isManagedTopIndex(rel, compiledRoots) || (managed && name === 'README.md');

  if (isEntryChecked && /^---\r?\n/.test(text)) errors.push(`${rel}: 入口文件不写 YAML 头`);
  if (managed && name !== 'README.md') {
    if (!fm) errors.push(`${rel}: 缺 YAML 头（type、status、updated）`);
    else {
      if (!TYPES.includes(fm.type)) errors.push(`${rel}: type 应为 ${TYPES.join(' / ')}，实际为「${fm.type ?? ''}」`);
      if (!STATUSES.includes(fm.status)) errors.push(`${rel}: status 应为 ${STATUSES.join(' / ')}，实际为「${fm.status ?? ''}」`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fm.updated ?? '')) errors.push(`${rel}: updated 应为 YYYY-MM-DD`);
    }
  }

  if (shouldCheckLinks(rel, config, compiledRoots)) {
    for (const { target, line } of links(text)) {
      if (isExternal(target)) continue;
      const [rawPath, anchor] = target.split('#');
      const decoded = safeDecode(rawPath);
      const abs = decoded ? path.resolve(root, path.posix.dirname(rel), decoded) : path.join(root, rel);
      if (!fs.existsSync(abs)) {
        errors.push(`${rel}:${line}: 链接目标不存在：${target}`);
        continue;
      }
      if (anchor && abs.endsWith('.md')) {
        if (!cache.has(abs)) cache.set(abs, headingSlugs(readText(abs)));
        if (!cache.get(abs).has(safeDecode(anchor).toLowerCase())) errors.push(`${rel}:${line}: 锚点不存在：${target}`);
      }
    }
  }
  return errors;
}

/** 每个受管文档都必须被某一级文档地图收录。 */
export function checkDocMap(root, files, managedRoots = ['docs']) {
  const errors = [];
  const listed = new Map();
  const linksOf = (index) => {
    if (!listed.has(index)) {
      const set = new Set();
      const indexPath = path.join(root, index);
      if (fs.existsSync(indexPath)) {
        for (const { target } of links(readText(indexPath))) {
          if (isExternal(target)) continue;
          const p = safeDecode(target.split('#')[0]);
          if (p) set.add(path.posix.normalize(path.posix.join(path.posix.dirname(index), p)));
        }
      }
      listed.set(index, set);
    }
    return listed.get(index);
  };
  for (const rel of files) {
    const candidates = indexCandidates(rel, managedRoots);
    if (!candidates.length) continue;
    if (!candidates.some((index) => linksOf(index).has(rel))) {
      errors.push(`${rel}: 没有出现在文档地图里（${candidates.join('、')}）`);
    }
  }
  return errors;
}

export function loadConfig(root, scriptDir = SCRIPT_DIR, explicitConfig = null) {
  const candidates = [];
  if (explicitConfig) candidates.push(path.resolve(explicitConfig));
  if (scriptDir) candidates.push(path.join(scriptDir, 'check-docs.config.json'));
  candidates.push(path.join(root, 'scripts', 'check-docs.config.json'));
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(p, 'utf8')) };
    }
  }
  return { ...DEFAULT_CONFIG };
}

/** 去掉代码和「」里的内容：那里的词算举例，不命中废弃口径或夸张词。 */
export function proseOnly(text) {
  return stripCode(text).replace(/「[^」\n]*」/g, (s) => ' '.repeat(s.length));
}

export function phraseHits(text, words) {
  const out = [];
  proseOnly(text)
    .split('\n')
    .forEach((line, i) => {
      for (const w of words) if (w && line.includes(w)) out.push({ word: w, line: i + 1 });
    });
  return out;
}

function isHistorical(text) {
  const fm = frontMatter(text);
  return !!fm && (fm.type === 'snapshot' || fm.type === 'record' || fm.status === 'archived');
}

/**
 * 内置密钥规则（避免在源码中写出可自触发的完整字面量，使默认 secretScanSkip: [] 时本脚本自身也可通过扫描）。
 */
export const SECRET_RULES = [
  { name: 'ark-key', pattern: /\bark-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/ },
  { name: 'private-key', pattern: new RegExp('-----BEGIN [A-Z ]*' + 'PRIVATE KEY-----') },
  { name: 'github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'github-pat', pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}/ },
  { name: 'sk-token', pattern: /\bsk-[A-Za-z0-9_-]{32,}/ },
  { name: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  {
    name: 'conn-string-password',
    pattern:
      /(?:jdbc:[^\s'"]*[?&;]password=(?!\$\{|\{\{|<|ENV|PLACEHOLDER)[^\s'"&;]{6,}|(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^/\s:'"]*:(?!\$\{|\{\{|<|ENV|PLACEHOLDER)[^\s@'"]{6,}@)/i,
  },
];

export const SECRET_PATTERNS = SECRET_RULES.map((r) => r.pattern);

export function secretFingerprint(matchText) {
  return createHash('sha256').update(matchText).digest('hex').slice(0, 12);
}

function compileRules(extraPatterns = []) {
  const rules = [...SECRET_RULES];
  extraPatterns.forEach((entry, idx) => {
    if (typeof entry === 'string') rules.push({ name: `custom-${idx + 1}`, pattern: new RegExp(entry) });
    else if (entry && entry.pattern) {
      rules.push({ name: entry.name || `custom-${idx + 1}`, pattern: new RegExp(entry.pattern, entry.flags || '') });
    }
  });
  return rules;
}

function isAllowlisted(allowlist, ruleName, relPath, fp) {
  return (allowlist ?? []).some(
    (item) => item && item.rule === ruleName && item.path === relPath && item.fingerprint === fp,
  );
}

/** 解析 unified=0 git diff 输出，返回 Map<relPath, Set<lineNumber>> 表示新增行集合。 */
function parseAddedLinesFromDiff(diffText) {
  const added = new Map();
  let currentFile = null;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6);
      if (!added.has(currentFile)) added.set(currentFile, new Set());
      continue;
    }
    if (line.startsWith('+++ /dev/null')) {
      currentFile = null;
      continue;
    }
    if (currentFile && line.startsWith('@@ ')) {
      const m = /\+(\d+)(?:,(\d+))?/.exec(line);
      if (!m) continue;
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      const set = added.get(currentFile);
      for (let ln = start; ln < start + count; ln++) set.add(ln);
    }
  }
  return added;
}

function gitSafe(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

/**
 * 计算增量变更行集合（仅用于 secretScanMode: "changed" 或传入 --diff-base 时）：
 * 返回 { untracked: Set<string>, addedLines: Map<string, Set<number>>, treatAllAsNew: boolean }
 */
export function collectChangedLines(root, diffBase = null) {
  const untrackedOut = gitSafe(root, ['ls-files', '-o', '--exclude-standard', '-z']);
  const untracked = new Set((untrackedOut ?? '').split('\0').filter(Boolean));
  const hasHead = gitSafe(root, ['rev-parse', '--verify', 'HEAD']) !== null;
  if (!hasHead) {
    return { untracked, addedLines: new Map(), treatAllAsNew: true };
  }

  let diffText = '';
  if (diffBase) {
    diffText = gitSafe(root, ['diff', '-U0', '--no-color', diffBase, '--']) ?? '';
  } else {
    // 包含工作区和暂存区相对 HEAD 的全部新增行
    diffText = gitSafe(root, ['diff', '-U0', '--no-color', 'HEAD', '--']) ?? '';
    if (!diffText && untracked.size === 0 && gitSafe(root, ['rev-parse', '--verify', 'HEAD~1']) !== null) {
      // 工作区干净时检查最近一次提交的新增行
      diffText = gitSafe(root, ['diff', '-U0', '--no-color', 'HEAD~1', 'HEAD', '--']) ?? '';
    }
  }
  return { untracked, addedLines: parseAddedLinesFromDiff(diffText), treatAllAsNew: false };
}

/**
 * 扫描仓库里的文本文件：
 * 返回 { blocking: string[], legacy: string[] }
 */
export function scanSecrets(root, config = DEFAULT_CONFIG, options = {}) {
  const skip = config.secretScanSkip ?? [];
  const allowlist = config.secretAllowlist ?? [];
  const rules = compileRules(config.extraSecretPatterns);
  const mode = options.diffBase ? 'changed' : config.secretScanMode ?? 'all';
  const changed = mode === 'changed' ? collectChangedLines(root, options.diffBase ?? null) : null;

  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root });
  const blocking = [];
  const legacy = [];

  for (const rel of out.toString('utf8').split('\0')) {
    if (!rel || skip.includes(rel)) continue;
    const abs = path.join(root, rel);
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
    lines.forEach((line, i) => {
      const lineNo = i + 1;
      for (const rule of rules) {
        const m = rule.pattern.exec(line);
        if (!m) continue;
        const fp = secretFingerprint(m[0]);
        if (isAllowlisted(allowlist, rule.name, rel, fp)) continue;
        const msg = `${rel}:${lineNo}: 疑似密钥 [${rule.name}]（指纹 ${fp}），改用环境变量`;
        if (mode === 'all') {
          blocking.push(msg);
        } else {
          const isNew =
            changed.treatAllAsNew ||
            changed.untracked.has(rel) ||
            (changed.addedLines.get(rel)?.has(lineNo) ?? false);
          if (isNew) blocking.push(msg);
          else legacy.push(msg);
        }
        break;
      }
    });
  }
  return { blocking, legacy };
}

export function run(root, options = {}) {
  const config = options.config ?? loadConfig(root, options.scriptDir ?? SCRIPT_DIR, options.configPath ?? null);
  const compiledRoots = compileManagedRoots(config.managedRoots);
  const files = listMarkdown(root);
  const cache = new Map();
  const errors = [];
  const warnings = [];

  for (const rel of files) {
    const text = readText(path.join(root, rel));
    errors.push(...checkFile(root, rel, text, cache, config, compiledRoots));
    const managed = matchManaged(rel, compiledRoots) !== null || (!rel.includes('/') && ENTRY_FILES.has(rel));
    if (!managed || isHistorical(text)) continue;
    const exempt = config.exempt?.[rel] ?? [];
    if (!exempt.includes('stale')) {
      for (const { word, line } of phraseHits(text, config.stalePhrases ?? [])) {
        errors.push(`${rel}:${line}: 废弃口径「${word}」，改成现行数值或链接唯一来源`);
      }
    }
    if (!exempt.includes('hype')) {
      for (const { word, line } of phraseHits(text, config.hypeWords ?? [])) {
        warnings.push(`${rel}:${line}: 夸张词「${word}」，换成具体事实或数字`);
      }
    }
  }

  errors.push(...checkDocMap(root, files, config.managedRoots));

  const secrets = scanSecrets(root, config, { diffBase: options.diffBase ?? null });
  errors.push(...secrets.blocking);
  for (const leg of secrets.legacy) warnings.push(`历史存量 ${leg}`);

  const agents = path.join(root, 'AGENTS.md');
  if (fs.existsSync(agents)) {
    const bytes = fs.statSync(agents).size;
    if (bytes > config.agentsMaxBytes) {
      warnings.push(`AGENTS.md: ${bytes} 字节，超过 ${config.agentsMaxBytes}；细节移到按需读取的文档`);
    }
  }
  return { files: files.length, errors, warnings, legacySecrets: secrets.legacy };
}

function parseArgs(argv) {
  const args = { root: null, configPath: null, diffBase: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) args.root = argv[++i];
    else if (a === '--config' && argv[i + 1]) args.configPath = argv[++i];
    else if (a === '--diff-base' && argv[i + 1]) args.diffBase = argv[++i];
  }
  return args;
}

export function runCli(argv, startDir = SCRIPT_DIR) {
  const args = parseArgs(argv);
  const root = findRepoRoot(startDir, args.root);
  const { files, errors, warnings } = run(root, {
    scriptDir: startDir,
    configPath: args.configPath,
    diffBase: args.diffBase,
  });
  for (const w of warnings) console.warn(`提醒 ${w}`);
  for (const e of errors) console.error(`✗ ${e}`);
  const tail = warnings.length ? `，${warnings.length} 条提醒` : '';
  console.log(
    errors.length ? `文档检查：${files} 个文件，${errors.length} 处问题${tail}` : `文档检查通过：${files} 个文件${tail}`,
  );
  return errors.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = runCli(process.argv.slice(2));
}
