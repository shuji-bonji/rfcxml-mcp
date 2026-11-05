/**
 * 動いている dist がどのビルドかを `instructions` に書くための情報（#16）。
 *
 * `npm run build` が `scripts/write-build-info.mjs` で `dist/build-info.json` を
 * 書き出す。`serverInfo` は dev 版（手元の `dist/index.js`）と npm 公開版で同じ
 * name / version になるうえ、クライアントがモデルに渡さないことが多い。
 * `instructions` はモデルがツールを呼ぶ前に読むので、ここに書く。
 */

import { readFileSync } from 'node:fs';

export interface BuildInfo {
  /** ビルドした時刻（ISO 8601、UTC） */
  builtAt?: string;
  /** `git rev-parse --short=7 HEAD`。git が無ければ無い */
  commit?: string;
  /** 未コミットの変更・未追跡のファイルがあったか。commit が無ければ無い */
  dirty?: boolean;
}

/** `dist/build-info.json` の位置。tsc の出力ではこのモジュールと同じ dist/ にある */
const DEFAULT_PATH = new URL('./build-info.json', import.meta.url);

/**
 * build-info を読む。ファイルが無い（`src` から直接動かしたとき）・壊れているときは
 * `undefined`。読めないことでサーバの起動を止めない。
 */
export function readBuildInfo(path: string | URL = DEFAULT_PATH): BuildInfo | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;

  const raw = parsed as Record<string, unknown>;
  const info: BuildInfo = {};
  if (typeof raw.builtAt === 'string') info.builtAt = raw.builtAt;
  if (typeof raw.commit === 'string') info.commit = raw.commit;
  if (typeof raw.dirty === 'boolean') info.dirty = raw.dirty;
  return info;
}

/**
 * `instructions` の末尾に置く 1 行。
 *
 * - `Build: 0.6.53 (commit f17116f, dirty, built 2026-11-05T07:00:00.000Z)`
 * - git の無い環境でビルドしたもの: `Build: 0.6.53 (built …)`
 * - build-info が無いとき: `Build: 0.6.53`
 */
export function formatBuildLine(version: string, info: BuildInfo | undefined): string {
  const parts: string[] = [];
  if (info?.commit) {
    parts.push(`commit ${info.commit}`);
    if (info.dirty) parts.push('dirty');
  }
  if (info?.builtAt) parts.push(`built ${info.builtAt}`);
  return parts.length > 0 ? `Build: ${version} (${parts.join(', ')})` : `Build: ${version}`;
}
