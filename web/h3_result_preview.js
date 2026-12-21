// Magik Timeline -- the H3 MCtx Result Preview: the mini lineage
// timeline a finished run shows in the graph. Extracted from
// h3_mctx_ui.js, code moved verbatim. Ported from
// comfyui-obvpm-timeline v0.1.4 (GPL-3.0); identity map:
// docs/MAGIK_PORT.md. Refactor plan: docs/MAGIK_FRONTEND_REFACTOR.md
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { LiveClip, tlPlayerBar } from "./h3_player.js";
import { serverFileSize } from "./h3_mctx_drop.js";
import { tldbg } from "./h3_debug.js";
import { RP_HOPS, rpWidgetValue } from "./h3_rp_resolve.js";
import {
    SHOW_GUIDED, TL_COLORS, TL_FIX_DEFAULTS, TL_FPS, TL_REGISTRY, TL_ROLE,
    TL_SEAM_NEEDS, TL_SPACE, short, themePalette, tlClipMeta,
    tlExtendParent, tlFormatSeamOpts, tlFramesCache, tlMetaCache, tlNoSelect,
    tlOnProgress, tlPanWithMiddleButton, tlPixelJoin, tlPrependChild,
    tlProgressBar, tlSelectable, tlTakePart, tlWheelToCanvas,
} from "./h3_mctx_ui.js";
import { tlDeriveSeam, tlSeamCapability, tlSeamDialog } from "./h3_seam_dialogs.js";
import { tlAskChoice } from "./h3_load_dialog.js";

// ================= MAGIK_H3ResultPreview: mini lineage timeline =============
// A run finishes -> the Python node returns {clip, parent, relation,
// sequence} -> this widget shows the pair as two blocks with the seam
// pill between them and plays the sequence as ONE server-built smart
// cut (the same /magik/h3/preview_cut the Timeline uses, into
// RP_PREVIEW_NAME). A rendered cut is played as it is: see rpPlaysAsIs.
// Nothing of it is kept in the workflow: see RP_STORE_KEY for where the
// result and the rest come from instead.
const RP_NODE = "MAGIK_H3ResultPreview";
const RP_PREVIEW_NAME = "magik_h3_result";
// A rendered cut (H3 Joint VAE Decode and Save) is the finished file and
// has no neighbours, so "building its preview" only re-encoded a copy of
// it -- a second generation of the very pixels being judged, seconds of
// work and a second file of the same size. The browser plays it directly.
// That also leaves the take previews as the only builders of
// RP_PREVIEW_NAME, so one shared name is enough (the build lock in
// preview_route keeps two builds of it from colliding).
const rpPlaysAsIs = (d) => d?.render === "joint" && !String(d.sequence ?? "").includes("\n");

// ---- nothing in the workflow ----------------------------------------------
// A Result Preview keeps NOTHING in the workflow. It used to keep its
// last result, the add/dismiss decision and its seam tuning on
// node.properties -- which made every finished run an
// undo step (and an undo on an unrelated edit brought an older result
// back), changed the workflow file on every run, and shipped the author's
// last result inside every workflow they shared.
//   - the result: this session's own (RP_RESULTS), or else the newest take
//     its Save node writes, asked of the server when the workflow opens
//     (/magik/h3/latest_result);
//   - the decision, the seam tuning: this browser's storage, keyed by
//     the take.
// Workflows saved before this still carry those properties; they are read
// once into storage and otherwise ignored -- never deleted from the node,
// because deleting them would itself be an edit (an undo step, and the
// unsaved mark on every old workflow opened).
const RP_STORE_KEY = "magik.h3.result_preview";
const RP_STORE_MAX = 300;          // takes remembered per map, oldest dropped
// decided[clip]: 1 = added (or a decision stored before dismissals were
// told apart), RP_DISMISSED = dismissed -- not shown again on open
const RP_DISMISSED = "dismissed";
const rpDismissed = (clip) => rpStore().decided[clip] === RP_DISMISSED;
function rpStore() {
    try {
        const s = JSON.parse(localStorage.getItem(RP_STORE_KEY) || "{}");
        const map = (k) => (s && typeof s[k] === "object" && s[k]) || {};
        // (a "live" map -- a per-folder switch for the live picture -- is
        // no longer read, and is dropped at the next write)
        return { decided: map("decided"), seam: map("seam"),
                 cleared: map("cleared") };
    } catch (err) {
        return { decided: {}, seam: {}, cleared: {} };
    }
}
function rpStoreWrite(s) {
    // insertion order is age: re-set keys move to the end, the oldest go
    const trim = (m) => {
        const keys = Object.keys(m);
        for (const k of keys.slice(0, Math.max(0, keys.length - RP_STORE_MAX))) {
            delete m[k];
        }
        return m;
    };
    try {
        localStorage.setItem(RP_STORE_KEY, JSON.stringify({
            decided: trim(s.decided), seam: trim(s.seam),
            cleared: trim(s.cleared ?? {}),
        }));
    } catch (err) { /* private mode, quota: forget quietly */ }
}
// cleared[scope] = the server file time (mtime_ms) of the take a preview
// was cleared of, by delete or dismiss. On open the preview shows a take
// only when it is newer: after deleting the newest take, the one before it
// is not what the preview was showing, and turning up on a refresh it
// reads as a result nobody asked for. A run's own result always shows.
function rpClearedHides(scope, d) {
    if (!scope || d?.mtime_ms == null) return false;
    const at = rpStore().cleared[scope];
    return at != null && Number(d.mtime_ms) <= Number(at);
}
function rpMarkCleared(scope, d) {
    if (!scope || d?.mtime_ms == null) return;
    const s = rpStore();
    delete s.cleared[scope];
    s.cleared[scope] = Number(d.mtime_ms);
    rpStoreWrite(s);
}
// ---- whose run was that? -------------------------------------------
// ComfyUI delivers `executed` by NODE ID into whichever workflow is open
// (app.ts: getNodeByExecutionId(rootGraph, ...)) and wipes stored outputs
// on every workflow switch (loadGraphData -> clean()). Two copies of one
// workflow share node ids, so the open copy would show the other copy's
// result while the backgrounded copy — whose nodes are not in the open
// graph — sees nothing at all. Route on the thing that actually differs:
// the output FOLDER a preview watches, read off the Save node wired into
// its `path` input. Listening to the raw event also means a run that
// finishes while its workflow is in the background is still captured.
const RP_RESULTS = [];          // recent payloads, newest last (bounded)
const RP_LIVE = new Set();      // live previews, each {accepts, show, foreign}

function rpFolderOf(clip) {
    const c = String(clip ?? "");
    const i = c.lastIndexOf("/");
    return i >= 0 ? c.slice(0, i) : "";
}

// The save nodes hold the folder and the name prefix apart; a clip path
// is the two joined. This mirrors _save_prefix() in h3/nodes_save.py and
// is the ONLY place that join is written on this side -- every comparison
// below goes through it, because a scope built by one rule and matched by
// another is silently unmatchable (which is exactly how this broke).
function rpJoinPrefix(folder, name) {
    // "\" is a separator too (the save nodes write it as "/"), so a
    // folder typed Windows-style still matches the saved paths
    const f = String(folder ?? "").trim().replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, "");
    const n = String(name ?? "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
    return f && n ? `${f}/${n}` : (f || n);
}

// The joined save prefix of one node: undefined if it is not a save node,
// null if it is but its prefix cannot be known. H3 Joint VAE Decode and Save counts:
// it writes "<base_folder>/<prefix>_NNNNN.mp4" like the save nodes do.
function rpSavePrefix(node) {
    const name = rpWidgetValue(node, "filename_prefix");
    if (name === undefined) return undefined;
    const folder = rpWidgetValue(node, "base_folder");
    if (name === null || folder === null) return null;
    const prefix = rpJoinPrefix(folder ?? "", name);
    // %date%-style tokens can't be compared against a real path; treat
    // that as "unknown" rather than filtering everything out
    return !prefix || prefix.includes("%") ? null : prefix;
}

// The save target this preview is responsible for — the whole save prefix
// of the Save node wired into its `path` input, e.g. "space_battle/clip".
// The full prefix, not just its folder: two copies of a workflow may well
// write into one folder under different names.
// null when it cannot be determined — then nothing is filtered.
function rpScopeFolder(node) {
    let src = null;
    try {
        src = node.getInputNode?.(0) ?? null;
    } catch (err) {
        src = null; // getInputNode throws while the graph is still loading
    }
    for (let hop = 0; src && hop < 6; hop++) {
        const prefix = rpSavePrefix(src);
        if (prefix !== undefined) return prefix;
        try {
            // KJNodes Get: no input of its own -- the wire continues at
            // the Set node carrying the same constant. Without this hop
            // a preview fed through a Get reads as scope unknown, and
            // two unknown previews both show every result (2026-09-14).
            if (src.type === "GetNode") {
                const key = String(src.widgets?.[0]?.value ?? "");
                src = (src.graph?._nodes ?? []).find(
                    (n) => n.type === "SetNode"
                           && String(n.widgets?.[0]?.value ?? "") === key) ?? null;
            }
            src = src?.getInputNode?.(0) ?? null;
        } catch (err) {
            src = null;
        }
    }
    return null;
}

// "yes" | "no" | "unknown". Kept three-valued on purpose: a preview whose
// scope can't be established must not be treated the same as one that
// positively matches, or it swallows every other workflow's results.
function rpVerdict(node, d) {
    const scope = rpScopeFolder(node);
    const clip = String(d?.clip ?? "");
    if (scope === null || !clip) return "unknown";
    // the save nodes write "<prefix>_00042.mp4"; anything not shaped that
    // way falls back to the folder so nothing legitimate is dropped
    const m = clip.match(/^(.*)_\d+\.[A-Za-z0-9]+$/);
    const hit = m ? m[1] === scope : rpFolderOf(clip) === rpFolderOf(scope);
    return hit ? "yes" : "no";
}

// Permissive form, for paths where showing something beats showing
// nothing (restoring a payload saved into the workflow file).
function rpAccepts(node, d) {
    return rpVerdict(node, d) !== "no";
}

// Deliver to the previews that positively match; only if NOBODY does may
// the undecidable ones have it. That is what stops a preview whose scope
// is unreadable from displaying a clip that demonstrably belongs to
// another workflow, while still leaving it useful when it is the only
// candidate around.
function rpDeliver(d) {
    const live = [...RP_LIVE].filter((l) => {
        if (l.alive()) return true;
        RP_LIVE.delete(l);   // a workflow switch clears the graph
        return false;
    });
    const verdicts = live.map((l) => [l, l.verdict(d)]);
    const claimed = verdicts.some(([, v]) => v === "yes");
    for (const [l, v] of verdicts) {
        if (v === "yes" || (!claimed && v === "unknown")) l.show(d);
    }
    return { claimed, count: verdicts.length };
}

// Does this queued job write to `scope`? A /queue item is
// [number, prompt_id, prompt, extra_data, outputs] and the prompt is the
// whole API-format graph, so ownership is decided by the same
// filename_prefix that results are matched on. A prompt_id on its own
// says nothing about which workflow produced it.
// The joined prefix has to be rebuilt here too: in the API format the
// save node carries base_folder and filename_prefix as SEPARATE inputs,
// so comparing the bare filename_prefix against a joined scope never
// matches and every run looks like somebody else's.
// A wired input appears as [node_id, slot] rather than a string, which is
// the normal case here -- base_folder is commonly driven from a shared
// value. Follow it: the API prompt is FLAT (subgraphs are already
// expanded), so the far end is a real node whose literal sits in its own
// inputs. Returns null when it cannot be resolved.
function rpPromptValue(prompt, v, hops) {
    if (typeof v === "string") return v;
    if (hops <= 0 || !Array.isArray(v) || !v.length) return null;
    const inputs = prompt?.[String(v[0])]?.inputs;
    if (!inputs) return null;
    for (const key of ["value", "string", "text"]) {
        if (inputs[key] !== undefined) {
            return rpPromptValue(prompt, inputs[key], hops - 1);
        }
    }
    const keys = Object.keys(inputs);   // a pass-through has exactly one
    return keys.length === 1
        ? rpPromptValue(prompt, inputs[keys[0]], hops - 1) : null;
}

function rpNodeWrites(prompt, n, scope) {
    if (n?.inputs?.filename_prefix === undefined) return false;
    const p = rpPromptValue(prompt, n.inputs.filename_prefix, RP_HOPS);
    if (p == null) return false;
    // ABSENT and UNREADABLE are different: a save node with no
    // base_folder really does write at the root, but one whose folder
    // can't be resolved must not be judged as if it were empty -- that
    // makes "folder/clip" look like a match for scope "clip".
    let f = "";
    if (n.inputs.base_folder !== undefined) {
        f = rpPromptValue(prompt, n.inputs.base_folder, RP_HOPS);
        if (f == null) return false;
    }
    return rpJoinPrefix(f, p) === scope;
}

function rpPromptWrites(prompt, scope) {
    if (!prompt || typeof prompt !== "object") return false;
    return Object.values(prompt).some((n) => rpNodeWrites(prompt, n, scope));
}

// The API prompt of each queued job this page has looked at, so a live
// frame can be judged without asking the server again (frames arrive
// every step). Kept small: only the last few jobs matter.
const RP_RUN_PROMPTS = new Map();
function rpRememberPrompts(jobs) {
    for (const j of jobs) {
        if (j?.[1] && j?.[2] && typeof j[2] === "object") {
            RP_RUN_PROMPTS.set(j[1], j[2]);
        }
    }
    while (RP_RUN_PROMPTS.size > 16) {
        RP_RUN_PROMPTS.delete(RP_RUN_PROMPTS.keys().next().value);
    }
}

// What the server is executing right now: `executing` names the node (its
// flat API id -- subgraphs are already expanded) as it starts, and a
// sampler's live frames arrive while it runs.
const RP_EXEC = { promptId: null, node: null };
if (!globalThis.__magikRpExec) {
    globalThis.__magikRpExec = true;
    api.addEventListener("execution_start", (e) => {
        RP_EXEC.promptId = e?.detail?.prompt_id ?? null;
        RP_EXEC.node = null;
    });
    api.addEventListener("executing", (e) => {
        const d = e?.detail;
        RP_EXEC.node = d && typeof d === "object"
            ? (d.display_node ?? d.node ?? null) : (d ?? null);
    });
}

// Does node `from` feed a save that writes to `scope`? "yes" | "no" |
// "unknown". A whole prompt is the wrong question for a LIVE frame: the
// generation and the upscale branch sit in one prompt, and the branch
// that is not running is switched off by a gate at run time (Mute If),
// not left out of the prompt -- so by the prompt alone the upscale
// preview owned every generation run and showed its sampler's frames.
// The node actually sampling only reaches the save of its own branch.
const RP_USERS = new WeakMap();
function rpFeedsScope(prompt, from, scope) {
    if (scope === null) return "unknown";
    const saves = rpSavesFed(prompt, from);
    if (!saves?.length) return "unknown";
    return saves.some((n) => rpNodeWrites(prompt, n, scope)) ? "yes" : "no";
}
// The save nodes (a `filename_prefix` input) downstream of `from`,
// itself included; null when the prompt or the node is unknown.
function rpSavesFed(prompt, from) {
    if (!prompt || typeof prompt !== "object" || from == null) return null;
    let users = RP_USERS.get(prompt);
    if (!users) {
        users = new Map();
        for (const [id, n] of Object.entries(prompt)) {
            for (const v of Object.values(n?.inputs ?? {})) {
                if (!Array.isArray(v) || v.length !== 2) continue;
                const src = String(v[0]);
                if (!prompt[src]) continue;
                if (!users.has(src)) users.set(src, []);
                users.get(src).push(id);
            }
        }
        RP_USERS.set(prompt, users);
    }
    const start = String(from);
    if (!prompt[start]) return null;
    const seen = new Set([start]);
    const todo = [start];
    const saves = [];
    while (todo.length) {
        const id = todo.pop();
        const n = prompt[id];
        if (n?.inputs?.filename_prefix !== undefined) saves.push(n);
        for (const u of users.get(id) ?? []) {
            if (!seen.has(u)) {
                seen.add(u);
                todo.push(u);
            }
        }
    }
    return saves;
}

// "yes" | "no" | "unknown" — unknown whenever the answer can't be
// established, so callers stay permissive rather than going silent.
async function rpQueueOwns(scope, promptId) {
    if (scope === null) return "unknown";
    let q = null;
    try {
        const r = await api.fetchApi("/queue");
        if (r.ok) q = await r.json();
    } catch (err) {
        q = null;
    }
    if (!q) return "unknown";
    const jobs = [...(q.queue_running ?? []), ...(q.queue_pending ?? [])];
    rpRememberPrompts(jobs);
    if (promptId == null) {
        return jobs.some((j) => rpPromptWrites(j?.[2], scope)) ? "yes" : "no";
    }
    const job = jobs.find((j) => j?.[1] === promptId);
    // gone from the queue already (very short run) -> can't tell
    if (!job) return "unknown";
    return rpPromptWrites(job[2], scope) ? "yes" : "no";
}

// Console diagnostic: magikRPDiag(). A silent preview is almost always a
// scope that resolves to something no clip can match, and the scope is
// computed from two widgets on a node several hops away -- so print the
// whole chain rather than making the user guess which end is wrong.
globalThis.magikRPDiag = function magikRPDiag() {
    const out = [...RP_LIVE].map((live) => {
        const node = live.node;
        let src = null;
        try {
            src = node?.getInputNode?.(0) ?? null;
        } catch (err) {
            src = null;
        }
        let save = null;
        for (let hop = 0; src && hop < 4; hop++) {
            if (rpSavePrefix(src) !== undefined) { save = src; break; }
            try {
                src = src.getInputNode?.(0) ?? null;
            } catch (err) {
                src = null;
            }
        }
        return {
            node: node?.id,
            scope: rpScopeFolder(node),
            saveNode: save ? `${save.type}#${save.id}` : "(none found via path)",
            base_folder: save ? rpWidgetValue(save, "base_folder") : undefined,
            filename_prefix: save
                ? rpWidgetValue(save, "filename_prefix") : undefined,
            wired: save ? (save.inputs ?? [])
                .filter((s) => s.link != null && (s.widget || s.name))
                .map((s) => s.widget?.name ?? s.name) : [],
            verdicts: RP_RESULTS.map(
                (d) => `${rpVerdict(node, d).padEnd(7)} ${d.clip}`),
        };
    });
    console.log("[magik-rp] previews:", out,
                "| cached results:", RP_RESULTS.map((d) => d.clip));
    return out;
};

api.addEventListener("executed", ({ detail }) => {
    const d = detail?.output?.h3_result?.[0];
    if (!d?.clip) return;
    RP_RESULTS.push(d);
    if (RP_RESULTS.length > 20) RP_RESULTS.shift();
    tldbg("result event:", d.clip, "| live previews:",
          [...RP_LIVE].map((l) => l.describe()).join(", ") || "(none)");
    rpDeliver(d);
});

app.registerExtension({
    name: "magik.h3_apply_socket_order",
    // The VAEs lead the node (user preference 2026-08-20). They are
    // OPTIONAL server-side -- latent-grade pins never touch a VAE, so
    // promoting them to required would refuse perfectly valid graphs --
    // and ComfyUI always renders required sockets before optional ones.
    // So the order is set here, on the INSTANCE, at creation: socket
    // order is client-side data, links serialize against the instance's
    // own arrays, and the api prompt maps inputs by NAME. Existing saved
    // nodes keep their saved order (configure restores it after
    // onNodeCreated); only freshly added nodes are touched.
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "MAGIK_H3MCtxApplyPins") return;
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = onNodeCreated?.apply(this, arguments);
            try {
                const lead = ["video_vae", "audio_vae"];
                this.inputs.sort((a, b) =>
                    (lead.indexOf(a.name) + 1 || lead.length + 2)
                    - (lead.indexOf(b.name) + 1 || lead.length + 2));
            } catch (err) {
                console.error("[magik-h3] socket reorder failed:", err);
            }
            return result;
        };
    },
});

app.registerExtension({
    name: "magik.h3_mctx_result",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== RP_NODE) return;
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = onNodeCreated?.apply(this, arguments);
            try {
                buildResultPreview(this);
            } catch (err) {
                console.error("[magik-h3-result] widget build FAILED:",
                              err);
            }
            return result;
        };
        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            const r = onExecuted?.apply(this, arguments);
            // Fallback only: the module-level `executed` listener above is
            // the real delivery path (it sees every run, not just the open
            // workflow's). This still fires for ComfyUI's id-routed
            // delivery, so it must respect the same scope; _h3ShowResult
            // ignores a repeat of what is already on screen.
            // Strict, not permissive: this is precisely the id-routed
            // delivery that hands the OPEN workflow a payload belonging to
            // another copy with the same node ids. The module-level
            // listener has already dealt with the undecidable case.
            const d = message?.h3_result?.[0];
            if (d && rpVerdict(this, d) === "yes") this._h3ShowResult?.(d);
            return r;
        };
    },
});

function buildResultPreview(node) {
    let PAL = themePalette();

    const container = document.createElement("div");
    Object.assign(container.style, {
        display: "flex", flexDirection: "column", gap: "5px",
        font: "12px sans-serif", overflow: "hidden",
    });

    const video = document.createElement("video");
    video.playsInline = true;
    Object.assign(video.style, {
        width: "100%", flex: "1", minHeight: "0",
        objectFit: "contain", borderRadius: "4px", display: "none",
        background: "#000",
    });

    // The LIVE picture while a run this preview owns is sampling. H3 Live
    // Preview sends each step as a short clip on the take's own timeline
    // (`magik.h3.live`); KJNodes' Model Preview Override sends its own
    // picture (`kj_preview_override`: a JPEG, an animated WebP, or an MP4
    // when NVENC is available), tagged with ITS node id and painted on
    // that node by its own script. Listening here as well puts the
    // picture in the box the result will take over, so the two read as
    // one panel. Neither node in the graph -> no events -> nothing here
    // changes. Each step's clip replaces the last WITHOUT starting it
    // over (LiveClip keeps its place), and the bar drives it like a take.
    const liveClip = new LiveClip();
    const liveBox = document.createElement("div");
    Object.assign(liveBox.style, {
        width: "100%", flex: "1", minHeight: "0", display: "none",
        borderRadius: "4px", overflow: "hidden", background: "#000",
    });
    let liveOn = false;          // the live picture fills the preview
    let liveStep = null;         // {step, total} of the last frame
    function liveClear() {
        liveClip.clear();
        liveClip.el.remove();
        liveBox.style.display = "none";
        liveOn = false;
        liveStep = null;
        setBarMembers();
    }
    function liveShow(data) {
        // the result of the previous run gives way to the live picture,
        // its clip strip and buttons with it; stopClock() brings them
        // back if this run leaves no result
        video.pause();
        video.style.display = "none";
        strip.style.display = "none";
        btnRow.style.display = "none";
        if (liveClip.el.parentElement !== liveBox) liveBox.appendChild(liveClip.el);
        liveBox.style.display = "block";
        const first = !liveOn;
        liveOn = true;
        void liveClip.update(data).then(() => {
            if (first && liveOn) {
                setBarMembers();
                bar.play();
            }
        });
    }

    const strip = document.createElement("div");
    Object.assign(strip.style, {
        display: "none", gap: "4px", alignItems: "stretch",
    });

    const status = document.createElement("div");
    tlSelectable(status);
    Object.assign(status.style, {
        font: "11px sans-serif", color: PAL.sub,
        whiteSpace: "nowrap", overflow: "hidden",
        textOverflow: "ellipsis",
    });
    status.textContent = "run a generation to see its result here";

    const btnRow = document.createElement("div");
    Object.assign(btnRow.style,
        { display: "none", gap: "6px", alignItems: "center",
          justifyContent: "center" });
    const rpBtn = (label, title) => {
        const b = document.createElement("button");
        b.textContent = label;
        b.title = title;
        Object.assign(b.style, {
            background: PAL.rest, color: PAL.text,
            border: "1px solid " + PAL.edge, borderRadius: "4px",
            padding: "2px 8px", cursor: "pointer",
            // explicit line-height: the ✕ glyph renders taller than
            // latin text and would otherwise grow its button
            font: "11px/16px sans-serif",
        });
        return b;
    };
    const addTlBtn = rpBtn("+ add to timeline",
        "Insert this take into the Timeline node at its "
        + "lineage-derived position");
    // the accept action is green like the take it accepts
    Object.assign(addTlBtn.style, {
        background: "#2e7d4f", color: "#f0f6f1",
        borderColor: "#1f5c38",
    });
    const dismissBtn = rpBtn("dismiss",
        "Clear this result from the preview (the take stays on disk) "
        + "-- it will not come back when the workflow is opened again");
    const delBtn = rpBtn("✕ delete",
        "Delete this take (MP4 + sidecar) -- for rejected seeds");
    // destructive action wears red; dismiss stays neutral
    Object.assign(delBtn.style, {
        background: "#8c3432", color: "#f6efef",
        borderColor: "#6d2624",
    });
    btnRow.append(addTlBtn, delBtn, dismissBtn);

    const rpProgress = tlProgressBar();
    const dropRpProgress = tlOnProgress(() => RP_PREVIEW_NAME, rpProgress);
    const stage = document.createElement("div");
    Object.assign(stage.style, {
        display: "flex", flexDirection: "column", gap: "3px", flex: "1",
        minHeight: "0", background: "transparent",
    });
    // One bar under the picture, whatever it is: the take, or the live
    // picture while a run samples -- play / pause, frame steps, seek,
    // sound, loop and fullscreen, instead of the browser's controls drawn
    // over the bottom of the frame.
    const bar = tlPlayerBar({
        pal: () => PAL, loopKey: "result-preview", loop: true,
        fullscreen: () => stage,
    });
    stage.append(liveBox, video, bar.el);
    bar.attach(video);
    bar.attach(liveBox);
    stage.addEventListener("fullscreenchange", () => {
        stage.style.background = document.fullscreenElement === stage
            ? "#000" : "transparent";
    });
    // what the bar drives: the picture on screen
    function setBarMembers() {
        let list = [];
        if (liveOn) list = [liveClip];
        else if (current && video.getAttribute("src")) list = [video];
        bar.setMembers(list);
        bar.el.style.display = list.length ? "flex" : "none";
    }
    bar.el.style.display = "none";
    container.append(stage, strip, rpProgress.el, btnRow, status);
    TL_SPACE.set(node, { node, el: container, hoverOnly: true,
                         toggle: () => bar.toggle() });
    const widget = node.addDOMWidget("mctx_result", "div", container,
                                     { hideOnZoom: false });
    widget.serialize = false;
    widget.options.serialize = false;
    tlPanWithMiddleButton(container);
    tlNoSelect(container);
    tlWheelToCanvas(container);
    widget.computeLayoutSize = () => ({ minHeight: 220, minWidth: 240 });
    Object.defineProperty(widget, "width", {
        configurable: true, get: () => undefined, set: () => {},
    });

    let starts = [];
    let reqSeq = 0;
    let blockEls = [];
    // which clip is on screen: BLUE marking follows the playhead
    // (border swap + inset shadow, not background -- the green
    // identity of "this run" must survive being the active block)
    const RP_PLAY_BLUE = "#4a8fd4";
    video.addEventListener("timeupdate", () => {
        if (!blockEls.length || !starts.length) return;
        const f = video.currentTime * TL_FPS;
        let idx = 0;
        starts.forEach((s, k) => {
            if (f >= s - 0.5) idx = k;
        });
        blockEls.forEach((b, k) => {
            // inset shadow, not outline: outlines paint OUTSIDE the
            // element and the strip's edges clip them. The 1px border
            // flips to the same blue so no other edge color remains.
            b.style.boxShadow = k === idx
                ? "inset 0 0 0 2px " + RP_PLAY_BLUE : "none";
            b.style.borderColor = k === idx
                ? RP_PLAY_BLUE : (b._edgeColor ?? PAL.edge);
        });
    });
    function block(label, sub, k, isNew) {
        const b = document.createElement("div");
        Object.assign(b.style, {
            flex: "1", minWidth: "0", padding: "3px 7px",
            borderRadius: "4px", cursor: "pointer",
            overflow: "hidden",
            // the run's own take is green so the eye lands on it
            background: isNew ? "#2e7d4f" : PAL.rest,
            color: isNew ? "#f0f6f1" : PAL.text,
            border: "1px solid " + (isNew ? "#1f5c38" : PAL.edge),
        });
        // resting border color, restored when the playhead moves on
        b._edgeColor = isNew ? "#1f5c38" : PAL.edge;
        const nm = document.createElement("div");
        Object.assign(nm.style, {
            font: "600 11px sans-serif", whiteSpace: "nowrap",
            overflow: "hidden", textOverflow: "ellipsis",
        });
        nm.textContent = label.split("/").pop();
        nm.title = label;
        const s = document.createElement("div");
        Object.assign(s.style, {
            font: (isNew ? "bold " : "") + "10px sans-serif",
            opacity: isNew ? "0.9" : "0.65",
        });
        s.textContent = sub;
        b.append(nm, s);
        b.addEventListener("click", () => {
            if (video.src && starts[k] !== undefined) {
                bar.seek(starts[k] / TL_FPS);
                bar.play();
            }
        });
        return b;
    }

    let current = null;

    // ---- this take's own seam settings ------------------------------
    // A take is accepted or rejected on how its JOIN looks, so the
    // settings that decide how that join is built belong here, next to
    // the picture -- not only in the Timeline the take has not been
    // added to yet.
    //
    // Keyed by the clip to the RIGHT of the join, exactly as the
    // sequence line keys them, so handing them over is a lookup and not
    // a translation. In this browser's storage, not the workflow (see
    // RP_STORE_KEY); the map handed over is the part of it for the clips
    // on screen.
    function rpAllSeamOpts() {
        const seam = rpStore().seam;
        const out = {};
        const clips = String(current?.sequence || current?.clip || "")
            .split("\n").map((c) => c.trim()).filter(Boolean);
        for (const c of clips) {
            if (seam[c] && typeof seam[c] === "object") out[c] = seam[c];
        }
        return out;
    }
    function rpSeamOptsFor(clip) {
        return rpStore().seam[clip] || {};
    }
    function rpWriteSeamOpts(clip, own) {
        const s = rpStore();
        delete s.seam[clip];
        if (own && Object.keys(own).length) s.seam[clip] = own;
        rpStoreWrite(s);
    }
    function rpSetSeamOpt(clip, key, value) {
        const own = { ...rpSeamOptsFor(clip) };
        if (value === undefined || value === null) delete own[key];
        else own[key] = value;
        rpWriteSeamOpts(clip, own);
    }
    // Once a join exists in a Timeline too, THAT is where its settings
    // live -- editing a private copy here would show a repaired picture
    // the export knows nothing about. Matched on the PAIR of clips, so
    // a bridge take's tail join (whose right-hand clip is already in the
    // timeline, but next to something else) is correctly treated as a
    // different seam and stays local until the take is added.
    function rpOwnerJoin(clips, k) {
        if (k < 1) return null;
        for (const t of tlMatchesFor(clips[k])) {
            let i = -1;
            try {
                i = t.joinAt ? t.joinAt(clips[k - 1], clips[k]) : -1;
            } catch (err) {
                i = -1;
            }
            if (i >= 0) return { t, i };
        }
        return null;
    }
    function rpJoinOpts(clips, k) {
        const o = rpOwnerJoin(clips, k);
        if (!o) return rpSeamOptsFor(clips[k]);
        try {
            return o.t.seamOptsAt(o.i) || {};
        } catch (err) {
            return {};
        }
    }
    // The sequence the build is actually asked for: the same clips, with
    // each join's own settings written into the line. The server already
    // reads that section and resolves it against the base options
    // (preview_route._seam_plan), so this needs nothing new server-side
    // -- and it means the Result Preview and the export go through one
    // format, not two.
    // `far` (rpFarCuts) adds a neighbour's far edge to its line.
    function rpSequenceText(d, far) {
        const clips = d.sequence.split("\n");
        return clips.map((c, k) => c + (far?.[k] ?? "") +
            (k > 0 ? tlFormatSeamOpts(rpJoinOpts(clips, k)) : ""))
            .join("\n");
    }
    // The far edges of a take's neighbours, as the timeline plays them.
    // The take's record says where it JOINS each neighbour (the server
    // derives that side from it) but nothing about the rest of the cut, so
    // a neighbour used to play out to its file's far end -- the right half
    // of a 30 s clip split into short parts previewed as 25 s of context.
    // The owning timeline's other edge of that part is written into the
    // line instead: the part the take recorded, or the clip when it stands
    // in the cut once. No timeline holding it: the whole clip, as before.
    function rpFarCuts(d, clips, metas) {
        const far = clips.map(() => "");
        const ti = clips.indexOf(d.clip);
        const meta = ti >= 0 ? metas[ti] : null;
        if (!meta) return far;
        const span = (clip, side) => {
            const part = tlTakePart(meta, side)?.part ?? null;
            for (const t of tlMatchesFor(clip)) {
                const s = t.partSpan?.(clip, part);
                if (s) return s;
            }
            return null;
        };
        const ph = (k) => Number(metas[k]?.pinned_head_frames) || 0;
        // the parent it extends: that part's START (its end is the join)
        const ex = tlExtendParent(meta);
        if (ex && ti > 0 && metas[ti - 1]?.self_id === ex.id) {
            const s = span(clips[ti - 1], "after");
            if (s && s.enter > 0 && s.enter < ex.join - ph(ti - 1)) {
                far[ti - 1] = ` @ ${s.enter}`;
            }
        }
        // the clip it prepends into: that part's END (its start is the join)
        const pr = tlPrependChild(meta);
        if (pr && ti + 1 < clips.length && metas[ti + 1]?.self_id === pr.id) {
            const s = span(clips[ti + 1], "before");
            if (s && s.exit != null && s.exit > pr.join - ph(ti + 1)) {
                far[ti + 1] = ` @ ..${s.exit}`;
            }
        }
        return far;
    }
    // What this join inherits when it says nothing of its own: the
    // owning Timeline's setting, or the shared default when no Timeline
    // claims the folder -- which is also what the server would apply.
    function rpInherited(clip, key) {
        const base = rpFixOpts(clip);
        return base[key] !== undefined ? base[key] : TL_FIX_DEFAULTS[key];
    }

    // The dialog writes immediately, but the REBUILD waits for it to be
    // closed. Every control is its own decision and a build is seconds
    // of work, so rebuilding per toggle spends most of its time making
    // pictures of settings that were on their way somewhere else.
    // "Done", Escape and the backdrop all close through onClose, so
    // there is one place to catch it.
    let rpJoinDialogClose = null;
    let rpJoinDialogDirty = false;
    function rpCloseSeamDialog(rebuild) {
        if (!rpJoinDialogClose) return;
        // a new take is about to be rendered anyway; rebuilding for the
        // join that just left the screen would build the wrong thing
        if (!rebuild) rpJoinDialogDirty = false;
        rpJoinDialogClose();
    }
    function rpOpenSeamDialog(d, k, clips, metas) {
        rpCloseSeamDialog(true);
        const right = clips[k];
        const own = () => rpJoinOpts(clips, k);
        // one writer, so it cannot matter to any caller which store is
        // behind it
        const put = (key, v) => {
            const o = rpOwnerJoin(clips, k);
            if (o) o.t.setSeamOptAt(o.i, key, v);
            else rpSetSeamOpt(right, key, v);
            rpJoinDialogDirty = true;
        };
        const shared = !!rpOwnerJoin(clips, k);
        const entry = (i) => ({ clip: clips[i], gap: null, meta: metas[i],
                                enter: 0, exit: null });
        const name = (c) => c.split("/").pop();
        rpJoinDialogClose = tlSeamDialog({
            get: (key) => {
                const o = own();
                return o[key] !== undefined ? o[key]
                    : rpInherited(d.clip, key);
            },
            set: put,
            seams: null,
            scope: {
                title: "This Join's Seam Settings",
                sub: name(clips[k - 1]) + " → " + name(right)
                    + ".  The preview rebuilds as you change them, and "
                    + (shared
                        ? "this join is in the timeline already, so they "
                          + "are its settings you are changing."
                        : "they go with the take when it is added to the "
                          + "timeline.")
                    + "  Anything left as inherited follows the "
                    + "timeline's own settings.",
                applies: (key) => {
                    const cap = tlSeamCapability(entry(k - 1), entry(k));
                    return !cap || cap[TL_SEAM_NEEDS[key]] !== false;
                },
                own: (key) => own()[key] !== undefined,
                clear: (key) => put(key, undefined),
                clearAll: () => {
                    const o = rpOwnerJoin(clips, k);
                    if (o) o.t.clearSeamOptsAt(o.i);
                    else rpWriteSeamOpts(right, null);
                    rpJoinDialogDirty = true;
                },
                count: () => Object.keys(own()).length,
            },
            onClose: () => {
                rpJoinDialogClose = null;
                if (!rpJoinDialogDirty) return;
                rpJoinDialogDirty = false;
                rpRebuild();
            },
        });
    }
    // Rebuilding IS re-rendering: the strip's badges have to restate the
    // new counts anyway, and one path cannot disagree with itself. The
    // dismissal survives, because changing a setting is not a new take.
    function rpRebuild() {
        if (current) void render(current, { keep: true });
    }

    // `opts.play`: false when the take is only being RESTORED (the
    // workflow was opened or refreshed) -- shown paused at its start. A
    // take a Run just made starts playing by itself; a rebuild of the
    // take on screen (`keep`) plays on only if it was playing.
    async function render(d, opts) {
        PAL = themePalette();
        const play = opts?.play ?? (opts?.keep ? bar.wanted : true);
        current = d;
        const seq = ++reqSeq;
        blockEls = [];
        strip.replaceChildren();
        strip.style.display = "flex";
        if (!opts?.keep) {
            // the open dialog describes a join that is no longer on
            // screen, holding the clips it was opened with
            rpCloseSeamDialog(false);
        }
        updateActionBtns(); // owns btnRow visibility too
        video.style.display = "none";
        // the result arrives while the run is still finishing: the live
        // picture has served its purpose the moment there is a take
        liveClear();
        status.style.color = PAL.sub;
        status.textContent = "building preview…";

        // blocks + seam pill from the sidecars (order matches sequence)
        const clips = d.sequence.split("\n");
        const metas = await Promise.all(clips.map((c) => tlClipMeta(c)));
        if (seq !== reqSeq) return;
        clips.forEach((c, k) => {
            if (k > 0) {
                // pill = the RELATION; under it the MEASURED verdict
                // (latent step-diff at the boundary), which beats the
                // metadata one: coordinates lining up only means the
                // join is where it claims, not that motion flows
                // through it
                const s = tlDeriveSeam(metas[k - 1], metas[k]);
                const colors = { "seamless": TL_COLORS.seamless,
                                 "soft bump": TL_COLORS.cut,
                                 "hard cut": "#b3403c" };
                const wrap = document.createElement("div");
                Object.assign(wrap.style, {
                    display: "flex", flexDirection: "column",
                    alignItems: "center", alignSelf: "center",
                    gap: "2px",
                });
                // per-GAP relation + measured verdict: a bridge take
                // has two boundaries (head seam into it = extends its
                // parent; tail seam out of it = prepends into the
                // child), each with its own measurement
                let relText, gapSeam;
                if (d.relation === "bridges") {
                    const isHead = clips[k] === d.clip;
                    relText = isHead ? "extends" : "prepends";
                    gapSeam = isHead ? d.seam : d.seam2;
                } else {
                    relText = (d.relation === "extends" ||
                               d.relation === "prepends")
                        ? d.relation : "no link";
                    gapSeam = d.seam;
                }
                // relation label wears the clip bars' chrome, smaller —
                // and when the measured seam is SEAMLESS it turns the
                // same green as the "this run" block; the verdict text
                // below still carries the exact number
                const good = gapSeam?.verdict === "seamless";
                const pill = document.createElement("span");
                Object.assign(pill.style, {
                    padding: "1px 6px", borderRadius: "4px",
                    background: good ? "#2e7d4f" : PAL.rest,
                    color: good ? "#f0f6f1" : PAL.text,
                    border: "1px solid " + (good ? "#1f5c38" : PAL.edge),
                    font: "600 9px sans-serif", whiteSpace: "nowrap",
                });
                pill.textContent = relText;
                pill.title = s.note;
                if (gapSeam) {
                    const v = document.createElement("span");
                    Object.assign(v.style, {
                        font: "9px sans-serif", whiteSpace: "nowrap",
                        color: colors[gapSeam.verdict] ?? PAL.sub,
                    });
                    // where the worst point sat: at the join, or later,
                    // once the run had left the pinned window behind
                    const at = Number(gapSeam.at ?? 0);
                    const away = Math.abs(at) >= 0.05
                        ? ` @${at > 0 ? "+" : "−"}${Math.abs(at).toFixed(1)}s`
                        : "";
                    v.textContent =
                        `${gapSeam.ratio}x ${gapSeam.verdict}${away}`;
                    v.title = (gapSeam.kind === "cut"
                        ? "a jump cut in the delivered frames"
                        : gapSeam.kind === "burst"
                            ? "the run lurches away instead of "
                              + "continuing: sustained motion far above "
                              + "the rest of the clip"
                            : "worst motion break within ~1s of the "
                              + "generated↔pinned join, as a ratio of "
                              + "the clip's median motion")
                        + (away ? ` — ${Math.abs(at).toFixed(1)}s `
                            + `${at > 0 ? "after" : "before"} the start`
                            : "")
                        + (gapSeam.boundary != null
                            ? ` (at the join itself ${gapSeam.boundary}x)`
                            : "")
                        + (gapSeam.latent != null
                            ? ` (latent metric said ${gapSeam.latent}x)`
                            : "");
                    wrap.append(pill, v);
                } else {
                    wrap.append(pill);
                }
                // ⚙ = this join's own seam settings. It sits with the
                // seam it governs rather than in a corner of the widget,
                // because there can be two of them (a bridge take has a
                // head join and a tail join) and a single control could
                // not say which one it meant.
                const n = Object.keys(rpJoinOpts(clips, k)).length;
                const cog = document.createElement("button");
                cog.textContent = n ? `⚙ ${n}` : "⚙";
                Object.assign(cog.style, {
                    background: n ? TL_ROLE.extend.bg : "none",
                    color: n ? "#fff" : PAL.sub,
                    border: "1px solid " + (n ? "transparent" : PAL.edge),
                    borderRadius: "3px", padding: "0 4px",
                    font: "9px/13px sans-serif", cursor: "pointer",
                });
                cog.title = n
                    ? `This join has ${n} setting${n === 1 ? "" : "s"} of `
                      + "its own. The preview below is built with them, "
                      + "and they go with the take when it is added to "
                      + "the timeline."
                    : "Change how this join is repaired, and rebuild the "
                      + "preview to see it.";
                cog.addEventListener("click", (ev) => {
                    ev.stopPropagation();
                    rpOpenSeamDialog(d, k, clips, metas);
                });
                // withheld (SHOW_GUIDED) unless this join already has
                // settings of its own, or continues a clip that had no
                // sidecar (see tlPixelJoin)
                const pixel = tlPixelJoin(
                    { clip: clips[k - 1], gap: null, meta: metas[k - 1] },
                    { clip: clips[k], gap: null, meta: metas[k] });
                if (SHOW_GUIDED || n || pixel) wrap.appendChild(cog);
                strip.appendChild(wrap);
            }
            const role = clips.length === 1 ? "alone"
                : (c === d.clip ? "this run" : "lineage");
            const bEl = block(c, role, k, c === d.clip);
            blockEls.push(bEl);
            strip.appendChild(bEl);
        });

        const viewUrl = (filename, subfolder, type, v) => api.apiURL(
            `/view?filename=${encodeURIComponent(filename)}` +
            `&subfolder=${encodeURIComponent(subfolder)}` +
            `&type=${encodeURIComponent(type ?? "output")}` +
            `&v=${encodeURIComponent(v ?? "")}`);
        try {
            let src;
            if (rpPlaysAsIs(d)) {
                // the finished file itself; its size is the cache buster,
                // since a deleted take's name is reused by the next save
                const size = await serverFileSize(d.clip).catch(() => null);
                if (seq !== reqSeq) return;
                if (size === null) throw new Error(d.clip + " not found");
                const at = d.clip.lastIndexOf("/");
                src = viewUrl(d.clip.slice(at + 1),
                              at >= 0 ? d.clip.slice(0, at) : "", "output", size);
                starts = [0];
            } else {
                rpProgress.arm("preparing…");
                const resp = await api.fetchApi("/magik/h3/preview_cut", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        sequence: rpSequenceText(d, rpFarCuts(d, clips, metas)),
                        crf: rpCrf(d.clip),
                        base_folder: d.clip.includes("/")
                            ? d.clip.slice(0, d.clip.lastIndexOf("/")) : "",
                        preview_filename: RP_PREVIEW_NAME,
                        ...rpFixOpts(d.clip),
                    }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                const r = await resp.json();
                if (seq !== reqSeq) return;
                starts = r.starts;
                src = viewUrl(r.filename, r.subfolder, r.type, r.v);
            }
            video.src = src;
            video.style.display = "block";
            setBarMembers();
            bar.seek(0);
            if (play) bar.play();
            else bar.pause();
            // The strip already says who relates to whom and how well, so
            // the status line normally stays quiet. It does have to
            // resolve one apparent contradiction though: the seam pill
            // reports the RAW take (measured when it was generated) while
            // the video now plays with the repair applied, so a "soft
            // bump" pill can sit above a picture that looks clean.
            // counted over the JOINS on screen, not the store, so a
            // join whose settings live in the timeline still counts
            let tuned = 0;
            for (let k = 1; k < clips.length; k++) {
                if (Object.keys(rpJoinOpts(clips, k)).length) tuned++;
            }
            status.textContent = !d.parent
                ? `${d.clip.split("/").pop()} (no lineage in folder)`
                : (rpRepairsOn(d)
                    ? (tuned ? "This join has settings of its own." : "")
                    : (tuned
                        ? "Seam repair is switched off at this join."
                        : ""));
        } catch (err) {
            if (seq !== reqSeq) return;
            status.style.color = "#de5b5b";
            status.textContent = "preview failed: " +
                String(err?.message ?? err).slice(0, 120);
        } finally {
            // a superseded request must not clear the CURRENT build's
            // bar, so only the live one puts it away
            if (seq === reqSeq) rpProgress.hide();
        }
        node.graph?.setDirtyCanvas(true);
    }

    function applyRpChrome() {
        // addTlBtn's green and delBtn's red are theme-exempt; the
        // neutral dismiss button follows the palette
        dismissBtn.style.background = PAL.rest;
        dismissBtn.style.borderColor = PAL.edge;
        dismissBtn.style.color = PAL.text;
        status.style.color = PAL.sub;
    }
    // live theme following, same pattern as the Timeline: debounced
    // whole-palette compare (the var() strings alone never change)
    let rpThemeTimer = null;
    const rpThemeMO = new MutationObserver(() => {
        clearTimeout(rpThemeTimer);
        rpThemeTimer = setTimeout(() => {
            const next = themePalette();
            if (JSON.stringify(next) === JSON.stringify(PAL)) return;
            PAL = next;
            applyRpChrome();
            if (current) void render(current, { play: bar.wanted });
        }, 150);
    });
    for (const t of [document.documentElement, document.body]) {
        rpThemeMO.observe(t, { attributes: true,
            attributeFilter: ["class", "style", "data-theme"] });
    }
    // palette changes that arrive as injected or replaced stylesheets
    // never touch html/body attributes -- watch the head too. The
    // debounce + computed-palette compare make unrelated firings
    // (other extensions adding styles) no-ops.
    rpThemeMO.observe(document.head,
        { childList: true, subtree: true, characterData: true });

    // a running generation shows a live elapsed clock in the status
    // line until its result (or failure) takes the line over
    let runStartedAt = null;
    let runTimer = null;
    let runPromptId = null;
    // false when we joined a run already in progress: the elapsed time is
    // unknowable then, so don't invent one
    let runElapsedKnown = true;
    function runTick() {
        if (runStartedAt === null) return;
        status.style.color = PAL.sub;
        if (!runElapsedKnown) {
            status.textContent = "generation running…";
            return;
        }
        const s = Math.floor((Date.now() - runStartedAt) / 1000);
        status.textContent = "new generation running… " +
            Math.floor(s / 60) + ":" +
            String(s % 60).padStart(2, "0") +
            (liveStep && liveStep.total
                ? " · step " + liveStep.step + "/" + liveStep.total : "");
    }
    // a live frame is shown only for the run being timed: the event is
    // global, and another workflow's sampling must not paint here
    const onLivePreview = (e) => {
        const data = e?.detail;
        if (!data || runStartedAt === null) return;
        // only frames from the sampler of THIS preview's branch: a preview
        // on the refine branch shares the one event stream with the
        // generation branch's
        const prompt = RP_RUN_PROMPTS.get(runPromptId ?? RP_EXEC.promptId);
        if (rpFeedsScope(prompt, RP_EXEC.node,
                         rpScopeFolder(node)) === "no") {
            return;
        }
        if (typeof data.step === "number" && typeof data.total === "number") {
            liveStep = { step: data.step, total: data.total };
            runTick();
        }
        if (typeof data.image === "string" && data.image) liveShow(data);
    };
    function startClock(promptId, elapsedKnown) {
        runPromptId = promptId;
        runElapsedKnown = elapsedKnown;
        runStartedAt = Date.now();
        clearInterval(runTimer);
        runTimer = setInterval(runTick, 1000);
        runTick();
    }
    // The ownership probe is ASYNC, so a run can end before it answers.
    // Cancelling straight after queueing did exactly that: the interrupt
    // arrived first and cleared the (not yet started) clock, then the
    // probe resolved and started one for a run that was already over --
    // leaving "new generation running…" ticking forever.
    let pendingPromptId = null;
    const onRunStart = (e) => {
        const id = e?.detail?.prompt_id ?? null;
        pendingPromptId = id;
        // The event is global. Ask the queue whether that job actually
        // writes where this preview is watching; only stay quiet on a
        // definite "no", so an unanswerable case behaves as before.
        void rpQueueOwns(rpScopeFolder(node), id).then((owns) => {
            if (pendingPromptId !== id) return;   // ended while we asked
            pendingPromptId = null;
            if (owns === "no") return;
            startClock(id, true);
        });
    };
    function stopClock() {
        runPromptId = null;
        pendingPromptId = null;
        runStartedAt = null;
        clearInterval(runTimer);
        runTimer = null;
        // the result's own render overwrites the line; failures and
        // interrupts just stop the clock
        if (status.textContent.startsWith("new generation running") ||
            status.textContent.startsWith("generation running")) {
            status.textContent = "";
        }
        // the live picture goes with the run; the previous result comes
        // back until (and unless) a new one renders over it
        if (liveOn || liveClip.mode) {
            liveClear();
            if (video.getAttribute("src")) video.style.display = "block";
            if (current) strip.style.display = "flex";
            updateActionBtns();
        }
    }
    const onRunEnd = (e) => {
        const id = e?.detail?.prompt_id ?? null;
        // only the run being timed may stop its own clock -- another
        // workflow finishing says nothing about this one. A run whose
        // probe is still in flight counts as the one being timed.
        const timed = runPromptId ?? pendingPromptId;
        if (timed != null && id != null && id !== timed) return;
        stopClock();
    };
    // Backstop for every cancel path that emits no interrupt at all --
    // clearing the queue, or deleting a job that had not started. The
    // status payload carries pending + running, so zero means there is
    // nothing left that could be our run, whatever events did or did not
    // fire.
    const onQueueStatus = (e) => {
        const left = e?.detail?.exec_info?.queue_remaining;
        if (left === 0 && (runStartedAt !== null || pendingPromptId !== null)) {
            stopClock();
        }
    };
    api.addEventListener("execution_start", onRunStart);
    api.addEventListener("execution_success", onRunEnd);
    api.addEventListener("execution_error", onRunEnd);
    api.addEventListener("execution_interrupted", onRunEnd);
    api.addEventListener("status", onQueueStatus);
    api.addEventListener("kj_preview_override", onLivePreview);
    api.addEventListener("magik.h3.live", onLivePreview);

    // The Result Preview plays the take with the SAME seam repair the
    // export will apply, taken from the Timeline that owns this folder.
    // Otherwise you would accept or reject a take on the strength of a
    // picture that is not the one you are going to ship.
    //
    // No Timeline in the graph -> send nothing, and the server's own
    // defaults apply. There is no export in that case either, so there
    // is nothing for it to disagree with.
    function rpFixOpts(clip) {
        const t = tlMatchesFor(clip).find((x) => x.fixOpts);
        try {
            return t ? t.fixOpts() : {};
        } catch (err) {
            return {};
        }
    }
    // The owning timeline's quality, for the same reason as its repair
    // settings: the Result Preview should build what the export will.
    // 23 when no timeline claims the clip -- the widget's own default.
    function rpCrf(clip) {
        const t = tlMatchesFor(clip).find((x) => x.crf);
        try {
            return t ? Number(t.crf()) || 23 : 23;
        } catch (err) {
            return 23;
        }
    }
    // Is ANY join in this preview being repaired? Resolved per join, the
    // same way the build resolves it: a per-seam override can switch
    // both repairs off at the only join there is, and the status line
    // must not then claim the picture has been repaired.
    function rpRepairsOn(d) {
        const clips = String(d?.sequence ?? "").split("\n");
        for (let k = 1; k < clips.length; k++) {
            const own = rpJoinOpts(clips, k);
            const on = (key) => own[key] !== undefined
                ? own[key] : rpInherited(d.clip, key);
            if (on("level_lock") || on("crossfade")) return true;
        }
        return false;
    }

    function tlMatchesFor(clip) {
        const folderOf = clip.includes("/")
            ? clip.slice(0, clip.lastIndexOf("/")) : "";
        return [...TL_REGISTRY.values()].filter((t) => {
            const f = t.folder();
            return !f || f === folderOf;
        });
    }
    // The decision taken on a take (added, or dismissed) is kept BY CLIP
    // in this browser's storage (see RP_STORE_KEY), so it survives a
    // reload, a workflow switch and the restore of the same result: the
    // same take never asks twice. A new take is a new decision. A dismissal
    // is recorded as such (RP_DISMISSED): a dismissed take is not shown
    // again when the workflow opens, an added one is.
    const decided = () => !!current && !!rpStore().decided[current.clip];
    function decide(how = 1) {
        if (!current?.clip) return;
        const s = rpStore();
        delete s.decided[current.clip];
        s.decided[current.clip] = how;
        rpStoreWrite(s);
    }
    // an empty preview, saying why: after a delete or a dismiss
    function clearView(text) {
        current = null;
        ++reqSeq; // a build still in flight must not bring it back
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.style.display = "none";
        setBarMembers();
        strip.replaceChildren();
        strip.style.display = "none";
        btnRow.style.display = "none";
        rpCloseSeamDialog(false);
        status.style.color = PAL.sub;
        status.textContent = text;
    }
    function updateActionBtns() {
        // a decided take asks nothing more; a take that already sits in
        // a timeline is neither addable nor safe to delete from here; a
        // rendered cut is the final product, not a take for a timeline
        const open = !!current && !decided();
        const inTl = open && [...TL_REGISTRY.values()]
            .some((t) => t.has?.(current.clip));
        const canAdd = open && !inTl && current.render !== "joint" &&
            tlMatchesFor(current.clip).length > 0;
        const canDel = open && !inTl;
        addTlBtn.style.display = canAdd ? "" : "none";
        delBtn.style.display = canDel ? "" : "none";
        // dismiss clears whatever is on screen, decided or not -- an
        // added take (or one decided before dismissals were told apart)
        // would otherwise come back on every open with no way to clear it.
        // Not over the live picture: that result is not on screen
        btnRow.style.display = current && !liveOn ? "flex" : "none";
    }
    // timelines register/unregister (and their sequences change) as
    // the user works; re-check on hover so the row is honest at the
    // moment it is looked at. On the CONTAINER, not the row: a hidden
    // row gets no mouse events, and it must be able to come back when
    // its take leaves a timeline again
    container.addEventListener("mouseenter", updateActionBtns);
    addTlBtn.addEventListener("click", async () => {
        if (!current) return;
        const match = tlMatchesFor(current.clip);
        if (!match.length) {
            updateActionBtns();
            return;
        }
        // the settings this take was judged under travel with it, so
        // the timeline builds the join that was approved here
        const own = rpAllSeamOpts();
        for (const t of match) {
            status.textContent = await t.offer(current.clip, own);
        }
        // the timeline's own refresh is async, so has() still answers
        // with the OLD sequence here -- but the offer just succeeded,
        // so the take is in a timeline now: hide directly, and remember
        // the decision so they stay down for this take (dismiss stays)
        decide();
        addTlBtn.style.display = "none";
        delBtn.style.display = "none";
    });
    dismissBtn.addEventListener("click", () => {
        // clear the result, not just the buttons: a take left on screen
        // turns up again on every reopen with nothing saying which run it
        // was. Sticky for this take (see RP_DISMISSED); the file stays.
        if (!current?.clip) return;
        const gone = current.clip;
        decide(RP_DISMISSED);
        rpMarkCleared(rpScopeFolder(node), current);
        clearView("dismissed " + gone.split("/").pop());
    });
    delBtn.addEventListener("click", async () => {
        if (!current) return;
        // tlAskChoice, never window.confirm: the load dialog's own
        // header documents that confirm "is not implemented at all in
        // some hosts", where this used to throw and silently delete
        // nothing
        const go = await tlAskChoice({
            title: "Delete take?",
            message: `${current.clip} -- its sidecar, recorded references `
                + `and conditioning cache go with it.`,
            yes: "Delete",
            no: "Keep",
        });
        if (!go) return;
        try {
            const resp = await api.fetchApi("/magik/h3/delete_take", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ path: current.clip }),
            });
            if (!resp.ok) throw new Error(await resp.text());
            const gone = current.clip;
            // module caches would otherwise serve a ghost if the save
            // counter reuses the name
            tlMetaCache.delete(gone);
            tlFramesCache.delete(gone);
            for (const t of TL_REGISTRY.values()) t.forget(gone);
            // a refresh must not bring the take before it up instead
            rpMarkCleared(rpScopeFolder(node), current);
            clearView("deleted " + gone);
        } catch (err) {
            status.style.color = "#de5b5b";
            status.textContent = "delete failed: " +
                String(err?.message ?? err).slice(0, 120);
        }
    });

    let lastShownKey = null;
    let lastShownAt = 0;
    // opts.play === false: restored on open, shown paused (see render)
    node._h3ShowResult = (d, opts = {}) => {
        // Both delivery paths can land the same payload in the same tick;
        // re-rendering would restart the preview build and the video for
        // nothing. Only collapse near-simultaneous repeats: an identical
        // payload arriving later is a genuine re-run, since the save
        // counter reuses a filename once that take has been deleted.
        const key = JSON.stringify(d);
        const now = Date.now();
        if (key === lastShownKey && now - lastShownAt < 2000) return;
        lastShownKey = key;
        lastShownAt = now;
        void render(d, opts);
    };

    // Pick up a run that finished while this workflow was in the
    // background: its `executed` event never reached this node (the node
    // wasn't in the open graph) and ComfyUI's own output store was wiped
    // by the workflow switch, so RP_RESULTS is the only surviving copy.
    // A cached payload may name clips deleted since -- deleting a rejected
    // take is routine, and the preview build would fail with a "clip not
    // found" error for something the user did on purpose. Check first and
    // say it plainly instead.
    async function restoreResult(d) {
        if (!d?.clip || rpDismissed(d.clip)
                || rpClearedHides(rpScopeFolder(node), d)) return;
        const clips = String(d.sequence || d.clip)
            .split("\n").map((c) => c.trim()).filter(Boolean);
        const sizes = await Promise.all(
            clips.map((c) => serverFileSize(c).catch(() => null)));
        const missing = clips.filter((c, i) => sizes[i] === null);
        if (!missing.length) {
            node._h3ShowResult(d, { play: false });
            return;
        }
        if (missing.includes(d.clip)) {
            // the take itself is gone: nothing left to show
            status.style.color = PAL.sub;
            status.textContent =
                d.clip.split("/").pop() + " was deleted";
            tldbg("result preview: take", d.clip, "no longer exists");
            return;
        }
        // only a lineage neighbour went away -- still show the take alone
        tldbg("result preview: lineage clip(s) gone:", missing.join(", "));
        node._h3ShowResult({
            ...d, parent: null, parent2: null, relation: "",
            sequence: d.clip, seam: null, seam2: null,
        }, { play: false });
    }

    // true when this session holds a result for this preview
    function adoptCachedResult() {
        if (rpScopeFolder(node) === null) return false; // can't tell whose
        // newest first, matched by the same rule that gates live events
        for (let i = RP_RESULTS.length - 1; i >= 0; i--) {
            if (rpAccepts(node, RP_RESULTS[i])) {
                void restoreResult(RP_RESULTS[i]);
                return true;
            }
        }
        return false;
    }
    // Nothing from this session: the newest take this preview's Save
    // node writes, judged by the server exactly as a run would have
    // judged it (nodes_result.latest_result). Nothing is stored, so
    // opening the workflow again asks again.
    async function adoptLatestResult() {
        const scope = rpScopeFolder(node);
        if (!scope) return;
        let d = null;
        try {
            const resp = await api.fetchApi("/magik/h3/latest_result", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ prefix: scope }),
            });
            if (resp.ok) d = (await resp.json())?.result ?? null;
        } catch (err) {
            tldbg("result preview: latest result unavailable:", err);
        }
        // a run may have delivered its own result while this was asked.
        // The newest take dismissed, or no newer than what this preview
        // was last cleared of (rpClearedHides): show nothing, never an
        // older take
        if (!d?.clip || current || !node.graph || rpDismissed(d.clip)
                || rpClearedHides(scope, d)) return;
        node._h3ShowResult(d, { play: false });
    }
    // Workflows saved before the preview stopped keeping anything in them
    // carry the decision and the seam tuning as node properties: carried
    // into storage once, never removed from the node (see RP_STORE_KEY).
    // What storage already has wins. (Their old `h3_live_preview` is
    // ignored: the live picture has no switch.)
    function adoptOldProperties(p) {
        if (!p) return;
        const s = rpStore();
        let changed = false;
        if (typeof p.h3_decided === "string" && p.h3_decided
                && !s.decided[p.h3_decided]) {
            s.decided[p.h3_decided] = 1;
            changed = true;
        }
        if (p.h3_seam_opts && typeof p.h3_seam_opts === "object") {
            for (const [c, o] of Object.entries(p.h3_seam_opts)) {
                if (!s.seam[c] && o && typeof o === "object") {
                    s.seam[c] = o;
                    changed = true;
                }
            }
        }
        if (changed) rpStoreWrite(s);
    }

    const live = {
        alive: () => !!node.graph,
        describe: () => `#${node.id} watches ${rpScopeFolder(node) ?? "(any)"}`,
        accepts: (d) => rpAccepts(node, d),
        verdict: (d) => rpVerdict(node, d),
        show: (d) => node._h3ShowResult(d),
        node,
    };
    RP_LIVE.add(live);

    const onConfigure = node.onConfigure;
    node.onConfigure = function () {
        const r = onConfigure?.apply(this, arguments);
        // Deferred as a whole: links aren't wired up yet during configure,
        // so the scope can't be read until the graph settles.
        setTimeout(() => {
            // An `h3_result` a workflow saved before is NOT shown: it is
            // whatever that file last showed, possibly on another machine.
            // This session's own result wins, else the newest take on disk.
            adoptOldProperties(this.properties);
            if (!adoptCachedResult()) void adoptLatestResult();
            // Joining a run that is already in flight: the start event
            // fired before this node existed, so ask the queue instead.
            void rpQueueOwns(rpScopeFolder(this), null).then((owns) => {
                if (owns === "yes" && runStartedAt === null) {
                    startClock(null, false);
                }
            });
        }, 0);
        return r;
    };
    const onRemoved = node.onRemoved;
    node.onRemoved = function () {
        RP_LIVE.delete(live);
        rpThemeMO.disconnect();
        clearInterval(runTimer);
        api.removeEventListener("execution_start", onRunStart);
        api.removeEventListener("execution_success", onRunEnd);
        api.removeEventListener("execution_error", onRunEnd);
        api.removeEventListener("execution_interrupted", onRunEnd);
        api.removeEventListener("status", onQueueStatus);
        api.removeEventListener("kj_preview_override", onLivePreview);
        api.removeEventListener("magik.h3.live", onLivePreview);
        liveClear();
        bar.destroy();
        if (TL_SPACE.get(node)?.hoverOnly) TL_SPACE.delete(node);
        dropRpProgress();
        video.pause();
        video.removeAttribute("src");
        video.load();
        return onRemoved?.apply(this, arguments);
    };
}
