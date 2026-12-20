// Magik Timeline -- resolving a wire-driven widget's value: a widget
// whose socket is connected is DEAD (the real value arrives at run time
// from upstream), so FOLLOW THE WIRE. Self-contained: extracted from
// h3_mctx_ui.js, code moved verbatim. Ported from
// comfyui-obvpm-timeline v0.1.4 (GPL-3.0); identity map:
// docs/MAGIK_PORT.md. Refactor plan: docs/MAGIK_FRONTEND_REFACTOR.md
// ---- resolving a wire-driven widget --------------------------------
// A widget's value is DEAD once its socket is connected: the real value
// arrives at execution time from upstream and never lands on the widget.
// Reading it anyway yields a stale default -- h3_r2v_new.json stores
// base_folder "h3" on a save node whose base_folder is actually fed from
// a PrimitiveString inside a subgraph. So FOLLOW THE WIRE instead, and
// only report "unknown" when the far end genuinely can't be read.
export const RP_HOPS = 8;

function rpLinkById(graph, id) {
    const links = graph?.links;
    if (!links || id == null) return null;
    // an object at the root, a Map inside a subgraph
    return typeof links.get === "function" ? links.get(id) : links[id];
}

// What feeds `node`'s input slot, as a literal string. null = can't tell.
// A subgraph's INPUT boundary. An inner link whose origin is the
// boundary carries a value from OUTSIDE the subgraph, so resolving it
// means popping back OUT to that slot on the instance node -- which is
// commonly a promoted widget (magik_timeline_r2v_test_import.json drives
// base_folder exactly that way: instance widget -> boundary ->
// PrimitiveString -> subgraph output). Descending alone is not enough;
// without this every trace dies the moment it reaches a promoted input,
// and a dead trace reads as "scope unknown", which is permissive.
const RP_IN_BOUNDARY = -10;

function rpIsInputBoundary(graph, id) {
    if (id === RP_IN_BOUNDARY) return true;
    const b = graph?.inputNode;
    return !!b && b.id === id;
}

// `ctx` is the instance node we descended through, plus ITS ctx, so a
// pop-out can itself pop out again from a nested subgraph.
function rpResolveInput(node, slot, hops, ctx) {
    if (!node || hops <= 0 || slot?.link == null) return null;
    const link = rpLinkById(node.graph, slot.link);
    if (!link) return null;
    if (rpIsInputBoundary(node.graph, link.origin_id)) {
        return ctx
            ? rpResolveSlot(ctx.node, link.origin_slot, hops - 1, ctx.parent)
            : null;
    }
    const from = node.graph?.getNodeById?.(link.origin_id);
    return from ? rpResolveOutput(from, link.origin_slot, hops - 1, ctx) : null;
}

// What arrives at `node`'s input slot `index`: the wire when one is
// connected, otherwise the widget that backs the slot. Matched by NAME,
// never by position -- only the widget-backed slots carry widgets, so
// slot index and widget index do not correspond (slot 12 of the test
// workflow's subgraph is widget 4).
function rpResolveSlot(node, index, hops, ctx) {
    const slot = node?.inputs?.[index];
    if (!slot) return null;
    if (slot.link != null) return rpResolveInput(node, slot, hops, ctx);
    const name = slot.widget?.name ?? slot.name;
    const w = node.widgets?.find((x) => x.name === name);
    if (!w || w.value == null) return null;
    return typeof w.value === "string" ? w.value : String(w.value);
}

// What `node` emits on an output slot, as a literal string.
function rpResolveOutput(node, slotIndex, hops, ctx) {
    if (!node || hops <= 0) return null;

    // A subgraph instance: descend to whatever drives that output. Two
    // shapes are accepted because this part of litegraph keeps moving --
    // SubgraphOutput.getLinks(), else the -20 boundary node's slots.
    const sub = node.subgraph;
    if (sub) {
        const out = sub.outputs?.[slotIndex];
        const viaSlot = out?.getLinks?.()?.[0];
        const boundary = sub.outputNode;
        const viaBoundary = viaSlot
            ? null : rpLinkById(sub, boundary?.inputs?.[slotIndex]?.link);
        const link = viaSlot ?? viaBoundary;
        if (!link) return null;
        // a subgraph that passes one of its own inputs straight through
        const inner = { node, parent: ctx };
        if (rpIsInputBoundary(sub, link.origin_id)) {
            return rpResolveSlot(node, link.origin_slot, hops - 1, ctx);
        }
        const from = sub.getNodeById?.(link.origin_id);
        return from
            ? rpResolveOutput(from, link.origin_slot, hops - 1, inner) : null;
    }

    // KJNodes Set/Get: the Get's widget holds the CONSTANT NAME, not
    // the value -- the single-widget fallback below would happily
    // return "base_folder" as if it were the folder, and the scope it
    // builds matches no clip ever written (silent preview, 2026-09-01,
    // the refine retrofit's Set/Get wiring). Hop to the Set node
    // carrying the same constant -- same graph, which is how the pair
    // resolves itself -- and read what feeds it.
    if (node.type === "GetNode") {
        const key = String(node.widgets?.[0]?.value ?? "");
        const setter = (node.graph?._nodes ?? []).find(
            (n) => n.type === "SetNode"
                   && String(n.widgets?.[0]?.value ?? "") === key);
        return setter
            ? rpResolveInput(setter, setter.inputs?.[0], hops - 1, ctx)
            : null;
    }
    if (node.type === "SetNode") {
        return rpResolveInput(node, node.inputs?.[0], hops - 1, ctx);
    }

    // A reroute or other pass-through: one in, one out, nothing of its own.
    if (node.inputs?.length === 1 && node.outputs?.length === 1
            && !node.widgets?.length) {
        return rpResolveInput(node, node.inputs[0], hops - 1, ctx);
    }

    // A literal: PrimitiveString and friends keep it in a `value` widget;
    // a single-widget node can only mean that widget.
    const w = node.widgets?.find((x) => x.name === "value")
        ?? (node.widgets?.length === 1 ? node.widgets[0] : null);
    if (!w) return null;
    const wired = (node.inputs ?? []).find(
        (s) => (s.widget?.name === w.name || s.name === w.name)
               && s.link != null);
    if (wired) return rpResolveInput(node, wired, hops - 1, ctx);
    // Numbers count. This read "string, else null" while its sibling
    // rpResolveSlot stringified -- written when the only things traced
    // were base_folder and filename_prefix. The moment a NUMERIC widget
    // was traced (duration_seconds, driven by a primitive whose value is
    // 8, not "8") it reported "cannot tell" for a value sitting right
    // there. Same rule both sides now: absent is unknown, anything else
    // is its string form.
    if (w.value == null) return null;
    return typeof w.value === "string" ? w.value : String(w.value);
}

//   undefined = this node has no such widget
//   null      = it exists but its value cannot be established
//   string    = the value, read off the widget or traced up the wire
export function rpWidgetValue(node, name) {
    const w = node.widgets?.find((x) => x.name === name);
    if (!w) return undefined;
    const wired = (node.inputs ?? []).find(
        (s) => (s.widget?.name === name || s.name === name) && s.link != null);
    if (!wired) return String(w.value ?? "");
    const traced = rpResolveInput(node, wired, RP_HOPS, null);
    return traced == null ? null : String(traced);
}
