import { describe, it, expect } from 'vitest';
import { parseJsonLines, colimaDockerContext, colimaVmItem, limaVmItem } from '../src/scanners/virtualMachines.js';

describe('virtual machine parsing', () => {
  it('parses one JSON object per line and skips log lines', () => {
    const out = [
      '{"name":"default","status":"Running","memory":12884901888}',
      'time="2026-11-30" level=info msg="not json"',
      '{"name":"ci","status":"Stopped","memory":4294967296}',
    ].join('\n');
    const rows = parseJsonLines<{ name: string }>(out);
    expect(rows.map(r => r.name)).toEqual(['default', 'ci']);
  });

  it('maps Colima profiles to their Docker contexts', () => {
    expect(colimaDockerContext('default')).toBe('colima');
    expect(colimaDockerContext('ci')).toBe('colima-ci');
  });

  it('reads VM memory as bytes, not gigabytes', () => {
    const colima = colimaVmItem({ name: 'default', status: 'Running', memory: 12884901888 });
    expect(colima.rssBytes).toBe(12 * 1024 ** 3);
    expect(colima.rssFormatted).toBe('12.0 GB');
    expect(colima.id).toBe('vm-colima-default');

    const lima = limaVmItem({ name: 'dev', status: 'Running', memory: 4294967296 });
    expect(lima.rssBytes).toBe(4 * 1024 ** 3);
    expect(lima.rssFormatted).toBe('4.00 GB');
  });
});
