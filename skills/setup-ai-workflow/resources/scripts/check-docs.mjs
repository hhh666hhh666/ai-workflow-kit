#!/usr/bin/env node
/**
 * 配置驱动的文档与密钥检查脚本（零外部依赖，Node >= 22.12）。
 *
 * 用法：
 *   node <scriptsDir>/check-docs.mjs
 *   node <scriptsDir>/check-docs.mjs --config <配置文件>
 *   node <scriptsDir>/check-docs.mjs --diff-base <git-ref>   按相对 ref 的新增改动做增量密钥阻断
 *   node <scriptsDir>/check-docs.mjs --staged                仅扫描暂存区内容与暂存改动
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

/** 严格执行 Git 命令，失败时抛出带 stderr 的明确错误，不静默吞错。 */
function gitExec(root, args, options = {}) {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd: root,
      encoding: options.buffer ? undefined : 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const stderr = (err.stderr ? err.stderr.toString('utf8') : err.message).trim();
    throw new Error(`Git 命令失败（git ${args.join(' ')}）：${stderr}`);
  }
}

function gitHasCommit(root, ref) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return true;
  } catch {
    return false;
  }
}

/** 解码 Git diff 中可能被 C-style 引号包裹的路径（兼容中文八进制转义、空格与双引号）。 */
export function unquoteGitPath(raw) {
  const s = raw.trim();
  if (!(s.startsWith('"') && s.endsWith('"'))) return s;
  const inner = s.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== '\\') {
      bytes.push(...Buffer.from(ch, 'utf8'));
      continue;
    }
    const next = inner[++i];
    if (next === undefined) break;
    if (next >= '0' && next <= '7') {
      let oct = next;
      for (let k = 0; k < 2 && i + 1 < inner.length && inner[i + 1] >= '0' && inner[i + 1] <= '7'; k++) {
        oct += inner[++i];
      }
      bytes.push(Number.parseInt(oct, 8));
    } else if (next === 'n') bytes.push(0x0a);
    else if (next === 'r') bytes.push(0x0d);
    else if (next === 't') bytes.push(0x09);
    else if (next === 'b') bytes.push(0x08);
    else if (next === 'f') bytes.push(0x0c);
    else if (next === 'a') bytes.push(0x07);
    else if (next === 'v') bytes.push(0x0b);
    else bytes.push(...Buffer.from(next, 'utf8'));
  }
  return Buffer.from(bytes).toString('utf8');
}

/** 仓库里的 Markdown（已跟踪 + 未被忽略的新文件），路径统一用 /。 */
export function listMarkdown(root) {
  const out = gitExec(root, ['ls-files', '-co', '--exclude-standard', '-z', '--', '*.md']);
  return out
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
 * - 单级通配路径（如 "packages/<star>/docs"）：顶层地图为模块根 "packages/<name>/README.md"。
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

export function matchManaged(rel, compiledRoots) {
  for (const r of compiledRoots) {
    const m = r.regex.exec(rel);
    if (!m) continue;
    const matchedRoot = m[1];
    if (!r.hasWildcard) {
      if (rel === `${matchedRoot}/README.md`) return null;
      return { top: matchedRoot };
    }
    const top = path.posix.dirname(matchedRoot);
    return { top };
  }
  return null;
}

export function isManaged(rel, managedRoots = ['docs']) {
  return matchManaged(rel, compileManagedRoots(managedRoots)) !== null;
}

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

/** 统一编译为带 g（去 y）的正则，便于独立枚举单行全部匹配且每行重置 lastIndex。 */
function toGlobalRegex(source, rawFlags = '') {
  const cleaned = [...new Set(`${rawFlags.replace(/y/g, '')}g`)].join('');
  return new RegExp(source, cleaned);
}

function compileRules(extraPatterns = []) {
  const rules = SECRET_RULES.map((r) => ({ name: r.name, pattern: toGlobalRegex(r.pattern.source, r.pattern.flags) }));
  extraPatterns.forEach((entry, idx) => {
    if (typeof entry === 'string') {
      rules.push({ name: `custom-${idx + 1}`, pattern: toGlobalRegex(entry, '') });
    } else if (entry && entry.pattern) {
      rules.push({
        name: entry.name || `custom-${idx + 1}`,
        pattern: toGlobalRegex(entry.pattern, entry.flags || ''),
      });
    }
  });
  return rules;
}

function isAllowlisted(allowlist, ruleName, relPath, fp) {
  return (allowlist ?? []).some(
    (item) => item && item.rule === ruleName && item.path === relPath && item.fingerprint === fp,
  );
}

/**
 * 解析 unified=0 git diff 输出，返回 Map<relPath, Set<lineNumber>> 表示新增行集合。
 * 正确处理未加引号与 C-style 引号包裹的中文、空格及特殊字符路径。
 */
export function parseAddedLinesFromDiff(diffText) {
  const added = new Map();
  let currentFile = null;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++ ')) {
      const rawTarget = line.slice(4);
      if (rawTarget.trim() === '/dev/null') {
        currentFile = null;
        continue;
      }
      const unquoted = unquoteGitPath(rawTarget);
      currentFile = unquoted.startsWith('b/') ? unquoted.slice(2) : unquoted;
      if (!added.has(currentFile)) added.set(currentFile, new Set());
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

/** 列出当前暂存区中有新增或修改（ACMR）的文件相对路径。 */
function listStagedFiles(root, hasHead, diffBase = null) {
  const args = diffBase
    ? ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR', '--no-renames', diffBase, '--']
    : hasHead
      ? ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR', '--no-renames', 'HEAD', '--']
      : ['ls-files', '--cached', '-z'];
  return gitExec(root, args).split('\0').filter(Boolean);
}

/** 计算暂存区与工作区的增量新增行集合；任何 Git 基准或 diff 失败均直接抛出错误。 */
export function collectChangedLines(root, diffBase = null) {
  const hasHead = gitHasCommit(root, 'HEAD');
  if (diffBase && !gitHasCommit(root, diffBase)) {
    throw new Error(`无效的 --diff-base 基准引用：${diffBase}`);
  }

  const untracked = new Set(gitExec(root, ['ls-files', '-o', '--exclude-standard', '-z']).split('\0').filter(Boolean));

  if (!hasHead && !diffBase) {
    return {
      hasHead: false,
      untracked,
      stagedAdded: new Map(),
      worktreeAdded: new Map(),
      treatAllStagedAsNew: true,
      treatAllWorktreeAsNew: true,
    };
  }

  const ref = diffBase ?? 'HEAD';
  const stagedDiff = gitExec(root, ['diff', '--cached', '-U0', '--no-color', '--no-renames', ref, '--']);
  const stagedAdded = parseAddedLinesFromDiff(stagedDiff);

  let worktreeDiff = gitExec(root, ['diff', '-U0', '--no-color', '--no-renames', ref, '--']);
  if (!diffBase && !worktreeDiff && !stagedDiff && untracked.size === 0 && gitHasCommit(root, 'HEAD~1')) {
    worktreeDiff = gitExec(root, ['diff', '-U0', '--no-color', '--no-renames', 'HEAD~1', 'HEAD', '--']);
  }
  const worktreeAdded = parseAddedLinesFromDiff(worktreeDiff);

  return {
    hasHead,
    untracked,
    stagedAdded,
    worktreeAdded,
    treatAllStagedAsNew: false,
    treatAllWorktreeAsNew: false,
  };
}

function scanBufferLines(rel, buf, rules, allowlist, isNewLineFn, mode, sourceTag, seenKeys, blocking, legacy) {
  if (buf.length > 2 * 1024 * 1024 || buf.includes(0)) return;
  const lines = buf.toString('utf8').split('\n');
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    for (const rule of rules) {
      rule.pattern.lastIndex = 0;
      let m;
      while ((m = rule.pattern.exec(line)) !== null) {
        if (m[0].length === 0) {
          rule.pattern.lastIndex++;
          continue;
        }
        const fp = secretFingerprint(m[0]);
        if (isAllowlisted(allowlist, rule.name, rel, fp)) continue;
        const isBlocking = mode === 'all' || isNewLineFn(lineNo);
        const dedupeKey = `${rel}|${lineNo}|${rule.name}|${fp}|${isBlocking ? 'B' : 'L'}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);
        const tag = sourceTag ? ` (${sourceTag})` : '';
        const msg = `${rel}:${lineNo}${tag}: 疑似密钥 [${rule.name}]（指纹 ${fp}），改用环境变量`;
        if (isBlocking) blocking.push(msg);
        else legacy.push(msg);
      }
    }
  });
}

/**
 * 扫描仓库暂存区与工作区文本文件：
 * - 先扫描暂存区（git show :<rel>），防止密钥仅在暂存区而工作区已清空时漏检；
 * - 除 options.stagedOnly 为 true 外，再扫描工作区已跟踪及未跟踪文件；
 * - 返回 { blocking: string[], legacy: string[] }。
 */
export function scanSecrets(root, config = DEFAULT_CONFIG, options = {}) {
  const skip = config.secretScanSkip ?? [];
  const allowlist = config.secretAllowlist ?? [];
  const rules = compileRules(config.extraSecretPatterns);
  const mode = options.diffBase ? 'changed' : config.secretScanMode ?? 'all';
  const hasHead = gitHasCommit(root, 'HEAD');
  if (options.diffBase && !gitHasCommit(root, options.diffBase)) {
    throw new Error(`无效的 --diff-base 基准引用：${options.diffBase}`);
  }
  const changed = mode === 'changed' ? collectChangedLines(root, options.diffBase ?? null) : null;

  const blocking = [];
  const legacy = [];
  const seenKeys = new Set();

  // 1. 扫描暂存区中有新增/修改的文件内容（或 --staged 时全部暂存文件）
  const stagedFiles = listStagedFiles(root, hasHead, options.diffBase ?? null);
  for (const rel of stagedFiles) {
    if (!rel || skip.includes(rel)) continue;
    const buf = gitExec(root, ['show', `:${rel}`], { buffer: true });
    const isNewStaged = (lineNo) =>
      changed.treatAllStagedAsNew || (changed.stagedAdded.get(rel)?.has(lineNo) ?? false);
    scanBufferLines(rel, buf, rules, allowlist, isNewStaged, mode, 'staged', seenKeys, blocking, legacy);
  }

  if (options.stagedOnly) {
    return { blocking, legacy };
  }

  // 2. 扫描工作区已跟踪及未跟踪文件
  const worktreeFiles = gitExec(root, ['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  for (const rel of worktreeFiles) {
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
    const isNewWorktree = (lineNo) =>
      changed.treatAllWorktreeAsNew ||
      changed.untracked.has(rel) ||
      (changed.worktreeAdded.get(rel)?.has(lineNo) ?? false);
    scanBufferLines(rel, buf, rules, allowlist, isNewWorktree, mode, '', seenKeys, blocking, legacy);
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

  const secrets = scanSecrets(root, config, {
    diffBase: options.diffBase ?? null,
    stagedOnly: options.stagedOnly ?? false,
  });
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
  const args = { root: null, configPath: null, diffBase: null, stagedOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) args.root = argv[++i];
    else if (a === '--config' && argv[i + 1]) args.configPath = argv[++i];
    else if (a === '--diff-base' && argv[i + 1]) args.diffBase = argv[++i];
    else if (a === '--staged') args.stagedOnly = true;
  }
  return args;
}

export function runCli(argv, startDir = SCRIPT_DIR) {
  const args = parseArgs(argv);
  const root = findRepoRoot(startDir, args.root);
  try {
    const { files, errors, warnings } = run(root, {
      scriptDir: startDir,
      configPath: args.configPath,
      diffBase: args.diffBase,
      stagedOnly: args.stagedOnly,
    });
    for (const w of warnings) console.warn(`提醒 ${w}`);
    for (const e of errors) console.error(`✗ ${e}`);
    const tail = warnings.length ? `，${warnings.length} 条提醒` : '';
    console.log(
      errors.length ? `文档检查：${files} 个文件，${errors.length} 处问题${tail}` : `文档检查通过：${files} 个文件${tail}`,
    );
    return errors.length ? 1 : 0;
  } catch (err) {
    console.error(`✗ 文档检查中止：${err.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = runCli(process.argv.slice(2));
}
