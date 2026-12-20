// Magik Timeline -- the timeline block's state-free domain helpers.
// Extracted from h3_mctx_ui.js (increment 5a of
// docs/MAGIK_FRONTEND_REFACTOR.md), code moved verbatim apart from a
// 12-space dedent out of buildTimeline (no multi-line template literals
// exist in these bodies, so no string content changes). Ported from
// comfyui-obvpm-timeline v0.1.4 (GPL-3.0); identity map: docs/MAGIK_PORT.md.
//
// Extraction criterion (what makes these movable where the other 161
// nested functions are not): each captures NO buildTimeline state --
// neither its 141 locals nor its `node`/`result` parameters -- and calls
// only module-level names or members of this module. The stateful
// functions stay in the block until the state-object surgery (increment
// 5b) -- see the refactor plan.
//
// NOTE -- benign import cycle: the timeline block calls these helpers,
// so h3_mctx_ui.js imports them back, and they render with the block's
// registry, so some import from main. Every cross-reference is inside a
// function body that runs long after both modules have evaluated; no
// top-level code in either direction touches the other.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { tldbg } from "./h3_debug.js";
import {
    ARTIUS_MIME, ARTIUS_ROUTE_BASE,
    SIDECAR_SUFFIX as DROP_SIDECAR_SUFFIX,
    SUBFOLDER as DROP_SUBFOLDER, VIDEO_RE as DROP_VIDEO_RE,
    artiusRelativePath, baseName as dropBaseName, isArtiusVideo,
    serverFileSize, uploadToOutput,
} from "./h3_mctx_drop.js";
import {
    TL_DRAG_MIME, TL_FPS, TL_ROLE, tlClipDims, tlExtendParent, tlFileDims,
    tlFetchClipList, tlPrependChild, viewRoute,
} from "./h3_mctx_ui.js";

// Any clip can slide, including one its left neighbour leads
// INTO: pulling it away is how you separate a linked pair.
// The hole breaks the chain the same way resolve_sequence
// treats every gap -- both clips keep their own ends -- and
// dragging it back flush rejoins them.
export function canMoveInTime(entries, i) {
    const e = entries[i];
    return !!e && e.gap == null;
}

export function checkDims(dims, want, what) {
    // reject only on a CONFIRMED mismatch; an unprobeable
    // clip still gets in (assemble verifies for real)
    if (want && dims &&
            (dims[0] !== want[0] || dims[1] !== want[1])) {
        throw new Error(
            `${what} is ${dims[0]}x${dims[1]} but this `
            + `timeline is ${want[0]}x${want[1]} -- chained `
            + `clips must share one resolution`);
    }
}

// Where the time cursor belongs once a cut lands.
//
// An END cut leaves the clip's start alone and only changes
// its length, so the frame to sit on is the last one that
// still plays: an exit of N means N does NOT play.
//
// A START cut is different, and this is what the first
// attempt got wrong. Absorbing the trimmed frames into the
// hole in FRONT of the clip moves the clip along the
// timeline by exactly the change in that hole -- that is
// the whole point of absorbing, it is what keeps the clip's
// OTHER end still. Assuming the start stayed put landed the
// cursor where the clip used to begin, which is inside the
// hole and reads as jumping backwards.
//
// `nowSpace` null means no hole is involved at all (a linked
// head cut opens none), and then nothing moves.
export function cutLanding(at0, isExit, enter, latest,
                    wasSpace, nowSpace) {
    if (isExit) return at0 + Math.max(0, latest - enter - 1);
    return at0 + ((nowSpace ?? wasSpace) - wasSpace);
}

// ---- external drops into the strip ------------------------
// OS files and Artius cards, resolved with the loader drop
// handler's trust rules (helpers imported from
// h3_mctx_drop.js): content already in output is referenced
// IN PLACE (sidecar-bearing copy preferred, lineage kept);
// anything else uploads to output/dropped. Internal reorder
// drags carry TL_DRAG_MIME and are NOT ours here. Being a
// DOM element, the strip sees these drops before the canvas
// and before Artius's node-spawning bridge.
export function externalDragKind(ev) {
    const types = Array.from(ev.dataTransfer?.types ?? []);
    if (types.includes(TL_DRAG_MIME)) return null;
    if (types.includes(ARTIUS_MIME)) return "artius";
    if (types.includes("Files")) return "files";
    return null;
}

// The space in front of a clip, as the sequence currently
// stands -- the value a ctrl+drag starts from.
export function gapBefore(entries, i) {
    return i > 0 && entries[i - 1]?.gap != null
        ? entries[i - 1].gap : 0;
}

export function linkedMeta(a, b) {
    // does b belong AFTER a? (b extends a, or a leads into
    // b) -- multi-pin aware via the lineage accessors
    if (!a || !b) return false;
    return tlExtendParent(b)?.id === a.self_id ||
           tlPrependChild(a)?.id === b.self_id;
}

export function paintRowBtn(b, ok, P) {
    b.dataset.on = ok ? "1" : "0";
    b.style.background = ok ? TL_ROLE.extend.bg : "none";
    b.style.border = "1px solid " + (ok ? "transparent" : P.edge);
    b.style.color = ok ? "#fff" : P.text;
    b.style.opacity = ok ? "1" : "0.5";
    b.style.cursor = ok ? "pointer" : "not-allowed";
}

export function preloadInto(v, item) {
    // Whatever this element held, it is not the full build
    // any more. `_single` is how ensureSingleSrc decides the
    // build is ALREADY loaded, and it was only ever set: cut
    // a clip and drag the cut back, and the same build (same
    // content key, same URL) is adopted again, the marker
    // still matches, the src is never restored -- and the
    // scrub seeks the full build's time inside the clip.
    v._single = null;
    v._item = item ?? null;
    if (!item || item.gap != null) {   // nothing to load
        v._item = null;
        v.removeAttribute("src");
        v.load();
        return;
    }
    v.src = api.apiURL(viewRoute(item.clip));
    v.addEventListener("loadedmetadata", () => {
        // guard: a later preload may have replaced the src
        if (v._item === item) {
            v.currentTime = item.enter / TL_FPS;
        }
    }, { once: true });
}

export async function resolveArtiusClip(assets, want) {
    const asset = assets.find(isArtiusVideo);
    if (!asset) return null;
    // consumed: Artius's dragend fallback must not re-use it
    window.__tsArtiusDraggedAsset = "";
    if (asset.root_id === "output" ||
            asset.scope === "output") {
        const rel = artiusRelativePath(asset);
        if (!rel) {
            throw new Error("could not resolve the Artius "
                + "asset's output path");
        }
        checkDims(await tlClipDims(rel), want,
                  rel.split("/").pop());
        return rel;
    }
    const src = asset.file_url || (asset.id != null
        ? `${ARTIUS_ROUTE_BASE}/file?id=` +
            encodeURIComponent(String(asset.id))
        : "");
    if (!src) {
        throw new Error("Artius asset has no fetchable "
            + "source");
    }
    const resp = await api.fetchApi(src);
    if (!resp.ok) {
        throw new Error(`Artius fetch ${resp.status}`);
    }
    const blob = await resp.blob();
    const file = new File(
        [blob], String(asset.filename || "clip.mp4"),
        { type: blob.type || "video/mp4" });
    // resolution gate BEFORE the copy lands in output
    checkDims(await tlFileDims(file), want, file.name);
    const up = await uploadToOutput(file, false);
    tldbg("copied Artius asset to output:", up.name,
          "(no sidecar travels this path)");
    return `${DROP_SUBFOLDER}/${up.name}`;
}

export async function resolveFileClip(files, want) {
    const video = files.find((f) =>
        DROP_VIDEO_RE.test(f.name) ||
        f.type?.startsWith("video/"));
    if (!video) return null;
    // resolution gate first: a mismatch rejects before any
    // scan or upload happens
    checkDims(await tlFileDims(video), want, video.name);
    // in-place match: live output scan + size confirmation,
    // sidecar-bearing copy preferred
    let values = [];
    try {
        values = await tlFetchClipList();
    } catch (err) {
        tldbg("live clip list failed for drop match:", err);
    }
    const confirmed = [];
    for (const v of values) {
        if (String(v).split("/").pop() !== video.name) {
            continue;
        }
        if (await serverFileSize(v) === video.size) {
            confirmed.push(v);
        }
    }
    for (const v of confirmed) {
        if (await serverFileSize(dropBaseName(v) +
                DROP_SIDECAR_SUFFIX) !== null) {
            tldbg("drop matched sidecar-bearing clip:", v);
            return v;
        }
    }
    if (confirmed.length) return confirmed[0];
    // fresh upload; a matching sidecar in the same drop
    // rides along with the basenames kept in lock step
    const sidecar = files.find((f) => f.name.toLowerCase()
        .endsWith(DROP_SIDECAR_SUFFIX));
    const paired = sidecar &&
        dropBaseName(dropBaseName(sidecar.name)) ===
            dropBaseName(video.name);
    const up = await uploadToOutput(video, false);
    if (paired) {
        await uploadToOutput(sidecar, true,
            dropBaseName(up.name) + DROP_SIDECAR_SUFFIX);
        tldbg("uploaded clip pair:", up.name);
    } else {
        tldbg("uploaded video:", up.name, "(no sidecar in "
              + "the drop; joins will be butt joins)");
    }
    return `${DROP_SUBFOLDER}/${up.name}`;
}

// ---- one join's own seam settings -------------------------
// The timeline's Seam Improvement settings are the default;
// any join may differ. The override rides on the sequence
// line of the clip to the RIGHT of the join, so it moves
// with that clip -- reorder moves it, delete removes it.
//
// Only a REAL join gets them: both sides a clip. A boundary
// against empty space is not a continuation at all -- the
// level lock and the crossfade both skip it, and the server
// would ignore anything written there -- so offering the
// controls would promise something that cannot happen.
export function seamJoinAt(i, entries) {
    const L = i > 0 ? entries[i - 1] : null;
    const R = i < entries.length ? entries[i] : null;
    return (L && R && L.gap == null && R.gap == null)
        ? { L, R } : null;
}

export function tlLoopToast(detail) {
    try {
        app.extensionManager?.toast?.add?.({
            severity: "info", summary: "H3 Timeline",
            detail, life: 5000,
        });
    } catch (e2) { /* toast API absent */ }
}
