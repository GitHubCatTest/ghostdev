import { ZombieItem } from '../types.js';
import { runCommand, formatBytes } from '../utils.js';

export interface ColimaProfile {
  name: string;
  status: string;
  memory?: number; // bytes
}

export interface LimaInstance {
  name: string;
  status: string;
  memory?: number; // bytes
}

// `colima list --json` and `limactl list --json` print one JSON object per line.
export function parseJsonLines<T>(stdout: string): T[] {
  const out: T[] = [];
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed) as T);
    } catch {
      // Skip lines that are not JSON (log output, warnings)
    }
  }
  return out;
}

// Colima names its Docker context "colima" for the default profile and
// "colima-<profile>" for the others.
export function colimaDockerContext(profile: string): string {
  return profile === 'default' ? 'colima' : `colima-${profile}`;
}

export function colimaVmItem(profile: ColimaProfile): ZombieItem {
  const memoryBytes = profile.memory && profile.memory > 0 ? profile.memory : 0;
  return {
    id: `vm-colima-${profile.name}`,
    type: 'virtual-machine',
    name: profile.name === 'default' ? 'Colima VM (Docker Runtime)' : `Colima VM (${profile.name})`,
    framework: 'Colima / Lima',
    pid: 0,
    rssBytes: memoryBytes,
    rssFormatted: memoryBytes ? formatBytes(memoryBytes) : 'unknown',
    cpuPercent: 0,
    uptime: 'Running',
    uptimeSeconds: 0,
    ports: [],
    command: profile.name === 'default' ? 'colima start' : `colima start -p ${profile.name}`,
    reason: 'VM is running with 0 running Docker containers (memory shown is what the VM reserves)',
    killable: true,
  };
}

export function limaVmItem(inst: LimaInstance): ZombieItem {
  const memoryBytes = inst.memory && inst.memory > 0 ? inst.memory : 0;
  return {
    id: `vm-lima-${inst.name}`,
    type: 'virtual-machine',
    name: `Lima VM (${inst.name})`,
    framework: 'Lima',
    pid: 0,
    rssBytes: memoryBytes,
    rssFormatted: memoryBytes ? formatBytes(memoryBytes) : 'unknown',
    cpuPercent: 0,
    uptime: 'Running',
    uptimeSeconds: 0,
    ports: [],
    command: `limactl start ${inst.name}`,
    reason: `Lima instance ${inst.name} is running in the background (memory shown is what the VM reserves)`,
    killable: true,
  };
}

export async function scanVirtualMachines(): Promise<ZombieItem[]> {
  const items: ZombieItem[] = [];

  // 1. Colima profiles. `colima status` logs to stderr, so use `colima list --json`.
  const colimaRes = await runCommand('colima', ['list', '--json']);
  if (colimaRes.exitCode === 0) {
    const profiles = parseJsonLines<ColimaProfile>(colimaRes.stdout);
    for (const profile of profiles) {
      if (profile.status !== 'Running') continue;

      const dockerPs = await runCommand('docker', ['--context', colimaDockerContext(profile.name), 'ps', '-q']);
      // If we cannot ask Docker, we cannot say the VM is idle. Leave it alone.
      if (dockerPs.exitCode !== 0) continue;

      const runningContainers = dockerPs.stdout.trim().split('\n').filter(Boolean);
      if (runningContainers.length === 0) {
        items.push(colimaVmItem(profile));
      }
    }
  }

  // 2. Plain Lima instances (Colima keeps its own in a separate Lima home, so
  // they do not show up here).
  const limaList = await runCommand('limactl', ['list', '--json']);
  if (limaList.exitCode === 0) {
    for (const inst of parseJsonLines<LimaInstance>(limaList.stdout)) {
      if (inst.status === 'Running') {
        items.push(limaVmItem(inst));
      }
    }
  }

  return items;
}
