# Frontend refactor plan — h3_mctx_ui.js

Status: increments 1–4 landed (2026-12-20). This doc is the map and the
order for the remaining work.

**Rule for every increment: code moves stay verbatim.** This pack is a
port of comfyui-obvpm-timeline; every extraction increases divergence
from upstream, so behaviour-preserving moves (no logic edits smuggled
in) keep future upstream merges reviewable.

## Where the code lives now

| File | Lines | Role |
|---|---|---|
| `web/h3_mctx_ui.js` | 8,227 | entry point: loader/save UI, dialogs, timeline |
| `web/h3_result_preview.js` | 1,631 | the H3 MCtx Result Preview + its two extensions *(extracted, inc. 2)* |
| `web/h3_player.js` | 1,239 | player bar + `LiveClip` |
| `web/h3_mctx_drop.js` | 333 | drop-resolution helpers + the drop extension |
| `web/h3_tl_restore.js` | 302 | settings-restore cluster + node/value text helpers *(extracted, inc. 1)* |
| `web/h3_rp_resolve.js` | 153 | wire-tracing of a widget's value *(extracted, inc. 2)* |
| `web/h3_seam_dialogs.js` | 776 | seam dialogs + seam derivation *(extracted, inc. 3)* |
| `web/h3_load_dialog.js` | 409 | load-settings dialog + two-answer question *(extracted, inc. 4)* |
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

## h3_mctx_ui.js section map (post increment 4; line numbers ±1 after
the increment-4 import insertion)

| Lines | Section | Notes |
|---|---|---|
| 1–56 | imports (incl. `h3_seam_dialogs.js`, `h3_load_dialog.js`), `dropWidgetSockets`, loader constants | |
| 78–144 | pre-release surface (`SHOW_GUIDED`), `dbg` call, `attachSampler`, `viewRoute`/`viewURL` | |
| 146–458 | mctx sidecar badge + `registerExtension` (preview) @247 | node DOM, `app` |
| 459–501 | H3 MCtx Assemble + `registerExtension` (save UI) @477 | `dropWidgetSockets` |
| 502–722 | load-settings dialog | `tlProgressBar` 624, `tlOnProgress` 671, `tlSavedPinState` 686; the dialog itself left for `h3_load_dialog.js` (inc. 4) |
| 723–1054 | spacebar play/pause | `TL_FPS` 698, `TL_COLORS`, `TL_ROLE`, `TL_REGISTRY`, `TL_SPACE` |
| 1055–1580 | cutting | the lineage accessors `tlPins`/`tlExtendParent`/`tlPrependChild` (exported for the seam module) |
| 1581–1750 | `themePalette` + palette helpers | exported; used by the dialogs |
| 1752–8227 | `registerExtension`: the timeline node UI @1752 | ~6,476 lines; uses everything above |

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

**Increment 5 (final) — the timeline `registerExtension` block
(~6,480 lines) is NOT a file split.** It is internal surgery: the
`onNodeCreated` builder and its closures must be broken into named
functions before any module boundary can be drawn around them. Own
supervised project, browser verification at every step; the one part of
this file where a mechanical move is not enough.