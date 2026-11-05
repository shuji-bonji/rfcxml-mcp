import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { formatBuildLine, readBuildInfo } from './build-info.js';
import { SERVER_INSTRUCTIONS } from './server.js';
import { PACKAGE_INFO } from './config.js';

function writeTemp(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'rfcxml-build-info-'));
  const path = join(dir, 'build-info.json');
  writeFileSync(path, content);
  return path;
}

describe('readBuildInfo', () => {
  it('reads commit, dirty and builtAt', () => {
    const path = writeTemp(
      JSON.stringify({ commit: 'f17116f', dirty: true, builtAt: '2026-11-05T07:00:00.000Z' })
    );
    expect(readBuildInfo(path)).toEqual({
      commit: 'f17116f',
      dirty: true,
      builtAt: '2026-11-05T07:00:00.000Z',
    });
  });

  it('returns undefined when the file does not exist', () => {
    expect(readBuildInfo(join(tmpdir(), 'rfcxml-no-such-dir', 'build-info.json'))).toBeUndefined();
  });

  it('returns undefined for malformed JSON', () => {
    expect(readBuildInfo(writeTemp('{ not json'))).toBeUndefined();
  });

  it('drops fields of the wrong type', () => {
    const path = writeTemp(JSON.stringify({ commit: 123, dirty: 'yes', builtAt: 'x' }));
    expect(readBuildInfo(path)).toEqual({ builtAt: 'x' });
  });
});

describe('formatBuildLine', () => {
  it('writes commit, dirty and build time', () => {
    expect(
      formatBuildLine('0.6.53', {
        commit: 'f17116f',
        dirty: true,
        builtAt: '2026-11-05T07:00:00.000Z',
      })
    ).toBe('Build: 0.6.53 (commit f17116f, dirty, built 2026-11-05T07:00:00.000Z)');
  });

  it('omits dirty for a clean build', () => {
    expect(formatBuildLine('0.6.53', { commit: 'f17116f', dirty: false, builtAt: 't' })).toBe(
      'Build: 0.6.53 (commit f17116f, built t)'
    );
  });

  it('omits commit when git was not available', () => {
    expect(formatBuildLine('0.6.53', { builtAt: 't' })).toBe('Build: 0.6.53 (built t)');
  });

  it('writes only the version without build-info', () => {
    expect(formatBuildLine('0.6.53', undefined)).toBe('Build: 0.6.53');
  });
});

describe('SERVER_INSTRUCTIONS', () => {
  it('ends with the Build line for the package version', () => {
    const lastLine = SERVER_INSTRUCTIONS.split('\n').at(-1) ?? '';
    expect(lastLine.startsWith(`Build: ${PACKAGE_INFO.version}`)).toBe(true);
  });

  it('keeps the scope declaration', () => {
    expect(SERVER_INSTRUCTIONS).toContain('It does NOT do the following');
  });
});
