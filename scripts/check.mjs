import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const problems = [];
const rel = (absolute) => relative(ROOT, absolute).split(sep).join('/');
const read = (absolute) => readFileSync(absolute, 'utf8');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'data'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const glossary = read(join(ROOT, 'GLOSSARY.md'));
const definedTerms = [...glossary.matchAll(/^\*\*(.+?)\*\*\s*:/gm)].map((match) => match[1]);
const avoidWords = [...glossary.matchAll(/^_Avoid_:\s*(.+)$/gm)]
  .flatMap((match) => match[1].split(/[、,，]/).map((word) => word.trim()))
  .filter(Boolean);

const interfaceFiles = walk(join(ROOT, 'public')).filter((file) => /\.(html|js)$/.test(file));
for (const file of interfaceFiles) {
  const path = rel(file);
  let text = read(file);
  for (const term of definedTerms) text = text.split(term).join('');
  const hits = avoidWords.filter((word) => text.includes(word));
  if (hits.length) problems.push(`${path}: 界面文案命中术语表禁词 ${hits.join('、')}`);
}

const allowedContractImports = new Set(['VIEWS', 'ROLES', 'IDENTITY_HEADER']);
const testFiles = walk(join(ROOT, 'test')).filter((file) => file.endsWith('.js'));
const lintTargets = [...testFiles, join(ROOT, 'scripts', 'support.mjs')];
for (const file of lintTargets) {
  const path = rel(file);
  const text = read(file);

  if (/\bhtml\b/.test(text)) {
    problems.push(`${path}: 测试含页面 HTML 断言，页面文案交给 docs/DEMO.md 手工剧本`);
  }
  if (/from ['"]\.\.\/src\/domain\//.test(text)) {
    problems.push(`${path}: 测试从 src/domain 导入实现常量作期望值`);
  }
  const contractImport = text.match(
    /import\s*\{([^}]*)\}\s*from\s*['"]\.\.\/src\/contract\.js['"]/,
  );
  if (contractImport) {
    const names = contractImport[1].split(',').map((name) => name.trim()).filter(Boolean);
    const bad = names.filter((name) => !allowedContractImports.has(name));
    if (bad.length) problems.push(`${path}: 测试从 contract.js 导入 ${bad.join(', ')} 作期望值`);
  }

  const exhaustive = /deepEqual\(Object\.keys\(/g;
  let match;
  while ((match = exhaustive.exec(text)) !== null) {
    const tests = [...text.slice(0, match.index).matchAll(/test\(['"]([^'"]+)['"]/g)];
    const name = tests.length ? tests[tests.length - 1][1] : '(未知测试)';
    if (!name.includes('冻结形状')) {
      problems.push(`${path}: 「${name}」穷举字段白名单，只有冻结形状可例外`);
    }
  }
}

const adrRange = /(?:ADR-0001\s*(?:至|～|~|-)\s*(?:ADR-)?\d{4})|(?:docs\/adr\/0001-\d{4})/;
for (const file of walk(ROOT).filter((entry) => entry.endsWith('.md'))) {
  const path = rel(file);
  if (path.startsWith('docs/adr/')) continue;
  read(file).split('\n').forEach((line, index) => {
    if (adrRange.test(line)) {
      problems.push(`${path}:${index + 1}: 散文里写了 ADR 编号范围，以 docs/adr/ 目录为准`);
    }
  });
}

const issuesDir = join(ROOT, '.scratch', 'campus-errand', 'issues');
for (const name of readdirSync(issuesDir).filter((entry) => entry.endsWith('.md'))) {
  const text = read(join(issuesDir, name));
  const status = (text.match(/^\*\*Status:\*\*\s*(\S+)/m) ?? [])[1];
  const unchecked = (text.match(/^- \[ \]/gm) ?? []).length;
  const checked = (text.match(/^- \[x\]/gm) ?? []).length;
  if (status === 'done' && unchecked > 0) {
    problems.push(`issues/${name}: Status: done 但还有 ${unchecked} 条未勾选`);
  }
  if (status === 'ready-for-agent' && checked > 0) {
    problems.push(`issues/${name}: Status: ready-for-agent 但已有 ${checked} 条勾选`);
  }
}

const adrCount = readdirSync(join(ROOT, 'docs', 'adr')).filter((name) => name.endsWith('.md')).length;
if (problems.length) {
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  console.error(`\ncheck 失败：${problems.length} 处。`);
  process.exit(1);
}
console.log(`check 通过：${testFiles.length} 个测试文件、${adrCount} 份 ADR、术语/编号/票状态一致。`);
