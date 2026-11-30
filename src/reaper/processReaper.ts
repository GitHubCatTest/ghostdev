import { ReapOptions, ReapResult, ZombieItem } from '../types.js';
import { runCommand, formatBytes } from '../utils.js';

const COLIMA_PREFIX = 'vm-colima-';
const LIMA_PREFIX = 'vm-lima-';

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    // EPERM means the process exists but belongs to someone else
    return err?.code === 'EPERM';
  }
}

async function currentCommand(pid: number): Promise<string | undefined> {
  const res = await runCommand('ps', ['-o', 'command=', '-p', pid.toString()]);
  if (res.exitCode !== 0) return undefined;
  const cmd = res.stdout.trim();
  return cmd || undefined;
}

// A PID can be reused by an unrelated process between the scan and the kill
// (the menu bar app can act on a scan that is minutes old). Only kill when the
// PID still runs the exact command we scanned.
export function isSameProcess(scannedCommand: string, liveCommand: string | undefined): boolean {
  return liveCommand !== undefined && liveCommand.trim() === scannedCommand.trim();
}

async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return !isAlive(pid);
}

async function stopDevServer(item: ZombieItem): Promise<string | undefined> {
  const live = await currentCommand(item.pid);
  if (live === undefined) {
    return undefined; // Already gone: nothing to do, memory is already free
  }
  if (!isSameProcess(item.command, live)) {
    return `PID ${item.pid} now belongs to a different process, so it was left alone. Scan again.`;
  }

  // Stop child workers first so they do not linger as new orphans
  await runCommand('pkill', ['-TERM', '-P', item.pid.toString()]);

  try {
    process.kill(item.pid, 'SIGTERM');
  } catch (err: any) {
    if (err?.code === 'ESRCH') return undefined;
    return `Could not stop PID ${item.pid}: ${err?.code === 'EPERM' ? 'permission denied' : err?.message}`;
  }

  if (await waitForExit(item.pid, 1500)) return undefined;

  try {
    process.kill(item.pid, 'SIGKILL');
  } catch (err: any) {
    if (err?.code === 'ESRCH') return undefined;
    return `Could not force-stop PID ${item.pid}: ${err?.message}`;
  }

  if (await waitForExit(item.pid, 1000)) return undefined;
  return `PID ${item.pid} is still running after a force stop`;
}

async function stopItem(item: ZombieItem): Promise<string | undefined> {
  if (item.type === 'virtual-machine') {
    if (item.id.startsWith(COLIMA_PREFIX)) {
      const profile = item.id.slice(COLIMA_PREFIX.length);
      const res = await runCommand('colima', ['stop', '-p', profile]);
      return res.exitCode === 0 ? undefined : res.stderr || `Failed to stop Colima profile ${profile}`;
    }
    if (item.id.startsWith(LIMA_PREFIX)) {
      const instName = item.id.slice(LIMA_PREFIX.length);
      const res = await runCommand('limactl', ['stop', instName]);
      return res.exitCode === 0 ? undefined : res.stderr || `Failed to stop Lima instance ${instName}`;
    }
    return `Unknown virtual machine ${item.id}`;
  }

  if (item.type === 'memory-leak' && item.name.includes('Control Center')) {
    const res = await runCommand('killall', ['ControlCenter']);
    return res.exitCode === 0 ? undefined : res.stderr || 'Failed to restart Control Center';
  }

  if (item.type === 'dev-server' && item.pid > 0) {
    return stopDevServer(item);
  }

  return `Don't know how to stop ${item.name}`;
}

export async function reapProcesses(items: ZombieItem[], options: ReapOptions = {}): Promise<ReapResult> {
  const { dryRun = false } = options;
  const reaped: ZombieItem[] = [];
  const failed: { item: ZombieItem; error: string }[] = [];
  let bytesReclaimed = 0;

  for (const item of items) {
    if (!item.killable) continue;

    if (dryRun) {
      reaped.push(item);
      bytesReclaimed += item.rssBytes;
      continue;
    }

    try {
      const error = await stopItem(item);
      if (error) {
        failed.push({ item, error });
      } else {
        reaped.push(item);
        bytesReclaimed += item.rssBytes;
      }
    } catch (err: any) {
      failed.push({ item, error: err?.message || 'Unknown error during reap' });
    }
  }

  return {
    reaped,
    failed,
    bytesReclaimed,
    formattedReclaimed: formatBytes(bytesReclaimed),
  };
}
