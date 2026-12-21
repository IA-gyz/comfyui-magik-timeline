// Magik Timeline -- the load-settings dialog and the two-answer question
// it borrows the overlay chrome for. Extracted from h3_mctx_ui.js
// (increment 4 of docs/MAGIK_FRONTEND_REFACTOR.md), code moved verbatim.
// Ported from comfyui-obvpm-timeline v0.1.4 (GPL-3.0); identity map:
// docs/MAGIK_PORT.md.
//
// NOTE -- benign import cycle: the Timeline opens this dialog, and the
// dialog renders the timeline's palette, so h3_mctx_ui.js imports these
// two back. Every cross-reference is inside a function body that runs
// long after both modules have evaluated; no top-level code in either
// direction touches the other. Do not add module-level cross-calls.
//
// What did NOT come along, and why: tlProgressBar/tlOnProgress stay in
// main -- the dialog never touches them (the Timeline and the Result
// Preview build their own progress bars), and tlSavedPinState stays --
// its only caller is the Timeline's open-load flow, outside the dialog.
import { themePalette } from "./h3_mctx_ui.js";
import { tlDetailsRows } from "./h3_seam_dialogs.js";
import { tlValueText } from "./h3_tl_restore.js";

export function tlLoadDialog({ clip, keyword, plan, pinRole }) {
    return new Promise((resolve) => {
        // Theme colours only. themePalette() has no `bg`/`accent` keys --
        // reaching for them silently fell through to a hardcoded dark
        // panel, which on a light theme meant dark text on dark ground.
        const PAL = themePalette();
        // The same ground a normal node is drawn on, so the dialog reads
        // as part of the graph rather than as a foreign surface.
        const BG = (typeof LiteGraph !== "undefined"
            && LiteGraph.NODE_DEFAULT_BGCOLOR) || PAL.rest;
        const FG = (typeof LiteGraph !== "undefined"
            && LiteGraph.NODE_TEXT_COLOR) || PAL.text;
        const overlay = document.createElement("div");
        Object.assign(overlay.style, {
            position: "fixed", inset: "0", zIndex: "10000",
            background: "rgba(0,0,0,0.5)", display: "flex",
            alignItems: "center", justifyContent: "center",
            font: "13px sans-serif",
        });
        const panel = document.createElement("div");
        Object.assign(panel.style, {
            background: BG, color: FG,
            border: "1px solid " + PAL.edge, borderRadius: "8px",
            boxShadow: "0 12px 40px rgba(0,0,0,0.45)",
            // vw/vh caps keep it on screen whatever the content: the
            // body scrolls, the panel itself never overflows.
            width: "min(1500px, 95vw)", maxHeight: "92vh",
            display: "flex", flexDirection: "column", overflow: "hidden",
        });

        const head = document.createElement("div");
        Object.assign(head.style, {
            padding: "14px 18px", borderBottom: "1px solid " + PAL.edge,
            flexShrink: "0",
        });
        const h = document.createElement("div");
        h.textContent = "Load settings from " + clip.split("/").pop();
        Object.assign(h.style, { fontSize: "17px", fontWeight: "600" });
        const sub = document.createElement("div");
        sub.textContent = "Replaces " + plan.changes.length + " value(s) on "
            + plan.applied.length + " node(s), in " + plan.groups.length
            + " group(s) matching \"" + keyword + "\": "
            + plan.groups.join(", ");
        Object.assign(sub.style, { color: PAL.sub, marginTop: "5px",
                                   fontSize: "13px", lineHeight: "1.5" });
        head.append(h, sub);

        const body = document.createElement("div");
        Object.assign(body.style, {
            padding: "12px 18px", overflowY: "auto", flex: "1",
        });

        const table = document.createElement("table");
        Object.assign(table.style, {
            width: "100%", borderCollapse: "collapse", tableLayout: "fixed",
            fontSize: "13px",
        });
        const thead = document.createElement("thead");
        const hrow = document.createElement("tr");
        // Node and Setting hold short identifiers, so they get a FIXED
        // width sized to a name rather than a share of the table -- a
        // percentage grows them on a wide screen for no reason. The two
        // value columns are left unsized: under table-layout:fixed the
        // remainder is split evenly between them, which is where a
        // prompt actually needs the room. Long names wrap.
        const master = document.createElement("input");
        master.type = "checkbox";
        master.checked = true;
        master.title = "Apply all / none";
        Object.assign(master.style, { cursor: "pointer", margin: "0" });
        [["Node", "140px"], ["Setting", "105px"], ["Current", ""],
         ["New", ""], ["Apply", "58px"]].forEach(([label, width], i, all) => {
            const th = document.createElement("th");
            if (i === all.length - 1) {
                const wrap = document.createElement("label");
                Object.assign(wrap.style, {
                    display: "flex", gap: "5px", alignItems: "center",
                    cursor: "pointer",
                });
                const cap = document.createElement("span");
                cap.textContent = label;
                wrap.append(master, cap);
                th.appendChild(wrap);
            } else {
                th.textContent = label;
            }
            Object.assign(th.style, {
                width: width, textAlign: "left", padding: "4px 10px 6px 0",
                borderBottom: "1px solid " + PAL.edge,
                color: PAL.sub, fontSize: "12px", fontWeight: "600",
                position: "sticky", top: "0", background: BG,
            });
            hrow.appendChild(th);
        });
        thead.appendChild(hrow);
        table.appendChild(thead);

        // key -> checkbox, so the resolved selection and the live count
        // both read from the DOM the user actually ticked
        const boxes = new Map();
        let pinBox = null;
        function selectedKeys() {
            const out = new Set();
            for (const [key, box] of boxes) if (box.checked) out.add(key);
            return out;
        }
        function refreshCount() {
            const n = selectedKeys().size;
            const pin = pinBox?.checked ? 1 : 0;
            sub.textContent = "Applies " + n + " of " + plan.changes.length
                + " value(s) in " + plan.groups.length + " group(s) matching "
                + "\"" + keyword + "\": " + plan.groups.join(", ");
            ok.disabled = !n && !pin;
            ok.style.opacity = (!n && !pin) ? "0.5" : "1";
            ok.style.cursor = (!n && !pin) ? "not-allowed" : "pointer";
            if (boxes.size) {
                master.checked = n === boxes.size;
                master.indeterminate = n > 0 && n < boxes.size;
            }
        }

        const tbody = document.createElement("tbody");
        // grouped by node: the name is printed once per node, so six
        // changed widgets read as one decision rather than six
        let lastNode = null;
        for (const c of plan.changes) {
            const fresh = c.name !== lastNode;
            const tr = document.createElement("tr");
            const mk = (value, style) => {
                const td = document.createElement("td");
                Object.assign(td.style, {
                    padding: (fresh && lastNode !== null ? "8px" : "3px")
                             + " 10px 3px 0",
                    verticalAlign: "top",
                    borderTop: fresh && lastNode !== null
                        ? "1px solid " + PAL.edge : "none",
                });
                const d = document.createElement("div");
                d.textContent = value;
                Object.assign(d.style, {
                    // a long value (a prompt) scrolls in place rather
                    // than being cut off: nothing is hidden from the
                    // decision the dialog is asking for. Capped in vh as
                    // well as px so one huge prompt cannot fill a small
                    // screen and bury every other row.
                    maxHeight: "min(360px, 45vh)", overflowY: "auto",
                    whiteSpace: "pre-wrap", overflowWrap: "anywhere",
                    lineHeight: "1.45",
                });
                Object.assign(d.style, style || {});
                td.appendChild(d);
                return td;
            };
            const box = document.createElement("input");
            box.type = "checkbox";
            // a row can ask to start unticked (a Value Presets schema or
            // preset: the node's design, not the take's settings)
            box.checked = c.checked !== false;
            box.title = "Apply this change";
            Object.assign(box.style, { cursor: "pointer", margin: "0" });
            boxes.set(c.key, box);
            const tick = document.createElement("td");
            Object.assign(tick.style, {
                padding: (fresh && lastNode !== null ? "8px" : "3px")
                         + " 10px 3px 0",
                verticalAlign: "top",
                borderTop: fresh && lastNode !== null
                    ? "1px solid " + PAL.edge : "none",
            });
            tick.appendChild(box);
            box.addEventListener("change", refreshCount);
            tr.append(
                mk(fresh ? c.name : "",
                   { fontWeight: "600", maxHeight: "none" }),
                mk(c.what, { color: PAL.sub, maxHeight: "none" }),
                mk(tlValueText(c.from), { opacity: "0.7" }),
                mk(tlValueText(c.to), {}),
                tick);
            // A row's details (what changed inside a schema or a preset)
            // sit on a row of their own under it, collapsed: the row is
            // the decision, the details are there when wanted.
            const more = c.details?.lines?.length
                ? tlDetailsRows(c.details, PAL) : null;
            // the toggle sits in the row itself, under the Current text
            if (more) tr.children[2].appendChild(more.toggle);
            const extra = more ? more.rows : [];
            // dim a row the user has opted out of, so the table shows
            // what will happen rather than what was proposed
            const dim = () => {
                for (const row of [tr, ...extra]) {
                    for (const td of row.children) {
                        td.style.opacity = box.checked ? "1" : "0.4";
                    }
                }
            };
            box.addEventListener("change", dim);
            lastNode = c.name;
            tbody.append(tr, ...extra);
            dim();
        }
        table.appendChild(tbody);
        body.appendChild(table);

        if (pinRole) {
            const note = document.createElement("label");
            Object.assign(note.style, {
                marginTop: "12px", fontSize: "13px", color: FG,
                display: "flex", gap: "8px", alignItems: "center",
                cursor: "pointer",
            });
            pinBox = document.createElement("input");
            pinBox.type = "checkbox";
            pinBox.checked = true;
            Object.assign(pinBox.style, { cursor: "pointer", margin: "0" });
            pinBox.addEventListener("change", refreshCount);
            const txt = document.createElement("span");
            txt.textContent = "Set this timeline's pin to " + pinRole + ".";
            note.append(pinBox, txt);
            body.appendChild(note);
        }
        const left = [...plan.skipped, ...plan.missing];
        if (left.length) {
            const det = document.createElement("details");
            Object.assign(det.style, { marginTop: "12px" });
            const sm = document.createElement("summary");
            sm.textContent = left.length + " node(s) left alone";
            Object.assign(sm.style, { cursor: "pointer", color: PAL.sub,
                                      fontSize: "13px" });
            det.appendChild(sm);
            for (const line of left) {
                const d = document.createElement("div");
                d.textContent = line;
                Object.assign(d.style, { color: PAL.sub, fontSize: "12px",
                                         padding: "2px 0 2px 16px",
                                         lineHeight: "1.45" });
                det.appendChild(d);
            }
            body.appendChild(det);
        }

        const foot = document.createElement("div");
        Object.assign(foot.style, {
            padding: "12px 18px", borderTop: "1px solid " + PAL.edge,
            display: "flex", gap: "10px", alignItems: "center",
            flexShrink: "0",
        });
        const scope = document.createElement("span");
        scope.textContent = "Values and bypass state only \u2014 nothing is "
            + "created, rewired or moved; subgraphs untouched.";
        Object.assign(scope.style, { color: PAL.sub, fontSize: "12px",
                                     flex: "1", lineHeight: "1.45" });
        const mkBtn = (label, primary) => {
            const b = document.createElement("button");
            b.textContent = label;
            Object.assign(b.style, {
                background: primary ? PAL.active : BG,
                color: primary ? PAL.activeText : FG,
                border: "1px solid " + (primary ? "transparent" : PAL.edge),
                borderRadius: "4px", padding: "6px 16px", cursor: "pointer",
                font: "13px/19px sans-serif", whiteSpace: "nowrap",
            });
            return b;
        };
        const cancel = mkBtn("Cancel", false);
        const ok = mkBtn("Load settings", true);
        master.addEventListener("change", () => {
            // Capture the target FIRST. Each row's change handler calls
            // refreshCount, which rewrites master.checked from the running
            // tally -- so reading master.checked inside the loop flipped
            // it to false after the first row and the rest never changed.
            const want = master.checked;
            for (const box of boxes.values()) {
                if (box.checked !== want) {
                    box.checked = want;
                    box.dispatchEvent(new Event("change"));
                }
            }
            refreshCount();
        });
        refreshCount();
        foot.append(scope, cancel, ok);
        panel.append(head, body, foot);
        overlay.appendChild(panel);

        let done = false;
        const close = (value) => {
            if (done) return;
            done = true;
            document.removeEventListener("keydown", onKey, true);
            overlay.remove();
            resolve(value);
        };
        const accept = () => close({ only: selectedKeys(),
                                     pin: !!pinBox?.checked });
        function onKey(ev) {
            if (ev.key === "Escape") { ev.stopPropagation(); close(null); }
            else if (ev.key === "Enter") {
                ev.stopPropagation();
                // Enter answers the FOCUSED button: Tab-to-Cancel then
                // Enter used to accept and apply the settings
                if (document.activeElement === cancel) { close(null); return; }
                if (!ok.disabled) accept();
            }
        }
        // capture phase: the canvas has its own global key handlers, and
        // Escape must not reach them while a modal is up
        document.addEventListener("keydown", onKey, true);
        overlay.addEventListener("mousedown", (ev) => {
            if (ev.target === overlay) close(null);
        });
        cancel.addEventListener("click", () => close(null));
        ok.addEventListener("click", () => { if (!ok.disabled) accept(); });
        document.body.appendChild(overlay);
        ok.focus();
    });
}

// A question with two answers, on the same overlay and palette as the
// load-settings dialog -- never window.confirm: that blocks the page, is
// not implemented at all in some hosts (ComfyUI Desktop is Electron), and
// looks foreign. Resolves true for `yes`, false for `no`; Escape and a
// click outside answer `no`, the choice that changes nothing.
export function tlAskChoice({ title, message, yes, no }) {
    return new Promise((resolve) => {
        const PAL = themePalette();
        const BG = (typeof LiteGraph !== "undefined"
            && LiteGraph.NODE_DEFAULT_BGCOLOR) || PAL.rest;
        const FG = (typeof LiteGraph !== "undefined"
            && LiteGraph.NODE_TEXT_COLOR) || PAL.text;
        const overlay = document.createElement("div");
        Object.assign(overlay.style, {
            position: "fixed", inset: "0", zIndex: "10000",
            background: "rgba(0,0,0,0.5)", display: "flex",
            alignItems: "center", justifyContent: "center",
            font: "13px sans-serif",
        });
        const panel = document.createElement("div");
        Object.assign(panel.style, {
            background: BG, color: FG,
            border: "1px solid " + PAL.edge, borderRadius: "8px",
            boxShadow: "0 12px 40px rgba(0,0,0,0.45)",
            width: "min(520px, 92vw)", padding: "16px 18px",
            display: "flex", flexDirection: "column", gap: "12px",
        });
        const h = document.createElement("div");
        h.textContent = title;
        Object.assign(h.style, { fontSize: "15px", fontWeight: "600" });
        const body = document.createElement("div");
        body.textContent = message;
        Object.assign(body.style, { whiteSpace: "pre-wrap", lineHeight: "1.5" });
        const foot = document.createElement("div");
        Object.assign(foot.style, { display: "flex", gap: "10px",
                                    justifyContent: "flex-end" });
        const mkBtn = (label, primary) => {
            const b = document.createElement("button");
            b.textContent = label;
            Object.assign(b.style, {
                background: primary ? PAL.active : BG,
                color: primary ? PAL.activeText : FG,
                border: "1px solid " + (primary ? "transparent" : PAL.edge),
                borderRadius: "4px", padding: "6px 16px", cursor: "pointer",
                font: "13px/19px sans-serif", whiteSpace: "nowrap",
            });
            return b;
        };
        const noBtn = mkBtn(no, false);
        const yesBtn = mkBtn(yes, true);
        foot.append(noBtn, yesBtn);
        panel.append(h, body, foot);
        overlay.appendChild(panel);
        let done = false;
        const close = (value) => {
            if (done) return;
            done = true;
            document.removeEventListener("keydown", onKey, true);
            overlay.remove();
            resolve(value);
        };
        function onKey(ev) {
            if (ev.key === "Escape") { ev.stopPropagation(); close(false); }
            else if (ev.key === "Enter") {
                ev.stopPropagation();
                // Enter answers the FOCUSED button: this handler used to
                // map every Enter to YES, so Tab-to-"no" + Enter ran the
                // destructive branch while the note recorded a refusal
                if (document.activeElement === noBtn) close(false);
                else close(true);
            }
        }
        document.addEventListener("keydown", onKey, true);
        overlay.addEventListener("mousedown", (ev) => {
            if (ev.target === overlay) close(false);
        });
        noBtn.addEventListener("click", () => close(false));
        yesBtn.addEventListener("click", () => close(true));
        document.body.appendChild(overlay);
        yesBtn.focus();
    });
}
