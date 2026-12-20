# Frontend refactor plan — h3_mctx_ui.js

Status: increments 1–4 landed, plus 5a and 5b (2026-12-20). Only 5c
remains. This doc is the map and the order for the remaining work.

**Rule for every increment: code moves stay verbatim.** This pack is a
port of comfyui-obvpm-timeline; every extraction increases divergence
from upstream, so behaviour-preserving moves (no logic edits smuggled
in) keep future upstream merges reviewable.

## Where the code lives now

| File | Lines | Role |
|---|---|---|
| `web/h3_mctx_ui.js` | 8,019 | entry point: loader/save UI, dialogs, timeline |
| `web/h3_result_preview.js` | 1,631 | the H3 MCtx Result Preview + its two extensions *(extracted, inc. 2)* |
| `web/h3_player.js` | 1,239 | player bar + `LiveClip` |
| `web/h3_mctx_drop.js` | 333 | drop-resolution helpers + the drop extension |
| `web/h3_tl_restore.js` | 302 | settings-restore cluster + node/value text helpers *(extracted, inc. 1)* |
| `web/h3_rp_resolve.js` | 153 | wire-tracing of a widget's value *(extracted, inc. 2)* |
| `web/h3_seam_dialogs.js` | 776 | seam dialogs + seam derivation *(extracted, inc. 3)* |
| `web/h3_load_dialog.js` | 409 | load-settings dialog + two-answer question *(extracted, inc. 4)* |
| `web/h3_tl_domain.js` | 263 | timeline block's state-free domain helpers *(extracted, inc. 5a)* |
| `web/h3_handover.js` | 107 | handover frame math (pure) |
| `web/h3_debug.js` | 16 | `DEBUG`/`dbg` + `TL_DEBUG`/`tldbg` *(extracted, inc. 1)* |

## Verification per increment (all runnable without a browser)

1. `node --check` on every `web/*.js`.
2. Web smoke harness:
   `node --import ./tests/web_smoke/register.mjs tests/web_smoke/smoke.mjs`
   — loads every web module under bare node with stubbed `app.js`/`api.js`
   (resolve hook) and a linkedom DOM; asserts each module's exports and
   that the extensions register. Catches what `node --check` cannot:
   unresolvable imports, missing exports, circular-import breakage,
   module-level errors. Its `EXPECTED` table grows with each new module.
3. The 5 `.mjs` behaviour tests (`node tests/*.mjs`).
4. Grep audit: moved symbols have zero references left in the source
   file; every remaining reference is covered by an import.
5. The unittest suite (Python side, unaffected but cheap).

Function bodies are not executed by any of these. **A browser session on
the dev ComfyUI (`.dev-comfyui`) is the final gate before an increment
ships**: load the timeline workflow and exercise the touched surface.

## h3_mctx_ui.js section map (post increment 5b; line numbers below the
timeline block's first body statement shift +1 from the increment-5b
`const S = {};` insertion)

| Lines | Section | Notes |
|---|---|---|
| 1–65 | imports (incl. `h3_tl_domain.js`), `dropWidgetSockets`, loader constants | |
| 87–153 | pre-release surface (`SHOW_GUIDED`), `dbg` call, `attachSampler`, `viewRoute`/`viewURL` | `viewRoute` exported (inc. 5a) |
| 155–467 | mctx sidecar badge + `registerExtension` (preview) @256 | node DOM, `app` |
| 468–510 | H3 MCtx Assemble + `registerExtension` (save UI) @486 | `dropWidgetSockets` |
| 511–731 | load-settings dialog | `tlProgressBar` 633, `tlOnProgress` 680, `tlSavedPinState` 695; the dialog itself left for `h3_load_dialog.js` (inc. 4) |
| 732–1063 | spacebar play/pause | `TL_FPS` 707, `TL_COLORS`, `TL_ROLE`, `TL_REGISTRY`, `TL_SPACE` |
| 1064–1589 | cutting | the lineage accessors `tlPins`/`tlExtendParent`/`tlPrependChild` (exported for the seam module); `tlClipDims`/`tlFileDims`/`tlFetchClipList` exported (inc. 5a) |
| 1590–1759 | `themePalette` + palette helpers | exported; used by the dialogs |
| 1761–8019 | `registerExtension`: the timeline node UI @1761 | ~6,259 lines; uses everything above; `buildTimeline`'s state now lives in one `S` object (inc. 5b) |

Everything from the old MAGIK_H3ResultPreview banner onward now lives in
`web/h3_result_preview.js` (the rp* cluster, `buildResultPreview`,
`RP_LIVE`, extensions `magik.h3_mctx_result` and
`magik.h3_apply_socket_order`) and `web/h3_rp_resolve.js`.

## Increments

**Landed — increment 1 (2026-12-20):** `web/h3_debug.js` +
`web/h3_tl_restore.js` out of `h3_mctx_ui.js` (−301 lines).

**Landed — increment 2 (2026-12-20):** result-preview cluster →
`web/h3_result_preview.js` (1,631 lines incl. its two extensions) and
`web/h3_rp_resolve.js` (153 lines); `h3_mctx_ui.js` is 9,365 lines.
Deviation from the original plan: the boundary analysis found
`rpWidgetValue` called from the Timeline section (the timeline reads
save nodes' widgets through it), so the wire-tracing subsection became
its own module shared by both files instead of riding along with the
preview. The import graph stayed one-way — preview → main → rp_resolve —
with no cycle; the 26 main-file declarations the preview shares are now
exported.

**Landed — increment 3 (2026-12-20):** seam dialogs →
`web/h3_seam_dialogs.js` (776 lines): `tlSeamDialog`,
`tlAudioSeamDialog`, `tlDetailsRows` and the pure seam math
`tlSeamCapability`/`tlDeriveSeam` (`tlDeriveSeam`'s doc comment, which
had drifted 50 lines away from it, travelled with it);
`h3_mctx_ui.js` is 8,613 lines. First increment whose import graph is
NOT one-way: the timeline opens the dialogs and the dialogs render the
timeline's data, so main imports the five back while the new module
imports six symbols from main (`TL_ROLE`, `themePalette`,
`tlExtendParent`, `tlPixelJoin`, `tlPrependChild`, `tlPins` — the last
gained an `export`). The cycle is benign: every cross-reference sits
inside a function body that runs long after both modules have evaluated,
and the module header says so. `h3_result_preview.js` redirects its
three seam imports to the new module; the three lift-based `.mjs` tests
(`test_split`, `test_delete_leaves_gap`, `test_move_in_time`) fall back
to the new module for `tlDeriveSeam`. Audit note: the reference scan's
`short`/`SHOW_GUIDED` hits are comment-only ("10ms is short enough",
"stops short of its decode edge"), so `short` is NOT imported by the
new module.

**Landed — increment 4 (2026-12-20):** load-settings dialog →
`web/h3_load_dialog.js` (409 lines): `tlLoadDialog` and `tlAskChoice`
(with its doc comment); `h3_mctx_ui.js` is 8,227 lines. The boundary
analysis ran again (it caught `rpWidgetValue` in increment 2) and
corrected the plan twice: `tlProgressBar`/`tlOnProgress` were slated to
ride along, but the audit shows the dialog NEVER touches them — they
are shared infrastructure for the Timeline (@3560/@3561 now) and the
Result Preview — so they stay in main; `tlSavedPinState` stays too, its
only caller being the Timeline's open-load flow, outside the dialog.
The new module imports `themePalette` from main — the second benign
cycle (main imports the two back) — plus `tlDetailsRows` from
`h3_seam_dialogs.js` and `tlValueText` from `h3_tl_restore.js`. No
other module consumed the two functions, so no redirects were needed;
`test_pin_occurrence.mjs` injects `tlAskChoice` as a stub and is
unaffected.

## Increment 5 — the timeline `registerExtension` block

Structural analysis (2026-12-20, lexer-verified: brace depth returns to
0 exactly at EOF) revised this plan's premise. The block (now
L1761–8018, ~6,258 lines) is NOT anonymous closure mass: it is
`beforeRegisterNodeDef` → `buildTimeline` (~6,240 lines) containing
**173 already-named nested functions** over **141 direct local state
variables**. The decomposition into named functions the original plan
feared is already done; what blocks a file split is the shared mutable
state. Most-captured: `lastEntries` (29 functions), `seqWidget` (23),
`strip` (20), `PAL` (19), `vids` (17), `act` (16), `single`/`cumStarts`
(14 each); the hub renderer `refresh` captures 34. A call-closure audit
found no clean cluster: nearly every domain funnels into `refresh` or
the pin/seq state.

**Landed — increment 5a (2026-12-20):** the state-free domain helpers
→ `web/h3_tl_domain.js` (263 lines): `canMoveInTime`, `checkDims`,
`cutLanding`, `externalDragKind`, `gapBefore`, `linkedMeta`,
`paintRowBtn`, `preloadInto`, `resolveArtiusClip`, `resolveFileClip`,
`seamJoinAt`, `tlLoopToast`; `h3_mctx_ui.js` is 8,018 lines. The
criterion is mechanical and audited: each function captures NO
buildTimeline state — neither the 141 locals nor the `node`/`result`
parameters — and calls only module-level names or members of the new
module. (An early draft of the analysis missed the parameter capture:
`restoreKeyword`/`restoreSkipWords`/`widgetValue` read `node.widgets`
and `fixOpts` calls `widgetValue`, so all four stayed.) The move
dedents by 12 — the bodies contain no multi-line template literals
(verified), so no string content changes — and call sites need no
edits (they resolve through main's new import). `test_move_in_time`
and `test_pin_occurrence` lift from the new module via their fallback.
Main gains five exports (`viewRoute`, `TL_DRAG_MIME`, `tlClipDims`,
`tlFileDims`, `tlFetchClipList`). Benign cycle #3, documented in the
module header.

**Landed — increment 5b (2026-12-20):** buildTimeline's shared mutable
state moved into one object: `const S = {};` at the top of the body,
the 141 state locals converted to `S.NAME = ...` assignments, and every
bare reference renamed `S.NAME` (`h3_mctx_ui.js` 8,018 → 8,019 lines;
+1 for the `S` declaration — no code moved between files). The rename
is lexer-driven: strings, comments and regex literals are skipped,
`${...}` inside templates is treated as code, and property accesses
(`.NAME`) are untouched. Hazards were audited before the surgery, not
after: zero destructuring declarations, zero no-init `let`s, and zero
shadowing — no parameter, default-value or destructuring binding of any
nested function captures a state name (a dedicated binding-position scan
over every param list found none; the six default-parameter hits, e.g.
`es = lastEntries`, are USES of state, which the rename handles
correctly). Seven spots needed hand-fixes because the rename makes them
syntax errors: two CSS style keys (`minHeight: "90px"`,
`minHeight: "76px"`), four drop-payload keys (`act:`), and one shorthand
(`{ minHeight }` → `{ minHeight: S.minHeight }`, a semantic no-op).
Verification: a reverse transform (delete the `S` line, re-add the
recorded keywords, un-rename `S.NAME`, fold the shorthand back) is
byte-identical to the pre-5b file — the surgery is provably a pure
rename/decl conversion — and a bare-reference scan of the converted file
leaves exactly the seven reviewed key spots. The four lift-based `.mjs
harnesses now stub the state they touch through `S` (test_split:
`psWidget`/`seqWidget`/`lastEntries`/`cumStarts`; test_delete_leaves_gap:
`seqWidget`/`lastEntries`; test_move_in_time: `seqWidget`; test_pin_occurrence:
`psWidget`/`seqWidget`/`lastEntries`). Full battery green: node --check,
5/5 `.mjs`, web smoke (11 modules, 6 extensions), 329 unittest OK. The
browser pass remains the final gate before this ships with a release.

**Increment 5c — the remaining 161 nested functions** stay in the block
until the cluster extraction: with the state in one `S` object, clusters
can lift as factories `buildX(S)` returning their functions (or receive
the state object they capture), instead of dragging 141 locals. The
surgery that made this possible is landed and mechanically verified;
what remains is the dependency wiring across clusters, which cannot be
browser-verified here: per the original plan it stays its own supervised
project, browser verification at every step, and it is NOT attempted
autonomously here.