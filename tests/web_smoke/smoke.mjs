// Loads every web/ module of the pack under bare node and asserts its
// public surface. ComfyUI's scripts/app.js and scripts/api.js are stubbed
// via the resolve hook (run through register.mjs). This catches what
// `node --check` cannot: unresolvable imports, missing exports, circular-
// import breakage, and errors in module-level code. Function bodies are
// NOT executed here -- a browser session is still the final word.
//
//   node --import ./tests/web_smoke/register.mjs tests/web_smoke/smoke.mjs
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { extensions } from "./stubs/app.js";

// Minimal DOM for the pack's module-LEVEL code (h3_mctx_ui.js injects its
// no-select <style> at load time). Function bodies that touch the DOM
// more deeply are never executed here. linkedom is already the .mjs
// tests' one dev dependency.
const { window, document } =
    parseHTML("<html><head></head><body></body></html>");
globalThis.window = window;
globalThis.document = document;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, "../../web");

const EXPECTED = {
    "h3_debug.js": ["DEBUG", "dbg", "TL_DEBUG", "tldbg"],
    "h3_load_dialog.js": ["tlLoadDialog", "tlAskChoice"],
    "h3_handover.js": ["FRAME_PER_TOKEN", "frameAtLatent", "stepsForFrames",
                       "stepOffsets", "maskProfile", "handoverFrames",
                       "specHandover"],
    "h3_mctx_drop.js": ["SUBFOLDER", "VIDEO_RE", "SIDECAR_SUFFIX",
                        "ARTIUS_MIME", "ARTIUS_ROUTE_BASE", "uploadToOutput",
                        "baseName", "serverFileSize", "readArtiusAssets",
                        "artiusRelativePath", "isArtiusVideo"],
    "h3_mctx_ui.js": ["dropWidgetSockets", "themePalette"],
    "h3_player.js": ["LiveClip", "tlPlayerBar"],
    "h3_rp_resolve.js": ["RP_HOPS", "rpWidgetValue"],
    "h3_seam_dialogs.js": ["tlSeamDialog", "tlAudioSeamDialog",
                           "tlDetailsRows", "tlSeamCapability",
                           "tlDeriveSeam"],
    // h3_result_preview.js keeps its internals private; what the smoke
    // test asserts about it is that it loads and its two extensions
    // register (the global extension assertion below).
    "h3_result_preview.js": [],
    "h3_tl_domain.js": ["canMoveInTime", "checkDims", "cutLanding",
                        "externalDragKind", "gapBefore", "linkedMeta",
                        "paintRowBtn", "preloadInto", "resolveArtiusClip",
                        "resolveFileClip", "seamJoinAt", "tlLoopToast"],
    "h3_tl_restore.js": ["TL_NODE", "RP_NODE_TYPE", "TL_MODE", "TL_TITLE_H",
                         "tlNodeCentre", "tlInside", "tlGroupMatcher",
                         "tlSavedValues", "tlApplyValues", "tlApplyMode",
                         "tlGroupBounds", "tlLiveCentre", "tlPlanRestore",
                         "tlValueText", "tlNodeName", "tlWidgetLabel",
                         "tlSameValue"],
};

let failures = 0;
const files = readdirSync(WEB).filter((f) => f.endsWith(".js")).sort();
for (const file of files) {
    const mod = await import(path.join(WEB, file));
    for (const name of EXPECTED[file] ?? []) {
        try {
            assert.ok(name in mod, `${file}: missing export ${name}`);
        } catch (err) {
            failures += 1;
            console.error("FAIL " + err.message);
        }
    }
    console.log(`ok   ${file} loaded (${Object.keys(mod).length} exports)`);
}
for (const ext of extensions) {
    try {
        assert.equal(typeof ext.name, "string");
        assert.ok(ext.name.startsWith("magik."),
            `extension name not magik-namespaced: ${ext.name}`);
    } catch (err) {
        failures += 1;
        console.error("FAIL " + err.message);
    }
}
console.log(`ok   ${extensions.length} extensions registered: `
    + extensions.map((e) => e.name).join(", "));
if (failures) {
    console.error(`${failures} failure(s)`);
    process.exit(1);
}
console.log("web smoke: all passed");