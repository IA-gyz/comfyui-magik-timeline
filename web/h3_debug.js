// Magik Timeline -- shared diagnostics: the two dormant debug flags and
// their loggers, used across the pack's web modules (extracted from
// h3_mctx_ui.js, code unchanged). Ported from comfyui-obvpm-timeline
// v0.1.4 (GPL-3.0); identity map: docs/MAGIK_PORT.md

// ---- diagnostics (set DEBUG true when hunting sizing bugs) ---------------
export const DEBUG = false;
export function dbg(...args) {
    if (DEBUG) console.log("[magik-h3-preview]", ...args);
}

// Dormant, like DEBUG above: flip on when hunting timeline bugs. The
// call sites stay -- they are the map of where past bugs lived.
export const TL_DEBUG = false;
export function tldbg(...args) {
    if (TL_DEBUG) console.log("[magik-h3-timeline]", ...args);
}