# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- **`instructions` の末尾に、動いているビルドを書く 1 行を足した**（#16）:
  - Claude Desktop に `rfcxml-mcp-dev`（手元の `dist/index.js`）と npm 公開版を同時に
    登録すると、どちらも `serverInfo` が `{ name: "@shuji-bonji/rfcxml-mcp",
    version: "0.6.53" }` になり、試用している dist がどの commit から作られたかを
    応答から確かめられなかった。`npm run build` を忘れたり、再起動を忘れたりすると、
    古い dist で試用していても気づけない。
  - `npm run build` が `scripts/write-build-info.mjs` で `dist/build-info.json`
    （commit・dirty・ビルド時刻）を書き、`src/build-info.ts` がそれを読んで
    `instructions` の最後に `Build: 0.6.53 (commit f17116f, dirty, built …)` を置く。
    git が無い環境では `Build: 0.6.53 (built …)`、`build-info.json` が無ければ
    `Build: 0.6.53` になる。`instructions` はモデルがツールを呼ぶ前に読むので、
    試用中のモデルがどのビルドかを答えられる。
  - 単体テスト 10 件（`build-info.test.ts`）と、E2E の `testInstructions` に 1 件
    （最後の行の版番号が `package.json` と、commit が `build-info.json` と一致する）。

## [0.6.53] - 2026-09-04

**レビューで挙がった不具合を 4 つの修正ブランチで直し、1 つにまとめた。**
XML 経路 1 件、要件抽出と `validate_statement` 8 件、テキスト経路 8 件、
取得経路・サーバ・CLI 5 件、それに文書と CI。要件が減った RFC は 1 本も無い。

### Fixed

XML 経路:

- **`<dl>/<dd>` `<aside>` `<blockquote>` `<figure>` `<table>` の中身が content block に
  なっていなかった**:
  - `orderedElements()` は節の直下の `<t>` / `<ul>` / `<ol>` / `<sourcecode>` /
    `<artwork>` しか見ていなかった。`<dd>` の中の `<t>`、`<aside>` / `<blockquote>`
    の中の `<t>`、`<figure>` の中の図、`<table>` は出ず、その中の BCP 14
    キーワードは `get_requirements` / `generate_checklist` / `validate_statement`
    のどれにも出なかった。RFC 9113 §4.1（Frame Format）は `<dd>` の中に
    `<bcp14>` が 6 個あるのに **0 件**、RFC 9051 は `<bcp14>` 457 個のうち 92 個
    （20%）が `<dd>` の中だった。
  - `collectElements()` が入れ物（節・`<dd>` / `<aside>` / `<blockquote>`）の中を
    集め、`paragraphOrder()` が入れ子の `pn`（`section-4.1-4.2.1` → `[4, 2, 1]`）
    を読んで並べる。`<table>` は `pn` が `table-1` で位置を持たないので、
    `annotateTableOrder()` がパース前に直前の `pn` から位置を作る。`<table>` は
    `TableBlock { headers, rows }` にし、本文の行から 1 行ずつ要件を取る
    （見出し行と要求 ID ラベルだけの行は取らない）。`<artwork type="svg">` は出さない。
  - 実測: RFC 9113 §4.1 が **0 → 4 件**、RFC 9051 §2.3.2 が 5 → 6 件、
    RFC 9000 §17.2 が 36 → 38 件。RFC 9000 の `includeContent` で artwork /
    sourcecode の block が 2 → 49、table が 0 → 7。目印の要件化率は RFC 9051 が
    0.75 → 0.92、RFC 9113 が 0.79 → 0.94、RFC 9260 が 0.81 → 0.95。XML を持つ
    31 本すべてで、修正前の要件文の集合は修正後の集合に含まれる。

要件抽出と `validate_statement`:

- **肯定レベルの `subject` / `action` が `MUST NOT` の `MUST` と小文字のキーワードに
  当たっていた**:
  - `parseRequirementComponents()` の正規表現は `\s+MUST\b` の形で `i` フラグ付き
    だった。RFC 8446 §4.5 の "Servers MUST NOT send this message, and clients
    receiving it MUST terminate the connection …" は `level: "MUST"` の要件が
    `subject: "servers"`, `action: "NOT send this message"` になり、
    `generate_checklist` の `role: "client"` から落ちていた。RFC 8446 §D.4 の
    "as they must be ignored" の小文字も読んでいた。
  - `requiredActionOf()` と同じ `\bMUST\b(?!\s+NOT)` にし、大文字だけに当てる。
    主語とキーワードのあいだの分詞句（`clients receiving it MUST`）は読み飛ばし、
    接続詞で結ばれた 2 つ目のキーワード（`… detail and SHOULD limit …`）は
    同じ文の手前のキーワードの直前の語を主語にする（`lastSubjectBefore()`）。
  - 実測（11 本・3,175 件）: 別の位置に当たっていた要件 **42 件 → 0 件**。

- **`level` を指定すると要件の `id` が変わっていた**:
  - `filter.level` の `continue` が `nextId()` より前にあり、絞り込むとその節の中で
    一致するものだけを 1 から数え直していた。RFC 6455 §5.1 の R-5.1-6（MAY）は
    `level: "MAY"` で R-5.1-2 になり、`validate_statement` が教えた id が
    `get_requirements` で引けなかった。
  - 内容由来の判定（重複排除・`hasSubstance` など）は `nextId()` の前、
    フィルタ由来の判定（section / level）は後に置く。
  - 実測: `get_requirements { rfc: 6455, section: "5.1", level: "MAY" }` が
    R-5.1-1 / 2 / 3 → **R-5.1-3 / 6 / 7**。crosscheck の X8 が id の並びも比べる
    ようにした（170 本・食い違い無し）。

- **主語 `user agent` の違反を検出できなかった**:
  - `SUBJECT_TERMS` は 1 語ずつ持つので主語は `user` になり、次の語 `agent` を
    限定語でないとみなして動詞に届かず、矛盾検出が常に空だった。RFC 9110 は
    36 件、RFC 6265 は 62 件中 38 件の要件が主語 `user agent` で、すべての違反が
    `isValid: true` だった。
  - `afterCompoundSubject()` で主語語が続くあいだを読み飛ばす。条件節の比較は
    双方に内容語があるときだけ行う（`if any` は `condition: "any"` になり、
    機能語しか無い）。
  - 実測: "A user agent includes the fragment component …"（RFC 9110 §10.1.3）が
    `true` → **`false`**（conflict R-10.1.3-1）。

- **選言で結ばれた固有名をすべて要求していた**:
  - RFC 9110 §8.6 の "MUST NOT send a Content-Length header field in any response
    with a status code of 1xx (Informational) or 204 (No Content)." に対し、204
    だけを述べた違反は `1xx` が無いので「別の行為」になり `true` だった。
    同型は 6 本で 11 件。
  - `identifierGroupsOf()` が名前の出現を並べ、括弧・読点・or / and・冠詞だけで
    つながる連なりを 1 つの並びにする。並びに `or` があれば群で、群ごとに 1 つを
    求める。
  - 実測: "… in a 204 (No Content) response." が `true` → **`false`**（R-8.6-7）。

- **動詞の後ろの否定（`sends no …`）を見ていなかった**:
  - `isNegatedVerb()` は動詞の前 2 語しか見ず、RFC 9110 §9.3.8 の
    `MUST NOT send content in a TRACE request` に対する "The client sends no
    content in a TRACE request." が `false` だった。後ろ 2 語の `no` / `nothing` /
    `none` / `neither` も否定とする。
  - 実測: 準拠を述べた 3 文が `false` → **`true`**。肯定の 2 文は `false` のまま。

- **小文字の `optional` / `required` がレベルになっていた**:
  - `extractRequirementLevel()` は `toUpperCase()` してから照合していた。
    "… echoes the optional cookie extension …"（RFC 8446）の optional が
    `OPTIONAL` になり、§4.2.2 の MUST と「レベルの対」で 8 件の矛盾を出していた。
    BCP 14 のキーワードは全大文字のときだけである（RFC 8174）。
  - 実測: `false`（conflicts 8 件）→ **`true`**（`detectedLevel: null`）。

- **主語直後の `lacking` が効かなかった**:
  - `findQualifierOnlyViolation()` は `lacks` / `lacking` / `missing` を `without`
    の言い換えとして拾うが、`findStatementVerb()` が `lacking` を限定語と認めず
    動詞に届かなかった。"An origin server lacking a clock generates a Date header
    field." が `true` だった。`SUBJECT_QUALIFIER_WORDS` に足す。
  - 実測: `true` → **`null`**（R-6.6.1-4 の `without` に触れていない旨の注記）。

- **`conflicts` が非空なのに `isValid: null` で、注記が「一致が無い」と読めた**:
  - 判定の根拠は最上位の一致だけで見ていた。RFC 6455 §5.1 の "A client MAY send
    unmasked frames to the server." は最上位 R-5.1-6 が段落内の一致だけで上に来て
    `_matchedKeywords: []`、`conflicts` に R-5.1-1 を並べながら `null` だった。
  - 矛盾の相手の一致が `MIN_SCORE_FOR_VERDICT` と
    `MIN_CONTENT_KEYWORDS_FOR_VERDICT` に届いていれば `false`。届かなければ
    `null` のまま、注記を「矛盾はあるが判定の閾値に届かない」にする。
  - 実測: `null` → **`false`**（conflicts [R-5.1-1]、注記無し）。

テキスト経路:

- **`Sections 4.1 and 4.2` を相互参照として拾っていなかった**:
  - `[Ss]ection\s+` は複数形に当たらず、RFC 9110 の .txt にある 4 か所の列挙を
    1 件も拾っていなかった。`createSectionReferenceRegex` を `[Ss]ections?` にし、
    `SECTION_LIST_TAIL` で ` and N` / ` or N` / `, and N` / `, N` を続けて取る。
    読点だけで続く番号は `Section 3, 2 octets long` と区別がつかないので、
    番号のあとに列挙の続きか文の切れ目が来るときだけ取る。別文書参照も同じ
    列挙を認め、`Sections 4.1 and 4.2 of [RFC9110]` は external 2 件になる。
  - 実測: `Sections 4.1 and 4.2 of this document` が `[]` →
    `[{section: "4.1"}, {section: "4.2"}]`。

- **`- N -` 形のページ番号が本文の式に当たっていた**:
  - RFC 822 のフッタ `August 13, 1982   - 1 -   RFC #822` を落とすために足した
    枝が、RFC 7049 §2.4.2 の `-1 - n.  Decoders` と RFC 4271 §4.3 の
    `Length - 23 - Total Path Attributes Length` に当たり、行が丸ごと消えて
    前後の文が繋がっていた。`isCenteredPageNumber()` は `- N -` を外した残りが
    空か、西暦か `RFC #N` を含むときだけフッタとする。
  - 実測: RFC 7049 §2.4.2 の R-2.4.2-1 が `Decoders that understand these tags
    MUST be able to decode bignums that have leading zeroes.` になった。corpus で
    `- N -` に当たる行は RFC 822 の 47 行（全部フッタ）と式の 3 行だけ。

- **付録の下位見出し（`A.x.y`）の判定が緩かった**:
  - `appendixHeader()` の `A.x.y` の枝は親の文字の一致しか見ておらず、RFC 2328 の
    折り返し `A.3.6 for details.` が §A.3.6 に、`A.4.1. Detailed formats … are
    described` が §A.4.1 になり、本物の見出しは番号の重複で手前の節に吸われていた。
    RFC 1305 §3 の折り返し `Appendix A for comprehensive list):` も Appendix A に
    なっていた。
  - 次の行が空く（または折り返しの 2 行目）こと、`A.x.y` は句読点で終わらず
    直前の付録の次に来る番号であること（`isSuccessorSectionNumber`）、`Appendix`
    明示は小文字で始まらず読点・コロンで終わらないことを求める。
  - 実測: RFC 2328 の §A.3.6 が `The Link State Acknowledgment packet`、§A.4.1 が
    `The LSA header` になった。RFC 1521 E.2 の題名が `Registration of New
    Access-type Values for Message/external-body` と 2 行を継ぐ。RFC 706 は
    折り返した本文が付録 A になっていたのが消え、節 1 → 0（本物の見出しは無い）。

- **リーダー無しの目次の全行が節になっていた**:
  - `isTableOfContentsEntry` はドットのリーダーを必須にしていた。RFC 1305 の目次は
    `3.2.     State Variables and Parameters 9` とリーダー無しでページ番号を書く
    ため目次の全行が節になり、本文の見出しは番号を持たないので取り直しも効かな
    かった。
  - `leaderlessToc()` は「番号 + 題名 + 数字で終わる」行が空行だけを挟んで 3 行
    以上続き、ページ番号が減らず、段のある番号を含む塊を目次とする。目次の題名と
    同じ番号無しの行は `tocTitleHeader()` が目次の並びの順に照合し、目次の番号で
    節にする。
  - 実測: RFC 1305 の節が **52 → 95**。題名にページ番号が付いた節は 0。

- **付録の中の定義が最後の番号付き節に付いていた**:
  - `extractTextDefinitions()` は数字の見出ししか見ておらず、RFC 1812 の
    Appendix B（GLOSSARY）の用語が §11（REFERENCES）に、RFC 8446 の Appendix E.1
    の用語が §12.2 に付いていた。`extractTextSections()` と同じ
    `appendixHeader()` で節を進める。
  - 実測: RFC 1812 の section `11` の定義が **73 → 0 件**、`B` が 41 件。
    RFC 8446 は `E.1` 6 件・`E.2` 4 件。付録の見出し自体が定義として出ていたもの
    （RFC 791 / 1057 / 1323 / 3550 / 3711 / 4291）が消えた。

- **`[TAG:n]` 形の参考文献で末尾の句点を必須にしていた**:
  - RFC 1812 は `ARCH:8.` と `ARCH:9` を混ぜて書く。104 件のうち 19 件が直前の
    項目に繋がれ、ARCH:8 の題名が ARCH:9 のものになっていた。落ちた行は
    `hangingDefinition()` にも当たり、参考文献の項目 19 件が用語として出ていた。
  - 実測: RFC 1812 の参照 **85 → 104 件**、定義 75 → 56 件（付録の追跡と合わせて 55）。

- **字下げした見出しの折り返し 2 行目が要件文に混ざっていた**:
  - `indentedSectionHeader()` は 2 行目を題名に継ぐが、呼び出し側が `index` を
    進めていなかったため同じ行が本文としても読まれ、RFC 1122 §4.2.2.9 の要件文が
    `3.3, page 27 A TCP MUST …` から始まっていた。継いだ最後の行を `lastLine` で
    返し、呼び出し側はそこまで進める。
  - 実測: R-4.2.2.9-1 が `A TCP MUST use the specified clock-driven selection of
    initial sequence numbers.` になった。節 127・要件 299 は変わらない。

- **下線付き見出し・小文字の `[page N]`・`Title:` 欄を読めていなかった**:
  - RFC 826 は `Notes:` の次の行に `------` を置くため、「見出しの直後は空行」の
    条件で節 0 件だった。RFC 768・1191 は `[page 1]` と小文字で書き、フッタが
    残って次ページの柱 `28 Aug 1980` が唯一の節になり、題名に下線が付いていた。
    RFC 1 の表紙は `Title:` `Author:` `Installation:` の欄で、3 行を繋いで題名に
    していた。
  - `unnumberedHeadings()` は直後が `-{3,}` / `={3,}` なら見出しとし、下線の行は
    本文に入れない。`PAGE_FOOTER` は大文字小文字を区別しない。
    `extractTextTitle()` は `Title:` の値だけを採る。
  - 実測: RFC 826 の節 **0 → 12**、RFC 768 の節 1 → 9（題名 `User Datagram
    Protocol`）、RFC 1 の題名 `Host Software`、RFC 1191 の参照 10 → 11。

取得経路・サーバ・CLI:

- **Datatracker に届かないときに `category: "info"` / `stream: "IETF"` を
  返していた**:
  - `fetchRFCMetadata` は document API が失敗したときにこの 2 つを既定値として
    返し、対応表に無い値も同じになっていた。RFC 1（`std_level = unkn`,
    `stream = legacy`）が info / IETF になり、RFC 9112（Proposed Standard）は
    API 不達で info になった。取れなかったことは応答のどこにも出なかった。
  - `category` / `stream` を optional にし、不達のときと対応表に無い値のときは
    省く。不達の理由は `_sourceNote` に書く。
  - 実測: `get_rfc_structure { rfc: 1 }` の metadata から `category` / `stream` が
    消えた。Datatracker を不達にした RFC 9112 は `_sourceNote: "IETF Datatracker
    API was not reachable (…); category, stream and abstract are omitted."`。
    `stream = legacy` の RFC 792 / 793 / 854 / 1035 の出力見本から `stream` が消えた。

- **同じ RFC への同時呼び出しがその数だけ取得と解析をしていた**:
  - `xmlCache` / `textCache` / `parseCache` は結果が入るまで何も持たない。
    `InFlightMap` を `fetchRFCXML` / `fetchRFCText` / `fetchRFCMetadata` /
    `getParsedRFC` に置き、2 本目以降は 1 本目の Promise を返す。終わった Promise
    は成功・失敗を問わず外す。
  - 実測: `get_requirements { rfc: 9112 }` を 3 本同時に出したときの
    `Fetched from rfcEditor` が **3 行 → 1 行**。

- **`get_related_sections` が空文字を References に一致させ、無い節を正常応答で
  返していた**:
  - `findSection` の `'' === ''` が番号無しの References に一致していた。無い節は
    `{ error }` を正常応答として返しており、`rfc: 0` や 404 と形が違った。
  - `section` に `minLength: 1`、無い節は throw して `isError: true` にそろえる。
    `get_requirements` の無い節は絞り込みの結果が空（`total: 0`）であり変えていない。
  - 実測: `{ section: "" }` が `isError: true`（入力検証）、`{ section: "99.99" }`
    が `isError: true`。

- **`rfcxml-prefetch` がテキストだけの RFC を毎回取り直し、`--force` がテキストに
  効かず、`--rfc 9110abc` を通していた**:
  - skip 判定は `xml/rfcN.xml` の有無だけを見ていた。XML の無い RFC 8649 は毎回
    404 を 2 本投げてから `Text loaded from disk cache` になり、`fetched` と数え
    られた。`--rfc` は `parseInt` で `9110abc` を 9110 として通した。
  - skip 判定は `xml/` と `text/` の両方、`--force` は両方に `forceFresh`、
    番号は数字のみ。引数の誤りは exit 1（従来 2）。
  - 実測: `--range 8649-8650` の 2 回目が `1 fetched, 1 skipped` →
    **`0 fetched, 2 skipped`**。`--rfc 9110abc` が exit 0 → exit 1。

- **XML の一時的な失敗（5xx・タイムアウト）で 8650 以降が失敗していた**:
  - テキストへ落ちる条件は `isOldRFC`（8650 未満）だけで、`fetchRFCXML` は 404 と
    5xx を同じエラーに載せ替えていた。rfc-editor.org が 5xx を返すと RFC 9110 でも
    `.txt` を試さずに失敗した。
  - `RFCXMLNotAvailableError.notFound`（全取得元が 404）を持たせ、404 以外なら
    テキストに落ちる。その結果は `xmlFetchError` を持ち、各ツールの `_sourceNote`
    に「XML の取得に失敗した（一時的な失敗の可能性）」を足す。`parseCache` には
    入れない（次の呼び出しで XML をもう一度試す）。
  - 実測（XML の取得元を 503 に）: `get_rfc_structure { rfc: 9110 }` が
    `isError: true` → `_source: "text"`、節 21、`_sourceNote` に
    `XML fetch failed ([rfcEditor] HTTP 503; [datatracker] HTTP 503); this may be
    temporary …`。実 404 の RFC 99999 は従来どおり `isError: true`。

文書・CI・その他:

- **`logger.debug` が stdout に書いていた**: stdio トランスポートでは stdout が
  JSON-RPC の線で、`DEBUG=1` で使うと壊れる状態だった。4 レベルすべてを
  `console.error` に書く。未使用の `HTTP_CONFIG.maxRetries` を外した（リトライは
  無く、rfcEditor + datatracker の並列取得が唯一の冗長化である）。
- **README の出力見本を現行の出力にそろえた**: `npm run build` 後の実出力から
  切り出した（RFC 9293 の `get_rfc_structure` / `get_requirements` /
  `get_rfc_dependencies` / `generate_checklist`、RFC 6455 の `validate_statement`
  とテキスト経路の `get_rfc_structure`）。構成図から IETF Tools を外し、
  `validate_statement` は「適合判定ではない。`isValid` は三値」と書いた。
  「Disk cache and `rfcxml-prefetch`」の節と、版固定・`RFCXML_CACHE_DIR` の
  設定例を足した。
- **`ci.yml` と `publish.yml` に `test:e2e` を足した**（`ci.yml` は `build` のあとの `e2e` ジョブ）。`tests/audit/README.md` から件数を消し、
  `corpus.mjs` / `invariants.mjs` を正とした。

### Added

- **テストを 88 件足した**（534 → 622）。E2E を 4 件足した（72 → 76）。
- **crosscheck に X14 を足した**（`<dd>` の中の `<bcp14>` が要件になる）。修正前の
  dist では 13 本が落ちる。**X8 は id の並びまで比べる**ようにした（MAY も含む）。
- **`.github/workflows/audit.yml`**: 週次（月曜 00:00 UTC）と `workflow_dispatch` で
  `audit` → `crosscheck` → `snapshot` を回す。`tests/audit/.cache` を
  `actions/cache` に載せる。
- **全ツールの `inputSchema` に `additionalProperties: false`**。
  `get_requirements { rfc: 9110, sections: ["3.5"] }`（正しくは `section`）は
  受け取られ、無視され、全件 427 件が返っていた。`isError: true` になる。
- corpus に RFC 7049 を足した（170 → 171）。

### Known

- XML 経路: RFC 9113 §4.1 は `<bcp14>` が 6 個で要件は 4 件。1 文に同じレベルが
  2 回ある文が 2 つあり、重複排除（節 + レベル + 要件文）で畳まれる。`<table>` の
  本文の行にキーワードを持つ RFC は corpus の XML 32 本に無く、その経路は単体
  テストでのみ検証している。`<figure>` の `<name>` は content に出さない。
  `<dt>` の用語は `fullContext` に含めない。
- `validate_statement`: `extractRequirementLevel` は小文字のキーワードをレベルと
  しなくなった（既存テスト「should be case insensitive」を反転させた）。旧動作に
  依存していた利用者は `detectedLevel: null` を見る。`identifierGroupsOf` は
  `a) … or b) …` の並びを 1 つの群と読む（RFC 9110 §13.1.2 の 304 と 412 は
  厳密には選言だが、違反の検出には影響しない）。`detectedSubject` は依然
  `user`（`user agent` ではない）。
- テキスト経路: RFC 768 は本文の 1 行段落 `A user interface should allow` が
  番号無しの見出しの条件を満たし、節 `5` になる。RFC 1305 の目次にある 4 節
  （4.2.2、E.4、G.1.2、G.3）は原文の書式の乱れで取れない。RFC 826 の題名は
  `Notes:` のように `:` を残す。`- N -` 形のフッタは corpus では RFC 822 だけで、
  西暦か `RFC #N` を伴わない形が出てきたら `PAGE_NUMBER_COMPANION` を広げる。
  `D1` に RFC 3411（`Sections 6, 7, 8, 9, 10 and 11` と書くが §11 は無い）、
  `E5` に RFC 7049（`[MessagePack]` の題名が目印と同じ）を記録した。
- 取得経路: XML の一時失敗の結果は `parseCache` に入れないので、障害が続くあいだは
  呼び出しごとに XML の取得（最大 30 秒のタイムアウト）を試してからテキストに
  落ちる。短い TTL で cache する案がある。`rfcxml-prefetch` の引数の誤りの exit
  code を 2 → 1 に変えた。

## [0.6.52] - 2026-09-04

**corpus を 156 本から 170 本に広げ、3 件直した。** 本体の不具合は RFC 1661
（PPP）が出した 1 件で、20 節が構造から落ちていた。

### Fixed

- **改ページと柱を同じ行に書く RFC で、ページ先頭の見出しを消していた**:
  - `stripPageFurniture` は、フッタのあと改ページ文字の行を落とし、**さらに
    次の 1 行**を柱として落とす。RFC 1661 は
    `\fRFC 1661                Point-to-Point Protocol                July 1994`
    と改ページ文字と柱を 1 行に書くので、柱はもう落ちている。次の行まで
    落としていたため、**ページの先頭に来る見出しが消えていた**。
  - 実測: RFC 1661 の節が **15 → 36**。目次にある `1.2 Terminology`
    `2 PPP Encapsulation` `3 PPP Link Operation` など 20 節が構造に無かった。

- **月を 3 文字に略すヘッダから公開年月を取れていなかった**:
  - RFC 706 は `Nov 1975` と書く。実測（RFC 170 本）: `metadata.date` が空の
    RFC は 0 本になった。

- **引用符を使わない参照の題名に出典が残っていた**:
  - RFC 3168 の
    `[RFC2401] Kent, S. and R. Atkinson, Security Architecture for the Internet
    Protocol, RFC 2401, November 1998.` は句点が末尾にしか無く、「最長の部分を
    採る」規則に入らないため、題名に `RFC 2401, November 1998` が残っていた
    （`E4` が見つけた）。`, RFC N` 以降を落とす。
  - 実測: 題名が直った参照 **14 件**。正誤表の題名も
    `RFC Errata, Erratum ID 2541, RFC 2460.` から
    `RFC Errata, Erratum ID 2541` になり、RFCXML 経路の形に近づいた。

### Added

- **corpus を 156 本 → 170 本にした**。足したのは 9260 / 9535（2020 年代 XML）、
  3168 / 3022 / 3376 / 3810（2000 年代）、2205 / 2401（1990 年代後半）、
  1994 / 1661 / 1771（1990 年代前半）、856（1980 年代）、706 / 675（1970 年代）。
- **テストを 3 つ足した**（531 → 534）

### Known

- `D1` に RFC 3022 を記録した。RFC 3022 は最上位の節を `6.0. NAT limitations`
  と書くが、本文は `section 6 of this document` と引く。構造にあるのは `6.0`
  であって `6` ではない。

## [0.6.51] - 2026-09-04

**corpus を 142 本から 156 本に広げ、4 件直した。** 1980 年代の RFC を厚くした
（765 / 950 / 917 / 1011 / 1042 / 741）。

### Fixed

- **番号を持たない見出しに、同じ番号を 2 度振っていた**:
  - 段の深さに上限があるため、上限より深い見出しが 2 つの塊に分かれて現れると
    同じ番号が 2 度出る。RFC 765 は転送形式の一覧（`ASCII Format` …）と
    ページ構造の一覧（`Header Length` …）がどちらも 4 段目に来て、
    **`3.1.1.1` から `3.1.1.5` が 2 度**立っていた（`A1` が見つけた）。
  - 番号が重なると `findSection` がどちらを引くか定まらない。既に使った番号は
    飛ばす。

- **文書名を二重引用符で書く別文書参照を見ていなかった**:
  - 1980〜90 年代の RFC は角括弧の目印を使わず、題名をそのまま引く。
    RFC 1191 §3.1 の
    `Section 4.2.2.6 of "Requirements for Internet Hosts -- Communication
    Layers"` は §4.2.2.6 をこの RFC の節として返していた（RFC 1191 に
    §4.2.2.6 は無い）。

- **`get_related_sections` が実在しない節を返していた**:
  - 原文が実在しない節を指していることがある。RFC 1323 §1.2 は
    `as explained in Section 5.3 and Appendix B` と書くが、RFC 1323 に §5.3 は
    無い。番号だけ返しても引けないので、題名を `Unknown` にして返していた。
  - 実在する節だけを返す。原文の側の食い違いは `D1`（相互参照の参照先が
    実在する）が引き続き測る。

### Added

- **corpus を 142 本 → 156 本にした**。足したのは 9449 / 9420（2020 年代 XML）、
  3492 / 4193（2000 年代）、1889（1990 年代後半）、1191 / 1323 / 1583
  （1990 年代前半）、1011 / 1042 / 950 / 917 / 765（1980 年代）、741（1970 年代）。
- **テストを 2 つ足した**（529 → 531）

### Known

- `D1` に RFC 1323 を、`E7` に RFC 741 を、`F3` に RFC 9449 を記録した。
  - RFC 1323 §1.2 の §5.3 は原文の側の食い違い。
  - RFC 741 の参考文献は RFC 733 / 822 と同じく目印を持たない段落が並ぶ。
  - RFC 9449 §4.3 の 1,435 文字は
    `To validate a DPoP proof, the receiving server MUST ensure the following:`
    に続く 12 項目を取り込んだもので、1 件の要件として正しい。

## [0.6.50] - 2026-09-04

**corpus を 127 本から 142 本に広げ、6 件直した。** RFC 822（1982 年のメール
書式）が 3 件、RFC 7515（JWS）が 1 件、ほかに 2 件。

### Fixed

- **中央に `- N -` と書くページフッタを落としていなかった**:
  - フッタは `[Page N]` の形だけを見ていた。RFC 822 は
    `     August 13, 1982               - 1 -                      RFC #822`
    と書く。フッタと分からないため、次のページの先頭にある柱
    （`     Standard for ARPA Internet Text Messages`）が本文に残り、
    **それが節として 40 件立っていた**（RFC 822 の節 104 件のうち）。

- **文書全体が字下げされている RFC を読めていなかった**:
  - RFC 822 は本文も見出しも 5 桁目から組む。節見出しは 1 桁目から始まる前提で
    見ているため、**節が 1 つも取れていなかった**。取れていた 104 件はページの
    柱と本文の折り返しである。
  - 最小の字下げを測って、その分を外してから読む。実測（RFC 142 本）: 最小の
    字下げが 1 桁以上あるのは RFC 822 だけで、ほかはすべて 0 桁である。
  - 実測: RFC 822 の節が **104 → 121**。うち本物の節が 0 → 121。

- **題名を空行で割る RFC の題名を取れていなかった**:
  - RFC 822 と RFC 733 は
    `STANDARD FOR THE FORMAT OF` / 空行 / `ARPA INTERNET TEXT MESSAGES` と
    書く。最初の空行で切ると前半だけになる。
  - **前置詞・接続詞で終わっているときだけ**続きを取る。完結している題名の
    あとに続く行（著者名や日付）は取らない。

- **付録の題名が小文字の引用で始まると落としていた**:
  - 1 段目の付録は題名が大文字か数字で始まることを求めていた。本文の
    `B. Smith` のような行を拾わないための規則だが、`Appendix` の語がある
    ときにも課していた。RFC 7515 の
    `Appendix B.  "x5c" (X.509 Certificate Chain) Example` が落ち、
    **「A の次は B」の順番が合わなくなって続く C〜F も落ちていた**。
  - `Appendix` と書いていないときだけ課す。実測: RFC 7515 の節 76 → 81。

- **番号のあとに句点が入る別文書参照**:
  - RFC 8628 §3.1 は `as described in Section 3.2.1. of [RFC6749].` と書く。
    句点を認めていなかったため、RFC 8628 に無い §3.2.1 を返していた。
    突き合わせの `X10` / `X13` が見つけた。

### Added

- **corpus を 127 本 → 142 本にした**。足したのは 9369 / 9460（2020 年代 XML）、
  8415 / 8628 / 7515 / 7517 / 6298（2010 年代）、4585 / 5755 / 3412 / 4648
  （2000 年代）、1918 / 2046（1990 年代後半）、822 / 1057（1980 年代）。
- **テストを 4 つ足した**（525 → 529）

### Known

- RFC 822 を `A5`（題名）と `E7`（参照 0 件）に記録した。字下げを外したことで
  ヘッダ塊の形が変わり、本文からの題名が取れなくなった（`get_rfc_structure` は
  Datatracker の題名に落とすので、返る値は空にならない）。参考文献は RFC 733 と
  同じく目印を持たない段落が並ぶ形である。
- `A6` に RFC 2046 と RFC 5755 を、`D1` に RFC 4585 / 5755 / 9369 を記録した。
  RFC 9369 §3.3.2 は `The labels used in [QUIC-TLS] to derive packet protection
  keys (Section 5.1), header protection keys (Section 5.4), …` と書く。文書名は
  文頭に 1 度しか出ず、括弧の中の節番号とは離れている。RFC 6376 の `ibid` と
  同じ形で、機械では結び付けられない。

## [0.6.49] - 2026-09-04

**corpus を 112 本から 127 本に広げ、4 件直した。** RFC 4949（セキュリティ
用語集）と RFC 951（BOOTP）・RFC 3164（syslog）が、これまでに無い形を出した。

### Fixed

- **法令の条番号を、この RFC の節として拾っていた**:
  - RFC 4949 は米国法を `Section 111(d)`、`Section 552` (FOIA)、
    `Title 40 U.S.C. Section 1552` と引く。これらを §111 / §552 / §1552 と
    して返していた。
  - 最上位の番号は 2 桁までとする。実測（RFC 127 本）: 3 桁以上の節を持つ
    RFC は **1 本も無い**。番号の後ろに数字が続かないことも求める
    （求めないと `111` の頭 2 桁を採って §11 になる）。

- **前置詞が `in` の別文書参照を見ていなかった**:
  - RFC 5751 §2.5 は `- Message Digest (section (Section 11.2 in [CMS])` と
    書く。`of` の形だけを見ていたため、RFC 5751 に無い §11.2 を返していた。

- **番号にピリオドを置く参考文献の形**:
  - RFC 951 は `   1.  Ross Finlayson, …  RFC 903, NIC, June, 1984.` と書く。
    ピリオドを認めていなかったため、参考文献の欄はあるのに参照が 0 件だった。
    実測: RFC 951 で 9 件。
  - **字下げを求めるのが要点。** 求めずに直したところ、RFC 3629 の
    `14.  Informative References` `16.  Intellectual Property Statement` を
    項目として拾い、参照が 3 件増えて題名が番号のままになった（`E5` が
    見つけた）。参考文献の項目は必ず字下げされている。

### Added

- **corpus を 112 本 → 127 本にした**。足したのは 9298（2020 年代 XML）、
  6570 / 6347（2010 年代）、4949 / 4566 / 3315 / 5681 / 4034 / 3711 / 5751 /
  3411 / 2474（2000 年代）、951 / 903（1980 年代）、733（1970 年代）。
- **テストを 5 つ足した**（520 → 525）

### Known

- RFC 733（1977 年）を `A5` `A6` `E7` に、RFC 4949 を `A6` に、RFC 5751 を
  `D1` に、基準として記録した。
  - RFC 733 の題名は中央寄せの 2 行に分かれ、間に空行が入る。参考文献は
    目印を持たず、著者名から始まる段落が並ぶ。節番号はローマ数字である。
    1977 年の体裁で、ほかに同じものが無い。
  - RFC 4949 の目次は `8. Acknowledgments` だが、本文の見出しは
    `7. Acknowledgments` である。原文の側の食い違い。
  - RFC 5751 §1.6 は `Section 2.5.2.1: Deleted entire section` と書く。
    その節は削除されており、実在しないのが正しい。

## [0.6.48] - 2026-09-04

**`al.` で終わる語をすべて略語と読んでいた。** corpus を 97 本から 112 本に
広げ、RFC 5661（NFSv4.1）が出した 1 件を追ったところ、要件文 **2,488 件**が
変わる不具合だった。

### Fixed

- **略語の判定が語尾だけを見ていた**:
  - `ABBREVIATIONS` の `al.` は "et al." のためのものだが、`tail.endsWith` で
    見ていたため **`general.` `optional.` `normal.` `final.` `additional.`
    `internal.`** などがすべて略語と読まれ、そこで文が切れなかった。
  - RFC 5661 §9.1.2 の
    `(See Section 8.2.3 for a description of 'special' stateids in general.)
    Regardless of whether a stateid … the server MUST refuse service.` は、
    要件文が**注記の括弧から始まって**いた。RFC 1122 §4.2.2.7 の
    `… the TCP checksum is never optional. The sender MUST generate it …` も
    同じで、前の文がくっついていた。
  - 略語は語の頭から始まっていることを求める（直前が英字でないこと）。
  - 実測（RFC 112 本）: 要件文が変わったもの **2,488 件**、要件が 1 件増えた
    RFC が 8 本（1122 / 1123 / 2068 / 2616 / 3261 / 3550 / 5661 / 9051）。

- **1 段あたりの字下げ幅を 3 桁に決め打ちしていた**:
  - RFC 1122 は 3 桁、RFC 2328 は 4 桁で刻む。3 桁を基準に前後 2 桁で見ていた
    ため、RFC 2328 の `            12.4.1.1.  Describing point-to-point
    interfaces`（12 桁・深さ 4）が落ちていた。
  - 「段の数で割り切れて、1 段 2〜4 桁」であることを求める。付録の下位節にも
    同じ規則を当てる（RFC 2328 は `    C.1`（4 桁）と `        D.4.1`（8 桁）を
    使う）。
  - 実測: RFC 2328 の節が **120 → 151**（31 節が構造に入った）。

- **参考文献の欄が付録で閉じなかった（大文字 1 文字の見出し）**:
  - RFC 2328 は `A. OSPF data formats` と書く。`Appendix` の語だけを見ていた
    ため欄が閉じず、**付録の本文が最後の参照項目に丸ごと入って**いた。
  - 大文字 1 文字＋ピリオドまたはコロンの形も付録の始まりとする。ただし
    **読点を含まない短い題名**であることを求める。`B. Braden, R.,
    "Requirements for Internet Hosts", …` のように著者の頭文字が 1 桁目に来る
    RFC があり（RFC 1812）、これを付録と読むと参照が 0 件になる。

- **目印だけを 1 行に置く参考文献の 3 つ目の形**:
  - RFC 1812 は `   APPL:1.` と書き、引用を次の行から書く。角括弧と番号の形しか
    見ていなかったため、参照が 0 件だった。実測: RFC 1812 で **85 件**。

- **`Section N of that document` をこの RFC の節として拾っていた**:
  - RFC 8441 §4 の
    `interpreted according to Section 8.1.2.3 of [RFC7540] instead of
    Section 8.3 of that document.` は §8.3 を返していた。RFC 8441 に §8.3 は
    無い。どの文書かはここでは決められないので、参照として記録せずに落とす。

### Added

- **corpus を 97 本 → 112 本にした**。足したのは 9651 / 9530（2020 年代 XML）、
  8441 / 7541 / 7636 / 6698 / 8032（2010 年代）、5661 / 2865 / 6960 / 5730 /
  4291（2000 年代）、2328（1990 年代後半）、826（1980 年代）、1350（1990 年代
  前半）。
- **テストを 3 つ足した**（517 → 520）

### Known

- `A7` に RFC 826 を 1 件、`E5` に RFC 7541 を 1 件、基準として記録した。
  - RFC 826（ARP）は見出しを 1 つも持たない。RFC 896 と同じ形で、既に基準に
    入っている。
  - RFC 7541 の `[CRIME]` は題名が `CRIME` で、目印と同じ文字列である。
    原文がそう書いている。

## [0.6.47] - 2026-09-04

**corpus を 82 本から 97 本に広げ、9 件直した。** 足した 15 本のうち、
RFC 1812（ルータ要件）・RFC 2578（SMIv2）・RFC 5545（iCalendar）・
RFC 3164（syslog）・RFC 20（ASCII, 1969）が、それぞれ違う壊れ方を出した。

### Fixed

- **全部大文字の付録見出しを拾っていなかった**:
  - `Appendix` だけを見ていた。RFC 1812 は `APPENDIX D. Multicast Routing
    Protocols`、RFC 791 は `APPENDIX A:  Examples & Scenarios` と書く。
    区切りもピリオドだけを見ており、コロンは通らなかった。
  - 付録の始まりと分からないと、下位節（`D.1` `D.2` …）は親の文字が取れず
    まとめて落ちる。実測: RFC 1812 の **25 節**、RFC 791 の 2 節が構造に
    入った（節 194 → 219 / 14 → 16）。
  - **目次の行を付録の見出しにしない**規則も足した。番号付きの節では
    `isValidSectionHeader` が弾いているが、付録の経路には無かった。RFC 791 の
    目次 `APPENDIX A:  Examples & Scenarios ......... 34` を拾うと、本物の
    見出しが番号の重複で落ちる。

- **ABNF の注釈から要件の文を取るとき、何番目のキーワードかを数えていなかった**:
  - 組み直した文の**最初の**出現を採っていた。RFC 5545 §3.6.2 は
    ```
    ; Either 'due' or 'duration' MAY appear in
    ; a 'todoprop', but 'due' and 'duration'
    ; MUST NOT occur in the same 'todoprop'.
    ; If 'duration' appear in a 'todoprop',
    ; then 'dtstart' MUST also appear in
    ```
    と書く。`MUST` を探すと `MUST NOT` の中の `MUST` に当たり、要件の文が
    **1 つ前の文**になっていた。
  - 元の並びで何番目かを数えてから、組み直した文で同じ番号の出現を採る。
    `;` を外して空白を畳む操作はキーワードの数を変えない。
  - 実測（RFC 97 本）: 要件文が変わったもの **254 件**。ほとんどが RFC 5545 の
    ABNF 注釈で、1 つずつずれていた。

- **語を並べただけの塊から要件を出していた**:
  - RFC 2578 §3.7 は ASN.1 の予約語 96 個を 10 行にわたって並べる。その中の
    `OPTIONAL` から要件が立ち、チェックリストの 1 項目が **903 文字の語の
    並び**になっていた。
  - 小文字だけの語が 1 つも無いことで見分ける。地の文は `the` `of` `to` `is` の
    ような語を必ず含む。予約語の一覧は `BY` `FROM` `OF` `WITH` のように大文字で
    書かれるので、これらは小文字の語として数えない。
  - 実測（RFC 97 本）: **118 件**。内訳は RFC 6120 の適合性の表 52 件、
    RFC 5280 の ASN.1 のフィールド行 36 件、RFC 2131 の表の行 12 件、
    RFC 1866 の SGML DTD 6 件、RFC 5652 4 件、RFC 4120 2 件、
    RFC 821 の枠付き注意書き・RFC 2578 の予約語一覧・RFC 4253・RFC 6376・
    RFC 7489・RFC 8017 が各 1 件。
  - **これは保留になっていた設計判断（ASN.1 のフィールド行から `OPTIONAL` の
    要件を立てるか）に、測って答えを出したことになる。** `keyIdentifier [0]
    KeyIdentifier OPTIONAL,` は文ではないので落とす。

- **角括弧を使わない参考文献を拾っていなかった**:
  - RFC 3164 は `   1  Postel, J., "User Datagram Protocol", …` と番号だけを
    書く。角括弧だけを見ていたため、参考文献の欄はあるのに参照が 0 件だった
    （`E7`）。番号のあとに空白 2 個以上と大文字を求める形で拾う。
  - 実測: RFC 3164 で 9 件。

- **日付まで書くヘッダから公開年月を取れていなかった**:
  - `Month YYYY` だけを見ていた。RFC 20 は `October 16, 1969` と書く。

- **`get_related_sections` が自分自身を返していた**:
  - RFC 8017 §1 は `This document is organized as follows: Section 1 is an
    introduction …` と自分を挙げる。§1 を引くと §1 が返っていた。
    突き合わせの `X13` が見つけた。

### Added

- **corpus を 82 本 → 97 本にした**。足したのは 9250 / 9700（2020 年代 XML）、
  7950 / 6120 / 5545 / 8017 / 5905（2010 年代）、4960 / 4880 / 4287 / 3164
  （2000 年代）、1812 / 2578（1990 年代後半）、20 / 1（1960〜70 年代。新しい
  世代の枠）。
- **テストを 5 つ足した**（512 → 517）

### Known

- `A6` に RFC 2578 を 5 件、`A8` に RFC 5545 を 4 件、基準として記録した。
  - RFC 2578 の目次は §2.1〜2.6 を挙げるが、本文にその見出しは無い（§2 の
    直後は ASN.1 のモジュール定義）。原文の側の食い違いである。
  - RFC 5545 の `Sent By` `Time Zone Offset From` `Time Zone Offset To`
    `Related To` は、前置詞で終わる本物の節名である（RFC 2445 の `Sent By` と
    同じ形で、既に基準に入っている）。

## [0.6.46] - 2026-09-04

**監査が v0.6.41 から動いていなかった。** corpus を 67 本から 82 本に広げたら、
82 本すべてが例外で落ちていることが分かった。原因は v0.6.41 で足した条件
`B20` で、`context.sections`（節の**数**）を配列として扱っていた。監査は
1 件も条件を当てていなかった。

### Fixed

- **`B20` が監査全体を止めていた**:
  - `auditOne` は例外を RFC ごとに拾って先へ進む。落ちた RFC は冒頭に出るが、
    最後には「新しい破れは無し」とだけ出るので、**末尾しか見ていないと監査が
    動いていないことに気づけない**。
  - `B20` を `parsed.sections` を辿る形に直した。
  - 落ちた RFC を末尾にも出す。1 本でも落ちていれば「当てられた RFC には
    新しい破れは無し」と書き分ける。
  - v0.6.41 から v0.6.45 までの 5 版は、監査を通さずに出していたことになる。
    直したうえで 82 本に当て直し、下記を見つけた。

- **1 桁目に置かれたページフッタを落としていなかった**:
  - フッタは行末の `[Page 29]` だけを見ていた。RFC 821 は
    `[Page 68]                                                         Postel`
    と 1 桁目に置く。フッタが本文として残り、`[Page 68]` が参考文献の項目に
    なっていた（`E5`）。

- **表紙が高い RFC で公開年月を取れていなかった**:
  - 30 行までしか見ていなかった。RFC 821 は日付が 44 行目にある。60 行まで
    見る。最初に当たったものを返すので、既に取れている RFC の値は変わらない
    （実測: 82 本のうち変わったのは RFC 821 だけ）。

- **正誤表の参照に RFC 番号を付けていた**:
  - `[Err3607] RFC Errata, Erratum ID 3607, RFC 4627, <…>` から 4627 を拾い、
    `get_rfc_dependencies` が「RFC 8259 は RFC 4627 に依存する」と言っていた。
    RFC 8259 は 4627 を廃止した側である。RFC 7159 は `[Err3607]` に 3607、
    `[Err607]` に 607 という、正誤表の番号そのものを付けていた。
  - 実測（RFC 82 本）: 12 件（7159 が 2 件、8259 が 6 件、8200 が 4 件）。
    RFCXML 経路は元から番号を持たない。

- **見出しと本文が 1 行に入る形を、空白 4 個以上でしか切っていなかった**:
  - RFC 2119 は `1. MUST   This word, or the terms "REQUIRED" or "SHALL", mean
    that the` と空白 3 個で書く。節の題名が本文を丸ごと抱え込んでいた。
  - 実測（RFC 82 本）: 10 件（RFC 2119 の 5 節と、RFC 1305 の 5 節。後者は
    題名の末尾にページ番号が付いていた）。

- **名詞として置かれたキーワードから要件を出していた**:
  - BCP 14 のキーワードは名詞にもなる。RFC 2119 §7 の
    `The effects on security of not implementing a MUST or SHOULD, …` から
    4 件、RFC 5246 §1.2 の
    `Support for the SSLv2 backward-compatible hello is now a MAY, not a
    SHOULD, with sending it a SHOULD NOT.` から 3 件、RFC 9051 の付録 E の
    `(Changed from a SHOULD to a MUST.)` から 2 件が立っていた。
  - **冠詞だけを見ると採りすぎる。** 冠詞の有無だけで落とすと 36 件が消えるが、
    その中には形容詞として名詞に付く書き方が入る。`an OPTIONAL feature of
    HTTP`（RFC 9110 §14）、`the RECOMMENDED default values for these two
    parameters are 3.5 seconds …`（RFC 3550 §6.2）、`A RECOMMENDED mechanism
    to achieve this is …`（RFC 3261 §16.7）は、その節が何を選ぶべきかを
    述べている。
  - 冠詞が直前にあり、**かつキーワードの後ろに名詞が来ない**ものだけを落とす。
    実測: **16 件**（要件 11,093 件 → 11,077 件）。
  - RFC 2119 §7 の `or SHOULD` と `says MUST NOT` は残る。並列と伝聞の形は
    見分けられない。この 1 文のために仕掛けを増やさない。

- **`[RFC2045], Section 6.7:` を別文書の節として扱っていなかった**:
  - 番号のあとに来てよい文字にコロンを入れていなかった。RFC 6376 §3.2 の
    `Quoted-Printable [RFC2045], Section 6.7: any character MAY be encoded` は
    「この RFC の §6.7」になっていた（RFC 6376 に §6.7 は無い）。

### Added

- **corpus を 67 本 → 82 本にした**。足したのは
  9562 / 9421（2020 年代 XML）、8259 / 8174 / 8200 / 7252 / 8555 / 6376
  （2010 年代）、5234 / 3629 / 4120（2000 年代）、2119 / 1939（1990 年代後半）、
  959 / 821（1980 年代）。上記の不具合はすべてこの 15 本が出した。
- **監査の条件を 1 つ足した**（50 → 51）:
  `B21` キーワードが名詞として置かれた文から要件を出さない
- **テストを 8 つ足した**（504 → 512）

### Known

- `D1`（相互参照の参照先が実在する）に 2 本を基準として記録した。どちらも
  原文の側の食い違いか、機械では読めない書き方である。
  - RFC 821 §4.2 は `Section 5.3 on Sequencing and Section 5.4 State Diagrams.`
    と書くが、RFC 821 に §5.3 / §5.4 は無い（実際は §4.3 / §4.4）。
  - RFC 6376 §3.2 は `"qp-section" (ibid, Section 6.7)` と書く。`ibid` は
    直前の `[RFC2045]` を指す。82 本で `ibid` はこの 1 箇所だけなので、
    規則を足さない。

## [0.6.45] - 2026-09-04

**著者の並びが、RFC が印字している順と違っていた。** `get_rfc_structure` の
メタデータ（Datatracker から補う題名・日付・分類・要旨・著者）を当たった。
不具合はここ 1 件だけだった。

### Fixed

- **`includeAuthors` の並びが Datatracker の `order` のままだった**:
  - Datatracker の `documentauthor.order` は、古い RFC では本文の並びと
    食い違う。RFC 6455 の本文は
    `I. Fette` / `Google, Inc.` / `A. Melnikov` / `Isode Ltd.` の順に印字するが、
    API の `order` は 0=Melnikov、1=Fette である。
  - 本文のヘッダ塊の著者欄（40 桁目から右）から姓を印字順に取り、
    **顔ぶれが一致するときだけ** API の並びをそれにそろえる。
  - 著者を足したり落としたりはしない。著者欄から姓を拾う規則は所属を名前と
    読み違えることがある（RFC 6265 の `U.C. Berkeley`）。顔ぶれが違えば
    API の並びをそのまま返す。
  - 実測（本文の著者欄が読めたテキスト経路の RFC 25 本）: 本文の並びと
    一致するものが **12 本 → 19 本**。

    | RFC | 本文 | 直す前の API |
    |---|---|---|
    | 6455 | Fette / Melnikov | Melnikov / Fette |
    | 5246 | Dierks / Rescorla | Rescorla / Dierks |
    | 4253 | Ylonen / Lonvick | Lonvick / Ylonen |
    | 2445 | Dawson / Stenerson | Stenerson / Dawson |
    | 4271 | Rekhter / Li / Hares | Rekhter / Hares / Li |
    | 1157 | Case / Fedor / Schoffstall / Davin | Fedor / Schoffstall / Davin / Case |
    | 5280 | Cooper / Santesson / Farrell / Boeyen / Housley / Polk | Boeyen / Santesson / Polk / Housley / Farrell / Cooper |

  - 残る 6 本は直せない。RFC 2616 / 2068 は本文が `H. Frystyk`、Datatracker が
    `Henrik Frystyk Nielsen` で姓が一致しない。RFC 3261 は本文から 7 人、API が
    8 人。RFC 854 / 855 は Datatracker に著者の記録が無く、`authors` が出ない。
    いずれも顔ぶれが違うので、並べ替えずに API の値を返す。

### Added

- **テストを 6 つ足した**（498 → 504）: 著者欄からの姓の取り出し（2 文字の姓
  `T. Li` を含む）と、顔ぶれが一致するとき／しないときの並べ替え。

### Checked

- メタデータを RFC 67 本ぶん測った。題名が空・日付が空・分類が空・stream が空・
  番号不一致・日付の形が不正は、いずれも **0 件**。
- 本文の題名と `metadata.title` の食い違い **0 件**、本文の年月と `metadata.date`
  の食い違い **0 件**。
- 要旨が空なのは RFC 768 / 791 / 792 / 793 の 4 本。いずれも 1980〜1981 年の
  RFC で、本文に Abstract の節が無い。

## [0.6.44] - 2026-09-04

**用語の説明が、節の導入や `Argument syntax:` になっていた。** 定義 1,769 件を
「説明が短すぎる」「別の用語と同じ説明」「記号で始まる／終わる」で並べて読んだ。

### Fixed

- **`<iref>` の直後の段落を採ると、節の導入が説明になっていた**:
  - RFC 9110 §3.3 は `client` `server` `connection` の 3 つに `<iref>` を置き、
    導入の段落
    `HTTP is a client/server protocol that operates over a reliable transport-
    or session-layer "connection".` を挟んでから定義を書く。導入は 3 つの用語
    すべてを含むので「用語を含む段落」の規則で拾われ、**3 つの説明が同じ 1 文**に
    なっていた。
  - 同じ節の中で、用語を **引用符付きで** 定義している段落
    （`"client" is` `referred to as "…"` など）を先に探す。
  - **引用符を求めるのが要点。** 引用符なしで `<用語> is|are|refers to` を探すと
    定義ではない文が当たる。測り直したところ、RFC 9110 §9.3.8 の
    `TRACE method` は `Responses to the TRACE method are not cacheable.` に、
    §6.2 の `control data` は `control data is sent as the first line of a
    message` に移り、変わった 8 件のうち **6 件が悪化**した。引用符を求める形に
    変えたら、変わるのは RFC 9110 §3.3 の 2 件だけになった。
  - 引用符と動詞の間は 3 語まで許す。RFC 9112 §9.6 は
    `The "close" connection option is defined as …` と書く。

- **索引の項目に付いた分類の括弧を外していなかった**:
  - `<iref item="max-age (cache directive)">` の `max-age (cache directive)` は
    本文のどの段落にも出てこない。用語を含む段落が見つからず、起点の段落
    **`Argument syntax:`** をそのまま説明として返していた。
  - 括弧を外した形（`max-age`）でも探す。
  - 実測（RFC 67 本）: 説明が直ったもの **6 件**（RFC 9111 §5.2 の
    `max-age` `max-stale` `min-fresh` `private` `s-maxage`、RFC 9110 §10.1.1 の
    `100-continue`）。

### Added

- **突き合わせに `X13` を足した**（804 → 871）:
  `get_related_sections` が、その節の本文の相互参照と一致する（取りこぼしと、
  本文に無い節を返すことの両方を見る。`X10` は実在するかしか見ていなかった）
- **見本を 2 つ足した**（36 → 38）: `definitions-9111-cache-directive`、
  `definitions-9110-client`
- **テストを 3 つ足した**（495 → 498）

### Checked

- `get_related_sections` を測った。呼び出し 767 件で、自分自身を返す 0 件・
  重複 0 件・題名なし 0 件・題名不一致 0 件。相互参照を持つ節 157 件では
  取りこぼし **0 件**、本文に無い節を返したもの **0 件**。
- 定義のうち「別の用語と同じ説明」は 67 → 66 件になった。残りは RFC が
  1 つの段落で複数の用語を定義しているもの（RFC 9110 §3.7 の
  `upstream` / `downstream` / `inbound` / `outbound` など）で、誤りではない。

## [0.6.43] - 2026-09-04

**`_matchedKeywords` が、その要件文が持たない語を並べていた。** v0.6.42 の確認で
RFC 7159 の出力を読んでいて気づいた。

### Fixed

- **当たった語を、要件文と段落で分けていなかった**:
  - 当たりの判定は `requirement.text + fullContext` を相手にする。段落まで見ること
    自体は要る（条件が前の文にあることがある）。返す語を分けていなかったため、
    **要件文が書いていない語が「一致した語」として並んでいた。**
  - RFC 7159 §8.1 の `Implementations MUST NOT add a byte order mark to the
    beginning of a JSON text.` は、`_matchedKeywords` に `ignore` `presence`
    `rather` `treating` `error` が入っていた。どれも同じ段落の**次の文**の語で、
    この要件は `ignore` とは書いていない。
  - 要件文にある語は `_matchedKeywords`、段落にだけある語は `_contextKeywords`
    に分ける。点数の計算は変えない（どちらで当たっても数える）。
  - 実測（RFC 67 本・一致の行 1,710 件）: 要件文に無い語を含む行が
    **1,092 件（63.9%）**、最上位の一致に限ると 176 件中 **28 件（15.9%）**。

- **判定の根拠が、段落の語で水増しされていた**:
  - `isValid` を下すかどうかは、最上位の一致の `matchedKeywords` から主語語を
    除いた数で決める（`MIN_CONTENT_KEYWORDS_FOR_VERDICT`）。段落の語が入って
    いたため、要件文と 1 語も共有しない当たりでも判定を下していた。
  - 実測（`MUST NOT` から機械で作った違反文 157 件）:
    `true`（見落とし）が **38 件 → 31 件**、`null`（判断せず）が 61 → 72 件、
    `false`（検出）が 58 → 54 件。判定を下せる根拠が無いときに
    「矛盾なし」と答えることが減った。
  - RFC 自身の要件文 300 件では `isValid: false` が 10 件 → **8 件**。

### Added

- **突き合わせに `X12` を足した**（737 → 804）:
  `_matchedKeywords` の語がその要件文にある
- **テストを 3 つ足した**（492 → 495）

### Changed

- `validate_statement` の一致に `_contextKeywords` が増えた（段落にだけある語が
  あるときだけ出る）。`_matchScore` と一致の並び順は変えていない。

### Checked

- `filterByRole` を測った。主語がサーバ語なのに `role: "client"` に残るもの、
  その逆はいずれも **0 件**（要件 9,862 件）。役割語をどこにも持たない要件は
  7,299 件（74.0%）で、どちらの役割にも残る。仕様どおり。

## [0.6.42] - 2026-09-04

**`validate_statement` に RFC 自身の文をそのまま渡すと、6 件に 1 件が
「矛盾あり」になっていた。** 67 本から要件文 300 件を取り、それをそのまま
主張として渡した。矛盾のしようがない入力である。

### Fixed

- **矛盾の相手を RFC 全体から探していた**:
  - `matchStatement` は一致した要件を上位 10 件返す一方、矛盾は RFC の全要件を
    相手に取っていた。`matchingRequirements` に出てこない要件が `conflicts` に
    入り、利用者は示された相手を一覧から探せなかった。
  - 一致した要件だけを相手にする。
  - 実測: `isValid: false` が **55 件 → 34 件**（300 件中）。作った違反文
    157 件の検出は 59 件のまま。

- **レベルの対だけで矛盾を出していた**:
  - 「MAY と MUST NOT」のようなレベルの対と、キーワードの重なり 2 語以上で
    矛盾としていた。重なりは文全体を数えるので主語と共通の名詞で埋まる。
    **動詞が違っても当たる。**
  - RFC 7159 §8.1 の
    `implementations that parse JSON texts MAY ignore the presence of a byte
    order mark` は、`Implementations MUST NOT add a byte order mark to the
    beginning of a JSON text.` と `byte order mark` で重なり、矛盾になっていた。
    無視することと足すことは別の行為である。
  - BCP 14 のキーワードより後ろ（行為の部分）の**主動詞**が一致することを求める。
    受動態は `be` を飛ばして次の語を採る。`VERB_SYNONYMS` の言い換えは同じ動詞
    として扱う。
  - 実測: `isValid: false` が **34 件 → 10 件**。検出は 59 → **58 件**。

- **測って採らなかった案**: 動詞に加えて目的語の一致（`sharesContentWord` と
  `describesSameAct`）も求める。誤検出は 10 → 7 件に減るが、検出が 58 → 53 件に
  落ちる。3 件のために 5 件を落とすので採らない。

### Added

- **突き合わせに `X11` を足した**（670 → 737）:
  矛盾の相手が `matchingRequirements` に入っている
- **見本を 1 つ足した**（35 → 36）: `validate-7159-own-sentence`
  （RFC 自身の文で `isValid` が `true`）
- **テストを 3 つ足した**（489 → 492）

### Changed

- 見本 `validate-6455-violation` から、上位 10 件の一致に入らない要件
  `R-6.1-8` の矛盾が消えた。`isValid` は `false` のままで、§5.1 の
  `MUST mask` との矛盾は残る。

## [0.6.41] - 2026-09-04

**要件文の頭に、例示・図・16 進ダンプ・数式が付いていた。索引の節から要件が
出ていた。** 全 RFC の要件文を「小文字で始まるもの」「文末記号で終わらない
もの」で並べて読み、見つけた。

### Fixed

- **深く字下げした塊を、続く地の文に繋いでいた**:
  - 段落を繋ぐかどうかは、直前の塊が文末記号で終わっているかで決めていた。
    例示の塊は文末記号を持たないので、続く地の文に繋がっていた。語数が多い
    ものは `looksLikeDisplayBlock` に当たらない。
  - RFC 2616 §14.13 の要件文は
    `Content-Length: 3495 Applications SHOULD use this field to indicate …`、
    RFC 6455 §9.1 は
    `Sec-WebSocket-Extensions: foo, bar; baz=2 Any extension-token used MUST …`
    だった。
  - **直前の塊のほうが深く字下げされていたら繋がない。** ただし 2 つ外す。
    - 箇条書きの項目。RFC 2068 §8.2 は地の文を 4 桁目、項目を 3 桁目から書く。
    - 小文字で始まる続きの文。RFC 2616 §14.10 の `Connection: close` は、
      続く `in either the request …` の主語である。
  - 実測（RFC 67 本）: 要件文の頭から例示が落ちたもの **36 件**。
    RFC 8446 §4.1.3 の 16 進ダンプ、RFC 3550 §6.4.1 の数式、RFC 4253 §7.1 の
    パケット構造、RFC 7540 §3.2 の HTTP メッセージ、RFC 5321 §4.2.1 の
    複数行応答、RFC 3261 §17.1.1.2 と RFC 7540 §5.3.1 の図の題名など。

- **三点リーダを文の切れ目と読んでいた**:
  - v0.6.39 で句点のあとの閉じ括弧を読み飛ばすようにしたため、`[...]` の
    最後の `.` が「次が `]`、その次が空白」となり文末になった。
  - RFC 9051 §2.3.1.1 の
    `… message texts (all BODY[...] fetch data items) MUST never change.` は
    要件文が **`fetch data items) MUST never change.`** だった。
    §4.3.1 の `BINARY.PEEK[...]/BINARY[...] FETCH` も同じ。
    RFC 9000 §22.3 の `(that is, 27, 58, 89, ...)` も同じ。
  - **3 つ目以降の点だけを外す。** 2 つ並んだ点は打ち間違いで、最後の点は
    文末である。RFC 2068 §8.2 は `… the choice of retrying the request..` と
    書いており、これを外すと次の文が丸ごとつながる。
  - 実測（RFC 67 本）: 3 件。

- **索引の節から要件を出していた**:
  - 索引は語の並びであって文ではない。RFC 9051 の付録 H は
    `MUST (specification requirement term)` のような項目を並べており、
    `R-H-1` … `R-H-9` の 9 件の要件が立っていた。要件文は
    `M MAX (search result option) MAX (search return item name)
    MAY (specification requirement term) …` である。
  - 題名が `Index` の節は、中身を空にする。節そのものは目次に残す。
  - 索引の節を持つ RFC は 67 本中 6 本（9110 / 9111 / 9112 / 9114 / 9051 /
    2616）。要件が出ていたのは RFC 9051 だけで 9 件。

### Added

- **監査の条件を 1 つ足した**（49 → 50）: `B20` 索引の節から要件が出ていない
- **見本を 2 つ足した**（33 → 35）: `requirements-6455-9.1`（例示が頭に付かない）、
  `requirements-9051-2.3.1.1`（三点リーダで切らない）
- **テストを 7 つ足した**（482 → 489）

## [0.6.40] - 2026-09-03

**`get_rfc_dependencies` が、付録の本文と JSON の断片を参照として返していた。**
`get_rfc_dependencies` は突き合わせ（`npm run crosscheck` の X1〜X10）が
一度も触っていない出力だった。67 本ぶんを並べて読んで見つけた。

### Fixed

- **参考文献の欄が付録に入り込んだまま閉じていなかった**:
  - 欄を閉じるのは「1 桁目から始まり `isValidSectionHeader` を通る行」だが、
    `Appendix A.  Example JWTs` は通らない。閉じないまま付録を読み続け、
    1 桁目から始まる `[JWS]` のような行を参照項目として拾っていた。
  - RFC 7519 の `[JWS]` は、題名が `alg":"RSA1_5`（付録 A.2 の JOSE ヘッダの
    JSON）になっていた。同じ目印の項目が 2 件並ぶ。
  - `Appendix <大文字>` で始まる行で欄を閉じる。
  - 実測（RFC 67 本）: 付録から拾っていた項目 **6 件**（RFC 3986 の
    `[RFC2234]` → `?`、RFC 6749 の `[W3C.REC-html401-19991224]` →
    `application/x-www-form-urlencoded`、RFC 7231 の `[RFC2045]` → `text` と
    `[RFC7230]` → `about:blank`、RFC 7519 の `[JWS]` → `alg":"RSA1_5`、
    RFC 8446 の `[Skip decrypt errors]` → `_RESERVED`）。
  - 付録の本文を項目に足さなくなったことで、題名と番号も直った。
    RFC 6066 の `[X509-4th-TC1]` は `Error Alerts` から本来の題名に、
    RFC 5280 の `[X9.55]` は `ASN.1-like`（RFC 3629 と紐付け）から本来の
    題名になった。RFC 3986 の `[Siedzik]`、RFC 5321 の `[47]`、RFC 6265 の
    `[Aggarwal2010]` に付いていた誤った RFC 番号も消えた。

- **題名の中に引用符が入る項目で、題名が途中で切れていた**:
  - 最初の `"…"` を題名としていた。RFC 5280 の `[RFC3454]`
    `"Preparation of Internationalized Strings ("stringprep")", RFC 3454` は
    `Preparation of Internationalized Strings (` で終わっていた。
  - 閉じ引用符は、**次が読点・句点・セミコロン、または項目の末尾**になる
    最後の引用符とする。空白が続くだけでは終わらせない。RFC 5246 の
    `[SUBGROUP]` は `"Small-Subgroup"` の閉じで切れて
    `Methods for Avoiding the "Small-Subgroup` になっていた。
  - 読点・句点で終わる引用符が 1 つも無いときだけ、空白が続くものを採る。
    RFC 1123 の `"Addendum to RFC-987," S. Kille` は読点が引用符の中にある。
  - 取れた題名に残る引用符が**奇数個**のときは落とす。RFC 1122 の
    `[LINK:4]` は行送りのときに 2 行目の頭で引用符を置き直しており、
    `IEEE 802 "Networks` になっていた。
  - 実測（RFC 67 本）: 題名が直ったもの **6 件**（RFC 1122 `[LINK:4]`、
    RFC 2068 `[3]` `[13]`、RFC 5246 `[SUBGROUP]`、RFC 5280 `[RFC3454]`、
    RFC 7231 `[BCP178]`）。

### Added

- **監査の条件を 2 つ足した**（47 → 49）:
  - `E8` 同じ目印の参照が 2 度出ていない
  - `E9` 参照の題名の引用符が対になっている
- **テストを 4 つ足した**（478 → 482）: 題名の中の引用符、空白が続く引用符、
  対になっていない引用符、付録での欄の終わり。

## [0.6.39] - 2026-09-03

**要件文が注記の括弧から始まっていた。** RFC 9110 のサーバ側チェックリストを
実装者として読み、その流れで全 RFC のチェックリストを眺めて見つけた。

### Fixed

- **句点のあとの閉じ括弧を、文の切れ目と見ていなかった**:
  - `isSentenceEnd` は句点の**次の 1 文字**が空白かどうかで判定する。
    RFC 9051 の `(See Section 6.3.9.7 for more details.) Mailboxes created in
    one IMAP session MAY be announced.` は `.` の次が `)` なので文末と読まれず、
    要件文が**注記の括弧から始まって**いた。
  - RFC 6455 §5.1 も
    `(Note that masking is done whether or not the WebSocket Protocol is
    running over TLS.) The server MUST close the connection …` だった。
  - 句点のあとの閉じ括弧を読み飛ばしてから、空白かどうかを見る。
    閉じ括弧はその文のものとして残す（落とすと括弧が釣り合わない）。
  - **閉じ引用符は入れない。** 入れると引用の中の疑問符が文末になる。
    RFC 2616 §13.9 の `query URLs (those containing a "?" in the rel_path part)
    to perform …` は、要件文が **`in the rel_path part) to perform …`** と
    括弧の途中から始まっていた。実装の途中でこれを踏み、測って気づいた。
  - 実測（RFC 67 本）: 注記の括弧から始まる要件 **85 件 → 45 件**。
    括弧が釣り合わない要件 63 件 → **61 件**。残る 45 件は文の全体が括弧に
    入っているもので、原文がそう書いている。

### Added

- **不変条件を 1 種**（46 種 → 47 種）: B19「要件文が注記の括弧から始まっていない」。
  括弧の中が 1 つの文になっているものだけを見る。箇条書きの記号
  （RFC 1122 の `(b)`）も、規則の名前（RFC 2045 §6.7 の
  `(Literal representation)`）も注記ではなく、要件文の一部である。
- **テストを 475 件から 478 件へ**。

### 読んで、直さなかったもの

RFC 9110 のサーバ側チェックリスト（§9.3.1〜9.3.5 で 18 項目）を実装者として読んだ。

`An origin server SHOULD NOT rely on private agreements to receive content …` が
3 回出るので重複を疑ったが、**RFC 9110 が GET・HEAD・DELETE の 3 つの節に同じ文を
書いている**。3 件で正しい。

チェックリスト 9,871 項目を機械で眺め、小文字で始まるもの 273 件・45 文字未満の
もの 217 件も見たが、どちらも原文どおりだった（RFC 6749 の
`client_id REQUIRED.` など）。

## [0.6.38] - 2026-09-03

**チェックリストの項目に、何を指しているか分からないものがあった。**
RFC 6455 のクライアントを実装するつもりでチェックリストを上から読んで見つけた。

### Fixed

- **指示語・接続表現で始まる項目が、単独では読めなかった**:
  - チェックリストは**レベルごとに並べ替える**ので、原文で隣にあった文が離れる。
    RFC 6455 §4.1 は

    > The request MAY include a header field with the name |Sec-WebSocket-Protocol|.
    > **The elements that comprise this value MUST be non-empty strings** …

    と書く。前の文が MAY・この文が MUST なので、チェックリストでは別の節に
    分かれ、**「この値」が何を指すのか読めなくなる**。
  - 接続表現も同じ。`Otherwise, the recipient SHOULD process the Range header
    field as requested.`（RFC 9110 §13.1.5）は、何でなければそうするのかが
    前の文にある。`In this case, it MAY use the status code 1002`
    （RFC 6455 §5.1）も同じ。
  - 指示語・接続表現で始まる項目に、同じ段落の**直前の 1 文**を足す。
  - **案内だけの文は足さない。** RFC 9110 §7.1 の
    `These forms MUST NOT be used with other methods.` の直前は
    `See the respective method definitions for details.` で、指すものはさらに
    前の段落にある。足しても分からないので、そのまま出す。
  - 実測（RFC 67 本・要件 9,870 件）: 指示語・接続表現で始まる要件 **126 件**、
    うち **84 件**に前の文を足せた。残り 42 件は前の文が同じ段落に無いか、
    案内だけの文だった。

  **要件文そのもの（`text`）は書き換えていない。** RFC が書いた通りの文であり、
  前の文を足すのは読み手のための編集だからである。`get_requirements` の
  `text` と `validate_statement` の照合は変わらない。

### Added

- **出力見本を 32 本から 33 本へ**: `checklist-6455-4.1`。
- **テストを 471 件から 475 件へ**。

### 読んで、直さなかったもの

RFC 6455 のクライアント側チェックリスト（§4.1 で 43 項目、§5.5〜7.1 で 41 項目）を
実装者として上から読んだ。上の 1 件のほかは、そのまま作業に使える形だった。

- `The client MUST validate the server's response as follows:` はコロンで終わるが、
  続く 5 つの検査は独立した項目として並んでいる。v0.6.28 で「番号付きの項目は
  取り込まない」と決めたためで、中身は落ちていない。
- `The server MUST close the underlying TCP connection immediately; the client
  SHOULD wait …` が client と server の両方に出る。1 つの文が両方の役割に
  触れているためで、正しい。

## [0.6.37] - 2026-09-03

**不具合は出なかった。** 代わりに、直近 3 版を見つけた調べ方を関門にした。

### Added

- **`npm run crosscheck`（新しい関門）**: 7 つのツールの出力が互いに矛盾しないかを
  見る。`npm run audit` は 1 本の RFC の 1 つの出力に条件を当てる。**同じものを
  違う呼び方で取ったときに答えが揃うか**は、それでは見えない。

  | | 見ること |
  |---|---|
  | X1 / X2 | 要件の `section` と `sectionTitle` が構造と合う |
  | X3 | 定義の `section` が構造にある |
  | X4 | 要件の `action` / `condition` / `exception` が本文にある |
  | X5 | `generate_checklist` の件数が要件の数と合う |
  | X6 | 目印の 55% 以上が要件になる（静かに落ちていないか） |
  | X7 | 節を指定した取得が、全件のうちその節のものと **id を含めて** 一致する |
  | X8 | レベルを指定した取得が、全件のうちそのレベルのものと一致する |
  | X9 | 親節を指定すると下位節も入る |
  | X10 | `get_related_sections` が返す節が構造にある |

  RFC 67 本 × 10 種 = **670 件**。現状は食い違い 0 件。

  **この関門が本物であることを確かめた。** v0.6.36 で直した「id を文書全体で
  1 本の連番にする」を一時的に戻したところ、X7 が RFC 9110 §2.3 などで
  `全件=[R-2.3-4,R-2.3-5] 節指定=[R-2.3-1,R-2.3-2]` と報告した。

  この形でしか見つからなかった不具合が 3 版続いている。

  | 版 | 見つかったもの |
  |---|---|
  | v0.6.34 | XML 経路の構造に後付録が無いのに、定義は §A.2.5 を指していた |
  | v0.6.35 | 同じ RFC の目次が、XML 経路とテキスト経路で食い違っていた |
  | v0.6.36 | `validate_statement` が教えた id を `get_requirements` で引けなかった |

### 今回試して、食い違いが出なかったもの

| 見たこと | 結果 |
|---|---|
| 同じ呼び出しを 2 回、パースキャッシュを捨ててもう 1 回 | 268 件すべて同一 |
| ディスクキャッシュあり / なし（ネットワークから取得） | RFC 6455 / 9110 / 2822 で**バイト単位で同一** |
| `generate_checklist` の件数と `get_requirements` の件数 | 67 本すべて一致 |
| 親節の指定で下位節が入るか | 67 本すべて一致 |
| 目印から要件になる割合 | 10,435 → 9,870（0.946）。差は 1 つの文に同じレベルの
  キーワードが 2 回ある分で、RFC 9293 の 71 件を数え直すと 178 − 71 = 107 ≒ 106 と合う |

**RFC 3986・8878・1034・1035 が 0 件を返すのは正しい。** RFC 3986 は小文字の
`must` で書かれ、RFC 8878 には `<bcp14>` が 1 つも無い。BCP 14 のキーワードを
使っていない RFC である。

### Changed

- リリース前の関門に `npm run crosscheck` を追加した（CLAUDE.md）。

## [0.6.36] - 2026-09-03

**`validate_statement` が教えた id を、`get_requirements` で引けなかった。**

### Fixed

- **要件の id の連番を、文書全体で 1 本にしていた**:
  - `validate_statement` は全件から要件を取るので、RFC 9110 §6.6.1 の禁止を
    **`R-6.6.1-76`** と報告する。利用者がそれを読もうと
    `get_requirements({ rfc: 9110, section: "6.6.1" })` を呼ぶと、返るのは
    **`R-6.6.1-1` 〜 `R-6.6.1-7`** で、**教えられた id が存在しない**。
  - 同じ要件が、呼び方によって違う id を持っていた。
  - **節ごとに数える。** `R-<節>-<n>` は「その節の n 番目」という意味になり、
    絞り込みで変わらない。
  - 実測（RFC 67 本）: 節を指定した取得 245 件のうち **194 件**で id が食い違って
    いた（件数は同じで、番号だけがずれていた）→ **0 件**。

### Added

- **不変条件を 1 種**（45 種 → 46 種）: B18「要件の id の連番が節ごとに 1 から
  始まる」。連番が飛んでいないことも見る。
- **テストを 469 件から 471 件へ**。

### 突き合わせた 2 つ

| 見たこと | 結果 |
|---|---|
| 節・レベルを指定した取得が、全件の部分集合と一致するか | 節指定 **194 / 245 件が食い違い → 0 件**。レベル指定と `generate_checklist` の節指定は食い違い 0 件 |
| 同じことを言う 2 文で判定が変わらないか | 8 対すべて同じ。能動態と受動態の書き換えでも変わらない |

言い換えの安定性は、8 対のうち **反転 0・差 0**。
`The client masks all frames that it sends to the server.` と
`All frames sent by the client to the server are masked.` が同じ `true` を返す。

## [0.6.35] - 2026-09-03

**同じ RFC を XML 経路とテキスト経路の両方で読み、目次を突き合わせた。**

### Fixed

- **後付録の 2 段目の番号が小文字のままだった**:
  - RFC 8949 は 1 段目を `pn="section-appendix.e"`、2 段目を `pn="section-e.1"` と
    書く（RFC 9114 は 2 段目も `appendix.a.2`）。`normalizeSectionNumber` は
    `appendix.<文字>` の形しか直していなかったので、節番号が **`e.1`**
    （小文字）のまま出ていた。テキスト経路は同じ節を `E.1` と返す。
  - 実測: RFC 8949 で 9 節（`e.1`〜`e.5`、`f.1`、`g.1`〜`g.3`）。

- **XML 経路の構造に参考文献の欄が無かった**:
  - テキスト経路は `19. References`（19.1 Normative / 19.2 Informative）を節として
    返すのに、XML 経路は `<references>` を節として扱わず返していなかった。
    **同じ RFC の目次が、経路によって食い違っていた。**
  - 中身は `<reference>` なので本文は無い。番号と題名だけを持つ節として返す。
    参照そのものは `get_rfc_dependencies` が返す（変わらない）。
  - 実測: 節 5,429 件 → **5,488 件**。

### 突き合わせた結果

RFC 9110 / 9112 / 9114 / 8949 を両経路で読み、節番号と題名を比べた。

| | 直す前 | 直したあと |
|---|---|---|
| RFC 9110 | XML 302 / text 302、片方だけ 3 + 3 | XML 305 / text 302、**text だけ 0** |
| RFC 9112 | XML 74 / text 74、片方だけ 3 + 3 | XML 77 / text 74、**text だけ 0** |
| RFC 9114 | XML 87 / text 87、片方だけ 3 + 3 | XML 90 / text 87、**text だけ 0** |
| RFC 8949 | XML 74 / text 75、片方だけ 11 + 12 | XML 77 / text 75、**text だけ 0** |

**題名の食い違いは最初から 0 件。** 節の中身は両経路で一致している。

残る「XML だけ」（RFC 9110 の C / D / E）は Index・Acknowledgements・
Authors' Addresses である。RFC の目次では番号が付いていないが、XML の `pn` は
`section-appendix.c` の形で持つ。XML の道具立てが内部で振った番号であり、
文書が振った番号ではない。**直していない。**

### 突き合わせた 2 つ（前回の続き）

| 見たこと | 結果 |
|---|---|
| 要件の `action` / `condition` / `exception` が本文にあるか | 9,870 件すべて一致、食い違い **0 件** |
| 本文が引く RFC 番号が参照一覧にあるか | 305 件中 4 件が無い |

4 件はすべて**原文の側**である。RFC 2818 は本文で `[RFC1958]` を引くが参考文献の
欄に項目が無く、RFC 2616 / 2068 の `RFC 850` は日付書式の名前として地の文に出る
だけで、参照ではない。

### Added

- **出力見本を 31 本から 32 本へ**: `structure-8949`（後付録の 2 段目が `e.1` の形）。
- **テストを 465 件から 469 件へ**（`normalizeSectionNumber` の 4 件）。

## [0.6.34] - 2026-09-03

**XML 経路の `get_rfc_structure` に後付録が 1 つも入っていなかった。**
4 つのツールの出力を突き合わせて見つけた。

### Fixed

- **XML 経路の構造が `<middle>` だけを見ていた**:
  - 後付録は `<back>` に置かれる。RFC 9110・9112・9113・9114 などは最後の
    番号付き節で終わり、**Appendix A 以降が構造に 1 つも出ていなかった**。
  - `get_definitions` は Appendix A.2.5 の定義を §A.2.5 として返すのに、
    その節が構造に無い、という食い違いが起きていた（実測 56 件）。
    CLAUDE.md にも「後付録ごと除外してはならない — RFC 9114 の Appendix A.2.5 の
    ように本物の定義が後付録に置かれる」と書いてあった。
  - 実測（RFC 67 本）: 節 5,189 件 → **5,429 件**、要件 9,845 件 → **9,870 件**。
    テキスト経路で v0.6.24 に直したのと同じ穴が、XML 経路に残っていた。

- **箇条書きの中の段落の節番号が壊れていた**:
  - 箇条書きの中の `<t>` は `pn="section-7.1-8.1"`（節 7.1・8 番目の塊・
    1 番目の項目）になる。末尾の `-\d+` だけを外すと `.1` が残り、節が
    **`7.1-8.1`** という実在しない番号になっていた（RFC 9110 の
    `effective request URI`）。

- **項目の多い箇条書きを要件文に取り込んでいた**:
  - v0.6.29 の「コロンで終わる `<t>` は続く `<ul>` を取り込む」が、
    RFC 9113 の Appendix A に当たった。この付録は
    `… as a connection error of type INADEQUATE_SECURITY:` のあとに禁止する
    暗号スイートを約 300 件並べる。取り込むと 1 件の要件が **9,992 文字**になり、
    チェックリストの項目として読めない。
  - 項目が 20 件を超える箇条書きは、文の続きではなく**表**とみなして取り込まない。
    要件文はコロンで終わり、その節を見よという形になる。
  - 実測: 900 文字を超える要件は 3 件 → 2 件（RFC 9110 §13.2.2 の 1,492 文字と
    RFC 9111 §3 の 1,282 文字。どちらも入れ子の箇条書きで書かれた本物の要件）。

### Added

- **不変条件を 1 種**（44 種 → 45 種）: G4「定義の section が実在する」。
- 監査の `findSection` が後付録（`section-appendix.a.2.5`）を `A.2.5` に直して
  比べるようにした。製品側の `normalizeSectionNumber` と揃える。
- **出力見本を 30 本から 31 本へ**: `structure-9114`（後付録が `<back>` にある）。
- **テストを 462 件から 465 件へ**。

### 突き合わせた 4 つ

| 見たこと | 結果 |
|---|---|
| 要件の `section` が構造にあるか | 0 件の食い違い |
| 要件の `sectionTitle` が構造の題名と一致するか | 0 件の食い違い |
| 定義の `section` が構造にあるか | **56 件 → 0 件** |
| `get_related_sections` が返す節が構造にあるか | 256 件中 0 件の食い違い |

## [0.6.33] - 2026-09-03

**`generate_checklist` の `role` で、client の要件が server の一覧にも出ていた。**
実際の使い方（RFC 6455 §5.1 の client / server を突き合わせる）で見つけた。

### Fixed

- **代名詞の主語を、前の文から引き継いでいなかった**:
  - RFC 6455 §5.1 は

    > A client MUST close a connection if it detects a masked frame.
    > **In this case, it MAY use the status code 1002** (protocol error) …

    と書く。`it` は client を指す。v0.6.31 で代名詞を主語にしないようにしたので
    `subject` が付かず、`role` の絞り込みが本文に落ちる。本文にも
    client / server の語が無いため、**この項目が client と server の両方に
    出ていた**。
  - 同じ段落の前の文で、キーワードの直前に置かれた語を引き継ぐ。
  - **文の全体で探す。** 頭の数十文字で探すと、同じ書き出しの文が段落に 2 つ
    あるときに手前に当たる。RFC 6455 §5.1 は "In this case, …" を 2 回書くので、
    引き継ぐ主語が server になっていた（正しくは直前の文の client）。
  - **冠詞は大文字で始まることがある。** 小文字だけで書くと文頭の
    "A client MUST …" が当たらず、その手前の文の主語を引き継いでいた。
  - 実測（RFC 67 本）: 代名詞から主語を引き継いだ要件 **213 件**。
    RFC 6455 §5.1 の client / server は 4 件ずつに分かれた（以前は 4 件 / 5 件で、
    client の項目が server 側にも出ていた）。

- **主語が機能語を巻き込んでいた**:
  - 1〜2 語の取り込みなので、`response and`（RFC 9110 §10.2.1）、
    `methods are`（同 §9.1）、`it is`（同 §4.1）のようになる。
  - 前後の機能語を落とし、残りを主語とする。全部落ちたら主語は付けない。
  - 実測: 末尾が機能語の主語 **375 件 → 0 件**。主語が付く要件は 85.2% → **85.0%**。
  - **落とす（丸ごと捨てる）ことも試した。** 主語が付く要件が 74.6% まで下がり、
    `role` の絞り込みで両方に残る要件が 2 件 → 3 件に増えた。**削るより
    切り詰める方が良い。**

### Added

- **不変条件を 1 種**（43 種 → 44 種）: B17「主語の末尾が機能語でない」。
- B15「主語の先頭が削られていない」を、段落（`fullContext`）まで見るようにした。
  代名詞から引き継いだ主語は、要件文そのものには無い。
- **テストを 459 件から 462 件へ**。

### 実際の使い方で 16 本試した結果

実装者が書きそうな文を 16 本作り、人が読んで期待値を決めて突き合わせた。

| | 件数 |
|---|---:|
| 期待どおり | 14 |
| 違反しているのに `true` | 2 |

外れた 2 件は、どちらも**主張が RFC の言い方から離れている**もの。
`Our proxy forwards the Max-Forwards header field with a value of zero.` は、
RFC 9110 が `intermediary` と書き、禁じているのが「ヘッダを転送すること」では
なく「要求を転送すること」なので、当の要件（R-7.6.2-2）が一致にすら入らない。
ツールの説明にある「RFC 自身の言い方で書く」の範囲であり、直していない。

## [0.6.32] - 2026-09-03

**違反している主張に「矛盾なし」と答えていた。** 実際の使い方で試して見つけた。

### Fixed

- **限定語 `without` を言い換えた主張で `isValid: true` を返していた**:
  - RFC 9110 §6.6.1 は 2 つの要件を並べて書く。

    > An origin server **with** a clock … **MUST** generate a Date header field …
    > An origin server **without** a clock **MUST NOT** generate a Date header field.

    この 2 つを区別しているのは `with` / `without` である。だから
    `describesSameAct` は、要件に限定語があれば主張にも同じ語を求める。
  - 言い換えられると当たらない。
    `The origin server generates a Date header field even though it has no clock.`
    は `without` を含まないので矛盾が出ず、**`isValid: true`**（矛盾なし）を
    返していた。R-6.6.1-76 は `matchingRequirements` の 3 位に出ていた。
  - 限定語を無視すれば矛盾が出て、かつ**主張が同じ否定を述べている**
    （`no clock` / `does not have a clock` / `lacks a clock`）ときだけ拾い、
    `isValid` を `null` にする。「違反している」とは言わない。
  - **逆の枝は取り下げない。** `An origin server with a clock generates a Date
    header field.` は準拠している主張なので `true` のままである。
  - `without` 以外の限定語（`unless` `except` `arbitrarily`）は見ない。言い換えの
    形が定まらず、言い換えなのか別の話なのかを見分けられない。
  - 禁止の要件 1,668 件のうち `without` を含むのは 51 件（3.1%）。

### Added

- **テストを 456 件から 459 件へ**。
- **出力見本を 29 本から 30 本へ**: `validate-9110-qualifier`。

### `isValid` が `null` になる理由は 3 つになった

| 理由 | いつ |
|---|---|
| 一致が弱い | 最上位の一致が `MIN_SCORE_FOR_VERDICT` に届かない |
| 受動態の禁止 | `MUST NOT be <過去分詞>` で、行為の実行者が本文に無い（v0.6.24） |
| 限定語の言い換え | `without X` を別の言い方で述べている（今回） |

`_verdictNote` はどれに当たったかを書き分ける。**`true` は準拠の証明ではない** —
矛盾が見つからなかったという意味しか持たない。

## [0.6.31] - 2026-09-03

**要件の主語が `and` `it` `this` になっていた。**

### Fixed

- **接続詞・代名詞を主語として名乗らせていた**:
  - 主語はキーワードの直前 1〜2 語から取る（v0.6.15 で決めた）。1 つの文に要件が
    2 つあると、2 つ目のキーワードの手前が接続詞になる。RFC 9110 §4.3.4 の
    `MUST log the error to an appropriate audit log (if available) and MUST
    provide …` は、括弧が 2 語の取り込みを断つので **`subject: "and"`** になっていた。
  - 代名詞も同じ。RFC 9110 §7.7 の `… it MAY add its own domain …` は
    `subject: "it"` で、指しているもの（`a proxy`）は文の前の方にある。
    RFC 9111 §3.1 の `This MAY be implemented …` は `subject: "this"`。
  - 冠詞・前置詞・繋辞が 1 語だけ残ることもあった（`the` 16 件、`is` 12 件）。
  - **主語でないものを主語として出さない。** 該当したら `subject` を付けない。
  - 実測（RFC 67 本・要件 9,845 件）: 機能語の主語 **744 件 → 0 件**。
    主語が付く要件は 91.8% → **85.2%**（677 件がでたらめな主語を失った）。
  - `role` の絞り込みは `subject` が無ければ本文を見るので、影響しない
    （複数形だけで役割を書く要件 472 件のうち両方に残るのは 2 件のまま）。

### Added

- **不変条件を 1 種**（42 種 → 43 種）: B16「要件の主語が機能語でない」。
- **テストを 453 件から 456 件へ**。

### 測って、直さないと決めたもの

`generate_checklist` に**同じ文が 2 回出る**ことがある。1 つの文が `MUST` と
`MUST NOT` の両方を持つときで、レベルごとの節に 1 回ずつ並ぶ。実測（RFC 67 本）:
841 件。**完全に同じ行は 0 件** — レベルが違うので、同じ文が 2 つの要件を
運んでいることを示している。読み手には重複に見えるが、内容としては正しい。
消すと、片方のレベルの要件が落ちる。**直さない。**

## [0.6.30] - 2026-09-03

**参照の題名を、語の途中で黙って切っていた。**

### Fixed

- **参照の題名が語の途中で切れ、切ったことが分からなかった**:
  - 引用符を使わない書式の項目は 120 文字で切る。以前は途中で切っていたため、
    RFC 2822 の `[ASCII]` の題名が
    `… American National Standard Code for Informatio` で終わっていた。
    `[ISO2022]` も `… ISO 7-bit and 8-bit coded character sets` で終わり、
    原文の `- Code extension techniques, Third edition - 1986-05-01` が落ちていた。
  - **切ったことが分からないと、読み手はそれが題名の全部だと読む。**
  - 語の境目で切り、末尾に三点リーダを置く。実測（RFC 67 本）: 18 件。

### Changed

- **切り詰めの規則を 1 つにまとめた**: 定義の 500 文字（v0.6.27）、参照の題名の
  120 文字、`validate_statement` の助言の 60 文字が、それぞれ別に書かれていた。
  `clipAtWord()`（`src/utils/text.ts`）に集約する。助言の側は語の途中で
  切っていたので、これも語の境目で切るようになった。

### 入れなかったもの

「参照の題名が黙って切られていない」という不変条件を書いたが、**引用符のある
項目とない項目を外から見分けられない**ため使えなかった。引用符のある項目には
上限が無く、RFC 6125 の題名は 199 文字、RFC 9440 の `[ITU.X690]` は 161 文字ある。
どちらも正しい題名である。長さだけで判定すると、これらを毎回挙げてしまう。
**入れない。** 切り詰めの動きは単体テストで見る。

### Added

- **テストを 449 件から 453 件へ**（`clipAtWord` の 4 件）。

## [0.6.29] - 2026-09-03

**v0.6.28 で残した XML 経路の `<t>` + `<ul>` を直した。**

### Fixed

- **XML 経路も、コロンで終わる `<t>` が続く `<ul>` を取り込んでいなかった**:
  - RFC 9110 §10.1.1 の要件文は `… an origin server MUST send either:` で終わり、
    `action` も `send either:` だった。**何を選ぶのかが書かれていない。**
  - `mergeContinuations` は文末記号（`. ! ? : ;`）で止まる。コロンも終わりと
    見ていたので、`<ul>` に進めなかった。
  - コロンで終わるときに限り、続く `<ul>` / `<ol>` / `<sourcecode>` / `<artwork>`
    を取り込む。テキスト経路（v0.6.28）と同じく、**項目自身がキーワードを持つなら
    取り込まない**。
  - 実測（RFC 67 本）: 要件文が長くなったもの **33 件**（`<ul>` で 31 件、
    `<sourcecode>` で 2 件）、短くなったもの 0 件、要件の総数は 9,845 件のまま。
    コロンで終わる要件文は **161 件 → 128 件**。

### 基準に入れたもの

- **F3（チェックリストの項目が 900 文字を超えない）に RFC 9111 を 1 件**:
  RFC 9111 §3 の `A cache MUST NOT store a response to a request unless:` は
  8 つの条件を入れ子の箇条書きで書く。取り込むと 1,282 文字になる。
  **これは本物の要件文である** — `unless:` で終わらせると使えない。
  F3 は暴走した取り込み（RFC 2131 §4.3.1 の Table 3 で約 2,000 文字）を
  見るための条件なので、上限は動かさず、この 1 件を基準に入れた。

### 残っているもの

コロンで終わる要件文はまだ **128 件**ある。続くものが `<dl>`（RFC 9114 §11.2.x の
登録票）か、長い ABNF の欄（RFC 9110 §5.6.1.2）である。古い RFC（テキスト経路）が
103 件、新しい RFC（XML 経路）が 27 件。

### Added

- **テストを 447 件から 449 件へ**。
- **出力見本を 28 本から 29 本へ**: `requirements-9110-10.1.1`。

## [0.6.28] - 2026-09-03

**コロンで終わる要件文が、何を指しているか読めなかった。**

### Fixed

- **コロンで終わる文が、続く箇条書きを取り込んでいなかった**:
  - RFC 6797 §8.1 の `generate_checklist` は
    `- [ ] **MUST** … the UA MUST either: (§8.1)` という項目を出す。
    **何を選ぶのかが書かれていない。** RFC 1122 §3.2.2 の
    `An ICMP error message MUST NOT be sent as the result of receiving:` も同じで、
    何を受け取ったときの話かが落ちていた。
  - コロンで終わる段落のあとに箇条書きが来たら取り込む。
  - **項目自身がキーワードを持つなら取り込まない。** その項目は独立した要件で
    あり、取り込むと元の要件文が失われる（RFC 1122 §3.2.1.8 の
    `the following rules apply:` と `o The originating host MUST record …`）。
  - **番号付きの項目（`1.` `2.`）は取り込まない。** 取り込むと `isSentenceEnd` が
    番号の句点を文の終わりと読み、要件文が
    `The client MUST validate the server's response as follows: 1.` で切れる
    （RFC 6455 §4.1）。
  - 実測（RFC 67 本）: 要件文が長くなったもの **51 件**、短くなったもの 0 件、
    要件の総数は 9,845 件のまま。

### 入れなかったもの

同じ考えで「コロンで終わる文 + 1 行の値の並び」も繋げてみた。RFC 7159 §3 の
`one of the following three literal names:` が `false null true` を取り込む形になる。

**測ったら割に合わなかった。** 要件文が 339 件変わり、そのうち
RFC 2616 §14.40 は `following header fields: .` という句点だけを取り込み、
RFC 2068 §5.1.2 と RFC 5321 §3.6.3 は例示が要件文の**先頭に付いて**
別の文を指すようになり、要件の総数が 9,845 → 9,843 に減った。改善 2 件に対して
崩れが数件では引き合わない。**入れない。**

### 直っていないもの

XML 経路にも同じ穴がある。`<t>` がコロンで終わり、続く `<ul>` に中身がある形を
取り込んでいない。RFC 9110 §10.1.1 の `an origin server MUST send either:` は
`fullContext` もそこで終わっている。

実測（RFC 67 本）: コロンで終わる要件文は **161 件**（9,845 件中）。うち
RFC 9110 が 12 件、RFC 2616 が 14 件、RFC 3261 が 11 件。テキスト経路の分は
今回で減ったが、XML 経路の `<ul>` は手つかずである。**次の回で扱う。**

### Added

- **テストを 444 件から 447 件へ**。
- e2e の「要件文が 1 つの文になっている」の判定を直した。箇条書きで終わる
  要件文は文末記号を持たないが、切れてはいない。

## [0.6.27] - 2026-09-03

**v0.6.26 を試用して見つけた 4 件。** 監査の RFC を 66 本から 67 本へ（RFC 2822）。

### Fixed

- **`Bibliography` と書く RFC の参考文献が 1 件も取れていなかった**:
  - 見出しの語を `References` だけで見ていた。RFC 1034 / 1035 / 1058 は
    `REFERENCES and BIBLIOGRAPHY`、RFC 2822 は `6. Bibliography` と書く。
  - `get_rfc_dependencies` が空を返し、`get_rfc_structure` の
    `referenceCount` も 0 になっていた。実測: **63 件が落ちていた**
    （RFC 1034 で 28 件、1035 で 28 件、1058 で 7 件）。
  - 参考文献の欄が本当に無い RFC もある（RFC 854・896・2045 は本文の中で引く）。
    見出しの語を増やしても、そちらは 0 件のままである。

- **箇条書きの項目を次の地の文と繋いでいた**:
  - RFC 6455 §3 は URI の組み立てを `o  the query component` で終わる箇条書きで
    書く。項目は文末記号を持たないので次の段落と繋がれ、要件文が
    **`the query component Fragment identifiers are meaningless …`** になっていた。
  - 項目のあとに地の文が来たら切る。**項目のあとに項目が来るなら繋ぐ** —
    RFC 2616 §8.2.4 は `If at any point an error status is received, the client` /
    `- SHOULD NOT continue and` / `- SHOULD close the connection …` と、
    箇条書きで 1 つの文を作る。ここで切ると文が途中で終わる。

- **1 行だけの値の並びを地の文と繋いでいた**:
  - 「値の並び」の判定が 2 行以上を求めていた。RFC 7159 §3 の
    `      false null true` は 1 行なので落ち、要件文が
    **`false null true The literal names MUST be lowercase.`** になっていた。
    RFC 3261 §19.1.1 の `parameter-name "=" parameter-value` も同じ。
  - 1 行の塊は、記号を含むか、機能語（the / of / is …）を 1 つも含まない語の
    並びなら値とみなす。`the query component` は `the` があるので地の文である。

- **ページの終わりに置かれた値の並びを、次のページの地の文と繋いでいた**:
  - RFC 6749 §4.3.2 の例示 `grant_type=password&username=johndoe&password=A3ddj3w`
    はページの最終行にあり、次のページの `The authorization server MUST:` と
    同じ段落になっていた。ページの装飾を外す側にも同じ判定を入れる。

- **定義の途中切りが語の途中だった**: 500 文字で切るとき語の途中で切れ、
  切ったことが分からなかった。RFC 2616 §14.9.2 の no-store は
  `This directive applies to both non` で終わっていた。語の境目で切り、
  末尾に三点リーダを置く。

### Added

- **不変条件を 1 種**（41 種 → 42 種）: E7「参考文献の欄があるなら参照が 1 件以上ある」。
- **監査の RFC を 66 本から 67 本へ**: RFC 2822（参考文献の欄の見出しが `Bibliography`）。
- **テストを 439 件から 444 件へ**。

### 直していないもの

ASN.1 の型定義の欄と、値を並べた表の行から、`OPTIONAL` の要件が出る。

```
   AuthorityKeyIdentifier ::= SEQUENCE {
      keyIdentifier             [0] KeyIdentifier           OPTIONAL,
```

要件文は `keyIdentifier [0] KeyIdentifier OPTIONAL,` になる。RFC 4253 §6.3 の
暗号方式の表（`blowfish-cbc  OPTIONAL  Blowfish in CBC mode`）も同じ。
実測: 67 本で 86 件、うち RFC 5280 が 46 件、RFC 4253 が 12 件、RFC 5652 が 12 件。

**これは表の行を要件として出すかどうかの判断であり、まだ決めていない。**
図・表の行に当たったときは「その 1 行だけ」を要件文にする、という現在の作りは
RFC 2131 §4.3.1 の Table 3 のために入れたものである（段落全体を返すと 2,000 文字の
「要件」が 4 回並ぶ）。ASN.1 の欄も表も、その規則が働いた結果である。

## [0.6.26] - 2026-09-03

**`get_definitions` がテキスト経路で最も多い形を 1 件も読めていなかった。**
v0.6.25 で用語でないものを落としたので、残ったものを数えたところ、
RFC 7519 が 0 件になった。RFC 7519 §2 には用語が 10 件書いてある。

### Fixed

- **ぶら下げの用語欄を読めていなかった**:
  - RFC の用語欄で最も多い形は、用語だけの行のあとに説明を字下げして置くもの。

    ```
       JSON Web Token (JWT)
          A string representing a set of claims as a JSON object that is
          encoded in a JWS or JWE, ...
    ```

  - v0.6.25 まで `X: Y` の形しか見ておらず、**この形は 1 件も読めていなかった**。
    RFC 7519 §2 の 10 件、RFC 2616 §1.3 の 77 件、RFC 5246 §6.1 の用語欄が
    丸ごと落ちていた。
  - 用語の行は、空行のあと・浅い字下げ・短い・句点で終わらない。説明の行は
    それより深く字下げされ、大文字で始まる。参考文献の `[TAG]` と、
    型定義の断片（`struct {`、`Dss-Sig-Value ::= SEQUENCE {`）を除く。

- **深く字下げした `X: Y` を定義にしていた**:
  - 用語欄は地の文の桁（3 桁目）に置かれる。それより深いものは例示である。

    | 字下げ | 例 | |
    |---:|---|---|
    | 3 | `CA: certification authority;`（RFC 5280 §3） | 用語 |
    | 5 | `Accept-Charset: iso-8859-5, unicode-1-1;q=0.8`（RFC 7231 §5.3.3） | 例示 |
    | 9 | `Sec-WebSocket-Extensions: foo, bar; baz=2`（RFC 6455 §9.1） | 例示 |
    | 14 | `Specifications: ABNF", STD 68, RFC 5234,` | 参考文献の欄 |

- **索引の見出し語を定義にしていた**: RFC 7231 §11.2 は `A` のあとに
  `Accept header field  38` を字下げして並べる。ぶら下げの用語欄と同じ形である。
  題名が `Index` の節は見ない。

- **文の一部を用語にしていた**: `The protocol has two parts:`（RFC 6455 §1.2）、
  `Implementations that have implementation:`（同 §10.4）、
  IANA 登録票の `Applications that use this media type`（RFC 9110・8949・8878、
  XML 経路）。文の書き出しの語と関係節を含むものを外す。

- **フレーム図の目盛りを節番号にしていた**: 定義を数える側の節の追跡が
  字下げした行も見ていたため、RFC 6455 のフレーム図の `0 1 2 3` を節 0 として
  記録していた。節見出しは 1 桁目から始まる。

### 実測

| | v0.6.24 | v0.6.25 | v0.6.26 |
|---|---:|---:|---:|
| テキスト経路 | 3,118 | 605 | **633** |
| XML 経路 | 1,552 | 1,139 | **1,135** |
| 合計 | 4,670 | 1,744 | **1,768** |

件数はほぼ変わらないが、中身が入れ替わった。RFC 7519 は 21 件（全件が用語でない）
→ 0 件 → **10 件（すべて §2 の用語）**。RFC 5280 は 19 件 → 7 件 →
**3 件（§3 の `CA` `RA` `CRL issuer`）**。RFC 2616 は §1.3 の用語欄 77 件を
新たに読む。

### Added

- **不変条件を 1 種**（40 種 → 41 種）: G3「定義の用語が文の一部でない」。
- **出力見本を 27 本から 28 本へ**: `definitions-7519`（ぶら下げの用語欄）。
- **テストを 433 件から 437 件へ**。

## [0.6.25] - 2026-09-03

**v0.6.24 を `rfcxml-mcp-dev` で試用して見つけた 5 件。**
監査の RFC を 64 本から 66 本へ（RFC 6797、RFC 7519 を追加）。

### Fixed

- **折り返した節の題名の 2 行目が落ちていた**:
  - 題名は右余白で折り返す。RFC 7519 §10.2 は
    `Sub-Namespace Registration of` / `urn:ietf:params:oauth:token-type:jwt` の
    2 行になり、**何の登録かが消えていた**。RFC 6797 §11.3 は
    `…with Self-Signed Public-Key` で終わり、何の証明書かが消えていた。
  - 続きの行は**題名の開始桁にそろう**。これで本文と見分ける。
  - 実測（RFC 66 本）: 題名を継いだ節 6 件、節の総数は変わらず。
    誤って本文を継いだものは 0 件。

- **本文からの付録参照を見出しにしていた**:
  - RFC 7519 の `   Appendix A.2 of [JWE], including the keys used.` を
    付録 A.2 の見出しとして拾い、**そのあとの本物の `A.2.  Example Nested JWT`
    が番号の重複で落ちていた**。RFC 5280 の C.1〜C.3 も題名が本文になっていた。
  - `Appendix` と書く見出しは 1 桁目から始まる。字下げしてあるものは参照である。

- **別文書の節を、この RFC の節と取り違えていた**:
  - RFC 7519 §4 の
    `Section 15.12 ("The JSON Object") of ECMAScript 5.1 [ECMAScript]` は
    番号と `of` の間に補足が入り、文書名が角括弧の手前に置かれる。
    既存の 5 つの形のどれにも当たらず、この RFC の §15.12 として扱っていた。
    RFC 7519 に §15.12 は無い。

- **受動態の禁止で、名指しする要件が違っていた**（v0.6.24 で入れた仕組み）:
  - RFC 6455 §5.4 に正面から反する主張に対し、順位 1 位の R-5.4-88 ではなく
    順位の下の無関係な R-5.4-86（`MUST NOT be fragmented`）を名指ししていた。
    要件に `unless` があると、主張にも `unless` を求めて落としていたためである。
  - 矛盾を主張するときは限定語の不一致で落とすのが正しい。判断を取り下げる
    ときは**逆で、限定語に触れていない主張こそ判断できない**。
  - 併せて `_verdictNote` を 2 通りに分けた。「一致が弱い」と
    「受動態で照合できない」は理由が違う。前者の文言を後者に出すと、
    一致した要件が `matchingRequirements` の先頭にあるのに
    「一致が無い」と読める。

- **`get_definitions` が用語でないものを大量に返していた**:
  - テキスト経路の定義は「行の中の `X: Y`」でしか見分けられない。同じ形は
    RFC の表紙（`Request for Comments: 7519`）、末尾の著者欄（`EMail: …`）、
    本文の注記（`NOTE: …`）、IANA 登録票（`o  Type name: application`）、
    **折り返した文の途中**（`Overall Policy: is the overall name for the
    combined UA and`）にも出る。RFC 7519 が返す 21 件は**全件が用語ではなかった**。
  - XML 経路にも同じ問題があった。IANA 登録票を `<dl>` で書く RFC 9209 は
    `Name` `Description` `Reference` を 34 回ずつ返していた。
  - 5 つの規則で絞る。節に入る前は見ない／著者欄・注記・登録票の見出しを外す／
    用語は大文字・数字・引用符で始まり 5 語以内／段落の途中の行は見ない／
    同じ用語が 3 回以上出るものは登録票か例示とみなす。

    | | v0.6.24 | v0.6.25 |
    |---|---:|---:|
    | テキスト経路 | 3,118 | **605** |
    | XML 経路 | 1,552 | **1,139** |
    | 合計 | 4,670 | **1,744** |

  - **まだ残っている。** RFC 5280 の 7 件のうち、用語と言えるのは §3 の
    `CA` `RA` `CRL issuer` の 3 件で、残りは参考文献の題名である。
    RFC 7519 §2 の用語欄は「用語 / 次の行に説明」の形で、この抽出では
    最初から拾えていない。`get_definitions` はテキスト経路では当てにならない。

### Added

- **不変条件を 3 種**（37 種 → 40 種）:
  - A8「節の題名が折り返しの途中で終わっていない」（基準 5 件。RFC 2445 の
    `Sent By` `Related To` などは本物の題名である）
  - G1「定義の用語が表紙・著者欄・注記の見出しでない」
  - G2「同じ用語が 3 回以上出ていない」
- **監査の RFC を 64 本から 66 本へ**: RFC 6797（題名が 2 行に折り返す）、
  RFC 7519（本文が `Appendix A.2 of [JWE]` と参照する）。
- **出力見本を 26 本から 27 本へ**: `definitions-5280`。
- **テストを 422 件から 433 件へ**。

## [0.6.24] - 2026-09-03

**テキスト経路が付録を丸ごと落としていた。**
あわせて、受動態で書かれた禁止に「矛盾なし」と答えるのをやめた。

### Fixed

- **付録が構造に入っていなかった**:
  - テキスト経路は `1.` `2.1` のような数字の節しか拾っていなかった。
    RFC 8446 の Appendix A〜E、RFC 6455 の Appendix A のように、
    付録は文字で番号を振る。
  - 実測（RFC 64 本）: **20 本で付録が丸ごと落ちていた**。落ちた分の本文は
    直前の節に繰り込まれるので、**参考文献の欄から 147 件の「要件」が出ていた**。
  - `A.` の形は本文にも出る（著者名の `J. Postel`、箇条書き、表の行）。
    **順番で見分ける** — 付録は A から始まり 1 つずつ進む。`B` の次に `D` は来ない。
  - 実測: 節 4,754 件 → **4,992 件**。参考文献の欄から出ていた要件
    147 件 → **0 件**。RFC 8446 は付録 46 件を拾う。

- **受動態で書かれた禁止に「矛盾なし」と答えていた**:
  - `A reference identity of type CN-ID MUST NOT be used by clients.` の
    禁じられた行為は `be used by clients` で、行為の実行者が本文に無い。
    矛盾検出は「主張の主語がその動詞を実行しているか」を見るので、
    実行している主張を出しても `conflicts` は空になる。
  - 空の `conflicts` をそのまま `isValid: true` にすると、**違反している主張に
    「矛盾なし」と答える**。v0.6.23 の CHANGELOG に書いた「今は拾えないものとして
    残す」の代償がこれである。
  - `findUndecidablePassiveProhibition()` が `MUST NOT be <過去分詞>` の一致を拾い、
    `isValid` を `null`（判断できない）にして、`suggestions` に該当要件の ID を出す。
    主張自身が否定（`not` / `never` / `no` / `cannot`）なら準拠を述べているので
    取り下げない。
  - 実測（RFC 9110/9111/9112/9113/9114/6455/8446/5280 から機械生成した
    受動態の違反文 40 件）:

    | `isValid` | v0.6.23 | v0.6.24 |
    |---|---|---|
    | `false`（違反と報告） | 0 | 0 |
    | `null`（判断できない） | 27 | **36** |
    | `true`（矛盾なしと報告） | **13** | **4** |

    要件どおりの文 179 件のうち、判断を取り下げたのは **1 件（0.6%）**。
  - **拾えるようになったわけではない**。違反を `false` と言えないことは変わらない。
    変えたのは、言えないときに `true` と答えないことである。

### Added

- **不変条件 A6 を付録にも当てる**: 目次にある付録（`Appendix A.` / `A.1.`）が
  構造にあることを見る。数字の節だけを見ていた。
- **出力見本を 24 本から 26 本へ**: `structure-8446`（付録 46 件）と
  `validate-6455-passive`（受動態の禁止で `null` を返す）。
- **テストを 414 件から 422 件へ**。

## [0.6.23] - 2026-09-03

**v0.6.22 で直した `role` の絞り込みに、まだ 2 つ穴があった。**

v0.6.22 で `role` を直したので、その効きを RFC 9113 で確かめたところ、
サーバだけの要件が client 側に残っていた。原因は前版とは別の 2 件だった。
あわせて `validate_statement` を機械生成の文 80 本で初めて数えた。

### Fixed

- **冠詞の候補が語の頭の 1 文字を食っていた**:
  - 主語の抽出を `\b(?:The|A|An|…)?\s*(…)` と書いていた。`\s*` は空白ゼロを
    許すので、`Automated clients MUST` の `A` が冠詞として消費され、主語が
    **`utomated clients`** になっていた。`and MUST` は `nd` になっていた。
  - 実測（RFC 64 本・要件 9,684 件）: 主語の先頭が削られていたもの
    **600 件（6.2%）→ 0 件**。
  - `(?:(?:The|A|An|Each|Every|All)\s+)?` と書く。冠詞のあとには必ず空白がある。

- **役割の語が複数形に当たっていなかった**:
  - `\bserver\b` は "servers" に当たらない。RFC 9113 §8.3.1 の
    `Other servers MUST perform scheme-based normalization …` が振り分けられず、
    `role: "client"` にも `role: "server"` にも出ていた。
  - 実測: 複数形だけで役割を書く要件 **449 件（4.6%）が両方に残っていた → 0 件**。

- **行為が短い禁止を、違反として挙げられなかった**:
  - 共通語が 3 個に届かないと違反としない規則がある。RFC 6455 §5.5.1 の
    `clients MUST NOT show it to end users.` は、行為 `show it to end users` の
    内容語が "end" と "users" の 2 個しかなく、落ちていた。
  - 何を誰に禁じているかは要件の主語にもあるので、そちらも語の元にする。

### 測ったこと — `validate_statement`

要件そのものから文を作り、80 本で数えた（`MUST X` → 準拠文、`MUST NOT X` → 違反文）。

| | 件数 | 結果 |
|---|---|---|
| 準拠文 | 40 | 誤検出 **0 件（0.0%）** |
| 違反文 | 40 | 検出 **23 件（57.5%）** |

検出が 6 割に届かないのは、**受動態の禁止**を拾えないためである。
`MUST NOT be <過去分詞>` の形は、禁止の要件 1,639 件のうち **273 件（16.7%）**。
行為が `be fragmented` だと動詞以外の語がほとんど無く、要件の主語も
`SUBJECT_TERMS` に無いことが多い（273 件中 200 件）。主語の一致を緩めれば
拾えるが、それは誤検出の元になる。**今は拾えないものとして残す。**

### 入れなかったもの

活用の違いを吸収する語幹一致（`fragmented` と `fragments` を同じ語とみなす）を
書いたが、**機械生成 80 本でも手書き 15 本でも 1 件も変わらなかった。**
受動態が拾えないのは語幹ではなく主語の一致が理由だったためである。
効果の測れない規則は入れない。

### Added

- **不変条件を 1 種**（36 種 → 37 種）: B15「主語の先頭が削られていない」。
- **テストを 411 件から 414 件へ**。

### 監査の結果

RFC 64 本・節 4,754・要件 9,684・定義 4,596 に不変条件 37 種を当てて、
残る破れは 11 件。すべて原文の側の問題である（前版と同じ）。

## [0.6.22] - 2026-09-03

**パーサではなくツール層を試して 4 件。`role` の絞り込みがほとんど効いていなかった。**

パーサは 3 版続けて「残る破れはすべて原文の側」に収束した。そこで今回は、
これまで手薄だったツールの引数まわり（絞り込み・`role`・入力検査・
`validate_statement`）を当たった。

### Fixed

- **`role` の絞り込みがほとんど効いていなかった**（最も影響が大きい）:
  - `generate_checklist` の `role: "client"` に、サーバだけの要件が並んでいた。

    ```
    Role: client
    - [ ] **MUST** … The server MUST close the connection upon receiving a frame that is not masked.
    - [ ] **MAY** In this case, a server MAY send a Close frame …
    ```

  - 原因は `subject` が取れていないことだった。主語を**文頭に固定**して
    探していたため、前置きから始まる要件文で取れない。RFC の要件文は
    `(Note that …) The server MUST …` や `In this case, a server MAY …` の形が多い。
  - 実測（RFC 64 本・要件 9,684 件）: `subject` が付くのは **27.9%** だけだった。
    キーワードの直前から取るようにして **94.2%**。
  - `filterByRole` も直した。主語が取れないときは要件文そのものを見る。
    どちらにも触れない要件は両方に残す。実測: `role: "client"` に残っていた
    「サーバの話だけの要件」**865 件（8.9%）→ 50 件（0.5%）**。
  - あわせて主語から冠詞を落とした（`"a client"` → `"client"`）。

- **要件の条件を書き写した主張を、違反として挙げていなかった**:
  - `validate_statement` は主張の**文全体**から否定語を探していた。

    ```
    要件: An origin server without a clock MUST NOT generate a Date header field.
    主張: An origin server without a clock generates a Date header field.
    ```

    この `without` は行為を否定していない。要件の条件を書き写しただけで、
    これは違反そのものである。それを否定と読んで見逃していた。
  - 否定は動詞の直前 2 語だけを見る。

- **主語と動詞のあいだの限定句で、動詞を見失っていた**:
  - `An origin server without a clock generates …` の主語 "server" の次は
    "without" で、動詞ではない。主語の直後 1 語しか見ていなかった。
  - 限定句を飛ばす。**ただし限定句だけ。** 語なら何でも飛ばすと、目的語の中の
    語を動詞と取り違える（`The server removes masking …` の `masking` を動詞と
    取ると、「サーバはマスクしてはならない」に違反していると誤って報告する）。
  - 実測（準拠 10 文・違反 5 文）: 誤検出 **0 件**、検出 **5 / 5**。

- **存在しない RFC 番号に「ネットワークを確認してください」と案内していた**:
  - `rfc: 99999` で `Reason: Network error` `Suggestion: Check network connection.`
    と返していた。利用者は無いものを探しに行く。
  - すべての取得元が 404 を返したなら、その番号の RFC は公開されていない。
    `Reason: No RFC with that number is published` と返す。

### 入力の検査（確認しただけ、変更なし）

| 入力 | 返り |
|---|---|
| `rfc: 0` / `-5` / `1.5` | それぞれ「正の数」「整数」を求めるエラー |
| 存在しない `section` | 0 件（エラーにしない） |
| `level` + `section` の併用 | 正しく絞り込む |
| 見つからない `term` | 0 件 |
| 空の `statement` | `isValid: null` |

### Added

- **不変条件を 1 種**（35 種 → 36 種）: B14「主語に冠詞が入っていない」。
- **出力見本を 22 本から 24 本へ**: `checklist-6455-client` と
  `checklist-6455-server`。同じ節から役割ごとに違う項目が出ることを固定する。
- **テストを 403 件から 411 件へ**。

### 監査の結果

RFC 64 本・節 4,754・要件 9,684・定義 4,596 に不変条件 36 種を当てて、
残る破れは 11 件。すべて原文の側の問題である（前版と同じ）。

## [0.6.21] - 2026-09-03

**走査を 37 本から 84 本に広げて 5 件。ASN.1 の型定義から要件が出ていた。**

v0.6.20 の試用で `generate_checklist` を RFC 5652 §5.3 に当てたところ、
13 項目のうち 2 項目が ASN.1 の型定義だった。そこから走査を 84 本
（XML 24・テキスト 60）に広げて数えた。破れの無い RFC は **75% → 81%**。

### Fixed

- **ASN.1 の型定義から要件を出していた**（最も件数が多い）:
  - RFC 5652 §5.3 は `SignerInfo` をこう定義する。

    ```
    SignerInfo ::= SEQUENCE {
      version CMSVersion,
      signedAttrs [0] IMPLICIT SignedAttributes OPTIONAL,
      unsignedAttrs [1] IMPLICIT UnsignedAttributes OPTIONAL }
    ```

    ここの `OPTIONAL` は ASN.1 の構文であって BCP 14 のキーワードではない。
  - `[0] IMPLICIT` と `::=` は散文には現れない。図・表と同じ扱いにする。
  - 実測（RFC 90 本・要件 10,196 件）: **42 件（0.41%）→ 0 件**。すべて型定義で、
    要件は 1 件も無かった。RFC 5280（29 件）と RFC 5652（13 件）に出る。

- **キーワードだけの「要件」を出していた**:
  - RFC 5280 §11.2 の ASN.1 の切れ端 `OPTIONAL,` と `} OPTIONAL,` が
    要件になっていた。キーワードを外すと何も残らない。要件は文である。
  - 実測: 4 件 → 0 件。

- **記号だけの用語を定義にしていた**:
  - RFC 9147 §3 は表示の約束ごとを `<dl>` で書き、`'+'` `'*'` `'{}'` `'[]'` を
    項目にしている。これらは用語ではない。
  - 実測: 定義 4,523 件のうち 4 件 → 0 件。

- **行幅いっぱいの題名を落としていた**:
  - 題名は中央寄せなので字下げがある、としていた。RFC 7489 の
    `Domain-based Message Authentication, Reporting, and Conformance (DMARC)`
    は 71 文字あり、中央寄せにならず 1 桁目から始まる。
    **`metadata.title` が空になっていた。**
  - 60 文字以上あれば、字下げが無くても題名とみなす。

- **XML 経路の参照の題名に読点が残っていた**:
  - v0.6.19 でテキスト経路を直したが、XML 経路も同じだった。RFC 9180 の
    `<title>SEC 1: Elliptic Curve Cryptography,</title>` のように、引用の書式を
    そのまま `<title>` に入れている RFC がある。

  あわせて、`I. Introduction` のようなローマ数字・1 文字の見出し記号を
  「文の終わり」とみなさないようにした（RFC 903 の 5 節）。

### Added

- **監査の RFC を 60 本から 64 本へ**: RFC 5280・5652（ASN.1）、RFC 9147（記号の
  `<dl>`）、RFC 9180（参照の読点）、RFC 7489（行幅いっぱいの題名）。
  節 4,485 → 4,754、要件 8,887 → 9,684、定義 4,363 → 4,596。

- **不変条件を 2 種足した**（33 種 → 35 種）。

| 条件 | 見るもの |
|---|---|
| B13 | 要件文にキーワード以外の語がある |
| C5 | 用語に英数字が入っている |

- **出力見本を 21 本から 22 本へ**: `checklist-5652-5.3`（ASN.1 の型定義）。

- **テストを 398 件から 403 件へ**。

### 残っているもの（すべて原文の側）

走査 84 本で残る破れは 3 種類に分かれる。

| 条件 | RFC | 内容 |
|---|---|---|
| A6 | 1213, 2790, 3418, 2046 | 目次にあるが本文に見出しが無い（MIB の RFC は定義が ASN.1 の中にある） |
| A7 | 826 | 見出しが 1 つも無い文書 |
| D1 | 11 本 | 実在しない節への参照、または他文書の節を指す参照 |

### 監査の結果

RFC 64 本・節 4,754・要件 9,684・定義 4,596 に不変条件 35 種を当てて、
残る破れは 11 件。すべて原文の側の問題である。

## [0.6.20] - 2026-09-03

**監査の外の RFC 37 本に不変条件を当てて 3 件。1 件は 30 節を落としていた。**

これまでの試用は場当たりに探していた。今回は監査に入れていない RFC 37 本
（XML 12 本・テキスト 25 本）に不変条件 33 種をまとめて当てて、統計を取った。
破れの無い RFC は **68% → 78%** になった。

### Fixed

- **表の中の大きな番号を節にして、以降の 30 節を落としていた**（最も影響が大きい）:
  - RFC 2068 は Warning ヘッダの警告コードを表にして、`99 Miscellaneous warning`
    を 1 桁目に置く。これを §99 として受け入れると、v0.6.15 で入れた
    「1 段目の番号は前に戻らない」の規則から見て以降の節がすべて後戻りになる。
  - **§14.46・§15・§15.1〜15.9・§16 以降が丸ごと落ちていた（30 節）。**
    自分で入れた規則が、1 件の誤検出で文書の後半を捨てていた。
  - 1 段目の番号は 1 ずつ増える。欠番があっても数個である。
    最大値より 5 を超えて飛ぶ番号は節ではない。
  - 実測: RFC 2068 節 219 → 249、目次との差 30 件 → 0 件。

- **引用符を付けない BCP 14 の定型文から要件を出していた**:
  - v0.6.16 で引用符に囲まれたキーワードを落としたが、引用符を付けない
    書き方がある。RFC 5652 §1.2 は

    ```
    In this document, the key words MUST, MUST NOT, REQUIRED, SHOULD,
    SHOULD NOT, RECOMMENDED, MAY, and OPTIONAL are to be interpreted as
    described in [STDWORDS].
    ```

    と書く。**8 件の要件**が出ていた（RFC 4253 §1.1 も同じ書き方で 1 件）。
  - 定型文そのものを目印にする。72 桁の折り返しで
    「interpreted as / described in」が改行をまたぐので、空白をまたいで照合する。

- **小文字で始まる題名の節を、ページの区切りの直後で落としていた**:
  - RFC 2445 §4 の `4 iCalendar Object Specification` は、番号に句点が無く、
    ページの区切りの直後なので直前も空行ではない。v0.6.19 で入れた 2 つの
    手がかりがどちらも当たらず、§4 が落ちていた。
  - 3 つ目の手がかりとして、題名らしい大文字の並びを見る。
    `iCalendar Object Specification` は 3 語中 3 語が大文字始まり、
    `characters, arriving from the user at 200ms intervals, would` は 0 語である。
    1 語だけの題名（`origin-form`）には使わない。判断できない。

### Added

- **監査の RFC を 55 本から 60 本へ**: RFC 2068・2445・5652・4253（上の 3 件を
  出した文書）と RFC 7159（参照が引用の中に番号を書く）。
  節 3,971 → 4,485、要件 7,798 → 8,912、定義 3,696 → 4,363。

- **出力見本を 19 本から 21 本へ**: `structure-2068`（節が 250）と
  `requirements-5652-1.2`（定型文から 0 件）。

- **テストを 394 件から 398 件へ**。

### 入れなかったもの

RFC 2578 §3.7 は ASN.1 の予約語を並べ、その中に `OPTIONAL` が入っている。
877 文字の「要件」が 1 件出る。前後の語が大文字だけなら語の並びとみなす規則を
書いてみたが、`OCTET OF OPTIONAL ORGANIZATION Opaque` の `OF`（2 文字）と
`Opaque`（混在）で当たらず、**監査 60 本でも走査 37 本でも 1 件も変わらなかった。**
効果の測れない規則は入れない。RFC 2578 の 1 件は残っている。

### 監査の結果

RFC 60 本・節 4,485・要件 8,912・定義 4,363 に不変条件 33 種を当てて、
残る破れは 11 件。すべて原文の側の問題である。

| 条件 | RFC | 内容 |
|---|---|---|
| D1 | 1866, 2616 | 実在しない節への参照 |
| A6 | 1157 | 目次は番号を振るが、本文の見出しは番号なし |
| B11 | 4271 | `MAY NOT` は BCP 14 に無い言い方 |
| E4 | 7159 | 引用の中に `Errata ID 3607, RFC 3607` と番号を書く |
| E5 | 6455, 7540, 8878, 8949, 9204 | 原文の題名が目印と同じ |

## [0.6.19] - 2026-09-03

**`get_rfc_dependencies` の 5 件。参照の題名と番号を、引用ではない場所から取っていた。**

v0.6.18 の試用で `get_rfc_dependencies` を RFC 1123 に当てたところ、55 件の
参照すべてで題名が読点で終わり、うち 2 件が別文書を指していた。テキストの
参考文献は 1 項目が「目印・題名・著者・出典・日付」とそのあとの注釈からなる。
どこから何を取るかで 5 通り間違えていた。

### Fixed

- **1 桁目から続く項目の本体を落としていた**（最も影響が大きい）:
  - RFC 1305 は目印だけを 1 行に置き、引用を次の行から 1 桁目で書く。

    ```
    [ABA89]

    Abate, et al. AT&T's new approach to the synchronization of
    telecommunication networks. IEEE Communications Magazine (April 1989).
    ```

  - 1 桁目の行は見出しの候補として処理され、見出しでなければ捨てられていた。
    **48 件の題名が目印（`ABA89`）のままだった。**
  - 実測: 題名が取れない参照 64 件 → 2 件。残る 2 件は原文が
    `<title>MessagePack</title>` のように目印と同じ題名を持つもの。

- **題名の末尾に読点が残っていた**:
  - 引用符の中に読点が入る書き方（`"Assigned Numbers," J. Reynolds, …`）で、
    題名が `Assigned Numbers,` になっていた。
  - 実測: テキスト経路の参照 859 件のうち **121 件（14.1%）**。

- **注釈の中の RFC 番号を採っていた**:
  - 項目のあとに注釈の段落が続く RFC がある。**最後の**番号を採っていたため、
    RFC 1123 [DNS:1]（本体は RFC-1034）が注釈の
    「obsolete RFC-882, RFC-883, and RFC-973」から **973** を拾い、
    別文書を指していた。最初の番号を採る。

- **題名の中の RFC 番号を採っていた**:
  - RFC 1123 [SMTP:5b] は `"Addendum to RFC-987," S. Kille, RFC-???` で、
    番号は不明と書かれている。題名の 987 を拾って別文書を指していた。
    題名を外してから探す。

- **出典と日付の塊を題名にしていた**:
  - RFC 1305 [DAR81a] の題名が
    `DARPA Network Working Group Report RFC-791, USC Information Sciences
    Institute, September 1981` になっていた。最長の部分を採る規則が、
    引用ではなく出典を選んでいた。
  - RFC 番号・西暦・ページ範囲を含む部分を落としてから最長を採る。
    あわせて、題名の先頭に残っていた目印（`[BEL86] Bell …`）を外す。

  閉じ引用符が無い項目もある（RFC 2131 [4]、原文の誤り）。開き引用符から
  `, STD` / `, RFC` / `, Work in Progress` までを題名とみなす。

### Added

- **不変条件を 4 種足した**（29 種 → 33 種）。上の 5 件は既存の 29 種を
  1 つも破らなかった。E1（参照に題名がある）は埋め草で埋まるので通っていた。

| 条件 | 見るもの |
|---|---|
| E3 | 参照の題名に読点が残っていない |
| E4 | 参照の番号を題名から拾っていない |
| E5 | 参照の題名が目印のままになっていない |
| E6 | 参照の題名に目印が残っていない |

- **出力見本を 17 本から 19 本へ**: `dependencies-1123`（上の 4 件が出る）と
  `dependencies-1305`（目印を 1 行に置く書き方）。

- **テストを 388 件から 394 件へ**。

### 監査の結果

RFC 55 本・節 3,971・要件 7,798・定義 3,696 に不変条件 33 種を当てて、
残る破れは 9 件。すべて原文の側の問題である。

| 条件 | RFC | 内容 |
|---|---|---|
| D1 | 1866, 2616 | 実在しない節への参照 |
| A6 | 1157 | 目次は番号を振るが、本文の見出しは番号なし |
| B11 | 4271 | `MAY NOT` は BCP 14 に無い言い方 |
| E5 | 6455, 7540, 8878, 8949, 9204 | 原文の題名が目印と同じ（`MessagePack` など） |

## [0.6.18] - 2026-09-03

**v0.6.17 で入れた「番号なしの見出し」を実機で使って、その続きを 3 件直した。**

v0.6.17 は節を平らに並べるだけだった。RFC 854 を `get_rfc_structure` で見ると
§3 が巨大な塊になり、`TRANSMISSION OF DATA` 以下の 7 つの小見出しが本文に
埋もれていた。あわせて、番号の付け方の誤りが 2 件出た。

### Fixed

- **番号なしの見出しを入れ子にしていなかった**:
  - RFC 854 は `THE NETWORK VIRTUAL TERMINAL` の下に `TRANSMISSION OF DATA` を
    3 桁字下げ、その下に `Interrupt Process (IP)` を 6 桁字下げで置く。
    v0.6.17 は 1 桁目の見出ししか見ておらず、字下げした見出しは本文のままだった。
  - 字下げの深さから節番号を作る。**原文に番号は無いので `§3.2` はこちらが
    振った番号である。** 文書の見た目だけが唯一の構造である。
  - 表の見出し（RFC 854 の `NAME                  CODE         MEANING`）は除く。
  - 実測: RFC 854 節 5 → 22、RFC 792 節 12 → 73。

- **あとから浅い見出しが来る文書で、番号が重複していた**:
  - RFC 855 は `Section 1 - …` を 3 桁字下げで先に並べ、そのあとに 1 桁目の
    `A Note on "Subnegotiation"` を置く。文書全体の字下げを先に集めると
    3 桁が 2 段目になり、親のない `1.1` から始まって番号が重複していた。
  - 深さは「**そこまでに現れた**字下げを浅い順に並べた順位」で決める。

- **本文の折り返しを節にしていた**:
  - RFC 896 の本文は「…and would be sent immediately.  The next」のあと
    `24 characters, arriving from the user at 200ms  intervals,  would`
    と折り返す。これが番号 24 の節として通り、**この RFC には節が 1 つも
    無いので、`get_rfc_structure` はこの 1 件だけを返していた。**
  - 小文字で始まる題名は、番号が句点で終わるか、直前が空行のときだけ節とみなす。
    どちらか一方では足りない。

    | RFC | 行 | 番号の句点 | 直前が空行 |
    |---|---|---|---|
    | 7230 §5.3.1 | `5.3.1.  origin-form` | あり | 無し |
    | 2616 §3.2.2 | `3.2.2 http URL` | 無し | あり |
    | 896（本文） | `24 characters, arriving from…` | 無し | 無し |

  - RFC 7230 §5.3.1 の直前が空行でないのは、ページの区切りを取り除いたあとは
    前ページの最終行（ABNF の `/ asterisk-form`）が直前に来るためである。

### Added

- **監査の RFC を 53 本から 55 本へ**: RFC 855（あとから浅い見出しが来る）と
  RFC 896（見出しが 1 つも無い）。どちらも上の不具合を出した文書である。

- **テストを 382 件から 388 件へ**。

### 監査の結果

RFC 55 本・節 3,971・要件 7,798・定義 3,696 に不変条件 29 種を当てて、
残る破れは 4 件。前版と同じで、どれも原文の側の問題である。

## [0.6.17] - 2026-09-03

**v0.6.16 の試用で見つかった 2 件。うち 1 件は 1980 年代の RFC で節が 1 つも取れていなかった。**

監査に入れていない RFC 18 本に 7 ツールを当てて、2 件見つけた。
1 件目は `generate_checklist` の出力を読んで、2 件目は「節が 0 個」という
数字に気づいて見つけた。どちらも不変条件に足した（27 種 → 29 種）。

### Fixed

- **節に番号が無い RFC で、節が 1 つも取れていなかった**:
  - 1980 年代の RFC は節に番号を振らない。

    ```
    INTRODUCTION

       The purpose of the TELNET Protocol is to provide a fairly general,
       bi-directional, eight-bit byte oriented communications facility.
    ```

  - 番号を頼りにしていたため、**`get_rfc_structure` が何も返していなかった。**
    実測（1980 年代の RFC 29 本）で **14 本**が節 0〜1 だった。RFC 792（ICMP）、
    RFC 826（ARP）、RFC 854 / 855（Telnet）、RFC 894（IP over Ethernet）、
    RFC 903（RARP）を含む。どれも RFC 1122 と RFC 1123 が繰り返し参照する文書で、
    そこから辿った利用者に何も返っていなかった。
  - 番号の付いた見出しが 2 つ未満のときだけ、番号なしの見出しで取り直す。
    見出しは 1 桁目・前後が空行・3〜60 文字・8 語以下・文末記号なし・
    小文字だけでないこと。**番号は文書に現れる順に 1 から振る**
    （原文に番号は無いので、`§3` はこちらが振った番号である）。
  - ページの飾りを除く。RFC 792 はページ見出しを `RFC 792` の 1 行で書くため、
    前後が空行になり見出しの条件を満たしていた。
  - 実測: RFC 854 節 0 → 5、RFC 792 節 0 → 12、RFC 894 節 0 → 6、RFC 903 節 0 → 6。

- **値を並べた塊を、次の段落と繋いでいた**:
  - RFC 8259 §3 は取りうる値を字下げして並べる。

    ```
       A JSON value MUST be an object, array, number, or string, or one of
       the following three literal names:

          false
          null
          true

       The literal names MUST be lowercase.
    ```

  - この塊は文末記号を持たないので次の段落と繋がれ、要件文が
    **`"false null true The literal names MUST be lowercase."`** になっていた。
  - `looksLikeDiagram` は当たらない。ABNF の規則でも罫線でもなく、空白で桁を
    揃えてもいない、ただの短い語の並びである。`looksLikeDisplayBlock`
    （2 行以上、各行 3 語以下、文末記号なし）で落とす。

### Added

- **監査の RFC を 49 本から 53 本へ**: 1980 年代に、節に番号が無いもの
  （RFC 792 / 854 / 894）と、節が 2 つしかないもの（RFC 862）を足した。
  この世代を 1 本も入れていなかったため、上の不具合が見えていなかった。

- **不変条件を 2 種足した**（27 種 → 29 種）。

| 条件 | 見るもの |
|---|---|
| A7 | 節が 1 つ以上ある |

  もう 1 種は既存の A6（目次にある節が構造にある）が拾う。値を並べた塊の方は
  出力見本で見る。

- **出力見本を 14 本から 17 本へ**: `structure-854`（番号なしの見出し）、
  `structure-792`（ページ見出しが 1 行）、`checklist-8259`（定型文の除去）。

- **テストを 378 件から 382 件へ**。

### 監査の結果

RFC 53 本・節 3,880・要件 7,798・定義 3,687 に不変条件 29 種を当てて、
残る破れは 4 件。前版と同じで、どれも原文の側の問題である。

## [0.6.16] - 2026-09-03

**v0.6.15 の試用で見つかった 7 件。うち 1 件は要件の意味を反転させていた。**

`npm run audit` を通したうえで `rfcxml-mcp-dev` を試用し、監査が見ていなかった
ものを 7 件見つけた。見つかったものはすべて不変条件に足したので、次からは
`npm run audit` で出る（23 種 → 27 種）。

### Fixed

- **2 語のキーワードが改行をまたぐと、レベルが反転していた**（最も重い）:
  - RFC のテキストは 72 桁で折り返す。`SHOULD NOT` が `SHOULD` + 改行 + `NOT` に
    分かれると、`\b(SHOULD NOT|SHOULD)\b` は `SHOULD` に当たる。
  - **`MUST NOT` を `MUST` として、`SHOULD NOT` を `SHOULD` として出していた。**
    `generate_checklist` を読んで実装すると、RFC が禁じていることを実装する。
  - 実測: **41 件・15 本の RFC**（RFC 3261 8 件、RFC 4271 5 件、RFC 5321 4 件、
    RFC 7230 4 件、RFC 2616 3 件、RFC 5246 3 件、ほか）。
  - `createRequirementRegex` がキーワードの空白を `\s+` にする。
    `extractRequirementMarkers` が `level` を 1 個の空白に畳んで返す。

- **BCP 14 の定型文から要件を出していた**:
  - ほぼすべての RFC が冒頭に置く
    「The key words "MUST", "MUST NOT", … are to be interpreted as described in
    BCP 14」の 1 文から、キーワードの数だけ **11 件**の要件が出ていた。
    **RFC 8259 の `generate_checklist` は 21 項目のうち 11 項目がこの文だった。**
  - 引用符に囲まれたキーワードは、要件ではなく語の紹介である。
    RFC 9293 §2.1 の `"MUST-X"`（要求 ID の説明）や RFC 5322 §1.2.1 の用語説明も
    同じなので、閉じ側は `-` も許す。
  - 実測: 要件 8,164 件 → 7,797 件（−367、4.5%）。内訳は定型文 324 件、
    語の説明 40 件、改行をまたぐ形 3 件。**要件は 1 件も落ちていない**
    （出力見本 14 本のうち差分が出たのは、要求 ID の振り直しだけ）。

- **`condition` と `exception` に同じ文字列が入っていた**:
  - 条件の抽出に `unless` を入れていたため、例外の側と重なっていた。
    「X でない限り」は条件ではなく例外である。
  - 実測: 247 件（3.2%）→ 0 件。`if` / `when` / `where` / `in case` が条件、
    `unless` / `except` / `excluding` が例外。

- **引用符で始まる題名の節を落としていた**:
  - 字下げ見出しの題名に先頭大文字を求めていたため、RFC 1123 §4.1.4.2
    `"QUOTE" Command` が落ち、その節の 2 件の要件が §4.1.4.1 に付いていた。

- **72 桁で折り返した題名の節を落としていた**:
  - RFC 1122 は出典を題名に書くため題名が 2 行に分かれる
    （`4.2.2.9  Initial Sequence Number Selection: RFC-793 Section` /
    `3.3, page 27`）。「次の行が空く」だけを課していたため、
    **§4.2.2.8 から §4.2.2.11 の 4 節が落ちていた。**
  - 折り返しとみなす条件は 3 つ。見出しの行が 60 桁以上、次の行が深く字下げされて
    40 文字以下、その次の行が空く。

- **三点リーダを文の終わりとみなしていた**:
  - RFC 1866 §5.4 `Headings: H1 ... H6` が「題名が文である」として落ちていた。

### Added

- **不変条件を 4 種足した**（23 種 → 27 種）。上の 7 件は、どれも既存の 23 種を
  破らなかった。見つけたものは条件にする。

| 条件 | 見るもの |
|---|---|
| A6 | 目次にある節が構造にある |
| B9 | BCP 14 の定型文から要件を出さない |
| B10 | 引用符に囲まれたキーワードから要件を出さない |
| B11 | 否定のキーワードを肯定形として拾っていない |
| B12 | `condition` と `exception` に同じ文字列を入れない |

  A6 が最も効いた。節の欠落は他の条件を破らないので、これを見ないと気づけない。
  実測（テキスト経路の RFC 32 本、目次の項目 2,112 件）: 欠け 8 件 → 2 件。

- **`npm run audit` の絞り込み実行を直した**: `--rfc` や `--generation` で絞ると、
  見ていない RFC の基準値を「解消」として報告し、`--update` がそれを消していた。

- **テストを 367 件から 378 件へ**。

### 監査の結果

RFC 49 本・節 3,855・要件 7,797・定義 3,675 に不変条件 27 種を当てて、残る破れは 4 件。
どれも原文の側の問題である。

| 条件 | RFC | 内容 |
|---|---|---|
| D1 | 1866 | 原文が「section 7.6.1」と書くが、§7.6 までしか無い |
| D1 | 2616 | 原文が「(section 3.6.2)」と書くが、§3.6.1 までしか無い |
| A6 | 1157 | 目次は §8 §9 と番号を振るが、本文の見出しは番号なし |
| B11 | 4271 | 原文が `MAY NOT` と書く。BCP 14 に無い言い方である |

## [0.6.15] - 2026-09-02

**公開前に不具合を見つける仕組みを入れ、その初回で 5 件見つけて直した版。**

v0.6.0 から v0.6.13 までの 13 件の不具合は、すべて公開したあとの試用で見つかった。
どれも公開は必要なかった。手元で同じ操作をすれば同じものが出た。
そこで、公開前に通すものを 2 つ足した。

### Added

- **`npm run audit`** — 実物の RFC 49 本に不変条件 23 種を当てる。
  - 世代ごとに分けてある（2020 年代 XML 17 本 / 2010 年代 7 本 / 2000 年代 9 本 /
    1990 年代後半 3 本 / 1990 年代前半 10 本 / 1980 年代 3 本）。
    v0.6.9 以降の不具合は、ほぼすべて「その世代の書式でだけ破れる」ものだった。
  - 破れの件数を `tests/audit/baseline.json` と突き合わせる。増えたら失敗、
    減ったら報告する。基準値に残るのは原文の誤りだけ（RFC 1866 と RFC 2616 の
    実在しない節への参照 2 件）。
  - `--rfc N` / `--generation NAME` / `--update`。RFC の本文は
    `tests/audit/.cache/` に置き、初回だけ取得する。
  - **この仕組みの初回実行で、下記の不具合 5 件が出た。**

- **`npm run snapshot`** — 代表的な呼び出し 14 本の出力を固定し、差分を目で見る。
  - `,;` の壊れも表の 2,000 文字も、assert ではなく目で見て気づいたものだった。
  - 7 ツールすべてと、XML 経路・テキスト経路の各世代を通す。
  - `generatedAt` は正規化する。`--update` / `--case NAME`。

- **テキストのディスクキャッシュ**: `RFCXML_CACHE_DIR` を設定すると
  `fetchRFCText` も永続キャッシュを使う（`<dir>/text/rfc{N}.txt`）。
  - RFCXML が公開されているのは RFC 8650 以降だけで、それより前はテキストで読む。
    v0.6.14 まではテキストがメモリの LRU にしか入らず、MCP サーバを再起動する
    たびに取り直していた（RFC 1122 の本文は 200 KB ある）。
  - `rfcxml-prefetch` も、RFCXML の無い RFC をテキストで取るようにした。
    これまでは「失敗」として飛ばしていた。

- **テストを 351 件から 367 件へ**: 下記 5 件それぞれの再現と、
  ディスクキャッシュのテキスト経路。

### Fixed

- **同じ節番号を二度受け付けていた**（テキスト経路）:
  - `SECTION_HEADER_PATTERN` は「数字 + 空白 + 何か」に当たるため、
    RFC 1123 の要件一覧表の脚注 `1.   Unless there is private agreement between …`、
    RFC 1305 の `Section` から折り返した本文 `4 is used, this is the size of …`、
    C の注釈 `/* test` の折り返しが、いずれも節見出しとして通っていた。
  - 実害は節の欠落だった。脚注の `1.` を受け入れると直前の節番号が "1" に戻り、
    字下げ見出しの後続判定から見て §6.2 が「次に来る番号」でなくなる。
    **RFC 1123 の §6.2 以降 8 節が丸ごと落ち、その節の要件が §6.1.5 に付いていた。**
  - RFC の節番号は文書の中で一度しか使われず、前に戻ることもない。
    すでに出した番号と、1 段目が最大より小さい番号を落とす。
  - 実測: RFC 1305 の節番号の重複 6 件 → 0 件、RFC 1123 は 1 件 → 0 件。

- **題名の中の略語を文の終わりとみなしていた**（テキスト経路）:
  - 節見出しの判定は「題名の中に句点 + 空白 + 語があれば本文」だが、
    RFC 1123 は出典を題名に書く（`3.2.1  Option Negotiation: RFC-854, pp. 2-3`）。
    `pp.` が文の終わりに見えるため、**§3.2.1 から §3.2.8 の 8 節が丸ごと落ちていた。**
  - 略語のあとの句点を除いてから判定する。
  - 実測: RFC 1123 の節 131 → 148。

- **箇条書きの項目を、文で切らずに全文で取っていた**:
  - 箇条書きの項目は 1 文であることが多く、その前提で項目の全文を要件文にしていた。
    RFCXML の `<dl>` は 1 項目が段落になる。RFC 9113 §8.3.1 の `":authority"` の
    項目は 2,150 文字の段落で、その中に MUST・MUST NOT・SHOULD・MAY が入っている。
    **同じ 2,150 文字が 4 件の要件として並び、`generate_checklist` の 1 行が
    2,178 文字あった。**
  - テキストブロックと同じく `extractSentence` を通す。元の段落は `fullContext` に残す。
  - 実測: チェックリストの 900 文字超えが 16 件 → 0 件（RFC 9293 8 件、RFC 9113 4 件、
    RFC 3550 2 件、RFC 8949 1 件、RFC 9112 1 件）。

- **擬似コードを散文として扱っていた**:
  - RFC 3550 §8.2 は擬似コードの注釈に `/* OPTIONAL error counter step */` と書く。
    段落全体を散文とみなすため、1,229 文字の擬似コードが 1 件の「要件」になっていた。
  - C 風の注釈と波括弧を図の目印に足す。

- **読点の無い別文書参照を、この RFC の節として解決していた**:
  - RFC 6749 は `([RFC3986] Section 3.4)` と読点なしで書く。読点を必須にしていたため
    この形が「RFC 6749 の §3.4」になり、**`get_related_sections` が実在しない節を
    返していた**（RFC 6749 に §3.4 は無い）。
  - 実測: RFC 6749 の解決できない節参照 4 件 → 0 件。

- **3 行にわたる長い題名を落としていた**:
  - 上限が 100 文字だったため、RFC 1521 の題名（133 文字）が取れず、
    `metadata.title` が空だった。上限を 200 文字にした。

### 監査の結果

RFC 49 本・節 3,849・要件 8,164・定義 3,675 に不変条件 23 種を当てて、
残る破れは 2 件。どちらも原文の誤りで、パーサ側で直せるものではない。

| 条件 | RFC | 内容 |
|---|---|---|
| D1 | 1866 | 原文が「section 7.6.1」と書くが、§7.6 までしか無い |
| D1 | 2616 | 原文が「(section 3.6.2)」と書くが、§3.6.1 までしか無い |

## [0.6.14] - 2026-09-02

**公開前に `rfcxml-mcp-dev`（ローカルのビルド）で試用した最初の版。**

### Fixed

- **図・表の行から取った要件に、意味のない構成要素が付いていた**:
  - v0.6.13 で表の行を 1 件ずつ切り出すようにしたところ、その行に
    `parseRequirementComponents()` を当てていたため、RFC 2131 §4.3.1 の
    `"Message SHOULD SHOULD SHOULD"` に `subject: "message should"`
    `action: "SHOULD SHOULD"` が付いていた。
  - 主語・条件・アクションは文の構造であり、表の行には無い。
    切り出し元が図・表のときは付けない。図の隣にある散文には従来どおり付ける。

- **否定の言い回しが動詞ごとに揃っていなかった** (`validate_statement`):
  - `NEGATION_PAIRS` の `negative` は手書きで、`mask` には `"without mask"` が
    あるのに `send` には無かった。そのため RFC 2818 §2.2.1 の
    "Clients MUST send a closure alert before closing the connection." に対する
    「The client closes the connection **without sending** a close_notify alert.」が
    `isValid: true`（矛盾なし）になっていた。
  - `not V` / `never V` / `without V` はどの動詞にも共通するので、対ごとに書かず
    自動で足す。不規則な否定形（`unmask` / `exclude` / `reject` など）は従来どおり
    各対に書く。一致は部分文字列で見るので `"without send"` は
    `"without sending"` にも当たる。
  - 実測（RFC に従う 29 文と、違反する 6 文）: 準拠した文の誤検出 **0 件**、
    違反の検出 **6 / 6**（RFC 2818 の 1 件が新たに挙がるようになった）。

### Added

- **テストを 347 件から 351 件へ**: 表の行に構成要素を付けないこと、図の隣の散文には
  付けること、`"without ..."` の形を矛盾として挙げること、要求どおりの記述は
  挙げないこと。

## [0.6.13] - 2026-09-02

v0.6.12 の試用で、`generate_checklist` の出力を見て気づいた。Markdown としては
正しくなったが、**表の中身がそのまま 1 件の要件になっていた**。あわせて
1990 年代前半の RFC 9 本（1521 / 1305 / 1123 / 1157 / 1034 / 1738 / 2045 / 1866 /
1058）でも監査した。**これで RFC 49 本・要件 8,144 件を通した結果になる。**

### Fixed

- **表の全行が 1 件の要件になっていた**:
  - v0.6.12 で表の行を図として扱うようにしたが、切り出しの対象は段落全体のままだった。
    RFC 2131 §4.3.1 の Table 3 は 2 ページにわたるため、
    `generate_checklist` に **2,000 文字の「要件」がレベルごとに 4 回**並んでいた。

    ```markdown
    - [ ] **MUST NOT** Field DHCPOFFER DHCPACK DHCPNAK ----- --------- ------- -------
    'op' BOOTREPLY BOOTREPLY BOOTREPLY 'htype' (From "Assigned Numbers" RFC) ...
    （以下 2,000 文字）
    ```

  - 図・表の行に当たった要件は、**その 1 行だけ**を切り出しの対象にする。表の中の
    キーワードは、その行の話だからである。

    ```markdown
    - [ ] **MUST NOT** Requested IP address MUST NOT MUST NOT MUST NOT (§4.3.1)
    - [ ] **MUST NOT** Client identifier MUST NOT MUST NOT MAY (§4.3.1)
    - [ ] **SHOULD** Message SHOULD SHOULD SHOULD (§4.3.1)
    ```

  - 実測: RFC 2131 §4.3.1 は 15 件（うち 4 件が 2,000 文字の表全体）→ **25 件**
    （最長 609 文字、表は行ごと）。チェックリスト全体でも 900 文字を超える項目は
    **0 件**になった。

### Added

- **テストを 346 件から 347 件へ**: 表の全行を 1 件にまとめないこと。
- **E2E テストを 71 件から 72 件へ**: RFC 2131 のチェックリストに 900 文字を超える
  項目が無いこと。

### Notes

- 1990 年代前半の RFC 9 本を加えた監査（RFC 49 本・要件 8,144 件）で、新しい破れは
  無かった。RFC 1034 / 1157 / 1305 / 1738 / 1058 の要件が 0 件なのは、BCP 14
  （1997 年）より前の RFC で大文字のキーワードを使っていないためである。
- 文末記号で終わらない要件は 60 件。うち **49 件は表・図の行**で、行そのものに
  文末記号が無い。**散文からの取りこぼしは 11 件（8,144 件中 0.13%）**で、
  いずれも SGML の DTD（RFC 1866 §9.1）、擬似コード（RFC 3550 §8.2）、
  表示例（RFC 2616 / 5321 / 2131）の中に書かれた要件である。

## [0.6.12] - 2026-09-02

さらに別の RFC 11 本（9440 / 9218 / 9205 / 9209 / 1035 / 791 / 2131 / 3550 / 6749 /
5322 / 768）で監査した。1980 年代の RFC は本文を 1 桁目から組むため、v0.6.9 で
`isValidSectionHeader()` を緩めたことの副作用が出た。あわせて表を含む RFC の
扱いを直した。**これで RFC 40 本・要件 7,825 件を通した結果になる。**

### Fixed

- **折り返した本文が節になっていた**（テキスト経路）:
  - 1980 年代の RFC は本文を 1 桁目から組む。RFC 1035 の

    ```
    For example, if PROTOCOL=TCP (6), the 26th bit corresponds to TCP port
    25 (SMTP).  If this bit is set, a SMTP server should be listening on TCP
    ```

    は、2 行目が「番号 25 + 題名」の形をしているため節として通っていた。
  - 題名に**句点のあとに語が続く形**（`. ` + 語）があれば本文とみなす。
    先頭の文字では判定しない。RFC 8446 §7.4 `(EC)DHE Shared Secret Calculation`
    のように括弧で始まる題名があるためである。
  - 実測: RFC 1035 は 72 節 → **71 節**（偽の §25 が消えた）。他 22 本の節数は
    変わっていない。

- **見出しと本文が 1 行に入っている RFC を切り分けていなかった**:
  - RFC 1035 §6.4.1 は
    `6.4.1. The contents of inverse queries and responses          Inverse`
    のように、見出しの後ろに本文の書き出しが続く。題名に本文が付いていた。
  - 4 個以上の空白で切り、前を題名、後ろを本文の 1 行目にする。

- **空白で桁を揃えた表を散文として読んでいた**:
  - RFC 2131 §4.3.1 の Table 3 は罫線を使わず空白で桁を揃える。
    `looksLikeDiagram()` が拾えず、表の全行が 1 つの文に畳まれて
    `"… Maximum message size MUST NOT MUST NOT MUST NOT All others MAY MAY MUST NOT"`
    という要件になっていた。
  - 1 行の中に 3 個以上の空白の連なりが 2 回以上あれば表の行とみなす。RFC の散文は
    72 桁で折り返され、行の途中に 3 個以上の空白は入らない。

- **要件文に改行が残ることがあった**:
  - 図・表から取った要件文は畳んでいなかったため、`generate_checklist` の Markdown が
    崩れていた（RFC 2131 で 235 行、RFC 5322 で 72 行）。
  - **`text` は必ず 1 行にする。** 要件文は文として読まれ、チェックリストは
    1 項目 1 行の Markdown である。桁を保つのは `fullContext` の役目とした。
  - 実測（RFC 40 本・要件 7,825 件）:

    | | v0.6.11 | v0.6.12 |
    |---|---|---|
    | 要件文に改行や連続空白が残るもの | 13 | **0** |
    | チェックリストの崩れた行 | 307 | **0** |

### Added

- **テストを 340 件から 346 件へ**: 折り返した本文を節にしないこと、括弧で始まる
  題名を落とさないこと、見出しと本文が 1 行にある RFC、空白で桁を揃えた表、
  要件文が必ず 1 行であること。
- **E2E テストを 68 件から 71 件へ**: RFC 2131 の要件文が 1 行であること、
  チェックリストが崩れないこと、RFC 1035 に折り返した本文の節が無いこと。

### Notes

- RFC 40 本・要件 7,825 件のうち、文末記号で終わらない要件は **22 件（0.28%）**
  残っている。いずれも表や擬似コードの中に書かれた要件で、文として切り出せない。
  RFC 2131 §4.3.1 の表、RFC 3550 §8.2 の擬似コード、RFC 5322 §3.6 の罫線表など。
  表を構造として読む機能が要る領域であり、文の切り出しでは扱えない。
- RFC 1035 / 791 / 768 の要件が 0 件なのは不具合ではない。BCP 14（1997 年）より前の
  RFC で、大文字のキーワードを使っていない。

## [0.6.11] - 2026-09-02

v0.6.10 を、**調整に使っていない RFC 11 本**（XML 経路 5 本・テキスト経路 6 本:
9111 / 9204 / 9051 / 8878 / 9053 / 5321 / 3261 / 7540 / 4271 / 6066 / 1122）で
監査した。これまでの 18 本に合わせ込んでいないかを見るためである。破れは 3 つで、
いずれも**古い書式の RFC** に関わるものだった。

### Fixed

- **字下げした節見出しを拾えていなかった**（テキスト経路）:
  - 古い RFC は下位の見出しを深さに応じて字下げする。RFC 1122 はこう書く。

    ```
    1.  INTRODUCTION

       1.1  The Internet Architecture

          1.1.1  Internet Hosts
    ```

  - 1 桁目の規則だけでは 1 段目の 5 節しか拾えず、**130 近い節とその 306 件の要件が
    5 つの節に押し込まれていた**。`get_related_sections` の参照先も 73 件が引けなかった。
  - 本文の番号付きリスト（RFC 6455 §4.1 の `   1.  The handshake MUST be …`）と
    区別するため、次をすべて満たすときだけ拾う。

    1. 2 段目以降であること（1 段目の見出しは 1 桁目から始まる）
    2. 字下げが深さに見合うこと（1 段につき 3 桁、許容差 2）
    3. 次の行が空いていること
    4. 題名が大文字で始まり 3 文字以上で、読点や句点で終わらないこと
    5. **直前の節の次に来る番号であること**（`isSuccessorSectionNumber()`）。
       子（`1.1` → `1.1.1`）、兄弟（`1.1.1` → `1.1.2`）、祖先の兄弟
       （`1.1.4` → `1.2`）のいずれか。RFC 6455 §4.1 のあとの `1.` は次に来る
       番号ではないので落ちる。

  - 実測: RFC 1122 は **5 節 → 123 節**、引けない参照先 73 件 → **0 件**。
    他の 15 本の節数は 1 つも変わっていない。

- **古い書式の参考文献を読めていなかった**:
  - RFC 1122 は項目を 1 桁目から書き、RFC 番号をハイフンでつなぐ。

    ```
    [TCP:8] "Modularity and Efficiency in Protocol Implementation," D.
         Clark, RFC-817, July 1982.
    ```

  - 項目の始まりに字下げを要求していたため 1 件も取れなかった。字下げの有無を
    問わないようにし、`RFC-817` の書き方からも番号を取る。中央寄せの
    `REFERENCES` 見出し（RFC 793）も欄の始まりとして認める。
  - 実測: RFC 1122 は 0 件 → **43 件**（題名つき）、RFC 793 は 0 件 → **4 件**。
    他の 14 本は変わっていない。

- **要件に関わらない箇所で段落を繋いでいた**（テキスト経路）:
  - v0.6.9 で入れた「文が途中で終わる段落を次と繋ぐ」が、BCP 14 キーワードの
    有無を見ていなかった。RFC 3261 §7.3.1 は "is equivalent to" と表示例を交互に
    並べるため、要件文に `content-disposition: Session;HANDLING=OPTIONAL` が
    入っていた。
  - どちらかの段落に BCP 14 キーワードがあるときだけ繋ぐ（XML 経路と同じ規則）。

### Added

- **テストを 334 件から 340 件へ**: 字下げした見出し（深さに見合うとき・本文の
  リストのとき・次に来ない番号のとき）、表示例をはさんだ段落、1 桁目から始まる
  参考文献、`RFC-817` の書き方。
- **E2E テストを 65 件から 68 件へ**: RFC 1122 の節数が 100 を超えること、
  §4.2.2.1 が引けること、参考文献から RFC-817 が読めること。

### Notes

- 新しい 11 本で残った 2 つは不具合ではないと判断した。
  - RFC 9051 §11.3 / §12.3 の題名が 70 文字を超えること。RFC の題名そのままである。
  - RFC 5321 の要件 4 件が文末記号で終わらないこと。3 件は ABNF の注釈
    （`; MAY be case-sensitive`）で、原文に文末記号が無い。残る 1 件は §4.1.1.3 で、
    SMTP のエンベロープ例が要件文に混じる。
- RFC 8878（Zstandard）の要件が 0 件なのは不具合ではない。この RFC は大文字の
  BCP 14 キーワードを 1 つも使っていない。

## [0.6.10] - 2026-09-02

v0.6.9 の試用で見つけた、v0.6.9 自身が入れた不具合を直した。

### Fixed

- **箇条書きを繋ぐときに句読点が壊れていた**:
  - v0.6.9 は「文 + 箇条書き」を繋ぐとき、項目を一律に `"; "` で繋ぎ、末尾に `"."` を
    足していた。RFC の項目は自分で区切りを持っていることが多い。

    ```
    *  a 202 (Accepted) status code if the action will likely succeed but has not yet been enacted,
    *  a 204 (No Content) status code if ... is to be supplied, or
    *  a 200 (OK) status code if ... describing the status.
    ```

    結果は `enacted,; a 204 ... supplied, or; a 200 ... status..` になっていた。
    `generate_checklist` の Markdown にもそのまま出ていた。
  - 項目が区切り（`,` `;` `:` や末尾の `or` / `and`）を持っていれば空白だけで繋ぎ、
    持っていなければ `"; "` を入れる。文末記号で終わっていなければ最後に `"."` を足す。
  - RFC 9110 §9.3.5 は公開版と同じ読みになった。

    > If a DELETE method is successfully applied, the origin server SHOULD send
    > a 202 (Accepted) status code if the action will likely succeed but has not yet
    > been enacted, a 204 (No Content) status code if the action has been enacted and
    > no further information is to be supplied, or a 200 (OK) status code if the action
    > has been enacted and the response message includes a representation describing
    > the status.

  - 実測（RFC 18 本・要件 3,946 件のうち、区切りが壊れたもの）: **2 件 → 0 件**。
    RFC 9110 §9.3.5 と RFC 9112 §9.8。

### Added

- **テストを 331 件から 334 件へ**: 項目が区切りを持つとき・持たないとき・文末記号を
  二重に付けないこと。
- **E2E テストを 63 件から 65 件へ**: RFC 9110 §9.3.5 と RFC 9112 §9.8 の要件文に
  壊れた区切りが無いこと。

### Notes

- 試用で挙がった他の 2 つは不具合ではなかった。
  - RFC 7230 §2.7.1 `http URI Scheme` のように小文字で始まる節の題名。RFC の題名
    そのままであり、v0.6.9 で拾えるようになった節である。
  - RFC 9114 §11.2.1 の `0x21, 0x40, ..., through` に含まれる `...`。原文の省略記号。

## [0.6.9] - 2026-09-02

矛盾検出の続きに加えて、**全ツールの出力に不変条件を当てる監査**を RFC 18 本
（XML 経路 8 本・テキスト経路 10 本）で行い、破れたものを直した。

### Fixed

- **HTTP のフィールド名を「固有の名前」と認めていなかった** (`validate_statement`):
  - v0.6.8 の関門（要求アクションに固有の名前があれば主張にもあることを求める）は
    働いていたが、`identifiersOf()` が全大文字とアンダースコアの語しか名前として
    認めていなかった。HTTP と WebSocket が要件を区別している語はその形をしていない。

    | 名前の形 | 例 | v0.6.8 |
    |---|---|---|
    | アンダースコア付き | `MAX_PUSH_ID` | 認識する |
    | 全大文字 | `TRACE` `HEAD` | 認識する |
    | ハイフン付き頭大文字 | `Content-Length` `Sec-WebSocket-Protocol` | **認識しない** |
    | 頭大文字のフィールド名 | `Date` `Server` | **認識しない** |
    | 状態符号 | `1xx` `204` `1002` | **認識しない** |

  - 名前と限定語は**要件文全体**から取る。適用対象と限定は要求アクションの外に
    置かれることがある。

    - `An origin server **without a clock** MUST NOT generate a Date header field.`
    - `The **HEAD** method is identical to GET except that the server MUST NOT send content …`

  - RFC 6455 が本文で定義語を囲む `_Establish a WebSocket Connection_` の前後の
    アンダースコアを名前と誤認していたのも直した（語の内側のアンダースコアだけを
    名前とする）。
  - 実測（RFC に従っている 27 文と、違反している 10 文）:

    | | v0.6.8 | v0.6.9 |
    |---|---|---|
    | 準拠した文で矛盾が出た文 | 3 / 27（7 件） | **0 / 27（0 件）** |
    | 違反した文の検出 | 10 / 10 | **10 / 10** |

- **ページの区切りで段落が割れていた**（テキスト経路）:
  - RFC の .txt は 1 ページ 58 行で組まれ、段落の途中でもページが変わる。
    `createTextBlocks()` は空行で段落を切るため、区切りをまたぐ文が途中で終わり、
    ページのフッタとヘッダが本文の段落として入っていた。

    ```
       A client MUST NOT send a request containing Transfer-Encoding unless it knows the

    Fielding & Reschke           Standards Track                   [Page 29]
    \f
    RFC 7230           HTTP/1.1 Message Syntax and Routing         June 2014

       server will handle HTTP/1.1 (or later) requests; …
    ```

  - `stripPageFurniture()` を追加し、フッタ・改ページ・ヘッダとその前後の空行を
    落とす。**直前の行が文末で終わっていなければ空行を入れずに続ける**。ページの
    変わり目が段落の切れ目かどうかはテキストからは判らないので、文が途中かどうかで
    決める。

- **実在する節が落ちていた**（テキスト経路）:
  - `isValidSectionHeader()` が題名の長さと語彙でも判定していた。v0.6.5 で
    「節見出しは 1 桁目から始まる」という構造的な規則が入ったあとも、その手前の
    ゆるい判定が残っていた。

    | RFC | 節 | 題名 | 落ちた理由 |
    |---|---|---|---|
    | 2616 | 14.39 | `TE` | 3 文字未満 |
    | 7230 | 4.3 | `TE` | 3 文字未満 |
    | 7230 | 2.7.1 | `http URI Scheme` | 小文字始まりで 20 文字未満 |
    | 7230 | 2.7.2 | `https URI Scheme` | 同上 |
    | 8446 | 8 | `0-RTT and Anti-Replay` | 語彙に無く、数字始まりで、1 段 |

  - 落ちた節は `get_rfc_structure` に出ないだけでなく、その節の要件が手前の節に付き、
    `get_related_sections` の参照先も引けなくなる。目次の行と、節番号として不自然な数
    （0 や 100 以上）だけを除外するようにした。

- **中央寄せの節見出しを拾えていなかった**（テキスト経路）:
  - 古い RFC は上位の節見出しを中央に寄せる。RFC 793 は §1 / §2 / §3 が丸ごと落ち、
    文書が §1.1 から始まっていた。
  - 字下げ 8 桁以上・題名が全部大文字・1 段・前後が空行、のすべてを満たす行だけを
    拾う。RFC 793 の状態遷移図にある `  2.  SYN-SENT --> ...` は字下げが浅く小文字を
    含むので当たらない。表の行 `0       0     SEG.SEQ = RCV.NXT` は番号が 0 なので
    節番号の検査で落ちる。

- **「文 + 箇条書き」「文 + 表示例 + 文」で書かれた要件が途中で切れていた**:
  - RFC は 1 つの文を要素に分けて書く。

    ```xml
    <t pn="section-9.3.5-4">… the origin server <bcp14>SHOULD</bcp14> send</t>
    <ul pn="section-9.3.5-5"><li>a 202 (Accepted) status code if …</li>…</ul>
    ```

  - `pn` の連番で節の中の要素を並べ直し、文末記号が無いあいだ次の要素を 3 つまで
    取り込む。**取り込んだ要素は消す**（残すと同じ要件が 2 か所から出る）。
    **BCP 14 キーワードを含む段落だけを繋ぐ**（`<t>An example is</t>` のような
    表示例の見出しは文末記号が無いのが普通で、繋ぐと要件文に日付の例が付く）。
  - テキスト経路でも同じことを段落単位で行う（`joinUnterminatedParagraphs()`）。
  - 実測（文末記号で終わらない要件 / 全 18 本の合計 3,946 件）:

    | RFC | v0.6.8 | v0.6.9 |
    |---|---|---|
    | 2616 | 12 | **0** |
    | 7230 | 7 | **0** |
    | 8446 | 4 | **0** |
    | 5246 | 3 | **0** |
    | 9110 | 2 | **0** |
    | 7231 / 6265 | 2 / 2 | **0 / 0** |
    | 合計 | **34** | **2** |

  - 残る 2 件は RFC 6455 §5.2 の ABNF 注釈（もともと文末記号が無い）と、
    RFC 2616 §13.2.6 の表示例が 3 つ以上続く箇所である。

- **図と散文が同じ段落にあると散文まで畳まれなかった**:
  - RFC 2616 §14.27 は ABNF の 1 行のあとに続けて散文を書き、RFC 8446 §4.2 は表の
    すぐあとに散文を書く。段落全体を図と見なしていたため、要件文に改行が残り
    `generate_checklist` の Markdown が崩れていた（9 件）。
  - キーワードのある行を含む「図でない行の連なり」だけを切り出しの対象にする。
  - 罫線で囲んだ行（`|F|R|R|R| opcode|M| Payload len |`）を図として扱うようにした。
    行の途中の縦棒は目印にしない（RFC 6455 は本文でヘッダ名を `|Origin|` と括る）。

- **中身の無い値を定義として返していた** (`get_definitions`):
  - IANA 登録票の記入欄は空欄を `N/A` と書く。
    `{ "term": "Optional parameters", "definition": "N/A" }` は何も伝えていない。
  - `N/A` / `None` / 3 文字未満の値を落とす。実測: RFC 9110 は 198 件 → **190 件**、
    RFC 9112 は 60 件 → 42 件、RFC 8949 は 80 件 → 69 件。

### Added

- **テストを 308 件から 331 件へ**: 固有の名前の形（ハイフン付き・フィールド名・
  状態符号・語の内側のアンダースコア）、名前と限定を要件文全体から取ること、
  ページの区切り（文が途中のとき／終わっているとき）、節見出しの判定（2 文字・
  小文字始まり・数字始まり・中央寄せ・中央寄せでも番号が節番号でないとき）、
  文の続きの取り込み（箇条書き・表示例・二重に出さないこと・キーワードの無い段落）、
  罫線で囲んだ行、中身の無い定義。
- **E2E テストを 57 件から 63 件へ**: RFC 7230 §4.3 / §2.7.1、RFC 8446 §8、RFC 793 §2 が
  引けること、RFC 2616 / 7230 / 9110 の要件文が完全な文であること、RFC 9110 §9.3.5 の
  箇条書きが要件文に入ること、`N/A` が定義に出ないこと。

### Notes

- 監査で残した 3 つは不具合ではないと判断した。
  - 同じ用語が複数の節で定義されること（RFC 9293 の `Kind` は TCP オプションごとに
    別の定義を持つ）。用語で引くと複数返るのが正しい。
  - 短い定義（`Type name: multipart` `Change controller: IESG`）。登録票の値として
    正しい内容がある。
  - RFC 2616 §3.6 が参照する §3.6.2 が引けないこと。RFC 2616 に §3.6.2 は存在せず、
    原文の誤りである。

## [0.6.8] - 2026-09-02

v0.6.7 の試用で、**準拠した記述に矛盾が出る件数が増えていた**（18 文中 2 文 →
5 文）。個別の例外を足すのをやめ、矛盾を報告する前に「同じ事柄についてか」を
確かめる 1 つの関門を通すようにした。

### 根本原因

`validate_statement` の矛盾検出は、主張と要件の**語の重なり**で判定していた。
語の重なりは「同じ話題」を示すが、「同じ行為」を示さない。この近似が破れるたびに
補正の係数を足してきた（`NEGATION_PAIRS` / `generic` / `sharesActionContext` /
`ACTION_VERB_WINDOW` / `VERB_SYNONYMS` / `MIN_SHARED_TERMS_FOR_PROHIBITION`）。
係数は互いに独立ではないため、片方を締めると別のところが漏れ、緩めると別のところが
当たる。v0.6.7 で主語の照合を直した（"a server" → server）ところ、それまで主語不一致で
検査対象外だった要件が入ってきて、既存の係数の緩さが一度に表面化した。

対処として、係数を足す代わりに `describesSameAct()` を置いた。矛盾と言う前に
3 つ確かめる。すべての分岐（`MUST` 側の否定一致、`MUST NOT` 側の
`NEGATION_PAIRS`、v0.6.7 で足した `findProhibitionViolation`）がこれを通る。

1. **要求アクションに固有の名前があれば、主張にもあること**。RFC はフレーム名・
   メソッド名・エラーコードを全大文字やアンダースコア付きで書く（`MAX_PUSH_ID`
   `PUSH_PROMISE` `CANCEL_PUSH` `TRACE`）。要件を互いに区別しているのはこの語であって、
   `frame` や `request` ではない。`HTTP` `TCP` `URI` のような一般的な略語と、
   角括弧の引用（`[RFC5246]`）は名前として扱わない。
2. **要求アクションに限定語があれば、主張にもあること**。RFC 6455 §7.3 の
   "Clients SHOULD NOT close the WebSocket connection **arbitrarily**." が禁じているのは
   「理由なく閉じること」であって、閉じること自体ではない。
   `arbitrarily` `unnecessarily` `unless` `except` `other than` など。
3. **双方に条件節があるなら、内容語が 1 語以上重なること**。RFC 6455 §4.1 の
   「接続を確立するとき」の要件と、「マスクされたフレームを検出したとき」の記述は
   場面が違う。片方にしか条件が無い場合は判断材料が無いので通す。

加えて、**主張が禁じられた行為を行っていると言うには、主張の主動詞がその行為で
あることを求める**（`statementMainVerb()`）。"The server **removes** masking for data
frames …" の主動詞は removes であって mask ではない。v0.6.7 は要件側に同じ規則を
入れたが、主張側が抜けていた。

### Fixed

- **準拠した記述への誤検出**:

  | | v0.6.6 | v0.6.7 | v0.6.8 |
  |---|---|---|---|
  | 矛盾が出た文 / 18 | 2 | 5 | **0** |
  | 矛盾の件数 | 2 | 7 | **0** |

  消えた 7 件の内訳。

  | 主張（いずれも RFC に従っている） | 挙がっていた要件 | 外れた条件 |
  |---|---|---|
  | The client closes the connection when it detects a masked frame. | R-4.1-20（接続の確立） | 条件が食い違う |
  | 〃 | R-7.3-171（"close … arbitrarily"） | 限定語が無い |
  | The server removes masking for data frames received from a client. | R-5.1-82（"MUST NOT mask"） | 主張の主動詞が removes |
  | A server sends a GOAWAY frame to initiate a graceful shutdown. | R-7.2.7-215（"send a MAX_PUSH_ID frame"） | 固有の名前が無い |
  | A client sends a MAX_PUSH_ID frame … | R-7.2.3-168 / R-7.2.5-210 | 同上 |
  | A client sends a request to an origin server. | R-9.3.8-222（"send content in a TRACE request"） | 同上 |

  違反の検出は落ちていない。RFC 9114 §6.2.3 の禁止に反する記述、RFC 6455 §5.1 の
  `MUST NOT mask` に反する記述、`MUST mask` に反する記述の **3 / 3 を検出**する。

- **引用符を使わない参考文献の題名が取れていなかった** (`get_rfc_dependencies`):
  - RFC 2616 の `[21]` `[22]` は二重引用符を使わない古い書式で、題名が
    `"21"` `"22"`（アンカーそのもの）になっていた。

    ```
    [21] US-ASCII. Coded Character Set - 7-Bit American Standard Code for
         Information Interchange. Standard ANSI X3.4-1986, ANSI, 1986.
    ```

  - 引用符が無いときは、ピリオドで区切ったうちの最も長い部分を採る。書誌の構造を
    解析しているわけではなく、略称や発行年のような短い断片を避けるための規則である。
  - 実測: RFC 2616 の 49 件中、題名がアンカーのままのもの 2 件 → **0 件**。

### Added

- **テストを 300 件から 308 件へ**: 固有の名前（あるとき／無いとき）、限定付きの禁止
  （限定語があるとき／無いとき）、条件の食い違い、主張の主動詞、`identifiersOf` が
  一般的な略語と角括弧の引用を取らないこと、引用符を使わない参考文献の題名。
- **E2E テストを 54 件から 57 件へ**: 準拠した 6 文（RFC 6455 / 9114 / 9110）に矛盾が
  出ないこと、違反した 3 文が検出されること、RFC 2616 の全 49 件に題名が付くこと。

### Notes

- `describesSameAct()` は近似であって構文解析ではない。主語・主動詞・固有の名前・
  条件節という 4 つの手掛かりを見ているだけで、文の構造を取っているわけではない。
  ここを越える精度が要るなら、両側から述語構造（誰が・何を・どの対象に）を取り出す
  設計に変える必要がある。
- RFC 9110 の `non-transforming proxy` は §7.7 の導入段落を返す。この用語は §7.7 の
  本文に一度も現れず（`<iref>` の属性にしかない）、前方探索が空振りして起点に戻る。
  定義が付けられない用語であり、v0.6.7 の設計どおりの動作である。

## [0.6.7] - 2026-09-02

v0.6.6 の試用で挙がった 5 件を直した。

### Fixed

- **`MUST NOT` に反する主張が `isValid: true` になっていた** (`validate_statement`):

  RFC 9114 §6.2.3 は「Endpoints MUST NOT consider these streams to have any meaning
  upon receipt.」と書いている。これに正面から反する主張が矛盾なしと返っていた。

  ```
  statement: "An endpoint treats a reserved stream type as having a defined meaning upon receipt."
  v0.6.6 → isValid: true, conflicts: []
  v0.6.7 → isValid: false, conflicts: 1 件（R-6.2.3-154）
  ```

  原因は 2 つ重なっていた。

  - **主語の単複を別物として扱っていた**。主張の主語は "endpoint"、要件の
    `subject` は "endpoints" で、`===` で比べていた。順位付けでは主語一致
    ボーナス (5) が付かず、一致語 6 語のこの要件が一致語 3 語の無関係な要件より
    下に落ちていた（順位 8 位、スコア 9）。`detectConflicts` は入口で主語一致を
    求めるため、矛盾の検査自体が行われていなかった。
    `requirementSubjectOf()` を追加し、"an endpoint" / "endpoints" のどちらからも
    単数形の主語語を取る。**順位 1 位、スコア 14** になった。
  - **動詞の入れ替えを見ていなかった**。`NEGATION_PAIRS` は「肯定形と否定形の対」
    （mask ↔ unmask）しか持たない。consider と treat のように、同じ行為を別の
    動詞で述べている場合には当たらない。`findProhibitionViolation()` を追加した。

    誤検出を避けるため 3 つとも満たすことを求める。

    1. 主張が否定を含まないこと（含むなら禁止に従っている見込みが高い）
    2. 禁じられた行為の**主動詞、またはその同義語**が主張に現れること。
       これが要点である。"A server MUST NOT mask any frames that it sends to the
       client." に対する「The server sends frames to the client.」は
       frames / sends / client が重なるが mask が無いので矛盾ではない
    3. 主動詞以外に、行為の内容語が 3 語以上重なること

    同義語の表（consider / treat / regard など 11 組）は**網羅ではない**。
    ここに無い動詞では矛盾を検出しない。検出しないことは `isValid: true` の意味
    （矛盾が見つからなかった）と一致しており、準拠の主張ではない。

- **目的語の中の動詞を要求アクションと取り違えていた**（上記の修正で表面化）:
  - 要求アクションの動詞を「先頭から 20 文字以内に現れるか」で見ていたため、
    RFC 6455 §6.2 の "remove masking for data frames received from a client" が
    「mask を求めている」と読まれ、「The server sends unmasked frames to the
    client.」と矛盾していた。この要求が求めているのは masking を remove すること
    である。
  - 動詞は要求アクションの**主動詞**であることを求める（受動態の be は飛ばす）。
    `ACTION_VERB_WINDOW` は不要になったので削除した。
  - 実測: 「The server sends unmasked frames to the client.」の矛盾 1 件 → **0 件**。
    「A client sends unmasked frames to the server.」は 4 件 → **2 件**（§5.1 の
    "a client MUST mask all frames" と §6.1 の "the frame(s) MUST be masked"）に
    絞られた。

- **`get_rfc_dependencies` の `_sourceNote` が事実と食い違っていた**:
  - テキスト経路では常に「Titles/anchors are placeholders」と注記していたが、
    v0.6.6 から題名は参考文献の欄から取っている。同じ応答の中に
    `"title": "The Web Origin Concept"` があるのに「仮置き」と書いていた。
  - 注記は本当に劣化しているときだけ出す。テキスト経路で残る制約は 1 つで、
    参考文献の欄が 1 つしかない RFC（RFC 2616）ではすべて `informative` に入る。
    そのときだけ、その旨を注記する。RFC 6455 では注記が出なくなった。

- **節の直下に置かれた `<iref>` が、定義でない段落を拾っていた** (`get_definitions`):
  - RFC 9110 §7.7 は `<iref>` を節の直下に置き、導入の段落を 1 つ挟んでから定義を
    書く。`transforming proxy` の定義が「中間装置には変換機能を持つものがある」に
    なっていた。
  - 起点の段落に用語そのものが出てこないときは、**同じ節の中を 4 段落先まで見て、
    用語を含む最初の段落を採る**。見つからなければ起点に戻す。
  - 実測（iref 由来の定義のうち、定義本文に用語が出てくるもの）:

    | RFC | v0.6.6 | v0.6.7 |
    |---|---|---|
    | 9110 | 154 / 172（89.5%） | **162 / 172（94.2%）** |
    | 9114 | 13 / 14 | **14 / 14** |

  - `transforming proxy` は「An HTTP-to-HTTP proxy is called a "transforming proxy"
    if it is designed to modify messages in a semantically meaningful way.」に、
    `browser` と `target URI` も定義の段落になった。

- **`fullContext` に行頭の黒丸が残っていた**:
  - `text` からは落としていたが、`fullContext` は `"o Control frames …"` のまま
    だった。同じ段落の同じ書き出しである。
  - 実測: RFC 6455 の 213 件中、黒丸で始まる `fullContext` は **0 件**（v0.6.6 は
    リスト項目由来のものすべて）。

- **`action` が並列の読点で切れていた**:
  - RFC 6455 §5.4 の "MUST be either text, binary, or one of the reserved opcodes"
    の `action` が `"be either text"` になっていた。
  - `clipAtClauseEnd()` は並列の読点で切らない。判定は 2 通りで、読点のあとに
    もう 1 項目あり、そのあとに接続詞が来る形（3 項目以上の並び）はそれだけで
    並列とみなす。読点の直後がいきなり接続詞の場合は、節の連結
    （"…sent by the sender, and the receiver checks it."）と区別がつかないため、
    直前に `either` などの目印があるか、すでに並列の読点を通っていることを求める。
  - `action` は `"be either text, binary, or one of the reserved opcodes"` になった。

### Added

- **テストを 285 件から 300 件へ**: 主語の単複（複数形の要件・複数形の主張・
  単数形を優先すること）、禁じられた行為の検出（動詞の入れ替え・準拠した主張・
  否定を含む主張・動詞が無い主張）、要求アクションの主動詞、`clipAtClauseEnd` の
  並列、`fullContext` の黒丸、定義の段落選び（前方探索・見つからないとき・
  節をまたがないこと）。
- **E2E テストを 45 件から 54 件へ**: RFC 9114 の禁止違反が `isValid: false` に
  なり、その要件が 1 位に来ること、準拠した主張が矛盾にならないこと、
  "remove masking" を mask の要求と読まないこと、RFC 6455 に仮置きの注記が
  出ないこと、RFC 2616 に単一 References 欄の注記が出ること、
  `transforming proxy` の定義、`fullContext` の黒丸、並列の `action`。

### Notes

- 主語で照合する仕組みは残っている。要件の主語が `SUBJECT_TERMS`（client /
  server / endpoint など 12 語）に無いとき（"SETTINGS frames MUST NOT be sent …"）、
  その要件は矛盾検出の対象外のままである。

## [0.6.6] - 2026-09-02

v0.6.5 の試用で挙がった 5 件を、指示された順（定義と参照 → 要件文 → チェックリスト →
出力の表記）で直した。

### Fixed

- **`<dl>` を使わない RFC の定義が 1 件も取れていなかった** (`get_definitions`):
  - RFC 9110 が返す 26 件は §14.6（メディア型登録の記入欄）と §16.3.1（フィールド名
    登録の記入欄）で、`resource` `client` `server` `cache` といった同文書の用語は
    入っていなかった。`get_definitions(rfc=9110, term="cache")` は 0 件だった。
  - RFCXML では、用語を定義している箇所に `<iref primary="true">` が置かれる。
    RFC 9110 の XML に `<dfn>` は 1 個も無く、`primary="true"` で `subitem` の無い
    `<iref>` が 162 個あり、これが用語一覧にあたる。

    ```xml
    <section anchor="caches" pn="section-3.8">
      <name>Caches</name>
      <iref item="cache" primary="true" pn="iref-cache-42"/>
      <t pn="section-3.8-1">
       A "cache" is a local store of previous response messages and the
       subsystem that controls its message storage, retrieval, and deletion. …
    ```

  - `extractIrefDefinitions()` を追加した。`<iref>` を含む段落、無ければ直後の段落を
    定義とする。`primary="false"` は言及であって定義ではないので採らない。
    `subitem` を持つものは索引の下位項目（`item="header fields" subitem="Content-Type"`）
    なので採らない。属性の並び順は RFC ごとに違う（RFC 9114 は `item` が先）ため、
    順序に依存せず読む。
  - この抽出だけはパース前の文字列を見る。`preserveOrder: false` では木から
    `<iref>` と `<t>` の並び順が失われるためである。`<iref>` を落とす処理は
    `renderInlineTags()` から `stripNonPrinting()` に分け、抽出のあとに回した。
  - 同じ用語が `<dl>` と `<iref>` の両方にあるときは `<dl>` を採る。用語と定義の対と
    して書かれているためである。並びは節番号順にした（`compareSectionNumbers`）。
    文字列順では §14.6 が §3.1 の "resource" より前に出ていた。
  - 実測:

    | RFC | v0.6.5 | v0.6.6 | 備考 |
    |---|---|---|---|
    | 9110 | 26 | **198** | 先頭が `resource` (§3.1) になった |
    | 9114 | 80 | **91** | `<dl>` に無い `control stream` 等が加わった |
    | 9293 | 114 | **114** | 用語のコロン除去で重複が畳まれ、増減が相殺 |
    | 9000 | 148 | **148** | 同上 |

- **テキスト経路の参照が本文の言及を拾い、規範性を判別していなかった**
  (`get_rfc_dependencies`):
  - 本文全体を `RFC\s*(\d+)` で走査していた。そのため RFC 6455 の 22 件はすべて
    `informative` に入り、`normative` は空だった。参考文献に載っていない言及
    （"RFC 5741" は Status of This Memo の定型文、"RFC 6202" は §1.1 の地の文）まで
    参照に数え、題名は `"RFC 2119"` という仮置きしか返せなかった。
  - "14.1 Normative References" / "14.2 Informative References" の見出しで欄を切り替え、
    `   [RFC2119]` で始まる行から項目を取る。題名は最初の二重引用符の中、RFC 番号は
    角括弧の中（`[RFC2119]`）か、項目末尾の連番（`…, BCP 14, RFC 2119, March 1997.`）
    から取る。
  - ページの区切り（`[Page 68]` の行と、次ページ冒頭の
    `RFC 6455 … December 2011` の行）は字下げが無い。見出しとして通らなかった
    非字下げ行を読み飛ばすことで一緒に落ちる。
  - 節見出しの検出は v0.6.5 の規則（1 桁目から始まる行だけを見出しとする）に従う。
    この修正が成り立つのは、その修正が入っているからである。
  - 実測（規範的 / 参考的、題名が取れた件数）:

    | RFC | v0.6.5 | v0.6.6 |
    |---|---|---|
    | 6455 | 0 / 22（題名 0 件） | **18 / 9（27 件）** |
    | 8446 | 0 / 49（0 件） | **27 / 70（97 件）** |
    | 7230 | 0 / 34（0 件） | **14 / 25（39 件）** |
    | 3986 | 0 / 23（0 件） | **4 / 23（27 件）** |
    | 2616 | 0 / 42（0 件） | **0 / 49（49 件）** |

  - RFC 2616 が 0 / 49 なのは、この RFC の参考文献の欄が 1 つしか無いためである。
    テキストからは規範性を判別できないので `informative` に入れる。

- **テキスト経路の要件文に改行と字下げが残っていた**:
  - `- [ ] The masking key needs to\n   be unpredictable; thus, …` のように
    `generate_checklist` の Markdown が箇条書きとして成立していなかった。
    RFC 6455 では 215 件中 209 件に改行または 4 個以上の連続空白があった。
  - 段落が図・ABNF でなければ、要件文・`condition`・`action`・`fullContext` を畳む。
    図の判別は `looksLikeDiagram()` が体裁で行う（行頭から始まる ABNF の規則、
    2 個以上の空白のあとのセミコロン、4 文字以上の罫線、同じ行で空白が続く縦罫）。
  - **散文にも現れる書き方は目印にしない**。`%x0A`（RFC 7230 §3 の
    "the octet LF (%x0A)" は散文）と、`|` のあとの改行（RFC 6455 は本文でヘッダ名を
    `|Origin|` と括る）は、いずれも散文を図と誤判定させていた。
  - 行頭の黒丸 `"o  "` を落とす。RFC 6455 §5.4 の 3 件が
    `"o  Message fragments MUST be delivered …"` で始まっていた。
  - **ABNF の注釈は散文として組み直す**。続く注釈行をまとめて `;` を外す。
    RFC 6455 §5.2 の要件は
    `"frame-rsv1              = %x0 / %x1\n     ; 1 bit in length, MUST "`（"MUST " で
    切れていた）から `"1 bit in length, MUST be 0 unless negotiated otherwise"` になった。
  - 実測（改行または 4 個以上の連続空白を含む要件文 / 総数）:

    | RFC | v0.6.5 | v0.6.6 |
    |---|---|---|
    | 6455 | 209 / 215 | **0 / 213** |
    | 8446 | 448 / 471 | **0 / 468** |
    | 7230 | 220 / 227 | **0 / 226** |
    | 2616 | 745 / 773 | **0 / 773** |

  - 総数が減るのは、空白の違いだけで別物とされていた要件が重複排除で 1 件に畳まれる
    ためである。

- **`generate_checklist` が同じ行を 2 度出していた**:
  - 1 つの文が `MUST` と `MUST NOT` の両方を含むとき（RFC 6455 §5.3 の
    "the masking key MUST be derived from a strong source of entropy, and the masking
    key for a given frame MUST NOT make it simple …"）、要件は 2 件立つが文は同じで、
    どちらの語についての項目なのか読み取れなかった。
  - 各行に要件レベルを出す（`- [ ] **MUST NOT** … (§5.3)`）。レベルも節も文も同じ行は
    1 度だけ出す。

- **`section` の形が経路によって違っていた**:
  - テキスト経路が `5.3`、XML 経路が `section-6.2.3`、後付録が
    `section-appendix.a.2.5` を返していた。`get_requirements` の結果をそのまま
    `get_related_sections` に渡すと、RFC ごとに文字列の形が変わっていた。
  - 外に出す `section` と `id`（`R-6.2.3-1`）、`get_rfc_structure` の `number` は
    `normalizeSectionNumber()` を通す。後付録は `A.2.5`（公開版 RFC の
    "Appendix A.2.5"）にする。検索側も同じ関数を通すため、`6.2.3` `section-6.2.3`
    `A.2.5` `appendix.a.2.5` はいずれも同じ節に当たる。
  - 実測: XML 経路の要件で `section-` が残るもの、RFC 9110 / 9114 / 9293 / 9000 の
    それぞれ 438 / 255 / 122 / 517 件 → **すべて 0 件**。

- **用語に末尾のコロンと引用符が残っていた** (`get_definitions`):
  - `"stream:"` `"Push ID:"` `"\"Strong comparison\":"`。部分一致では引けるが、
    完全一致で引く利用者には当たらない。
  - 実測: コロン付きの用語は RFC 9110 / 9114 / 9293 / 9000 で
    26 / 80 / 42 / 148 件 → **すべて 0 件**。

### Added

- **テストを 259 件から 285 件へ**: iref からの定義抽出（含む段落・直後の段落・
  `primary="false"` を採らないこと・`subitem` を採らないこと）、用語と節番号の表記、
  参考文献の欄からの参照抽出（規範性の分離・題名・ページの区切り・本文中の言及）、
  要件文の畳み込み（折り返し・黒丸・ABNF の注釈・図は畳まないこと）、
  チェックリストの体裁。
- **E2E テストを 36 件から 45 件へ**: RFC 9110 の `cache` が定義として返ること、
  定義が節番号順に並ぶこと、RFC 6455 の参照が 18 / 9 に分かれ題名が取れること、
  参考文献に無い RFC 5741 が参照に出ないこと、要件文に改行が残らないこと、
  ABNF の注釈が散文になること、チェックリストの各項目が 1 行に収まること。

### Notes

- RFC 3986 の要件が 0 件なのは不具合ではない。この RFC は大文字の BCP 14 キーワードを
  1 つも使っていない。

## [0.6.5] - 2026-09-02

v0.6.4 の試用で挙がった 3 件を、指示された順（空白 → 節の誤認 → 索引）で直した。

### Fixed

- **本文に空白の塊が残っていた**（XML 経路）:
  - インライン要素を素テキストへ置き換えると、要素が独立した行に置かれていた分の
    字下げが残る。RFC 9114 §6.2.3 の要件文は
    `"They            MAY\n also be sent on connections where no data is\ncurrently being transferred."`
    となっていた。公開版は "They MAY also be sent on connections…" である。
  - `extractProse()` を追加し、散文（`<t>` / 節の題名 / リスト項目 / 定義 /
    参考文献の題名）の空白を 1 個に畳む。段落内の改行と字下げは表示上のもので
    意味を持たず、公開版 RFC も 72 桁で組み直している。
  - **`<sourcecode>` と `<artwork>` には適用しない**。空白が意味を持つため。
  - 実測（4 個以上の連続空白を含む要件文）:

    | RFC | v0.6.4 | v0.6.5 |
    |---|---|---|
    | 9114 | 244 / 255 | **0** |
    | 9293 | 57 / 122 | **0** |
    | 9110 | 31 / 438 | **0** |

  - テキスト経路（RFC 8650 未満）は畳んでいない。そこでの改行と字下げは RFC の
    .txt そのものの体裁であり、タグ除去の跡ではない。加えてテキスト経路では
    ASCII 図も text ブロックとして入るため（RFC 6455 §5.2 の frame 図など）、
    一律に畳むと図が壊れる。
- **本文の番号付きリスト項目を節として拾っていた**（テキスト経路）:
  - 節見出しは 1 桁目から始まるが、`line.trim()` してから照合していたため字下げが
    失われ、`"   1.  The components of the URI MUST be valid."` のようなリスト項目を
    節として扱っていた。同じ節番号がいくつも並び、`findSection` がどれを引くか
    定まらず、要件の `sectionTitle` に本文の 1 行目が出ていた。
  - 字下げのない行だけを節見出しとして扱う。
  - 実測（節数と節番号の重複）:

    | RFC | v0.6.4 | v0.6.5 |
    |---|---|---|
    | 6455 | 141（重複 52） | **88（0）** |
    | 8446 | 95（重複 8） | **86（0）** |
    | 7230 | 104（重複 16） | **86（0）** |
    | 3986 | 72（重複 3） | **68（0）** |

  - **欠けていた要件が復活した**。リスト項目の行が節の題名として消費されると、
    その行の要件は抽出されない。RFC 6455 の要件は 199 件 → **215 件**になり、
    30 件が正しい親の節へ移った。文の途中から始まっていた要件文
    （`"(/host/, /port/, /resource name/, and /secure/ flag) MUST be valid …"`）も
    完全な文になった。
- **自動生成の索引を定義として拾っていた** (`get_definitions`):
  - 索引は用語ごとに出現箇所を並べた `<dl>` を持つため、定義として出ていた。
    `{ "term": "control stream", "definition": "Section 2, Paragraph 3; …" }`
  - `<name>` が "Index" の節を除外する。索引の節には anchor が付かず `pn` も
    連番なので、名前で判別する。**後付録ごと除外はしない** — RFC 9114 の
    Appendix A.2.5 のように本物の定義が後付録に置かれることがある。
  - 実測: RFC 9114 112 件（索引 32）→ **80 件（0）**、
    RFC 9110 474 件（索引 448）→ **26 件（0）**。

### Added

- **テストを 250 件から 259 件へ**: 空白の畳み込み（タグ除去の跡・段落の折り返し・
  節の題名・sourcecode と artwork を畳まないこと）、字下げされたリスト項目、
  1 桁目の節見出し、索引の除外、後付録の定義を残すこと。
- **E2E テストを 32 件から 36 件へ**: RFC 6455 の節番号に重複が無いこと、
  RFC 9114 の要件文に連続空白が無いこと、索引が定義に出ないこと、
  後付録の定義が残ること。

### Notes

- 本文テキストの公開版 .txt との一致率は変わらず（RFC 9293 / 9110 / 9114 / 9457 /
  9112 / 9205 / 8996 が 100%、9000 99.3%、9113 99.7%、8949 90.6%）。
  一致率の計測は空白を正規化して比較しているため、今回の変更では動かない。

## [0.6.4] - 2026-09-02

テキスト経路（RFC 8650 未満）の題名と節、および XML 経路のインライン要素を直した。
インライン要素の対応で、本文テキストは公開版 RFC とほぼ完全に一致するようになった。

### Fixed

- **テキスト経路の題名がヘッダ塊の 1 行目になっていた**:
  - 「コロンを含まない適度な長さの行」を上から探していたため、発行者と著者が
    2 段組で並ぶ 1 行目（"Internet Engineering Task Force (IETF)   B. Leiba"）を
    題名として拾っていた。コロンを含む題名（RFC 3986
    "Uniform Resource Identifier (URI): Generic Syntax"）も落としていた。
  - ヘッダ塊を最初の空行で終端し、その次の非空行から取るようにした
    （中央寄せの字下げがあること、2 行に折り返す題名を繋ぐことを条件に含む）。
  - `ParsedRFC['metadata'].title` を任意にした。判別できないときは
    Datatracker の題名へ落ちる。
  - 実測: RFC 8174 / 6455 / 8446 / 2119 / 793 / 7230 / 5246 / 3986 の 8 本すべてで
    正しい題名になった。
- **目次の行が節として混ざっていた**:
  - 目次は「題名 + リーダー + ページ番号」で終わる。リーダーの書き方は
    ドット + 空白（RFC 6455）と連続ドット（RFC 8446）の 2 通りがある。
    どちらも節として拾っていたため、同じ節番号が目次と本文の 2 回現れていた。
  - `isValidSectionHeader` の先頭で除外する。
  - 実測: RFC 8174 10 節 → 5 節、RFC 6455 228 → 141、RFC 8446 172 → 95。
- **インライン要素が本文から落ちていた**（`<xref>` と同じ理由）:
  - `<tt>` `<em>` `<strong>` `<sup>` `<sub>` `<contact>` `<eref>` `<iref>` を
    パース前に素テキストへ置き換える（`renderInlineTags`）。
    RFC 9114 の "HEADERS<tt>…</tt>frame" が "HEADERSframe" と語ごと繋がり、
    RFC 9293 の "2<sup>32</sup> - 1" が "2- 1" になっていた。
  - 置き換えは公開版 .txt の印字に合わせる。`<em>` は `_X_`、`<strong>` は `*X*`、
    `<sup>` は `^X`、`<contact fullname="N"/>` は `N`、`<iref>` は何も出さない。
    `<tt>` を引用符で囲む RFC もあるが（RFC 8949 / 9000）、囲まない RFC もあり
    （RFC 9114 / 9113）、公開版 10 本での一致率は囲まない方が高い（99.3% 対 98.7%）
    ため素のまま出す。
- **`<xref>` の描画を 2 点直した**:
  - 中身がある `<xref>` が中身を落としていた。"RFC 793 [16]" が "[16]" に、
    "byte-range requests (Section 14.1.2)" が "Section 14.1.2" になっていた。
  - 付録を "Section B" と書いていた。`derivedLink` の `#appendix-` を根拠に
    "Appendix B" と書く（属性が無い場合は番号が数字で始まらないことを手がかりにする）。

### Notes

- **本文テキストの一致率**（公開版 .txt との段落完全一致、折り返しのハイフン・
  スラッシュを両側で正規化して比較）:

  | RFC | v0.6.3 | v0.6.4 |
  |---|---|---|
  | 9293 (TCP) | 97.6% | **100.0%** |
  | 9110 (HTTP Semantics) | 97.8% | **100.0%** |
  | 9114 (HTTP/3) | 62.6% | **100.0%** |

  他に RFC 9457 / 9112 / 9205 / 8996 も 100%、RFC 9000 99.3%、9113 99.7%、
  8949 90.6%。8949 の残りは `<tt>` の引用符と `<sup>` の括弧付き表記
  （"2^(64)"）で、公開時の xml2rfc の版差によるもの。
- テキスト経路には、本文中の番号付きリスト項目を節と誤認する問題が残っている。
  RFC 6455 は目次を除いたあとでも 141 節のうち 52 件が節番号の重複で、
  "5. If /secure/ is true, the client MUST perform a TLS handshake over" のような
  リスト項目が節として現れる。別途対応する。

### Added

- **テストを 234 件から 250 件へ**: 題名（ヘッダ塊の除外・コロンを含む題名・
  2 行の題名・判別不能）、目次の 2 形式、インライン要素 7 種、入れ子、
  付録の書き分け、中身がある xref。
- **E2E テストを 28 件から 32 件へ**: RFC 8174 の題名と節数、
  RFC 9114 で語が繋がっていないこと、`<tt>` が本文に残っていること。

## [0.6.3] - 2026-09-02

v0.6.2 の試用で挙がった 2 件を修正した。どちらも v0.6.2 で `<xref>` を本文に
描画するようになったことで露出が増えたもので、原因自体は以前からあった。

### Fixed

- **平文で書かれた別文書の節を、この RFC の節として解決していた**:
  - v0.6.2 の切り分けは角括弧の書誌ラベル（`[HTTP/1.1]`）だけを対象にしていた。
    `sectionFormat="bare"` の `<xref>` は地の文が文書名を書くため、
    "GET_MAXSIZES in Section 3.4 of RFC 1122." や
    "as explained in RFC 6691, Section 3.1." という形になり、素通りしていた。
  - `createExternalSectionRegexes` に `Section X of RFC NNNN` と
    `RFC NNNN, Section X` を追加した。節番号の照合も `[\d.]+?` から
    `\d+(?:\.\d+)*` へ変え、文末の句点を巻き込まないようにした。
  - RFC 9293 §3.7.1 の `get_related_sections` は、RFC 1122 §3.4 を
    「3.4 = Sequence Numbers」、RFC 6691 §3.1 を「3.1 = Header Format」として
    返していた。どちらも RFC 9293 の節ではない。v0.6.3 では返さない。
- **要件文が節番号や略語のピリオドで切れていた**:
  - `extractSentence` はピリオドを無条件に文末とみなしていた。RFC 本文には
    "(see Section 5.3 for further details)." や "(e.g., ...)" が頻出するため、
    要件文が "…(see Section 5." や "…low number (e." で終わっていた。
  - 文末の判定を `isSentenceEnd` に切り出した。句読点の直後が空白か文字列の
    終わりであること、直前が略語（`e.g.` `i.e.` `etc.` など）でないことを課す。
  - `parseRequirementComponents` の `condition` / `exception` / `action` は
    `[^,.]+` で止めていたため、括弧内のカンマでも切れていた
    （"this fails (e" ）。`clipAtClauseEnd` に置き換え、括弧の中のカンマでは
    切らないようにした。
  - 途中で切れた要件文の数（`(see Section N.` / `(e.` の形）:

    | RFC | 修正前 | v0.6.3 |
    |---|---|---|
    | 6455 | 4 | **0** |
    | 9293 | 6 | **0** |
    | 9110 | 16 | **0** |

  - 副次的に重複が減った。切れた文と完全な文が別々の要件として並んでいたため。
    RFC 9293 は 129 件 → 122 件、RFC 9110 は 439 件 → 438 件。
    消えた要件は無く（section + level の組は全て残存）、減ったのは
    「同じ要求の切れた版」だけであることを実測で確認した。

### Added

- **テストを 222 件から 234 件へ**: 文末判定（節番号・略語・通常の文末）、
  `clipAtClauseEnd`（括弧内のカンマ・節番号・括弧外のカンマ）、
  平文の別文書参照 2 形、同じ文に両方があるとき。
- **E2E テストを 25 件から 28 件へ**: RFC 9293 §3.7.1 が RFC 1122 / RFC 6691 の
  節を含まないこと、要件文が節番号の途中で終わらないこと、
  略語や節番号の途中で切れた要件文が 1 件も無いこと。

### Notes

- 括弧の釣り合いは品質の指標にならない。RFC 6455 §11.3.2 は原典が
  "(which is logically the same as ... contains all values." と閉じ括弧を
  欠いており、忠実に取れば釣り合わない（§11.3.3 の同じ文は閉じている）。
  E2E は釣り合いではなく「切れ方の形」を見る。

## [0.6.2] - 2026-09-02

v0.6.1 の試用で挙がった 3 件を修正した。うち `<xref>` の取りこぼしは本文テキスト
そのものを壊しており、要件抽出・チェックリスト・マッチングの全てに影響していた。

### Fixed

- **`<xref>` が本文から落ちていた**（影響範囲が最も広い）:
  - パーサは `preserveOrder: false` で動くため、インライン要素は本文テキストから
    位置ごと落ちる。RFC 9110 §9.3.1 の
    "request smuggling attack (Section 11.2 of [HTTP/1.1])" は
    "request smuggling attack ()." になっていた。
  - BCP 14 タグと同じく、パース前に素テキストへ置き換えるようにした
    (`renderXrefTags`)。置き換えは RFCXML の `format` / `sectionFormat` 属性と
    `derivedContent`（公開版が持つ印字用文字列）に従う。
    `bare` は節番号だけ、`of` は "Section 11.2 of [HTTP/1.1]"、
    `counter` は番号だけ、`none` は要素の中身だけを出す。
  - 公開版 RFC のテキストと本文段落を突き合わせた一致率（空白正規化・完全一致）:

    | RFC | 修正前 | v0.6.2 |
    |---|---|---|
    | 9293 | 62.5% | **92.9%** |
    | 9110 | 41.9% | **92.5%** |
    | 9114 | 26.6% | **60.7%** |

  - 残りの不一致は `<tt>` `<em>` `<sup>` など他のインライン要素が同じ理由で
    落ちているもの。RFC 9114 が低いのはこれが多いため。別途対応する。
- **別文書の節をこの RFC の節として返していた**:
  - `<xref>` を描画した結果 "Section 11.2 of [HTTP/1.1]" が本文に現れるようになり、
    そのままでは 11.2 をこの RFC の §11.2 として拾ってしまう。
    `extractCrossReferences` を、別文書の節（`type: 'external'`）と
    この RFC の節（`type: 'section'`）に分けるようにした。
  - あわせて、文末の句点を節番号に巻き込む不具合を直した（"Section 6.1." → `6.1`）。
  - `get_related_sections` は anchor をそのまま返さなくなった。
    RFC 9110 §9.3.1 は 10 件中 6 件が `title: "Unknown"` だったが、
    v0.6.2 では 4 件すべてが実在する節に解決する。
- **`metadata.date` が公開日ではなかった**:
  - Datatracker の `document.time`（レコードの最終更新時刻）を返していた。
    RFC 9293 は公開が 2022-08 なのに 2026-05-20 を返していた。
  - RFCXML の `front/date`、テキスト経路ではヘッダ行から公開年月を取るようにした。
    実測: RFC 9293 → `2022-08`、RFC 9110 → `2022-06`、RFC 6455 → `2011-12`。
  - `RFCMetadata.date` は `datatrackerUpdated` へ改名した（値の意味に名前を合わせた）。
    ツールの応答には出さない。
- **機能語がスコアを押し上げていた** (`validate_statement`):
  - `STOP_WORDS` に 3 文字以上の機能語（`and` / `for` / `not` / `are` など）が
    無く、内容の一致が無い要件でも機能語だけでスコアが積み上がっていた。
    RFC 6455 では 10 件中 8 件が `["client", "and", "server"]` だけで同点だった。
  - BCP 14 キーワード（`must` / `should` / `may` など）も内容語から外した。
    ほぼ全ての要件文に現れるうえ、レベルの一致は `LEVEL_MATCH_BONUS` が別に見ている。

### Changed

- **判定に「主語以外の一致語」を求めるようにした**: `MIN_SCORE_FOR_VERDICT` に加えて
  `MIN_CONTENT_KEYWORDS_FOR_VERDICT`（2 語）を満たさなければ `isValid` は `null`。
  主語だけの一致（"The client" とだけ書いた主張）はスコア 8 に達するが、
  何を論じているかを示していないため判定しない。
- **語形の違いを吸収するようにした**: 主張が "masks" と書き要件が "mask" と書く場合、
  素の部分文字列比較では一致しなかった。主張側の語尾（`ing` / `ed` / `es` / `s`）を
  落とした語幹でも照合する。語幹が 4 文字未満になる場合は落とさない。

### Added

- **テストを 198 件から 222 件へ**: xref の各 `format` / `sectionFormat`、
  公開日の抽出（数字月・月名・日付あり・年のみ・欠落）、テキスト経路の公開日、
  別文書参照の分離、句点の巻き込み、機能語の除外、主語のみの主張。
- **E2E テストを 23 件から 25 件へ**: 公開日が `2022-08` であること、
  `get_related_sections` が未解決の節を返さないこと、
  別文書の節を含まないこと、本文に空の括弧が残っていないこと。

## [0.6.1] - 2026-09-02

v0.6.0 を実機で試用して見つかった 2 件の不具合を修正した。どちらも SDK 移行とは
無関係で、以前から存在していた抽出・判定ロジックの問題である。

### Fixed

- **同じ要件が二重に出る問題** (`get_requirements` / `generate_checklist` /
  `validate_statement`):
  - 1 つの文に同じレベルのキーワードが 2 回現れると、マーカーが 2 個立って
    同じ文が 2 件の要件として出力されていた。RFC 1122 の系譜を引く RFC は本文に
    `(MUST-14)` `(MAY-3)` という要求 ID ラベルを埋め込むため、`\bMUST\b` が
    ラベル内の MUST にも一致してこれが常時起きていた。
  - `extractRequirementsFromSections` に「セクション + レベル + 要件文」を鍵とする
    重複排除を入れた。文が同一なら要件としても同一なので、最初の 1 件だけを残す。
  - 実測 (全文): RFC 9293 199 件 → 126 件（MUST 112 → 58）、
    RFC 6455 204 件 → 199 件、RFC 9110 438 件 → 436 件。
    RFC 9293 §3.7.1 のチェックリストは 10 項目 → 6 項目。
  - **ラベルをキーワード走査から除外する方法は採らなかった**。RFC 9293 §3.7.1 の
    MUST-67 のように、BCP 14 キーワードを持たずラベルだけで要求を示す文があり、
    除外するとこれを取りこぼす。ラベルは拾ったうえで重複排除する。
- **`validate_statement` が根拠なしに判定を主張する問題**:
  - `isValid` を `boolean` から `boolean | null` へ変更した。最上位マッチのスコアが
    `MATCHING_LIMITS.MIN_SCORE_FOR_VERDICT` (7) に届かないときは `null` を返す。
    以前は一致が 0 件でも `conflicts.length === 0` から `isValid: true` を返しており、
    「該当なし」が「準拠している」と読めてしまっていた。`isValid` が `null` のときは
    `_verdictNote` でその旨を明示する。
  - 矛盾検出が要件文全体を見ていたため、条件節の無関係な否定を要求アクションと
    取り違えていた。RFC 6455 §5.1 に準拠する
    "The server sends unmasked frames to the client" が、§4.2.1 の条件節
    "finds that the client did not send a handshake" と衝突したと報告されていた。
    キーワードより後ろ（`requiredActionOf`）だけを見るように変更した。
  - `send` / `receive` / `include` のような一般的な動詞では、動詞が一致しただけの
    当たりを落とすようにした（動詞以外に共通する語を 1 つ以上求める）。
    `mask` / `encrypt` / `validate` のように動詞自体が具体的なものには課さない。
  - 矛盾の理由文が定型だったのを、「主張側のどの否定表現が、要求側のどの動詞に
    反するか」を名指しする形に変えた。

### Changed

- **`instructions` と `validate_statement` の説明を更新**: `isValid` が三値であること、
  マッチングが英語キーワードベースであることを明記した。日本語で書いた主張は
  一致しない。
- **`Requirement.action` に依存しない矛盾検出**: `requiredActionOf()` を追加。
  `action` は「キーワード直後から最初の句読点まで」を狙う正規表現で作られるが、
  RFC 本文は 72 桁で折り返されるため改行に阻まれ、テキスト経路では大半が
  `undefined` になっていた。

### Added

- **テストを 184 件から 198 件へ**: 要求 ID ラベル、ラベルのみの要求、同一文の重複、
  条件節の誤検出、一般的な動詞の誤検出、`requiredActionOf` の各ケース。
- **E2E テストを 19 件から 23 件へ**: 誤検出しないこと、一致が無いとき `isValid` が
  `null` になること、`get_requirements` と `generate_checklist` に重複が無いこと。

## [0.6.0] - 2026-09-02

MCP SDK を v1 (`@modelcontextprotocol/sdk`) から v2 (`@modelcontextprotocol/server` /
`@modelcontextprotocol/client`) へ移行した。あわせて低レベル `Server` API から
`McpServer` へ作り直している。

### Changed

- **MCP SDK v2 へ移行**:
  - `@modelcontextprotocol/sdk@^1.29.0` を削除し、`@modelcontextprotocol/server@^2.0.0` を
    dependencies に、`@modelcontextprotocol/client@^2.0.0` を devDependencies（E2E 用）に追加。
  - import から `.js` 拡張子が外れる（`@modelcontextprotocol/server/stdio`）。
  - v2 で低レベル `Server` は `@deprecated` 扱いになったため、`McpServer` +
    `registerTool()` / `registerResource()` へ作り直した。`setRequestHandler` の
    4 ハンドラ（`tools/list` / `tools/call` / `resources/list` / `resources/read`）は
    SDK 側が持つ。
  - 起動を `server.connect(new StdioServerTransport())` から `serveStdio(() => buildServer())` へ変更。
    v2 は接続開始時にプロトコル era を確定し、factory から作った 1 インスタンスを
    その接続に固定する。
- **`src/server.ts` を新設**: サーバ組み立てを `buildServer()` に切り出し、`src/index.ts` は
  起動のみにした。テストから `InMemoryTransport` で同じ関数を叩けるようにするための布石。
- **`src/resources/definitions.ts` を新設**: `rfcxml://schema` の定義を `index.ts` から分離。
- **`tools/definitions.ts` の型**: `Tool[]` から `ToolDefinition[]`（`inputSchema` を
  `JsonSchemaType` に絞った型）へ。`Tool['inputSchema']` は wire 上の緩い JSON 値型で、
  `fromJsonSchema()` にそのまま渡せないため。
- **TypeScript 6.0.3 へ更新**: `tsconfig.json` に `"types": ["node"]` を追加。
- **Node.js 22 以上を要求**: `engines.node` を `>=20.0.0` から `>=22.0.0` へ。
  Node 20 は 2026-04 に EOL。
- **CI の Node マトリクスを 22 / 24 へ**: `publish.yml` も Node 24 に更新。

### Added

- **`instructions` を追加**（`shuji-mcp-patterns` の Pattern G）:
  `initialize` の応答でサーバの射程を宣言する。潰したい誤解は 2 つ。
  1. `validate_statement` が適合判定器だと読まれること。実際は RFC 本文中の
     BCP 14 キーワードと文を突き合わせて該当要件を返すだけで、判定はしない。
  2. 空の結果が「そのような規定は存在しない」と読まれること。RFC 8650 より前は
     テキストフォールバックのため取得できる範囲がツールごとに変わる。
- **ツール定義とハンドラの対応漏れを起動時に検出**: `buildServer()` が
  `toolHandlers` に無いツール名を見つけたら起動時に落ちる。
- **E2E テストを 15 件から 19 件へ拡張**: `instructions` の到達、
  `rfcxml://schema` の list / read、必須項目を欠いた `tools/call` の拒否を追加。

### Fixed

- **`tools/call` の入力検証がサーバ側で走るようになった**: v1 は `inputSchema` を
  宣言するだけでスキーマ検証をしていなかったため、`{"rfc": "9293"}` のような
  型違いや必須項目の欠落がハンドラまで届いていた。v2 は登録したスキーマで検証し、
  違反はハンドラに到達せず `isError` で返る。ハンドラ側の `validateRFCNumber` 等は
  範囲検査として引き続き必要。

### Security

- **`npm audit` の指摘を 0 件にした**（すべて依存更新のみ、本体コードの変更なし）:
  - `fast-xml-parser` を `^4.5.0` から `^5.11.1` へ。GHSA-gh4j-gqv2-49f6 は `XMLBuilder`
    （XML の書き出し）の問題で、本プロジェクトは parser しか使っていないため実害はないが、
    警告を残さないため上げた。RFC 9293 / 6455 の解析結果が v4 と一致することを E2E で確認済み。
  - `vitest` / `@vitest/coverage-v8` を `^2.1.0` から `^4.1.11` へ。
    esbuild の開発サーバの問題（GHSA-67mh-4wv8-2f99）を解消。184 件のテストは全て通る。
  - `brace-expansion` の推移的依存を更新（DoS 系 3 件）。

### Notes

- **TypeScript 7 は今回見送り**: TypeScript 7.0.2 でのビルド自体は 0 エラーで通るが、
  `typescript-eslint` の peer 範囲が `>=4.8.4 <6.1.0` のままで TS 7 を受け付けない。
  型情報付き lint を維持するため TypeScript 6.0.x に留める。
  `typescript-eslint` が対応した時点で `devDependencies` の 1 行変更で移行できる。
- **削除された v1 API のうち本プロジェクトで使っていたものはない**:
  `SSEServerTransport` / `WebSocketClientTransport` は未使用。

## [0.5.4] - 2026-07-14

### Added

- **`.claude-plugin/plugin.json` を追加**: Claude Code プラグインとしてインストール可能にした。`mcpServers.rfcxml` は `npx -y @shuji-bonji/rfcxml-mcp@latest` を起動する。プラグイン利用者は npm install や設定ファイルの手書きなしに MCP サーバを有効化できる。プラグインの `version` は package.json と揃えて管理する（リリース時は両方を同時に更新すること）。

## [0.5.3] - 2026-05-09

### Build

- **build script に `chmod +x dist/index.js dist/cli/prefetch.js` を追加**: local dev で `./dist/index.js` (rfcxml-mcp) や `./dist/cli/prefetch.js` (rfcxml-prefetch) を直接実行した際の `permission denied` を回避。bin が 2 つあるため両方を chmod する。npm install / npx 経由の通常利用には影響なし。shuji 製 MCP 全体で build script を統一。

## [0.5.2] - 2026-04-27

v0.5.1 のテキストフォールバック時のラベル不整合バグを修正し、Issue #5 と
合わせてテキストフォールバック時の機能制約を明文化。

### Fixed

- **`_referencesSource` のラベル不整合 (`get_rfc_dependencies`)**:
  - v0.5.1 ではテキストパーサが参照を抽出していても `_referencesSource: 'xml'` と返してしまっていた。
  - また `_sourceNote` が「Reference information is not available」と誤主張するケースがあった。
  - 修正後は `'xml' | 'text' | 'api'` の三値で実際の取得元を正確に表す。
  - `_sourceNote` は本当に refs が空のときと、テキスト由来でプレースホルダ titles/anchors のときだけ出すように整理。

### Changed

- **`DependencyResult._referencesSource` 型拡張**: `'xml' | 'api'` → `'xml' | 'text' | 'api'`。
  既存コードで `=== 'api'` だけを判定していた呼び出し元は影響なし。`=== 'xml'` を否定形で扱っていた箇所はレビュー推奨。
- **依存解決の優先順位**:
  1. body (xml/text) で refs があれば本文由来を優先（titles/anchors の質が高い）
  2. body の refs が空のときだけ Datatracker API を呼ぶ
  - v0.5.1 では body=text のとき常に API も呼んでいたが、上書きはせず無駄なリクエストを発生させていた挙動を整理。

### Added

- **テキストフォールバック時の機能制約マトリクス** (`CLAUDE.md`):
  - 各ツールが XML / text / API でどこまで動くかを表で明文化。
  - Issue #5 (`get_related_sections` の text 形式制約) を known limitation として記載。

## [0.5.1] - 2026-04-27

discussion #6 を踏まえた IETF Datatracker API のカバレッジ強化と、
オフライン運用向けのディスクキャッシュ層追加。Phase 1 から Phase 3 まで順に実装。

### Added — Phase 3: disk cache + prefetch CLI

The MCP runtime can now read from and write to a persistent on-disk RFCXML cache, enabling offline / CI-pinned operation. The cache is opt-in via the `RFCXML_CACHE_DIR` environment variable.

- **`utils/disk-cache.ts`** — `DiskCache` class. File layout: `<RFCXML_CACHE_DIR>/xml/rfc{N}.xml`. Errors on read/write are logged but never thrown (best-effort layer).
- **`fetchRFCXML` cache hierarchy:**
  1. in-memory LRU (`xmlCache`) — unchanged
  2. on-disk cache (`DiskCache`) — new, opt-in via env var
  3. parallel network fetch — unchanged
  - Fresh network results are written back to both layers.
  - New `forceFresh` option to bypass both caches (used by the prefetch CLI).
- **`bin/rfcxml-prefetch` CLI** (`src/cli/prefetch.ts`):
  - `--range A-B` / `--rfc N` (repeatable) for selecting RFCs.
  - `--cache-dir DIR` (default `$RFCXML_CACHE_DIR` or `~/.cache/rfcxml-mcp`).
  - `--concurrency N` (default 3 — be polite to RFC Editor).
  - `--force` to redownload existing entries.
  - Uses the same `fetchRFCXML` pipeline as the runtime, so source-priority and validation match exactly.
  - Added to `package.json` `bin` so `npx @shuji-bonji/rfcxml-mcp` users get `rfcxml-prefetch` automatically. Also exposed as `npm run prefetch`.

### Added — Phase 2: API metadata wiring

`fetchRFCMetadata` was previously dead code. Phase 2 wires it into `handleGetRFCStructure` so the metadata block returned by `get_rfc_structure` is now enriched with Datatracker-derived `category` / `stream` / `date` / `abstract`, and optionally `authors`.

- **`get_rfc_structure` tool input:**
  - New `includeAuthors?: boolean` (default false). When true, resolves authors via the documentauthor + person APIs.
- **`handleGetRFCStructure`:**
  - Now fetches RFC body and Datatracker metadata in parallel (`Promise.all`).
  - Merges: XML body wins for `title` / `docName` / `number`; API wins for everything else.
  - On API failure, falls back gracefully to the minimal metadata shape that `fetchRFCMetadata` already provides.

### Added — Phase 1: IETF Datatracker API coverage

Background: discussion #6 pointed out that IETF officially provides three retrieval layers (REST API / bulk download / rsync) but this MCP only exercised a thin slice of the API layer. Phase 1 thickens the API layer; bulk DL is now handled by the Phase 3 prefetch CLI; rsync remains intentionally out of scope.

- **`fetchReferences(rfcNumber)`** in `rfc-fetcher.ts`
  - Fetches the RFCs that this RFC references (normative + informative) via Datatracker `relateddocument?source__name=rfcN`.
  - Sister of the existing `fetchReferencedBy`. Filters out BCP/STD aliases — only real RFC targets are returned.
  - Why: gives `get_rfc_dependencies` a structured fallback for old RFCs (< 8650) where no XML body exists. Previously these returned empty references with a "not available" note.
- **`fetchAuthors(rfcNumber)`** in `rfc-fetcher.ts`
  - Resolves authors via `documentauthor` API and joins to the `person` endpoint for fullnames.
  - Per-process `personCache` (LRU 500) so the same author across multiple RFCs is fetched once.
- **`fetchDocEvents(rfcNumber, limit?)`** in `rfc-fetcher.ts`
  - Fetches recent document events (publication, sync, errata-tagging, etc.) via `docevent` API.
- **`fetchRFCMetadata` options:**
  - New `includeAuthors` flag — when true, fetches the documentauthor list in parallel with the document core call. Default false to keep the base call cheap.
- **New `DATATRACKER_API` endpoints in `config.ts`:**
  - `documentAuthor`, `docEvent`, `references` (sister of `referencedBy`).

### Changed

- **`get_rfc_dependencies` result shape:**
  - Added `_referencesSource: 'xml' | 'api'`.
  - When XML provides references, `_referencesSource = 'xml'` (unchanged behavior).
  - When XML body is text-only **or** XML extraction yielded no references, the handler now falls back to `fetchReferences` and returns API-derived entries with `_referencesSource = 'api'`.
  - The "References not available" warning is replaced with a more accurate note when API fallback is used.
- **Pruned deprecated XML/text source URLs** in `RFC_XML_SOURCES` / `RFC_TEXT_SOURCES`:
  - Removed `xml2rfc.ietf.org/public/rfc/...` (storage was consolidated into RFC Editor).
  - Removed `tools.ietf.org/rfc/rfcN.txt` (retired in 2021, only 301-redirects to rfc-editor.org).
  - Net effect: the parallel race no longer duplicates requests against the same backend.

### Fixed

- **`mapCategory` / `mapStream` URI normalization in `rfc-fetcher.ts`:**
  - Datatracker returns `std_level` and `stream` as URIs (e.g., `/api/v1/name/stdlevelname/std/`). The previous string-comparison logic silently fell through to `'info'` / `'IETF'` for **every RFC**. Now a trailing-slug extractor handles both URI form and the legacy human-readable form.

## [0.5.0] - 2026-04-23

### Added

- **`includeReferencedBy` implementation** in `get_rfc_dependencies`
  - Fetches RFCs that reference the given RFC via IETF Datatracker `RelatedDocument` API
  - Filters to published RFCs only (excludes drafts)
  - Returns normative (`refnorm`) and informative (`refinfo`) relationship types
  - New `fetchReferencedBy()` function in `rfc-fetcher.ts`
  - New `ReferencedByEntry` type in `types/index.ts`
  - New `DATATRACKER_API.referencedBy` endpoint in `config.ts`
  - Graceful fallback: returns empty array on API failure

### Changed

- **`@modelcontextprotocol/sdk` updated**: 1.26.0 → 1.29.0
- **Test scripts reorganized** in `package.json`
  - `npm test` now runs single-pass (`vitest --run`) instead of watch mode
  - Added `npm run test:watch` for development watch mode
  - Added `npm run test:coverage` for coverage reporting
- **CI improvements** (`.github/workflows/ci.yml`)
  - Added Node.js 20 + 22 matrix for test and build jobs
  - Lint runs on Node.js 22 only
- **Trusted Publisher support** (`.github/workflows/publish.yml`)
  - Added `permissions.id-token: write` for OIDC-based npm provenance
  - Added `environment: npm` for GitHub Environment protection
  - Added `--provenance` flag to `npm publish`
  - Added Node.js 20 + 22 matrix for test job
  - Consolidated redundant build job into publish job

## [0.4.7] - 2026-04-15

### Documentation

- **README.md / README.ja.md**: Corrected Claude Code MCP configuration paths
  - Removed incorrect `.claude/settings.json` and `claude settings` references
  - Added correct locations: `.mcp.json` (project scope), `~/.claude.json` (user scope), and `claude mcp add` CLI command
- **README.md / README.ja.md**: Split bash and JSON code blocks in the global install example for cleaner copy-paste
- **README.md**: Synchronized `_sourceNote` sample string with the actual implementation (`Warning: Parsed from text format. Accuracy may be limited.`)
- **README.md / README.ja.md**: Updated `src/` directory tree to include `rfc-service.ts`, `logger.ts`, `statement-matcher.ts`, and `requirement-extractor.ts`
- **README.md / README.ja.md**: Clarified test commands — distinguished watch mode (`npm test`) from single-run (`npm test -- --run`) and added `npm run test:e2e`
- **CLAUDE.md**: Slimmed down from ~490 lines to 275 lines by extracting cross-MCP common patterns to a dedicated skill and removing duplicated history already tracked in CHANGELOG

### Internal

- Added `.claude/` to `.gitignore` (Claude Code local settings are user-specific)

No code changes in this release — source artifacts identical to 0.4.6.

## [0.4.6] - 2026-02-16

### Changed

- Version bump to 0.4.6

## [0.4.5] - 2026-02-05

### Fixed

- **Critical: `<bcp14>` tag processing bug** in `get_requirements` and `generate_checklist`
  - BCP 14 keywords (MUST, SHOULD, MAY, etc.) wrapped in `<bcp14>` tags were being dropped from extracted text
  - Example: "A TCP implementation `<bcp14>`MUST`</bcp14>` support..." was extracted as "A TCP implementation support..."
  - Added `normalizeBcp14Tags()` preprocessing step to convert `<bcp14>MUST</bcp14>` to `MUST` before XML parsing
  - Keywords now appear in correct position within extracted requirement text

- **Critical: `validate_statement` semantic verification** - conflict detection now works
  - Previously returned `isValid: true` even for obvious RFC violations
  - Added semantic negation pattern detection (mask/unmasked, encrypt/unencrypted, validate/skip validation)
  - New helper functions: `hasPositiveAction()`, `hasNegativeAction()`, `actionsContradict()`
  - Example: "client sends unmasked frames" now correctly conflicts with "client MUST mask"
  - Example: "server masks frames" now correctly conflicts with "server MUST NOT mask"
  - Fixed false positive detection for incidental verb mentions (e.g., "sends" in "MUST NOT mask...sends")

### Added

- **New tests**: 24 additional tests
  - 3 tests for `<bcp14>` tag normalization in `rfcxml-parser.test.ts`
  - 8 tests for semantic conflict detection in `statement-matcher.test.ts`
  - 3 tests for `<xref>` extraction in `rfcxml-parser.test.ts`
  - 10 tests for requirement filtering in `requirement-extractor.test.ts`
  - Total test count: 150 tests (up from 126)

### Changed

- **Negation pattern expansion**: Added more negative patterns for better detection
  - `validate`: added "skips validation", "no validation"
  - `encrypt`: added "without encryption"
  - `authenticate`: added "skip authentication"
  - `mask`: added "without masking"

- **`get_related_sections` now returns cross-references**
  - Added `<xref>` tag extraction from RFCXML
  - Extracts both section references (`<xref target="section-3.5"/>`) and RFC references (`<xref target="RFC2119"/>`)
  - Combined with existing text pattern detection ("Section X.Y")

- **`generate_checklist` improvements**
  - Now supports multiple sections in `sections` array (previously only first was used)
  - Added `includeSubsections` option (default: true) to include subsections when filtering
  - Section filter now supports both formats: `section-3.5` (XML) and `3.5` (plain)

- **Text fallback improvements**
  - Added RFC reference extraction from text (detected as informative references)
  - Improved section header detection heuristics to reduce false positives
  - Status codes (1000, 1001) and numbered list items no longer detected as sections
  - Validates section titles against common RFC section keywords

- **Section number format normalization**
  - `get_requirements` now accepts both `section-3.5` and `3.5` formats
  - Automatic `section-` prefix stripping for consistent filtering

## [0.4.4] - 2026-02-05

### Added

- **Weighted matching for `validate_statement`**: Improved matching accuracy
  - New `src/utils/statement-matcher.ts` module with keyword weighting system
  - Technical terms (client, server, etc.) get higher weight than regular words
  - Subject detection (client/server/sender/receiver) with match bonus
  - Requirement level detection and conflict detection
  - `MATCHING_WEIGHTS` and `MATCHING_LIMITS` constants for tuning

- **Test coverage expansion**: 75 new tests
  - `src/utils/cache.test.ts` - 16 tests for LRUCache
  - `src/utils/validation.test.ts` - 30 tests for RFC number validation
  - `src/utils/statement-matcher.test.ts` - 29 tests for weighted matching
  - Total test count: 126 tests (up from 51)

### Changed

- **`_sourceNote` pattern simplification**: Reduced code duplication
  - New `getSourceNoteIfText()` helper in `rfc-service.ts`
  - 7 repetitive patterns in `handlers.ts` consolidated to single function call

- **TypeScript type safety improvements**: Eliminated `any` type warnings
  - Added `XmlNode` type alias and `RfcXml` interface in `rfcxml-parser.ts`
  - Reduced eslint-disable comments to minimum required (2 necessary cases)

- **Constants extraction**: Magic numbers replaced with named constants
  - `METADATA_EXTRACTION` and `DEFINITION_EXTRACTION` in `rfc-text-parser.ts`
  - `MATCHING_WEIGHTS` and `MATCHING_LIMITS` in `statement-matcher.ts`

### Fixed

- **Error logging in `fetchRFCMetadata`**: Added `logger.warn` call in catch block
  - Previously failed silently, now logs warning with error details

## [0.4.3] - 2026-02-03

### Changed

- **Service layer refactoring**: Improved separation of concerns
  - Extracted RFC parsing logic to `src/services/rfc-service.ts`
  - `getParsedRFC()`, `clearParseCache()`, and `getTextSourceNote()` moved from handlers
  - Handlers now only handle request/response transformation

- **Logger abstraction**: Centralized logging for future extensibility
  - New `src/utils/logger.ts` module
  - Replaced direct `console.error` calls with `logger.info/warn/error`
  - Supports DEBUG environment variable for verbose output

- **Constants consolidation**: Magic numbers extracted to named constants
  - Added `RFC_NUMBER_LIMITS.MIN/MAX` to `src/constants.ts`
  - Updated `validation.ts` to use centralized limits

### Added

- **Test coverage reporting**: Added `@vitest/coverage-v8` dependency
  - Run `npm test -- --coverage` to generate coverage report
  - Current coverage: 64.74% overall, 97%+ on core handlers

### Internal

- `ParsedRFCWithSource` and `SourceNoteContext` types exported from `rfc-service.ts`
- `getParseCacheSize()` function for monitoring cache state

## [0.4.2] - 2026-02-03

### Fixed

- **Version re-release**: v0.4.1 was published before main branch CI completed. This release is functionally identical to v0.4.1.

## [0.4.1] - 2026-02-03

### Changed

- **Code refactoring**: Improved code organization and maintainability
  - Extracted shared requirement extraction logic to `src/utils/requirement-extractor.ts`
  - Extracted checklist generation to `src/services/checklist-generator.ts`
  - Extracted section utilities to `src/utils/section.ts`
  - Reduced `handlers.ts` from 510 lines to ~400 lines (~22% reduction)

### Added

- **New utility modules**:
  - `src/utils/requirement-extractor.ts` - Shared requirement extraction for XML/text parsers
  - `src/utils/section.ts` - Section search and cross-reference collection utilities
  - `src/services/checklist-generator.ts` - Dedicated checklist generation service

### Performance

- **List extraction optimization**: Fixed duplicate `extractText()` calls in `rfcxml-parser.ts`
  - List item content is now extracted once and reused for requirement marker extraction

### Internal

- Centralized `ParsedRFC` interface in `types/index.ts`
- Extracted `SECTION_HEADER_PATTERN` to `constants.ts`
- Both XML and text parsers now use shared `extractRequirementsFromSections()` function

## [0.4.0] - 2026-02-01

### Changed

- **Internationalization (i18n)**: All user-facing messages are now in English
  - Tool descriptions in `definitions.ts` (23 locations)
  - `_sourceNote` warnings and error messages in `handlers.ts`
  - Generated checklist output (Markdown headers and labels)
  - RFCXMLNotAvailableError messages in `rfc-fetcher.ts`
  - Resource descriptions in `index.ts`

### Fixed

- **Version synchronization bug**: Server now dynamically reads version from `package.json`
  - Previously hardcoded `0.1.0` in `index.ts` and `0.1.2` in `config.ts`
  - Now uses `createRequire` to load version at runtime

- **REQUIREMENT_REGEX lastIndex issue**: Added `createRequirementRegex()` factory function
  - Global regex with `/g` flag can cause issues when reused in exec() loops
  - Factory function creates fresh regex instance for each use

- **fetchRFCMetadata timeout**: Added 30-second timeout using AbortController
  - Previously had no timeout, could hang indefinitely

### Added

- **RFC number validation**: All tool handlers now validate RFC number input
  - New `src/utils/validation.ts` module
  - Validates positive integer between 1 and 99999

- **Type safety improvements** in `handlers.ts`
  - Added `SimplifiedSection` interface
  - Added `DependencyResult` interface
  - Re-exported `Section` type from `rfcxml-parser.ts`

- **Helper function for source notes**: `getTextSourceNote()` consolidates 7 duplicate patterns

## [0.3.0] - 2026-01-24

### Added

- **GitHub Actions CI/CD**
  - `ci.yml` - Automated lint, test, and build on push/PR to main
  - `publish.yml` - Automated npm publish on version tags (v*)
  - Version verification ensures package.json matches git tag

- **README badges** (shields.io)
  - npm version, CI status, License, Node.js version, Claude Code compatible

### Changed

- **Code refactoring**: Switch statement replaced with Map-based lookup
  - `src/tools/handlers.ts` - Added `toolHandlers` export for cleaner dispatch
  - `src/index.ts` - Simplified tool handler dispatch (60 lines → 18 lines)

### Performance

- **`extractText` optimization** in `src/services/rfcxml-parser.ts`
  - Reduced string concatenation by using array accumulator
  - Improved performance for large RFC documents

## [0.2.0] - 2026-01-19

### Changed

#### Architecture Refactoring

- **Duplicate code reduction**: Extracted shared code into reusable modules
  - `src/constants.ts` - BCP 14 / RFC 2119 keywords (MUST/SHOULD/MAY)
  - `src/utils/text.ts` - Text utilities (`extractSentence`, `extractCrossReferences`, `toArray`)

- **LRU cache implementation**: Replaced simple Map-based cache with size-limited LRU cache
  - `src/utils/cache.ts` - Generic LRU cache with configurable max size
  - XML cache: 20 entries, Text cache: 20 entries, Metadata: 100 entries, Parsed: 50 entries

- **Configuration externalization**: Centralized all settings in a single module
  - `src/config.ts` - HTTP settings, cache settings, RFC sources, API endpoints

- **Parallel fetch with AbortController**: Improved RFC fetch performance
  - `src/utils/fetch.ts` - Parallel fetch from multiple sources (RFC Editor, IETF Tools, Datatracker)
  - Uses `Promise.any` to return first successful response
  - Automatically cancels pending requests after first success
  - Includes timeout handling per request

### Performance

- RFC fetch latency reduced by fetching from 3 sources in parallel
- Memory usage bounded by LRU cache eviction

## [0.1.2] - 2026-01-18

### Added

- `README.ja.md` - Japanese documentation
- Output samples in documentation (both EN/JA)
- ESLint configuration (`eslint.config.js`)
- Prettier configuration (`.prettierrc`)
- Vitest test suite (51 tests)

### Changed

- `README.md` translated to English

## [0.1.1] - 2026-01-18

### Added

- `CHANGELOG.md` for version tracking

### Fixed

- `get_related_sections` - Section number normalization (`section-3.5` vs `3.5`)
- `get_rfc_dependencies` - Nested XML references structure handling

### Changed

- All responses now include `_source` field (`xml` | `text`)
- Text fallback responses include `_sourceNote` warning

## [0.1.0] - 2026-01-18

### Added

- Initial release
- `get_rfc_structure` - Section hierarchy and metadata
- `get_requirements` - Normative requirements extraction (MUST/SHOULD/MAY)
- `get_definitions` - Term definitions
- `get_rfc_dependencies` - RFC references (normative/informative)
- `get_related_sections` - Related sections within RFC
- `generate_checklist` - Implementation checklist generation
- `validate_statement` - Statement validation against RFC
- Automatic text fallback for RFCs before 8650
