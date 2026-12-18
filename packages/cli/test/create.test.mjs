import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  access,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createProject, sanitizeProjectName, VENDORED_PACKAGES } from '../create.mjs';

const execFileAsync = promisify(execFile);
const REAL_CLI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function createMockRepo(repoRoot) {
  const templateDir = path.join(repoRoot, 'templates', 'platformer');
  await mkdir(path.join(templateDir, 'src'), { recursive: true });
  await writeFile(path.join(repoRoot, 'LICENSE'), 'Vibegg license');
  await mkdir(path.join(templateDir, 'scenarios'), { recursive: true });
  await mkdir(path.join(templateDir, 'node_modules', '.bin'), { recursive: true });
  await mkdir(path.join(templateDir, 'dist'), { recursive: true });
  await mkdir(path.join(templateDir, '.vite'), { recursive: true });
  await mkdir(path.join(templateDir, '.vibegg'), { recursive: true });

  await writeFile(
    path.join(templateDir, 'package.json'),
    JSON.stringify(
      {
        name: 'vibegg-platformer-template',
        version: '0.1.0',
        private: true,
        type: 'module',
        scripts: {
          dev: 'vite',
          typecheck: 'tsc --noEmit',
          test: 'vitest run',
          build: 'vite build',
        },
        dependencies: {
          phaser: '^3.90.0',
          '@vibegg/core': 'file:../../packages/core',
          '@vibegg/input': 'file:../../packages/input',
          '@vibegg/platformer': 'file:../../packages/platformer',
          '@vibegg/ui': 'file:../../packages/ui',
        },
        devDependencies: {
          typescript: '^5.9.0',
          vite: '^7.0.0',
        },
      },
      null,
      2
    ) + '\n'
  );
  await writeFile(path.join(templateDir, 'index.html'), '<!doctype html><title>Starter</title>\n');
  await writeFile(path.join(templateDir, 'src', 'main.ts'), 'export const started = true;\n');
  await writeFile(path.join(templateDir, 'scenarios', 'jump.json'), '{"name":"jump"}\n');

  // Excluded artifacts (including a symlink inside node_modules to ensure excluded dirs are not traversed)
  await writeFile(path.join(templateDir, 'node_modules', 'fake.js'), 'ignored\n');
  await symlink('../fake.js', path.join(templateDir, 'node_modules', '.bin', 'fake'));
  await writeFile(path.join(templateDir, 'dist', 'bundle.js'), 'ignored\n');
  await writeFile(path.join(templateDir, '.vite', 'cache.json'), '{}\n');
  await writeFile(path.join(templateDir, '.vibegg', 'jump.json'), '{}\n');
  await writeFile(path.join(templateDir, 'package-lock.json'), '{"lockfileVersion":3}\n');
  await writeFile(path.join(templateDir, 'tsconfig.tsbuildinfo'), '{}\n');
  await writeFile(path.join(templateDir, '.DS_Store'), 'junk\n');

  for (const pkgName of VENDORED_PACKAGES) {
    const pkgDir = path.join(repoRoot, 'packages', pkgName);
    await mkdir(path.join(pkgDir, 'src', 'internal'), { recursive: true });
    await mkdir(path.join(pkgDir, 'dist'), { recursive: true });
    await mkdir(path.join(pkgDir, 'node_modules', 'dep'), { recursive: true });
    await mkdir(path.join(pkgDir, 'test'), { recursive: true });

    const pkgDeps =
      pkgName === 'platformer'
        ? { '@vibegg/core': 'file:../core', '@vibegg/input': 'file:../../packages/input' }
        : {};

    await writeFile(
      path.join(pkgDir, 'package.json'),
      JSON.stringify(
        {
          name: `@vibegg/${pkgName}`,
          version: '0.1.0',
          type: 'module',
          exports: { '.': './src/index.ts' },
          dependencies: pkgDeps,
        },
        null,
        2
      ) + '\n'
    );
    await writeFile(path.join(pkgDir, 'src', 'index.ts'), `export const pkg = '${pkgName}';\n`);
    await writeFile(path.join(pkgDir, 'src', 'internal', 'helper.ts'), 'export const ok = 1;\n');

    // Non-src / build files that must NOT be copied into vendor/<pkg>
    await writeFile(path.join(pkgDir, 'dist', 'index.js'), 'should not copy\n');
    await writeFile(path.join(pkgDir, 'node_modules', 'dep', 'index.js'), 'should not copy\n');
    await writeFile(path.join(pkgDir, 'test', 'unit.test.ts'), 'should not copy\n');
    await writeFile(path.join(pkgDir, 'README.md'), 'should not copy\n');
  }

  // Copy real CLI runtime files + mock scenario/replay + mock tests into fixture packages/cli
  const cliDir = path.join(repoRoot, 'packages', 'cli');
  await mkdir(path.join(cliDir, 'test'), { recursive: true });
  await copyFile(path.join(REAL_CLI_DIR, 'package.json'), path.join(cliDir, 'package.json'));
  await copyFile(path.join(REAL_CLI_DIR, 'bin.mjs'), path.join(cliDir, 'bin.mjs'));
  await copyFile(path.join(REAL_CLI_DIR, 'create.mjs'), path.join(cliDir, 'create.mjs'));
  await writeFile(
    path.join(cliDir, 'scenario.mjs'),
    'export async function runScenario() { return 0; }\n'
  );
  await writeFile(path.join(cliDir, 'replay.mjs'), 'export const replayHelper = true;\n');
  await writeFile(path.join(cliDir, 'test', 'ignored.test.mjs'), 'throw new Error("no");\n');
  await writeFile(path.join(cliDir, 'extra.test.mjs'), 'throw new Error("no");\n');
}

test('sanitizeProjectName builds safe npm package names', () => {
  assert.equal(sanitizeProjectName('My Cool Game'), 'my-cool-game');
  assert.equal(sanitizeProjectName('  ..My__Game!! 2  '), 'my-game-2');
  assert.equal(sanitizeProjectName('بازی جدید'), 'vibegg-game');
  assert.equal(sanitizeProjectName('---'), 'vibegg-game');
  assert.equal(sanitizeProjectName('node_modules'), 'vibegg-game');
  assert.equal(sanitizeProjectName('a'.repeat(250)).length, 214);
});

test('createProject builds a standalone project outside the repo and handles spaces', async (t) => {
  const scratchRoot = await mkdtemp(path.join(os.tmpdir(), 'vibegg-create-test-'));
  t.after(() => rm(scratchRoot, { recursive: true, force: true }));

  const mockRepo = path.join(scratchRoot, 'repo root');
  await createMockRepo(mockRepo);

  const outsideBase = path.join(scratchRoot, 'outside workspace');
  await mkdir(outsideBase, { recursive: true });

  const result = await createProject({
    targetDir: 'My Space Game!',
    cwd: outsideBase,
    sourceRoot: mockRepo,
  });

  const targetDir = path.join(outsideBase, 'My Space Game!');
  assert.equal(result.targetDir, targetDir);
  assert.equal(result.projectName, 'my-space-game');
  assert.deepEqual(result.vendoredPackages, ['core', 'input', 'platformer', 'ui', 'cli']);

  assert.equal(await readFile(path.join(targetDir, 'vendor', 'LICENSE'), 'utf8'), 'Vibegg license');

  // Verify rewritten package.json
  const pkg = JSON.parse(await readFile(path.join(targetDir, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'my-space-game');
  assert.equal(pkg.dependencies.phaser, '^3.90.0');
  assert.equal(pkg.dependencies['@vibegg/core'], 'file:./vendor/core');
  assert.equal(pkg.dependencies['@vibegg/input'], 'file:./vendor/input');
  assert.equal(pkg.dependencies['@vibegg/platformer'], 'file:./vendor/platformer');
  assert.equal(pkg.dependencies['@vibegg/ui'], 'file:./vendor/ui');
  assert.equal(pkg.devDependencies['@vibegg/cli'], 'file:./vendor/cli');
  assert.equal(pkg.devDependencies.vite, '^7.0.0');

  // Verify template files included and build/temp artifacts excluded
  assert.equal(await exists(path.join(targetDir, 'index.html')), true);
  assert.equal(await exists(path.join(targetDir, 'src', 'main.ts')), true);
  assert.equal(await exists(path.join(targetDir, 'scenarios', 'jump.json')), true);
  assert.equal(await exists(path.join(targetDir, 'node_modules')), false);
  assert.equal(await exists(path.join(targetDir, 'dist')), false);
  assert.equal(await exists(path.join(targetDir, '.vite')), false);
  assert.equal(await exists(path.join(targetDir, '.vibegg')), false);
  assert.equal(await exists(path.join(targetDir, 'package-lock.json')), false);
  assert.equal(await exists(path.join(targetDir, 'tsconfig.tsbuildinfo')), false);
  assert.equal(await exists(path.join(targetDir, '.DS_Store')), false);

  // Verify only package.json and src/ were vendored for the 4 TS sibling packages
  for (const pkgName of VENDORED_PACKAGES) {
    const vendorPkgDir = path.join(targetDir, 'vendor', pkgName);
    assert.equal(await exists(path.join(vendorPkgDir, 'package.json')), true);
    assert.equal(await exists(path.join(vendorPkgDir, 'src', 'index.ts')), true);
    assert.equal(await exists(path.join(vendorPkgDir, 'src', 'internal', 'helper.ts')), true);
    assert.equal(await exists(path.join(vendorPkgDir, 'dist')), false);
    assert.equal(await exists(path.join(vendorPkgDir, 'node_modules')), false);
    assert.equal(await exists(path.join(vendorPkgDir, 'test')), false);
    assert.equal(await exists(path.join(vendorPkgDir, 'README.md')), false);
  }

  // Verify sibling package.json rewrite kept sibling paths valid inside vendor/
  const platformerVendorPkg = JSON.parse(
    await readFile(path.join(targetDir, 'vendor', 'platformer', 'package.json'), 'utf8')
  );
  assert.equal(platformerVendorPkg.dependencies['@vibegg/core'], 'file:../core');
  assert.equal(platformerVendorPkg.dependencies['@vibegg/input'], 'file:../input');

  // Verify vendor/cli runtime files were copied, tests excluded, and bin.mjs is executable
  const vendorCliDir = path.join(targetDir, 'vendor', 'cli');
  const vendorBinPath = path.join(vendorCliDir, 'bin.mjs');
  assert.equal(await exists(path.join(vendorCliDir, 'package.json')), true);
  assert.equal(await exists(vendorBinPath), true);
  assert.equal(await exists(path.join(vendorCliDir, 'create.mjs')), true);
  assert.equal(await exists(path.join(vendorCliDir, 'scenario.mjs')), true);
  assert.equal(await exists(path.join(vendorCliDir, 'replay.mjs')), true);
  assert.equal(await exists(path.join(vendorCliDir, 'test')), false);
  assert.equal(await exists(path.join(vendorCliDir, 'extra.test.mjs')), false);

  const binStat = await stat(vendorBinPath);
  assert.notEqual(binStat.mode & 0o111, 0, 'vendor/cli/bin.mjs should be executable');

  // Execute vendored CLI directly (shebang + local execution in a path with spaces)
  const helpRes = await execFileAsync(vendorBinPath, ['help'], { cwd: targetDir });
  assert.match(helpRes.stdout, /vibegg 0\.1\.0/);
  assert.match(helpRes.stdout, /create <new-directory>/);

  // Running `create` from the vendored CLI must fail with a helpful message and create nothing
  const secondTarget = path.join(outsideBase, 'should-not-exist');
  await assert.rejects(
    execFileAsync(process.execPath, [vendorBinPath, 'create', secondTarget], { cwd: targetDir }),
    (error) => {
      assert.notEqual(error.code, 0);
      assert.match(error.stderr, /vendored CLI/i);
      assert.match(error.stderr, /Vibegg repository/i);
      return true;
    }
  );
  assert.equal(await exists(secondTarget), false);
});

test('createProject refuses to overwrite existing files or directories and preserves them', async (t) => {
  const scratchRoot = await mkdtemp(path.join(os.tmpdir(), 'vibegg-overwrite-test-'));
  t.after(() => rm(scratchRoot, { recursive: true, force: true }));

  const mockRepo = path.join(scratchRoot, 'repo');
  await createMockRepo(mockRepo);

  const existingDir = path.join(scratchRoot, 'existing-dir');
  await mkdir(existingDir);
  const sentinelFile = path.join(existingDir, 'keep.txt');
  await writeFile(sentinelFile, 'precious data\n');

  await assert.rejects(
    createProject({ targetDir: existingDir, sourceRoot: mockRepo }),
    /already exists/i
  );
  assert.equal(await readFile(sentinelFile, 'utf8'), 'precious data\n');

  const existingFile = path.join(scratchRoot, 'existing-file');
  await writeFile(existingFile, 'do not touch\n');

  await assert.rejects(
    createProject({ targetDir: existingFile, sourceRoot: mockRepo }),
    /already exists/i
  );
  assert.equal(await readFile(existingFile, 'utf8'), 'do not touch\n');
});

test('createProject blocks symlinks in target and source trees without leaving partial output', async (t) => {
  const scratchRoot = await mkdtemp(path.join(os.tmpdir(), 'vibegg-symlink-test-'));
  t.after(() => rm(scratchRoot, { recursive: true, force: true }));

  const mockRepo = path.join(scratchRoot, 'repo');
  await createMockRepo(mockRepo);

  // 1. Target is an existing symlink to a directory
  const realTargetDir = path.join(scratchRoot, 'real-dir');
  await mkdir(realTargetDir);
  await writeFile(path.join(realTargetDir, 'keep.txt'), 'safe\n');
  const dirLink = path.join(scratchRoot, 'dir-link');
  await symlink(realTargetDir, dirLink);

  await assert.rejects(
    createProject({ targetDir: dirLink, sourceRoot: mockRepo }),
    /symbolic link/i
  );
  assert.equal((await lstat(dirLink)).isSymbolicLink(), true);
  assert.equal(await readFile(path.join(realTargetDir, 'keep.txt'), 'utf8'), 'safe\n');

  // 2. Target is a broken symlink
  const brokenLink = path.join(scratchRoot, 'broken-link');
  await symlink(path.join(scratchRoot, 'does-not-exist'), brokenLink);

  await assert.rejects(
    createProject({ targetDir: brokenLink, sourceRoot: mockRepo }),
    /symbolic link/i
  );
  assert.equal((await lstat(brokenLink)).isSymbolicLink(), true);

  // 3. Symlink inside template source tree must fail before creating target
  const secretFile = path.join(scratchRoot, 'secret.txt');
  await writeFile(secretFile, 'top-secret\n');
  const templateLeak = path.join(mockRepo, 'templates', 'platformer', 'src', 'leak.txt');
  await symlink(secretFile, templateLeak);

  const cleanTarget = path.join(scratchRoot, 'new-game-after-leak');
  await assert.rejects(
    createProject({ targetDir: cleanTarget, sourceRoot: mockRepo }),
    /symbolic link/i
  );
  assert.equal(await exists(cleanTarget), false);
});

test('createProject prevents recursive targets directly and through symlinks', async (t) => {
  const scratchRoot = await mkdtemp(path.join(os.tmpdir(), 'vibegg-recursion-test-'));
  t.after(() => rm(scratchRoot, { recursive: true, force: true }));

  const mockRepo = path.join(scratchRoot, 'repo');
  await createMockRepo(mockRepo);

  const nestedInTemplate = path.join(mockRepo, 'templates', 'platformer', 'nested-game');
  await assert.rejects(
    createProject({ targetDir: nestedInTemplate, sourceRoot: mockRepo }),
    /overlaps source directory/i
  );
  assert.equal(await exists(nestedInTemplate), false);

  const nestedInCli = path.join(mockRepo, 'packages', 'cli', 'nested-game');
  await assert.rejects(
    createProject({ targetDir: nestedInCli, sourceRoot: mockRepo }),
    /overlaps source directory/i
  );
  assert.equal(await exists(nestedInCli), false);

  const templateLink = path.join(scratchRoot, 'link-to-template');
  await symlink(path.join(mockRepo, 'templates', 'platformer'), templateLink);

  const nestedViaLink = path.join(templateLink, 'sneaky-game');
  await assert.rejects(
    createProject({ targetDir: nestedViaLink, sourceRoot: mockRepo }),
    /overlaps source directory/i
  );
  assert.equal(await exists(path.join(mockRepo, 'templates', 'platformer', 'sneaky-game')), false);
});
