// Magik Timeline -- replaying a take's stored settings into the current
// graph, plus the node/value text helpers the restore report and the
// load-settings dialog share (extracted from h3_mctx_ui.js, code
// unchanged). Ported from comfyui-obvpm-timeline v0.1.4 (GPL-3.0);
// identity map: docs/MAGIK_PORT.md
import { app } from "../../scripts/app.js";
import { tldbg } from "./h3_debug.js";

// ============ restoring settings from a clip's stored workflow =========
// A take's sidecar carries the workflow that made it (h3/mctx.py blobs).
// "Restore" replays part of it into the CURRENT graph: widget values and
// bypass/mute state, for top-level nodes inside groups whose title
// matches the keyword. Deliberately narrow -- nothing is created, moved,
// rewired, or deleted, so the worst case is undoable by hand.
export const TL_NODE = "MAGIK_H3Timeline";
export const RP_NODE_TYPE = "MAGIK_H3ResultPreview";
// LGraphNode modes, for saying what a bypass change actually is
export const TL_MODE = { 0: "active", 2: "muted", 4: "bypassed" };
// Group membership is NOT stored in a workflow. litegraph recomputes it
// geometrically (LGraphGroup.recomputeInsideNodes): a node belongs to a
// group when its bounding rect's CENTRE is inside the group. The saved
// pos/size are enough to redo that here.
export const TL_TITLE_H = 30;   // LiteGraph.NODE_TITLE_HEIGHT

export function tlNodeCentre(n) {
    const [x, y] = n.pos ?? [0, 0];
    const [w, h] = n.size ?? [0, 0];
    if (n.flags?.collapsed) return [x + 40, y - TL_TITLE_H / 2];
    // boundingRect spans the title bar above pos, so the centre sits
    // half a title height higher than the body's centre
    return [x + w / 2, y + h / 2 - TL_TITLE_H / 2];
}

export function tlInside(bounding, centre) {
    const [bx, by, bw, bh] = bounding ?? [];
    if (bx == null) return false;
    return centre[0] >= bx && centre[0] <= bx + bw
        && centre[1] >= by && centre[1] <= by + bh;
}

// "engine, sampler" -> matches a group titled "H3 Engine Options"
export function tlGroupMatcher(keyword) {
    const terms = String(keyword ?? "").split(",")
        .map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!terms.length) return null;          // empty means restore nothing
    return (title) => {
        const t = String(title ?? "").toLowerCase();
        return terms.some((term) => t.includes(term));
    };
}

// Saved widget values by NAME. Newer frontends serialize
// widgets_values_named alongside the positional array; falling back to
// positions is only safe when the widget count still agrees, since a
// node that gained an input since the take was saved would smear every
// value one slot over (exactly what base_folder did to saved workflows).
export function tlSavedValues(saved, liveNode) {
    const widgets = liveNode.widgets ?? [];
    // A node with NO widgets has nothing to restore, which is not the
    // same as a node whose layout drifted. Subgraph instances are
    // usually like this -- they serialize without `widgets_values` at
    // all -- and reporting them as "its widgets changed" was wrong.
    // Returning an empty map still lets the bypass/mute state through.
    if (!widgets.length) return { values: {}, by: "none" };
    const named = saved.widgets_values_named;
    if (named && typeof named === "object" && !Array.isArray(named)) {
        return { values: named, by: "name" };
    }
    const arr = saved.widgets_values;
    if (!Array.isArray(arr) || arr.length !== widgets.length) return null;
    const values = {};
    widgets.forEach((w, i) => { values[w.name] = arr[i]; });
    return { values, by: "position" };
}

// `apply` false makes this a DRY RUN: it reports exactly what would
// change without touching anything. The confirm dialog is built from a
// dry run and the real pass repeats the same computation, so the dialog
// can never describe something other than what happens.
export function tlApplyValues(liveNode, saved, report, apply, only) {
    const got = tlSavedValues(saved, liveNode);
    if (!got) {
        report.skipped.push(`${tlNodeName(liveNode)} — its widgets `
            + `changed since the take was saved`);
        return false;
    }
    let touched = false;
    // A node that knows its own settings better than its raw widgets --
    // Value Presets (comfyui-obvpm) answers per field and per preset,
    // with the schema and presets rows unticked by default -- is asked
    // for its rows, and applies the ticked ones itself.
    if (typeof liveNode.obvpmRestoreRows === "function"
            && typeof liveNode.obvpmRestoreApply === "function") {
        let rows = [];
        try {
            rows = liveNode.obvpmRestoreRows(got.values) ?? [];
        } catch (err) {
            tldbg("restore: obvpmRestoreRows threw", liveNode.type, err);
            report.skipped.push(`${tlNodeName(liveNode)} — could not `
                + `compare its settings (see the console)`);
            rows = null;
        }
        if (rows) {
            const picked = new Set();
            for (const row of rows) {
                const key = `${liveNode.id}::${row.key}`;
                if (only && !only.has(key)) continue;
                touched = true;
                picked.add(row.key);
                report.changes.push({ id: liveNode.id, type: liveNode.type,
                                      name: tlNodeName(liveNode), key: key,
                                      what: row.what, from: row.from,
                                      to: row.to, checked: row.checked !== false,
                                      details: row.details ?? null });
            }
            if (apply && picked.size) {
                try {
                    liveNode.obvpmRestoreApply(got.values, picked);
                } catch (err) {
                    tldbg("restore: obvpmRestoreApply threw", liveNode.type, err);
                }
            }
        }
        return tlApplyMode(liveNode, saved, report, apply, only) || touched;
    }
    for (const w of liveNode.widgets ?? []) {
        if (!(w.name in got.values)) continue;
        const v = got.values[w.name];
        if (v === undefined) continue;
        // A wired widget's value is dead -- the wire supplies it at run
        // time, so writing here would only mislead.
        const wired = (liveNode.inputs ?? []).some(
            (s) => (s.widget?.name === w.name || s.name === w.name)
                   && s.link != null);
        if (wired) continue;
        // A combo whose option list has moved on must not be forced to a
        // value it no longer offers.
        const opts = w.options?.values;
        if (Array.isArray(opts) && opts.length && !opts.includes(v)) {
            report.skipped.push(`${tlNodeName(liveNode)} — `
                + `${tlWidgetLabel(liveNode, w)}`
                + `: "${v}" is no longer an option`);
            continue;
        }
        if (tlSameValue(w.value, v)) continue;
        // `only` is the dialog's selection. A row the user unticked is
        // not a change at all: not applied, not counted, not listed.
        const key = `${liveNode.id}::${w.name}`;
        if (only && !only.has(key)) continue;
        touched = true;
        // recorded on every pass, so the dialog lists exactly the
        // changes the apply will make
        report.changes.push({ id: liveNode.id, type: liveNode.type,
                              name: tlNodeName(liveNode), key: key,
                              what: tlWidgetLabel(liveNode, w),
                              from: w.value, to: v });
        if (!apply) continue;
        w.value = v;
        try {
            w.callback?.(v, app.canvas, liveNode);
        } catch (err) {
            tldbg("restore: widget callback threw", liveNode.type, w.name, err);
        }
    }
    return tlApplyMode(liveNode, saved, report, apply, only) || touched;
}

// bypass / mute / always -- explicitly requested, and it is just a
// number on the node (0 always, 2 never/mute, 4 bypass)
export function tlApplyMode(liveNode, saved, report, apply, only) {
    const modeKey = `${liveNode.id}::__mode__`;
    if (typeof saved.mode !== "number" || saved.mode === liveNode.mode
            || (only && !only.has(modeKey))) return false;
    report.changes.push({ id: liveNode.id, type: liveNode.type,
                          name: tlNodeName(liveNode), key: modeKey,
                          what: "node state",
                          from: TL_MODE[liveNode.mode] ?? liveNode.mode,
                          to: TL_MODE[saved.mode] ?? saved.mode });
    if (apply) liveNode.mode = saved.mode;
    return true;
}

// A group's rect, live object or serialized -- Rectangle is indexable.
export function tlGroupBounds(g) {
    return g?.bounding ?? g?._bounding ?? null;
}

// A live node's centre. litegraph already maintains boundingRect (which
// includes the title bar); only fall back to the saved-shape geometry
// when it is absent.
export function tlLiveCentre(node) {
    const r = node?.boundingRect;
    if (r && r.length >= 4) return [r[0] + r[2] / 2, r[1] + r[3] / 2];
    return tlNodeCentre(node);
}

// The whole restore, as data: which live nodes would be touched and why
// not, so the caller can report instead of silently doing nothing.
//
// Groups and membership come from the CURRENT graph, never the saved
// one: the keyword is typed against the group titles on screen, and
// "the nodes in this group" means the ones in it now. The saved
// workflow is only a value SOURCE, looked up per node id. A group
// renamed, moved, or grown since the take was saved therefore behaves
// the way it looks, and a node dragged into the group since is included.
export function tlPlanRestore(wf, rootGraph, keyword, selfId, apply, skipWords,
                       only) {
    const report = { groups: [], applied: [], skipped: [],
                     missing: [], changes: [] };
    const match = tlGroupMatcher(keyword);
    if (!match) return { ...report, reason: "no keyword" };
    // opt-out by node title: a node tagged [skip] keeps what it has,
    // even sitting inside a matching group
    const skip = tlGroupMatcher(skipWords);

    const groups = (rootGraph?.groups ?? rootGraph?._groups ?? [])
        .filter((g) => match(g.title));
    report.groups = groups.map((g) => g.title);
    if (!groups.length) {
        return { ...report, reason: "no group title matched" };
    }
    const saved = new Map(
        (wf?.nodes ?? []).map((n) => [String(n.id), n]));

    // Top level only: rootGraph's own node list, so a subgraph's
    // interior is never reached even if its instance sits in the group.
    for (const node of rootGraph?.nodes ?? rootGraph?._nodes ?? []) {
        const centre = tlLiveCentre(node);
        if (!groups.some((g) => tlInside(tlGroupBounds(g), centre))) continue;
        // Result previews carry a run's payload and its scope; replaying
        // an old one would make a preview claim a clip it never made.
        if (node.type === RP_NODE_TYPE) continue;
        // The timeline restores only its own pin options, below.
        if (node.type === TL_NODE) continue;
        if (String(node.id) === String(selfId)) continue;
        if (skip && skip(tlNodeName(node))) {
            report.skipped.push(`${tlNodeName(node)} — skipped by name`);
            continue;
        }
        const from = saved.get(String(node.id));
        if (!from) {
            report.missing.push(`${tlNodeName(node)} — not in the take`);
            continue;
        }
        if (from.type !== node.type) {
            report.skipped.push(`${tlNodeName(node)} — is a `
                + `${node.type} now, was a ${from.type}`);
            continue;
        }
        if (tlApplyValues(node, from, report, apply, only)) {
            report.applied.push(tlNodeName(node));
        }
    }
    return report;
}

// ---- node and value text, shared with the load-settings dialog ---------

export function tlValueText(v) {
    if (v === undefined) return "(unset)";
    if (v === null) return "null";
    if (typeof v === "string") return v === "" ? '""' : v;
    try {
        return JSON.stringify(v);
    } catch (err) {
        return String(v);
    }
}

// What the user calls this node: exactly the title on the canvas.
export function tlNodeName(node) {
    return node?.title || node?.type || "node";
}

// What the node CALLS this setting. Widget `name` is the wire-level key
// and is often meaningless to a reader: a promoted subgraph widget is
// `value`, `value_1`, `value_2`. The readable name lives either on the
// widget itself or -- for promoted subgraph widgets -- on the matching
// INPUT SLOT's label, which is where the rename is actually stored
// (`value` -> "prompt", `value_4` -> "turbo_strength").
export function tlWidgetLabel(node, w) {
    if (w?.label) return w.label;
    if (w?.options?.label) return w.options.label;
    const slot = (node?.inputs ?? []).find(
        (s) => s.widget && (s.widget.name === w?.name || s.name === w?.name));
    // slot.name is the same wire-level key, so only a real label counts
    return slot?.label || slot?.localized_name || w?.name || "";
}

// Values are not always primitives: rgthree's Power Lora Loader keeps
// objects on its widgets, and `!==` on two structurally identical
// objects is always true -- which listed every such widget as "changed"
// and showed an identical before and after. Compare by content.
export function tlSameValue(a, b) {
    if (a === b) return true;
    if (a === null || b === null) return false;
    if (typeof a !== "object" || typeof b !== "object") return false;
    try {
        return JSON.stringify(a) === JSON.stringify(b);
    } catch (err) {
        return false;   // cyclic or otherwise unserialisable: assume differing
    }
}