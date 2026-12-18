#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { constants as osConstants } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CliError, createProject } from './create.mjs';

const CLI_DIR = path.dirname(fileURLToPath(import.meta.url));
const CHECK_SCRIPTS = ['typecheck', 'test', 'build'];

function readCliVersion() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '0.1.0';
  } catch {
    return '0.1.0';
  }
}

export function formatHelp() {
  const version = readCliVersion();
  return [
    `vibegg ${version}`,
    '',
    'Usage:',
    '  vibegg [--cwd <path>] <command> [args]',
    '  npm run vibegg -- [--cwd <path>] <command> [args]',
    '',
    'Commands:',
    '  help                      Show this help message',
    '  create <new-directory>    Create a standalone game project with vendored packages',
    '  dev                       Start the game dev server (npm run dev)',
    '  check                     Run typecheck, test, and build in order',
    '  scenario <name>           Run a named browser scenario via ./scenario.mjs',
    '  replay <trace.json>       Replay a saved scenario trace via ./scenario.mjs',
    '',
    'Options:',
    '  --cwd <path>              Game directory (defaults to current working directory)',
    '  -h, --help                Show this help message',
    '  -v, --version             Show CLI version',
  ].join('\n');
}

export function parseArgs(argv) {
  let cwd = null;
  const positional = [];
  const passthrough = [];
  let afterDoubleDash = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (afterDoubleDash) {
      passthrough.push(arg);
      continue;
    }
    if (arg === '--') {
      afterDoubleDash = true;
      continue;
    }
    if (arg === '--cwd') {
      if (i + 1 >= argv.length) {
        throw new CliError('Missing value for --cwd.');
      }
      cwd = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith('--cwd=')) {
      const value = arg.slice('--cwd='.length);
      if (!value) {
        throw new CliError('Missing value for --cwd.');
      }
      cwd = value;
      continue;
    }
    if (arg === '-h' || arg === '--help') {
      return { command: 'help', args: [], passthrough: [], cwd };
    }
    if (arg === '-v' || arg === '--version') {
      return { command: 'version', args: [], passthrough: [], cwd };
    }
    if (arg.startsWith('-')) {
      throw new CliError(`Unknown option: ${arg}\nRun "vibegg help" for usage.`);
    }
    positional.push(arg);
  }

  const [command = 'help', ...args] = positional;
  return { command, args, passthrough, cwd };
}

async function assertDirectory(dirPath, label = 'working directory') {
  const resolved = path.resolve(dirPath);
  let info;
  try {
    info = await stat(resolved);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new CliError(`Directory does not exist (${label}): ${resolved}`);
    }
    throw new CliError(`Cannot access ${label} "${resolved}": ${error?.message ?? error}`);
  }
  if (!info.isDirectory()) {
    throw new CliError(`Not a directory (${label}): ${resolved}`);
  }
  return resolved;
}

async function readGamePackageJson(gameDir) {
  const pkgPath = path.join(gameDir, 'package.json');
  let raw;
  try {
    raw = await readFile(pkgPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new CliError(
        `No package.json found in "${gameDir}". Run this command from a game directory or pass --cwd <path>.`
      );
    }
    throw new CliError(`Failed to read "${pkgPath}": ${error?.message ?? error}`);
  }

  let pkg;
  try {
    pkg = JSON.parse(raw);
  } catch (error) {
    throw new CliError(`Invalid JSON in "${pkgPath}": ${error?.message ?? error}`);
  }

  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    throw new CliError(`Expected a JSON object in "${pkgPath}".`);
  }
  return pkg;
}

function resolveNpmCommand(args) {
  if (process.platform !== 'win32') {
    return { command: 'npm', args };
  }

  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && /\.[cm]?js$/i.test(npmExecPath) && existsSync(npmExecPath)) {
    return { command: process.execPath, args: [npmExecPath, ...args] };
  }

  return { command: 'npm.cmd', args };
}

function runNpmScript(cwd, scriptName, extraArgs = []) {
  const npmArgs = ['run', scriptName];
  if (extraArgs.length > 0) {
    npmArgs.push('--', ...extraArgs);
  }

  const { command, args } = resolveNpmCommand(npmArgs);

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      shell: false,
    });

    const forwardSignal = (signal) => {
      if (!child.killed) {
        child.kill(signal);
      }
    };

    const onSigInt = () => forwardSignal('SIGINT');
    const onSigTerm = () => forwardSignal('SIGTERM');
    process.on('SIGINT', onSigInt);
    process.on('SIGTERM', onSigTerm);

    const cleanup = () => {
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);
    };

    child.once('error', (error) => {
      cleanup();
      reject(new CliError(`Failed to execute npm (${scriptName}): ${error.message}`));
    });

    child.once('close', (code, signal) => {
      cleanup();
      if (typeof code === 'number') {
        resolve(code);
        return;
      }
      const sigNum = signal && osConstants.signals[signal] ? osConstants.signals[signal] : 1;
      resolve(128 + sigNum);
    });
  });
}

function formatCdPath(targetPath) {
  const rel = path.relative(process.cwd(), targetPath) || '.';
  return /\s/.test(rel) ? `"${rel}"` : rel;
}

async function handleCreate(args, passthrough, cwd) {
  const positional = args.length === 0 && passthrough.length > 0 ? passthrough : args;
  if (positional.length === 0) {
    throw new CliError('Missing target directory. Usage: vibegg create <new-directory>');
  }
  if (positional.length > 1 || (args.length > 0 && passthrough.length > 0)) {
    throw new CliError('Too many arguments for create. Usage: vibegg create <new-directory>');
  }

  const baseDir = cwd ? await assertDirectory(cwd, '--cwd') : process.cwd();
  const result = await createProject({
    targetDir: positional[0],
    cwd: baseDir,
  });

  process.stdout.write(
    [
      `Created Vibegg project "${result.projectName}" at ${result.targetDir}`,
      `Vendored packages: ${result.vendoredPackages.join(', ')}`,
      '',
      'Next steps:',
      `  cd ${formatCdPath(result.targetDir)}`,
      '  npm install',
      '  npm run dev',
      '',
    ].join('\n')
  );
  return 0;
}

async function handleDev(args, passthrough, cwd) {
  if (args.length > 0) {
    throw new CliError(`Unexpected arguments for dev: ${args.join(' ')}`);
  }

  const gameDir = await assertDirectory(cwd ?? process.cwd(), '--cwd');
  const pkg = await readGamePackageJson(gameDir);
  if (!pkg.scripts || typeof pkg.scripts.dev !== 'string') {
    throw new CliError(
      `Missing "dev" script in "${path.join(gameDir, 'package.json')}". Run from a game directory or pass --cwd <path>.`
    );
  }

  return runNpmScript(gameDir, 'dev', passthrough);
}

async function handleCheck(args, passthrough, cwd) {
  if (args.length > 0 || passthrough.length > 0) {
    throw new CliError('Unexpected arguments for check. Usage: vibegg [--cwd <path>] check');
  }

  const gameDir = await assertDirectory(cwd ?? process.cwd(), '--cwd');
  const pkg = await readGamePackageJson(gameDir);

  for (const scriptName of CHECK_SCRIPTS) {
    if (!pkg.scripts || typeof pkg.scripts[scriptName] !== 'string') {
      throw new CliError(
        `Missing "${scriptName}" script in "${path.join(gameDir, 'package.json')}".`
      );
    }

    process.stdout.write(`[vibegg] check: ${scriptName}\n`);
    const exitCode = await runNpmScript(gameDir, scriptName);
    if (exitCode !== 0) {
      process.stderr.write(
        `[vibegg] check failed at "${scriptName}" (exit code ${exitCode})\n`
      );
      return exitCode;
    }
  }

  return 0;
}

async function handleScenario(command, args, passthrough, cwd) {
  const positional = args.length === 0 && passthrough.length > 0 ? passthrough : args;
  const usage =
    command === 'scenario'
      ? 'Usage: vibegg [--cwd <path>] scenario <name>'
      : 'Usage: vibegg [--cwd <path>] replay <trace.json>';

  if (positional.length === 0) {
    throw new CliError(`Missing argument for ${command}. ${usage}`);
  }
  if (positional.length > 1 || (args.length > 0 && passthrough.length > 0)) {
    throw new CliError(`Too many arguments for ${command}. ${usage}`);
  }

  const argument = positional[0];
  if (argument.trim().length === 0) {
    throw new CliError(`Empty argument for ${command}. ${usage}`);
  }

  const gameDir = await assertDirectory(cwd ?? process.cwd(), '--cwd');

  let mod;
  try {
    mod = await import('./scenario.mjs');
  } catch (error) {
    if (
      error &&
      error.code === 'ERR_MODULE_NOT_FOUND' &&
      !existsSync(new URL('./scenario.mjs', import.meta.url))
    ) {
      throw new CliError(
        `Cannot run "${command}": scenario runner module (./scenario.mjs) is not available in ${CLI_DIR}.`
      );
    }
    throw error;
  }

  if (typeof mod?.runScenario !== 'function') {
    throw new CliError(
      'Invalid ./scenario.mjs module: expected an exported async runScenario({ cwd, command, argument }) function.'
    );
  }

  const result = await mod.runScenario({
    cwd: gameDir,
    command,
    argument,
  });

  if (typeof result === 'number' && Number.isInteger(result)) {
    return result;
  }
  if (result && typeof result === 'object') {
    if (typeof result.exitCode === 'number' && Number.isInteger(result.exitCode)) {
      return result.exitCode;
    }
    if (typeof result.ok === 'boolean') {
      return result.ok ? 0 : 1;
    }
  }
  return typeof process.exitCode === 'number' ? process.exitCode : 0;
}

export async function runCli(argv = process.argv.slice(2)) {
  const { command, args, passthrough, cwd } = parseArgs(argv);

  switch (command) {
    case 'help':
      process.stdout.write(`${formatHelp()}\n`);
      return 0;
    case 'version':
      process.stdout.write(`${readCliVersion()}\n`);
      return 0;
    case 'create':
      return handleCreate(args, passthrough, cwd);
    case 'dev':
      return handleDev(args, passthrough, cwd);
    case 'check':
      return handleCheck(args, passthrough, cwd);
    case 'scenario':
    case 'replay':
      return handleScenario(command, args, passthrough, cwd);
    default:
      throw new CliError(`Unknown command: ${command}\nRun "vibegg help" for usage.`);
  }
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  runCli()
    .then((exitCode) => {
      process.exitCode = typeof exitCode === 'number' ? exitCode : 0;
    })
    .catch((error) => {
      if (error instanceof CliError) {
        process.stderr.write(`${error.message}\n`);
        process.exitCode = error.exitCode || 1;
      } else {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`${message}\n`);
        process.exitCode =
          typeof error?.exitCode === 'number' && error.exitCode !== 0 ? error.exitCode : 1;
      }
    });
}
