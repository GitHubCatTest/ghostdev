import { describe, it, expect } from 'vitest';
import { isLikelyDevProcess } from '../src/scanners/devServers.js';

const check = (cmd: string) => isLikelyDevProcess(cmd.split(/\s+/)[0].split('/').pop() ?? '', cmd);

describe('isLikelyDevProcess', () => {
  it('accepts common dev server commands', () => {
    expect(check('node /Users/me/app/node_modules/.bin/vite')).toBe(true);
    expect(check('next-server (v16.2.11)')).toBe(true);
    expect(check('/opt/homebrew/bin/python3.12 manage.py runserver')).toBe(true);
    expect(check('/usr/local/bin/bun run dev')).toBe(true);
    expect(check('/var/folders/x/T/go-build123/b001/exe/main')).toBe(true);
  });

  it('does not treat databases as dev servers just because their name contains "go"', () => {
    expect(check('/opt/homebrew/opt/mongodb-community/bin/mongod --config /opt/homebrew/etc/mongod.conf')).toBe(false);
    expect(check('/opt/homebrew/opt/postgresql@17/bin/postgres -D /opt/homebrew/var/postgresql@17')).toBe(false);
  });

  it('still catches dev servers whose path contains "arc" (e.g. a research folder)', () => {
    expect(check('node /Users/me/research/site/node_modules/.bin/next dev')).toBe(true);
  });

  it('rejects desktop apps and their bundled helpers', () => {
    expect(check('/Applications/Cursor.app/Contents/Frameworks/Cursor Helper (Plugin).app/Contents/MacOS/node')).toBe(false);
    expect(check('/Applications/Slack.app/Contents/MacOS/Slack')).toBe(false);
  });

  it('rejects language servers', () => {
    expect(check('node /Users/me/.vscode/extensions/pyright/langserver.index.js --stdio pyright')).toBe(false);
  });
});
