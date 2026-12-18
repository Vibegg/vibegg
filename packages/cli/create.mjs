import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export const VENDORED_PACKAGES = ['core', 'input', 'platformer', 'ui'];

const TEMPLATE_EXCLUDES = new Set([
  'node_modules',
  'dist',
  'coverage',
  '.git',
  '.vite',
  '.vibegg',
  'test-results',
  'playwright-report',
  'blob-report',
  '.turbo',
  '.cache',
  '.DS_Store',
  'Thumbs.db',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'vendor',
]);

const TEMPLATE_EXCLUDE_SUFFIXES = ['.tsbuildinfo', '.log'];

const CLI_EXCLUDES = new Set([
  'node_modules',
  'dist',
  'coverage',
  '.git',
  '.DS_Store',
  'Thumbs.db',
  'test',
  'tests',
  '__tests__',
  'fixtures',
]);

const CLI_TEST_FILE_RE = /^(?:test(?:[-_].*)?|.*\.(?:test|spec))\.[cm]?js$/i;
const PACKAGE_FILE_SPEC_RE = /^file:\.\.\/\.\.\/packages\/([A-Za-z0-9._-]+)\/?$/;

export class CliError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

export function sanitizeProjectName(rawName) {
  const cleaned = String(rawName ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 214)
    .replace(/-+$/g, '');

  if (!cleaned || cleaned === 'node-modules' || cleaned === 'favicon-ico') {
    return 'vibegg-game';
  }
  return cleaned;
}

export function rewriteTemplatePackageJson(pkgJson, projectName) {
  const next = structuredClone(pkgJson);
  next.name = projectName;

  for (const section of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ]) {
    const deps = next[section];
    if (!deps || typeof deps !== 'object' || Array.isArray(deps)) continue;
    for (const [depName, spec] of Object.entries(deps)) {
      if (typeof spec !== 'string') continue;
      const match = PACKAGE_FILE_SPEC_RE.exec(spec.trim());
      if (match) {
        deps[depName] = `file:./vendor/${match[1]}`;
      }
    }
  }

  if (next.dependencies && typeof next.dependencies === 'object' && !Array.isArray(next.dependencies)) {
    delete next.dependencies['@vibegg/cli'];
  }
  if (!next.devDependencies || typeof next.devDependencies !== 'object' || Array.isArray(next.devDependencies)) {
    next.devDependencies = {};
  }
  next.devDependencies['@vibegg/cli'] = 'file:./vendor/cli';

  return next;
}

function rewriteSiblingPackageJson(pkgJson) {
  let changed = false;
  const next = structuredClone(pkgJson);

  for (const section of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ]) {
    const deps = next[section];
    if (!deps || typeof deps !== 'object' || Array.isArray(deps)) continue;
    for (const [depName, spec] of Object.entries(deps)) {
      if (typeof spec !== 'string') continue;
      const match = PACKAGE_FILE_SPEC_RE.exec(spec.trim());
      if (match) {
        deps[depName] = `file:../${match[1]}`;
        changed = true;
      }
    }
  }

  return changed ? next : null;
}

function isSameOrInside(candidatePath, parentPath) {
  const rel = path.relative(parentPath, candidatePath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveSourceRoot(explicitSourceRoot) {
  if (explicitSourceRoot) {
    return path.resolve(explicitSourceRoot);
  }

  const parentDirName = path.basename(path.dirname(MODULE_DIR));
  if (parentDirName === 'vendor') {
    throw new CliError(
      'Cannot run "vibegg create" from a vendored CLI inside a generated game.\n' +
        'The starter template (templates/platformer) is only available in the main Vibegg repository.\n' +
        'Run "node packages/cli/bin.mjs create <new-directory>" (or "npm run vibegg -- create <new-directory>") from the Vibegg repository root instead.'
    );
  }

  return path.resolve(MODULE_DIR, '../..');
}

async function assertTargetDoesNotExist(targetPath) {
  try {
    const existing = await lstat(targetPath);
    if (existing.isSymbolicLink()) {
      throw new CliError(`Refusing to overwrite existing symbolic link: ${targetPath}`);
    }
    throw new CliError(`Target path already exists: ${targetPath}`);
  } catch (error) {
    if (error instanceof CliError) throw error;
    if (error?.code === 'ENOENT') return;
    throw new CliError(`Cannot access target path "${targetPath}": ${error?.message ?? error}`);
  }
}

async function resolveCanonicalTarget(targetPath) {
  const trailingSegments = [];
  let cursor = targetPath;

  while (true) {
    try {
      await lstat(cursor);
      break;
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        throw new CliError(`Cannot inspect parent path "${cursor}": ${error?.message ?? error}`);
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        return targetPath;
      }
      trailingSegments.unshift(path.basename(cursor));
      cursor = parent;
    }
  }

  let ancestorStat;
  try {
    ancestorStat = await stat(cursor);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new CliError(`Parent path contains a broken symbolic link: ${cursor}`);
    }
    throw new CliError(`Cannot inspect parent path "${cursor}": ${error?.message ?? error}`);
  }

  if (!ancestorStat.isDirectory()) {
    throw new CliError(`Parent path is not a directory: ${cursor}`);
  }

  const realAncestor = await realpath(cursor);
  return trailingSegments.length > 0
    ? path.join(realAncestor, ...trailingSegments)
    : realAncestor;
}

async function assertRegularDir(dirPath, missingMessage) {
  let info;
  try {
    info = await lstat(dirPath);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new CliError(missingMessage);
    }
    throw new CliError(`Cannot access "${dirPath}": ${error?.message ?? error}`);
  }

  if (info.isSymbolicLink()) {
    throw new CliError(`Refusing to follow symbolic link directory: ${dirPath}`);
  }
  if (!info.isDirectory()) {
    throw new CliError(`Expected a directory at: ${dirPath}`);
  }
}

async function assertRegularFile(filePath, missingMessage) {
  let info;
  try {
    info = await lstat(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new CliError(missingMessage);
    }
    throw new CliError(`Cannot access "${filePath}": ${error?.message ?? error}`);
  }

  if (info.isSymbolicLink()) {
    throw new CliError(`Refusing to copy symbolic link: ${filePath}`);
  }
  if (!info.isFile()) {
    throw new CliError(`Expected a regular file at: ${filePath}`);
  }
  return info;
}

async function readJsonObject(filePath, missingMessage) {
  await assertRegularFile(filePath, missingMessage);
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    throw new CliError(`Failed to read "${filePath}": ${error?.message ?? error}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new CliError(`Invalid JSON in "${filePath}": ${error?.message ?? error}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CliError(`Expected a JSON object in "${filePath}".`);
  }
  return parsed;
}

async function collectTree(rootDir, shouldInclude) {
  const dirs = [];
  const files = [];
  const visited = new Set();

  async function walk(currentDir, relPrefix) {
    const dirInfo = await lstat(currentDir);
    if (dirInfo.isSymbolicLink()) {
      throw new CliError(`Refusing to copy symbolic link: ${currentDir}`);
    }
    if (!dirInfo.isDirectory()) {
      throw new CliError(`Expected directory at: ${currentDir}`);
    }

    const dirKey = `${dirInfo.dev}:${dirInfo.ino}`;
    if (visited.has(dirKey)) {
      throw new CliError(`Detected directory cycle while reading: ${currentDir}`);
    }
    visited.add(dirKey);

    const entries = await readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const relPath = relPrefix ? path.join(relPrefix, entry.name) : entry.name;
      const fullPath = path.join(currentDir, entry.name);

      if (!shouldInclude(entry.name, relPath, entry)) {
        continue;
      }

      if (entry.isSymbolicLink()) {
        throw new CliError(`Refusing to copy symbolic link: ${fullPath}`);
      }

      const info = await lstat(fullPath);
      if (info.isSymbolicLink()) {
        throw new CliError(`Refusing to copy symbolic link: ${fullPath}`);
      }

      if (info.isDirectory()) {
        dirs.push(relPath);
        await walk(fullPath, relPath);
      } else if (info.isFile()) {
        files.push({ src: fullPath, relPath, mode: info.mode & 0o777 });
      } else {
        throw new CliError(`Refusing to copy unsupported file type: ${fullPath}`);
      }
    }
  }

  await walk(rootDir, '');
  return { dirs, files };
}

function shouldIncludeTemplateEntry(name) {
  if (TEMPLATE_EXCLUDES.has(name)) return false;
  for (const suffix of TEMPLATE_EXCLUDE_SUFFIXES) {
    if (name.endsWith(suffix)) return false;
  }
  return true;
}

function shouldIncludeSrcEntry(name) {
  return name !== '.DS_Store' && name !== 'Thumbs.db';
}

function shouldIncludeCliEntry(name, _relPath, entry) {
  if (CLI_EXCLUDES.has(name)) return false;
  if (!entry.isDirectory() && CLI_TEST_FILE_RE.test(name)) return false;
  return true;
}

async function writeCollectedTree(destRoot, tree, skipRelPaths = new Set()) {
  for (const relDir of tree.dirs) {
    await mkdir(path.join(destRoot, relDir), { recursive: true });
  }
  for (const file of tree.files) {
    if (skipRelPaths.has(file.relPath)) continue;
    const destPath = path.join(destRoot, file.relPath);
    await mkdir(path.dirname(destPath), { recursive: true });
    await copyFile(file.src, destPath);
    if (file.mode & 0o111) {
      await chmod(destPath, file.mode);
    }
  }
}

export async function createProject({ targetDir, cwd = process.cwd(), sourceRoot } = {}) {
  if (typeof targetDir !== 'string' || targetDir.trim().length === 0) {
    throw new CliError('Missing target directory. Usage: vibegg create <new-directory>');
  }

  const resolvedCwd = path.resolve(cwd);
  const resolvedTarget = path.resolve(resolvedCwd, targetDir);
  const resolvedSourceRoot = resolveSourceRoot(sourceRoot);

  // Refuse to overwrite any existing file, directory, or symbolic link (including broken links).
  await assertTargetDoesNotExist(resolvedTarget);
  const realTarget = await resolveCanonicalTarget(resolvedTarget);

  const templateDir = path.join(resolvedSourceRoot, 'templates', 'platformer');
  const templateMissingMsg =
    `Starter template not found at "${templateDir}".\n` +
    '"vibegg create" requires the main Vibegg repository (templates/platformer and packages/*).\n' +
    'Run it from the Vibegg repository root instead.';

  await assertRegularDir(templateDir, templateMissingMsg);
  const templatePkgJson = await readJsonObject(
    path.join(templateDir, 'package.json'),
    `Starter template is missing package.json at "${path.join(templateDir, 'package.json')}".`
  );

  const siblingPlans = [];
  const sourceDirsToProtect = [templateDir];

  for (const pkgName of VENDORED_PACKAGES) {
    const pkgDir = path.join(resolvedSourceRoot, 'packages', pkgName);
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    const pkgSrcDir = path.join(pkgDir, 'src');

    await assertRegularDir(
      pkgDir,
      `Required Vibegg package "${pkgName}" not found at "${pkgDir}".`
    );
    const pkgJson = await readJsonObject(
      pkgJsonPath,
      `Required package.json not found at "${pkgJsonPath}".`
    );
    await assertRegularDir(
      pkgSrcDir,
      `Required src directory not found for package "${pkgName}" at "${pkgSrcDir}".`
    );

    sourceDirsToProtect.push(pkgDir);
    siblingPlans.push({ pkgName, pkgJsonPath, pkgJson, pkgSrcDir });
  }

  const cliDir = path.join(resolvedSourceRoot, 'packages', 'cli');
  await assertRegularDir(cliDir, `Required CLI package not found at "${cliDir}".`);
  const cliPkgJson = await readJsonObject(
    path.join(cliDir, 'package.json'),
    `Required CLI package.json not found at "${path.join(cliDir, 'package.json')}".`
  );
  await assertRegularFile(
    path.join(cliDir, 'bin.mjs'),
    `Required CLI entrypoint not found at "${path.join(cliDir, 'bin.mjs')}".`
  );
  sourceDirsToProtect.push(cliDir);

  // Prevent recursive copies (target inside or wrapping any source directory).
  for (const srcDir of sourceDirsToProtect) {
    const realSrc = await realpath(srcDir);
    if (isSameOrInside(realTarget, realSrc) || isSameOrInside(realSrc, realTarget)) {
      throw new CliError(
        `Refusing to create project at "${resolvedTarget}" because it overlaps source directory "${srcDir}".`
      );
    }
  }

  // Validate and collect all source trees before touching the target filesystem.
  const license = path.join(resolvedSourceRoot, 'LICENSE');
  await assertRegularFile(license, 'Missing Vibegg LICENSE.');
  const templateTree = await collectTree(templateDir, shouldIncludeTemplateEntry);
  for (const plan of siblingPlans) {
    plan.srcTree = await collectTree(plan.pkgSrcDir, shouldIncludeSrcEntry);
  }
  const cliTree = await collectTree(cliDir, shouldIncludeCliEntry);

  const projectName = sanitizeProjectName(path.basename(resolvedTarget));
  const nextPkgJson = rewriteTemplatePackageJson(templatePkgJson, projectName);

  // Create target directory exclusively so pre-existing paths can never be modified or deleted.
  await mkdir(path.dirname(resolvedTarget), { recursive: true });
  try {
    await mkdir(resolvedTarget);
  } catch (error) {
    if (error?.code === 'EEXIST') {
      throw new CliError(`Target path already exists: ${resolvedTarget}`);
    }
    throw new CliError(`Failed to create target directory "${resolvedTarget}": ${error?.message ?? error}`);
  }

  try {
    await writeCollectedTree(resolvedTarget, templateTree, new Set(['package.json']));
    await writeFile(
      path.join(resolvedTarget, 'package.json'),
      `${JSON.stringify(nextPkgJson, null, 2)}\n`,
      'utf8'
    );

    const vendorDir = path.join(resolvedTarget, 'vendor');
    await mkdir(vendorDir);
    await copyFile(license, path.join(vendorDir, 'LICENSE'));

    for (const plan of siblingPlans) {
      const destPkgDir = path.join(vendorDir, plan.pkgName);
      const destSrcDir = path.join(destPkgDir, 'src');
      await mkdir(destSrcDir, { recursive: true });

      const rewrittenSibling = rewriteSiblingPackageJson(plan.pkgJson);
      if (rewrittenSibling) {
        await writeFile(
          path.join(destPkgDir, 'package.json'),
          `${JSON.stringify(rewrittenSibling, null, 2)}\n`,
          'utf8'
        );
      } else {
        await copyFile(plan.pkgJsonPath, path.join(destPkgDir, 'package.json'));
      }

      await writeCollectedTree(destSrcDir, plan.srcTree);
    }

    const destCliDir = path.join(vendorDir, 'cli');
    await mkdir(destCliDir, { recursive: true });
    await writeCollectedTree(destCliDir, cliTree);

    // Ensure CLI bin entrypoint(s) are executable locally.
    const binPaths = new Set(['bin.mjs']);
    if (typeof cliPkgJson.bin === 'string') {
      binPaths.add(cliPkgJson.bin);
    } else if (cliPkgJson.bin && typeof cliPkgJson.bin === 'object') {
      for (const relBin of Object.values(cliPkgJson.bin)) {
        if (typeof relBin === 'string') binPaths.add(relBin);
      }
    }
    for (const relBin of binPaths) {
      const targetBin = path.resolve(destCliDir, relBin);
      if (isSameOrInside(targetBin, destCliDir)) {
        try {
          await chmod(targetBin, 0o755);
        } catch {
          // Ignore if optional bin target was not present.
        }
      }
    }
  } catch (error) {
    // Only remove the brand-new directory we exclusively created above.
    await rm(resolvedTarget, { recursive: true, force: true }).catch(() => {});
    throw error;
  }

  return {
    targetDir: resolvedTarget,
    projectName,
    vendoredPackages: [...VENDORED_PACKAGES, 'cli'],
  };
}
