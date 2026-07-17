import { Codex } from '@openai/codex-sdk';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { CodexCliStatus } from '../../shared/types.js';
import { getCodexImageRunStatus } from './codexImage.js';

const DEFAULT_TIMEOUT_MS = 180_000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

interface ProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

interface LastRun {
  at: string;
  ok: boolean;
  message: string;
}

let lastRun: LastRun | undefined;
const moduleRequire = createRequire(import.meta.url);

function customExecutable(): string {
  return process.env.YUNORA_CODEX_EXECUTABLE?.trim() || '';
}

function executableLabel(): string {
  return customExecutable() || '@openai/codex-sdk（项目内置运行时）';
}

function sdkCliScript(): string {
  const packageJson = moduleRequire.resolve('@openai/codex/package.json');
  return path.join(path.dirname(packageJson), 'bin', 'codex.js');
}

function processError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = 'code' in error ? String((error as NodeJS.ErrnoException).code || '') : '';
  if (code === 'ENOENT') return '未找到 Codex SDK 运行组件。请重新执行 npm install，或设置 YUNORA_CODEX_EXECUTABLE。';
  if (code === 'EACCES' || code === 'EPERM') return '找到了 Codex，但当前进程没有执行权限。请检查自定义可执行文件路径或安全软件设置。';
  return error.message;
}

function validateModel(model: string): string {
  const value = model.trim();
  if (!value) return '';
  if (!/^[a-zA-Z0-9._:/-]{1,120}$/.test(value)) throw new Error('Codex 模型名称包含不支持的字符');
  return value;
}

export function buildCodexArgs(model = ''): string[] {
  const safeModel = validateModel(model);
  return [
    'exec',
    '--skip-git-repo-check',
    '--sandbox', 'read-only',
    '--color', 'never',
    '--ephemeral',
    ...(safeModel ? ['--model', safeModel] : []),
    '-',
  ];
}

async function runProcess(args: string[], input = '', timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ProcessResult> {
  const configuredExecutable = customExecutable();
  const command = configuredExecutable || process.execPath;
  const commandArgs = configuredExecutable ? args : [sdkCliScript(), ...args];
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, {
      cwd: process.env.YUNORA_CODEX_WORKDIR?.trim() || os.tmpdir(),
      env: { ...process.env, NO_COLOR: '1' },
      shell: Boolean(configuredExecutable) && process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(command),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };
    const append = (current: string, chunk: Buffer | string) => {
      const next = current + chunk.toString();
      if (Buffer.byteLength(next, 'utf8') > MAX_OUTPUT_BYTES) {
        child.kill();
        finish(() => reject(new Error('Codex CLI 返回内容过大，已停止本次调用')));
      }
      return next;
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.on('data', chunk => { stdout = append(stdout, chunk); });
    child.stderr.on('data', chunk => { stderr = append(stderr, chunk); });
    child.on('error', error => finish(() => reject(new Error(processError(error)))));
    child.on('close', code => finish(() => {
      if (timedOut) return reject(new Error(`Codex CLI 调用超过 ${Math.round(timeoutMs / 1000)} 秒，已停止`));
      resolve({ stdout: stdout.trim(), stderr: stderr.trim(), exitCode: code ?? -1 });
    }));

    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });
}

async function runCodexSdk(prompt: string, model = '', timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
  const safeModel = validateModel(model);
  const safeTimeoutMs = Math.max(1_000, timeoutMs);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, safeTimeoutMs);
  try {
    const codex = new Codex();
    const thread = codex.startThread({
      ...(safeModel ? { model: safeModel } : {}),
      sandboxMode: 'read-only',
      workingDirectory: process.env.YUNORA_CODEX_WORKDIR?.trim() || os.tmpdir(),
      skipGitRepoCheck: true,
      approvalPolicy: 'never',
      webSearchMode: 'disabled',
      networkAccessEnabled: false,
    });
    const result = await thread.run(prompt, { signal: controller.signal });
    if (!result.finalResponse.trim()) throw new Error('Codex SDK 没有返回可用内容');
    return result.finalResponse.trim();
  } catch (error) {
    if (timedOut) throw new Error(`Codex SDK 调用超过 ${Math.round(safeTimeoutMs / 1000)} 秒，已停止`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function getCodexCliStatus(textEnabled: boolean, imageEnabled = textEnabled): Promise<CodexCliStatus> {
  const enabled = textEnabled || imageEnabled;
  const checkedAt = new Date().toISOString();
  const command = executableLabel();
  const transport = customExecutable() ? 'cli' : 'sdk';
  try {
    const result = await runProcess(['--version'], '', 8_000);
    if (result.exitCode !== 0) throw new Error(result.stderr || `Codex CLI 退出码 ${result.exitCode}`);
    const version = result.stdout.split(/\r?\n/).find(Boolean)?.trim() || '版本未知';
    const login = await runProcess(['login', 'status'], '', 8_000);
    const authenticated = login.exitCode === 0;
    const authMessage = (login.stdout || login.stderr).trim();
    const runtimeName = transport === 'sdk' ? 'Codex SDK' : '自定义 Codex CLI';
    const imageRun = getCodexImageRunStatus();
    const imageAvailable = authenticated;
    return {
      enabled,
      available: true,
      authenticated,
      transport,
      executable: command,
      version,
      checkedAt,
      message: !authenticated
        ? `${runtimeName} 可调用，但尚未登录。请在项目目录运行 npx codex login。`
        : textEnabled && imageEnabled
          ? `${runtimeName} 已同时用于文本与生图，并已通过 ChatGPT 登录。`
          : textEnabled
            ? `${runtimeName} 已用于文本生成，并已通过 ChatGPT 登录。`
            : imageEnabled
              ? `${runtimeName} 已用于图片生成，并已通过 ChatGPT 登录。`
          : `${runtimeName} 可调用且已登录，但当前未选为模型提供方。`,
      authMessage,
      lastRunAt: lastRun?.at,
      lastRunOk: lastRun?.ok,
      lastRunMessage: lastRun?.message,
      imageGeneration: {
        enabled: imageEnabled && imageAvailable,
        available: imageAvailable,
        model: 'gpt-image-2',
        message: !authenticated
          ? 'Codex 尚未登录，内置生图暂不可用。'
          : imageEnabled
            ? 'Codex 内置 ImageGen 已启用，生成图片计入 Codex 通用使用额度。'
            : 'Codex 内置 ImageGen 可用，但当前图片模型未选择 Codex。',
        lastRunAt: imageRun?.at,
        lastRunOk: imageRun?.ok,
        lastRunMessage: imageRun?.message,
      },
    };
  } catch (error) {
    const imageRun = getCodexImageRunStatus();
    return {
      enabled,
      available: false,
      authenticated: false,
      transport,
      executable: command,
      checkedAt,
      message: processError(error),
      lastRunAt: lastRun?.at,
      lastRunOk: lastRun?.ok,
      lastRunMessage: lastRun?.message,
      imageGeneration: {
        enabled: false,
        available: false,
        model: 'gpt-image-2',
        message: 'Codex 运行组件不可用，内置生图无法启用。',
        lastRunAt: imageRun?.at,
        lastRunOk: imageRun?.ok,
        lastRunMessage: imageRun?.message,
      },
    };
  }
}

export async function runCodexCli(prompt: string, model = '', timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
  const at = new Date().toISOString();
  try {
    let output: string;
    if (customExecutable()) {
      const result = await runProcess(buildCodexArgs(model), prompt, timeoutMs);
      if (result.exitCode !== 0) {
        const detail = (result.stderr || result.stdout || `退出码 ${result.exitCode}`).slice(-1200);
        throw new Error(`Codex CLI 调用失败：${detail}`);
      }
      output = result.stdout;
    } else {
      output = await runCodexSdk(prompt, model, timeoutMs);
    }
    if (!output) throw new Error('Codex 没有返回可用内容');
    lastRun = { at, ok: true, message: '最近一次 Codex 调用成功' };
    return output;
  } catch (error) {
    const message = processError(error);
    lastRun = { at, ok: false, message };
    throw new Error(message);
  }
}
