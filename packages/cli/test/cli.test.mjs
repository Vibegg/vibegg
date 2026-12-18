import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const CLI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN_PATH = path.join(CLI_DIR, 'bin.mjs');

async function runBin(args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [BIN_PATH, ...args], options);
    return { code: 0, stdout, stderr };
  } catch (error) {
    return {
      code: typeof error.code === 'number' ? error.code : 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

async function createFixtureGame(dir, scripts) {
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify(
      {
        name: 'fixture-game',
        version: '0.1.0',
        private: true,
        scripts,
      },
      null,
      2
    ) + '\n'
  );
}

test('help and version commands work and unknown commands fail cleanly', async () => {
  const helpRes = await runBin(['help']);
  assert.equal(helpRes.code, 0);
  assert.match(helpRes.stdout, /vibegg 0\.1\.0/);
  assert.match(helpRes.stdout, /create <new-directory>/);
  assert.match(helpRes.stdout, /scenario <name>/);
  assert.match(helpRes.stdout, /replay <trace\.json>/);
  assert.match(helpRes.stdout, /--cwd <path>/);

  const noArgRes = await runBin([]);
  assert.equal(noArgRes.code, 0);
  assert.match(noArgRes.stdout, /Usage:/);

  const versionRes = await runBin(['--version']);
  assert.equal(versionRes.code, 0);
  assert.equal(versionRes.stdout.trim(), '0.1.0');

  const unknownRes = await runBin(['unknown-cmd']);
  assert.notEqual(unknownRes.code, 0);
  assert.match(unknownRes.stderr, /Unknown command: unknown-cmd/);

  const missingCwdRes = await runBin(['check', '--cwd']);
  assert.notEqual(missingCwdRes.code, 0);
  assert.match(missingCwdRes.stderr, /Missing value for --cwd/);
});

test('check runs typecheck, test, and build in order from cwd and with --cwd (including spaces)', async (t) => {
  const scratchRoot = await mkdtemp(path.join(os.tmpdir(), 'vibegg-check-test-'));
  t.after(() => rm(scratchRoot, { recursive: true, force: true }));

  const gameDir = path.join(scratchRoot, 'my game dir');
  const logFile = path.join(gameDir, 'steps.log');
  const record = (step) =>
    `node -e "require('node:fs').appendFileSync('steps.log', '${step}\\n'); console.log('ran ${step}');"`;

  await createFixtureGame(gameDir, {
    typecheck: record('typecheck'),
    test: record('test'),
    build: record('build'),
  });

  // Run using --cwd from a different directory
  const res = await runBin(['--cwd', gameDir, 'check'], { cwd: scratchRoot });
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /ran typecheck/);
  assert.match(res.stdout, /ran test/);
  assert.match(res.stdout, /ran build/);
  assert.equal(await readFile(logFile, 'utf8'), 'typecheck\ntest\nbuild\n');

  // Run from inside the game directory without --cwd
  await rm(logFile);
  const localRes = await runBin(['check'], { cwd: gameDir });
  assert.equal(localRes.code, 0, localRes.stderr);
  assert.equal(await readFile(logFile, 'utf8'), 'typecheck\ntest\nbuild\n');
});

test('check stops on first failure and propagates exact exit code', async (t) => {
  const scratchRoot = await mkdtemp(path.join(os.tmpdir(), 'vibegg-check-fail-'));
  t.after(() => rm(scratchRoot, { recursive: true, force: true }));

  const failTypecheckDir = path.join(scratchRoot, 'fail typecheck');
  await createFixtureGame(failTypecheckDir, {
    typecheck: `node -e "require('node:fs').appendFileSync('steps.log', 'typecheck\\n'); console.error('ts broken'); process.exit(2);"`,
    test: `node -e "require('node:fs').appendFileSync('steps.log', 'test\\n');"`,
    build: `node -e "require('node:fs').appendFileSync('steps.log', 'build\\n');"`,
  });

  const tcRes = await runBin(['check', `--cwd=${failTypecheckDir}`], { cwd: scratchRoot });
  assert.equal(tcRes.code, 2);
  assert.match(tcRes.stderr, /ts broken/);
  assert.match(tcRes.stderr, /check failed at "typecheck" \(exit code 2\)/);
  assert.equal(await readFile(path.join(failTypecheckDir, 'steps.log'), 'utf8'), 'typecheck\n');

  const failTestDir = path.join(scratchRoot, 'fail test');
  await createFixtureGame(failTestDir, {
    typecheck: `node -e "require('node:fs').appendFileSync('steps.log', 'typecheck\\n');"`,
    test: `node -e "require('node:fs').appendFileSync('steps.log', 'test\\n'); process.exit(5);"`,
    build: `node -e "require('node:fs').appendFileSync('steps.log', 'build\\n');"`,
  });

  const testRes = await runBin(['check', '--cwd', failTestDir], { cwd: scratchRoot });
  assert.equal(testRes.code, 5);
  assert.match(testRes.stderr, /check failed at "test" \(exit code 5\)/);
  assert.equal(await readFile(path.join(failTestDir, 'steps.log'), 'utf8'), 'typecheck\ntest\n');

  const missingScriptDir = path.join(scratchRoot, 'missing-build');
  await createFixtureGame(missingScriptDir, {
    typecheck: 'node -e "process.exit(0)"',
    test: 'node -e "process.exit(0)"',
  });
  const missingRes = await runBin(['check', '--cwd', missingScriptDir], { cwd: scratchRoot });
  assert.equal(missingRes.code, 1);
  assert.match(missingRes.stderr, /Missing "build" script/);
});

test('dev runs npm run dev with exact exit code and without shell interpolation', async (t) => {
  const scratchRoot = await mkdtemp(path.join(os.tmpdir(), 'vibegg-dev-test-'));
  t.after(() => rm(scratchRoot, { recursive: true, force: true }));

  const gameDir = path.join(scratchRoot, 'dev game');
  await createFixtureGame(gameDir, {
    dev: 'node -e "console.log(JSON.stringify(process.argv.slice(1)));"',
  });

  const payload = '; echo INJECTED $(uname)';
  const okRes = await runBin(['dev', '--cwd', gameDir, '--', payload], { cwd: scratchRoot });
  assert.equal(okRes.code, 0, okRes.stderr);
  assert.equal(okRes.stdout.includes(JSON.stringify([payload])), true);
  assert.doesNotMatch(okRes.stdout, /^INJECTED$/m);

  const failingDir = path.join(scratchRoot, 'dev fail');
  await createFixtureGame(failingDir, {
    dev: 'node -e "console.error(\'dev boom\'); process.exit(4);"',
  });

  const failRes = await runBin(['dev', '--cwd', failingDir], { cwd: scratchRoot });
  assert.equal(failRes.code, 4);
  assert.match(failRes.stderr, /dev boom/);
});

test('scenario and replay dispatch to ./scenario.mjs runScenario({ cwd, command, argument })', async (t) => {
  const scratchRoot = await mkdtemp(path.join(os.tmpdir(), 'vibegg-scenario-dispatch-'));
  t.after(() => rm(scratchRoot, { recursive: true, force: true }));

  // Copy CLI files into an isolated temp directory with a stub scenario.mjs
  const tempCliDir = path.join(scratchRoot, 'cli');
  const tempGameDir = path.join(scratchRoot, 'game with spaces');
  await mkdir(tempCliDir, { recursive: true });
  await mkdir(tempGameDir, { recursive: true });

  await copyFile(path.join(CLI_DIR, 'package.json'), path.join(tempCliDir, 'package.json'));
  await copyFile(path.join(CLI_DIR, 'bin.mjs'), path.join(tempCliDir, 'bin.mjs'));
  await copyFile(path.join(CLI_DIR, 'create.mjs'), path.join(tempCliDir, 'create.mjs'));
  await writeFile(
    path.join(tempCliDir, 'scenario.mjs'),
    [
      'export async function runScenario({ cwd, command, argument }) {',
      '  console.log(JSON.stringify({ cwd, command, argument }));',
      '  return argument === "fail-me" ? 7 : 0;',
      '}',
      '',
    ].join('\n')
  );

  const tempBin = path.join(tempCliDir, 'bin.mjs');
  const realGameDir = await realpath(tempGameDir);

  const scenOk = await execFileAsync(
    process.execPath,
    [tempBin, 'scenario', 'pause-release', '--cwd', tempGameDir],
    { cwd: scratchRoot }
  );
  const scenPayload = JSON.parse(scenOk.stdout.trim());
  assert.equal(await realpath(scenPayload.cwd), realGameDir);
  assert.equal(scenPayload.command, 'scenario');
  assert.equal(scenPayload.argument, 'pause-release');

  const replayOk = await execFileAsync(
    process.execPath,
    [tempBin, 'replay', '.vibegg/my trace.json'],
    { cwd: tempGameDir }
  );
  const replayPayload = JSON.parse(replayOk.stdout.trim());
  assert.equal(await realpath(replayPayload.cwd), realGameDir);
  assert.equal(replayPayload.command, 'replay');
  assert.equal(replayPayload.argument, '.vibegg/my trace.json');

  await assert.rejects(
    execFileAsync(process.execPath, [tempBin, 'scenario', 'fail-me', '--cwd', tempGameDir], {
      cwd: scratchRoot,
    }),
    (error) => {
      assert.equal(error.code, 7);
      return true;
    }
  );

  await assert.rejects(
    execFileAsync(process.execPath, [tempBin, 'scenario'], { cwd: tempGameDir }),
    (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /Missing argument for scenario/);
      return true;
    }
  );

  await assert.rejects(
    execFileAsync(process.execPath, [tempBin, 'replay'], { cwd: tempGameDir }),
    (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /Missing argument for replay/);
      return true;
    }
  );
});
