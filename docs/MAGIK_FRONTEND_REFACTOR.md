# Frontend refactor plan — h3_mctx_ui.js

Status: increments 1–2 landed (2026-12-20). This doc is the map and the
order for the remaining work.

**Rule for every increment: code moves stay verbatim.** This pack is a
port of comfyui-obvpm-timeline; every extraction increases divergence
from upstream, so behaviour-preserving moves (no logic edits smuggled
in) keep future upstream merges reviewable.

## Where the code lives now

| File | Lines | Role |
|---|---|---|
| `web/h3_mctx_ui.js` | 9,365 | entry point: loader/save UI, dialogs, timeline |
| `web/h3_result_preview.js` | 1,631 | the H3 MCtx Result Preview + its two extensions *(extracted, inc. 2)* |
| `web/h3_player.js` | 1,239 | player bar + `LiveClip` |
| `web/h3_mctx_drop.js` | 333 | drop-resolution helpers + the drop extension |
| `web/h3_tl_restore.js` | 302 | settings-restore cluster + node/value text helpers *(extracted, inc. 1)* |
| `web/h3_rp_resolve.js` | 153 | wire-tracing of a widget's value *(extracted, inc. 2)* |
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

## h3_mctx_ui.js section map (post increment 2; line numbers ±1 after
the increment-2 import insertion)

| Lines | Section | Notes |
|---|---|---|
| 1–45 | imports, `dropWidgetSockets`, loader constants | |
| 67–133 | pre-release surface (`SHOW_GUIDED`), `dbg` call, `attachSampler`, `viewRoute`/`viewURL` | |
| 135–447 | mctx sidecar badge + `registerExtension` (preview) @235 | node DOM, `app` |
| 448–490 | H3 MCtx Assemble + `registerExtension` (save UI) @465 | `dropWidgetSockets` |
| 491–1786 | load-settings dialog | `tlProgressBar` 612, `tlSeamDialog` 685 (470), `tlAudioSeamDialog` 1156 (150), `tlDetailsRows` 1307, `tlLoadDialog` 1354 (318), `tlAskChoice` 1673, `tlSavedPinState` 1749 |
| 1787–2151 | spacebar play/pause | `TL_FPS`, `TL_COLORS`, `TL_ROLE`, `TL_REGISTRY`, `TL_SPACE`; `tlSeamCapability` 2045 |
| 2152–2718 | cutting | `tlDeriveSeam` 2564 |
| 2719–2888 | `themePalette` + palette helpers | exported; used by the dialogs |
| 2889–9365 | `registerExtension`: the timeline node UI @2889 | ~6,480 lines; uses everything above |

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

**Increment 3 — seam dialogs → `web/h3_seam_dialogs.js`** (~700 lines:
`tlSeamDialog`, `tlAudioSeamDialog`, `tlDetailsRows` + the pure seam
math `tlDeriveSeam`/`tlSeamCapability`): pre-release surface
(`SHOW_GUIDED = false`) — dormant code, least traffic. Note
`tlSeamDialog` now has a second consumer (`h3_result_preview.js`), so
the new module's exports gain one importer.

**Increment 4 — load-settings dialog → `web/h3_load_dialog.js`** (~600
lines: `tlLoadDialog`, `tlAskChoice`, progress bar): depends on the
restore module (already extracted) and `themePalette`.

**Increment 5 (final) — the timeline `registerExtension` block
(~6,480 lines) is NOT a file split.** It is internal surgery: the
`onNodeCreated` builder and its closures must be broken into named
functions before any module boundary can be drawn around them. Own
supervised project, browser verification at every step; the one part of
this file where a mechanical move is not enough.