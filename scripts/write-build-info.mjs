#!/usr/bin/env node
/**
 * `dist/build-info.json` を書き出す（`npm run build` の tsc のあとに走る）。
 *
 * Claude Desktop には手元の `dist/index.js` を指す `rfcxml-mcp-dev` と、npm 公開版が
 * 同時に登録されることがある。どちらも `serverInfo` は同じ name / version なので、
 * 試用している dist がどの commit から作られたかを応答から確かめられなかった（#16）。
 * `src/build-info.ts` がこのファイルを読み、`instructions` の末尾に 1 行書く。
 *
 * git が無い・リポジトリでない環境では commit と dirty を省く。ビルドは止めない。
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'dist', 'build-info.json');

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

const info = { builtAt: new Date().toISOString() };

const commit = git(['rev-parse', '--short=7', 'HEAD']);
if (commit) {
  info.commit = commit;
  // 未追跡のファイルも含める。dist/ は .gitignore にあるので、ビルド自身は数えない。
  const status = git(['status', '--porcelain']);
  if (status !== undefined) info.dirty = status.length > 0;
}

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(info, null, 2)}\n`);
console.error(
  `build-info: ${info.commit ?? 'no git'}${info.dirty ? ' (dirty)' : ''} ${info.builtAt}`
);
