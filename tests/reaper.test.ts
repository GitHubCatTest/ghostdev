import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { reapProcesses, isSameProcess } from '../src/reaper/processReaper.js';
import { ZombieItem } from '../src/types.js';

describe('reapProcesses', () => {
  const mockItems: ZombieItem[] = [
    {
      id: 'dev-1234',
      type: 'dev-server',
      name: 'my-web-app (Next.js)',
      pid: 1234,
      rssBytes: 1.5 * 1024 * 1024 * 1024,
      rssFormatted: '1.50 GB',
      cpuPercent: 144.3,
      uptime: '2d 7h',
      uptimeSeconds: 198000,
      ports: [3000],
      command: 'next-server (v16.2.11)',
      reason: 'Forgotten server running for 2.3 days',
      killable: true,
    },
    {
      id: 'vm-colima-default',
      type: 'virtual-machine',
      name: 'Colima VM',
      pid: 5678,
      rssBytes: 8 * 1024 * 1024 * 1024,
      rssFormatted: '8.00 GB',
      cpuPercent: 0.1,
      uptime: '3d 0h',
      uptimeSeconds: 259200,
      ports: [],
      command: 'colima start',
      reason: '0 active containers',
      killable: true,
    },
  ];

  it('correctly calculates reaped memory in dry-run mode without killing', async () => {
    const res = await reapProcesses(mockItems, { dryRun: true });

    expect(res.reaped.length).toBe(2);
    expect(res.failed.length).toBe(0);
    expect(res.bytesReclaimed).toBe(9.5 * 1024 * 1024 * 1024);
    expect(res.formattedReclaimed).toBe('9.50 GB');
  });

  it('skips non-killable items', async () => {
    const unkillable = [{ ...mockItems[0], killable: false }];
    const res = await reapProcesses(unkillable, { dryRun: true });

    expect(res.reaped.length).toBe(0);
    expect(res.bytesReclaimed).toBe(0);
  });

  it('only treats a PID as the same process when its command still matches', () => {
    expect(isSameProcess('node server.js', 'node server.js')).toBe(true);
    expect(isSameProcess('node server.js', '/usr/bin/some-other-app')).toBe(false);
    expect(isSameProcess('node server.js', undefined)).toBe(false);
  });

  const liveItem = (pid: number, command: string): ZombieItem => ({
    ...mockItems[0],
    id: `dev-${pid}`,
    pid,
    command,
  });

  it('stops a real process and reports it as reaped', async () => {
    const child = spawn('sleep', ['30']);
    const exited = new Promise(resolve => child.on('exit', resolve));
    const res = await reapProcesses([liveItem(child.pid!, 'sleep 30')]);
    expect(res.failed).toEqual([]);
    expect(res.reaped.length).toBe(1);
    await exited;
  });

  it('leaves a process alone when its PID now runs a different command', async () => {
    const child = spawn('sleep', ['30']);
    try {
      const res = await reapProcesses([liveItem(child.pid!, 'node some-old-dev-server.js')]);
      expect(res.reaped.length).toBe(0);
      expect(res.failed.length).toBe(1);
      expect(child.exitCode).toBeNull();
      expect(child.killed).toBe(false);
    } finally {
      child.kill('SIGKILL');
    }
  });
});

