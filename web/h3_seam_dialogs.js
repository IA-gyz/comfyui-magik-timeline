// Magik Timeline -- the seam dialogs and the seam-derivation helper they
// share. Extracted from h3_mctx_ui.js (increment 3 of
// docs/MAGIK_FRONTEND_REFACTOR.md), code moved verbatim. Ported from
// comfyui-obvpm-timeline v0.1.4 (GPL-3.0); identity map: docs/MAGIK_PORT.md.
//
// NOTE -- benign import cycle: the timeline opens these dialogs, and the
// dialogs render the timeline's data, so h3_mctx_ui.js imports these five
// back. Every cross-reference is inside a function body that runs long
// after both modules have evaluated; no top-level code in either direction
// touches the other. Do not add module-level cross-calls.
import {
    TL_ROLE, themePalette, tlExtendParent, tlPixelJoin, tlPrependChild,
    tlPins,
} from "./h3_mctx_ui.js";

// Seam Improvement Settings.
//
// These six live on the node as hidden widgets (widgets_values is
// positional, so they must stay declared) and are edited here instead.
// They are set-and-forget repair policy, not per-cut controls, and
// leaving them on the node's face pushed the widgets people DO reach for
// off the bottom of it.
//
// Writes are immediate -- there is no OK/Cancel. Each control is its own
// decision, and a Cancel would have to undo a rebuild that the preview
// cache has already keyed on.
// `scope` turns this into ONE JOIN's settings instead of the timeline's:
// same dialog, same controls, same words, with each row marked
// "inherited" or "its own · clear". Reusing it rather than building a
// second, smaller editor is deliberate -- the two would drift, and the
// per-join one is where the wording matters most.
export function tlSeamDialog({ get, set, seams, onChange, onClose, scope }) {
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
        width: "min(620px, 95vw)", maxHeight: "92vh",
        display: "flex", flexDirection: "column", overflow: "hidden",
    });
    const head = document.createElement("div");
    Object.assign(head.style, {
        padding: "14px 18px", borderBottom: "1px solid " + PAL.edge,
        flexShrink: "0",
    });
    const h = document.createElement("div");
    h.textContent = scope ? scope.title
        : "Seam Improvement Settings";
    Object.assign(h.style, { fontSize: "17px", fontWeight: "600" });
    const sub = document.createElement("div");
    sub.textContent = scope ? scope.sub
        : "How the joins between clips are improved to help make them "
          + "more seamless when the full preview and the export are "
          + "built.";
    Object.assign(sub.style, { color: PAL.sub, marginTop: "5px",
                               fontSize: "13px", lineHeight: "1.5" });
    // These repairs exist for GUIDED-mode joins (the re-rendered window
    // brings a level step and post-overlap flicker). A masked join is
    // latent-identical, so they default to off there -- and switching
    // them on can INTRODUCE flicker. Said once, in every scope.
    const modeNote = document.createElement("div");
    modeNote.textContent = "For joins with two renderings of the same "
        + "moment: a guided join, or an extend from a clip that had no "
        + "saved latents. Other masked joins are latent-identical, so "
        + "these default to off there.";
    Object.assign(modeNote.style, { color: PAL.sub, marginTop: "4px",
                                    fontSize: "12px", fontStyle: "italic",
                                    lineHeight: "1.5" });
    head.append(h, sub, modeNote);

    const body = document.createElement("div");
    Object.assign(body.style, {
        padding: "6px 18px 14px", overflowY: "auto", flex: "1",
    });

    const rows = [];
    // "inherited" vs "its own": without this the dialog cannot say
    // whether a value came from the timeline or from this join, and
    // there would be no way back to inheriting once a control is
    // touched.
    function ownMark(entry) {
        if (!scope || !entry?.name) return;
        const m = document.createElement("button");
        Object.assign(m.style, {
            marginLeft: "auto", background: "none", border: "none",
            font: "11px sans-serif", padding: "0 0 0 10px",
            whiteSpace: "nowrap", flexShrink: "0",
        });
        const paint = () => {
            const own = scope.own(entry.name);
            m.textContent = own ? "its own · clear" : "inherited";
            m.style.color = own ? PAL.text : PAL.sub;
            m.style.textDecoration = own ? "underline" : "none";
            m.style.cursor = own ? "pointer" : "default";
            m.style.opacity = own ? "1" : "0.7";
        };
        m.addEventListener("click", (ev) => {
            // the toggle rows are <label>s, so a click inside them would
            // otherwise flip the checkbox as well
            ev.preventDefault();
            ev.stopPropagation();
            if (!scope.own(entry.name)) return;
            scope.clear(entry.name);
            repaint();
        });
        entry.el.appendChild(m);
        rows.push({ paint });
        paint();
    }
    function paintAll() {
        for (const r of rows) r.paint();
    }
    // paintAll is the initial render; repaint is an EDIT. Keeping them
    // apart matters: onChange discards the built preview, so folding the
    // two together meant merely opening the dialog threw away a full
    // preview the user had just waited for.
    function repaint() {
        paintAll();
        onChange?.();
    }
    function section(title, note) {
        const s = document.createElement("div");
        // The divider SEPARATES sections, so the first one does not get
        // it -- the header's own bottom border already sits there, and
        // two rules a few pixels apart read as a mistake.
        const first = body.children.length === 0;
        Object.assign(s.style, {
            marginTop: first ? "14px" : "16px",
            paddingTop: first ? "0" : "12px",
            borderTop: first ? "none" : "1px solid " + PAL.edge,
        });
        const t = document.createElement("div");
        t.textContent = title;
        Object.assign(t.style, {
            fontWeight: "600", fontSize: "13px", letterSpacing: "0.02em",
            textTransform: "uppercase", color: PAL.sub,
        });
        s.appendChild(t);
        if (note) {
            const n = document.createElement("div");
            n.textContent = note;
            Object.assign(n.style, { color: PAL.sub, fontSize: "12px",
                                     lineHeight: "1.5", marginTop: "4px" });
            s.appendChild(n);
        }
        body.appendChild(s);
        return s;
    }
    // Every option in this dialog defaults ON, so an absent value reads
    // as ticked. A default-OFF control would need its own reading --
    // `get(name) === true` -- rather than this one.
    function toggle(host, name, label, note, { indent = false } = {}) {
        const state = () => get(name) !== false;
        const row = document.createElement("label");
        Object.assign(row.style, {
            display: "flex", gap: "9px", alignItems: "flex-start",
            marginTop: "10px", cursor: "pointer",
            marginLeft: indent ? "24px" : "0",
        });
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = state();
        box.style.marginTop = "2px";
        box.style.flexShrink = "0";
        const text = document.createElement("div");
        const lab = document.createElement("div");
        lab.textContent = label;
        lab.style.fontWeight = "500";
        text.appendChild(lab);
        if (note) {   // an empty note must not leave a gap under the label
            const desc = document.createElement("div");
            desc.textContent = note;
            Object.assign(desc.style, { color: PAL.sub, fontSize: "12px",
                                        lineHeight: "1.5",
                                        marginTop: "2px" });
            text.appendChild(desc);
        }
        row.append(box, text);
        host.appendChild(row);
        box.addEventListener("change", () => {
            set(name, box.checked);
            repaint();
        });
        const entry = {
            name, el: row, input: box, host,
            paint: () => { box.checked = state(); },
        };
        rows.push(entry);
        return entry;
    }
    function number(host, name, label, note, { min, max, indent = true }) {
        const row = document.createElement("div");
        Object.assign(row.style, {
            display: "flex", gap: "9px", alignItems: "flex-start",
            marginTop: "10px", marginLeft: indent ? "24px" : "0",
        });
        const inp = document.createElement("input");
        inp.type = "number";
        inp.min = String(min);
        inp.max = String(max);
        inp.value = String(get(name) ?? min);
        Object.assign(inp.style, {
            width: "68px", flexShrink: "0",
            background: PAL.rest, color: PAL.text,
            border: "1px solid " + PAL.edge, borderRadius: "4px",
            padding: "3px 6px", font: "13px sans-serif",
        });
        const text = document.createElement("div");
        const lab = document.createElement("div");
        lab.textContent = label;
        lab.style.fontWeight = "500";
        const desc = document.createElement("div");
        desc.textContent = note;
        Object.assign(desc.style, { color: PAL.sub, fontSize: "12px",
                                    lineHeight: "1.5", marginTop: "2px" });
        text.append(lab, desc);
        row.append(inp, text);
        host.appendChild(row);
        const commit = () => {
            // clamp HERE rather than trusting the spinner: typing a
            // value straight into a number input bypasses min/max
            let v = Math.round(Number(inp.value));
            if (!Number.isFinite(v)) v = min;
            v = Math.max(min, Math.min(max, v));
            inp.value = String(v);
            set(name, v);
            repaint();
        };
        inp.addEventListener("change", commit);
        inp.addEventListener("blur", commit);
        const entry = {
            name, el: row, input: inp, host,
            paint: () => { inp.value = String(get(name) ?? min); },
        };
        rows.push(entry);
        return entry;
    }
    function dependOn(master, kids) {
        const paint = () => {
            const on = get(master) !== false;
            for (const k of kids) {
                k.el.style.opacity = on ? "1" : "0.45";
                k.input.disabled = !on;
                k.el.style.pointerEvents = on ? "" : "none";
            }
        };
        rows.push({ paint });
        return paint;
    }

    const s1 = section("Level lock",
        "Some takes open at a different level (brightness) than the clip "
        + "they continue, then settle back over about half a second. This "
        + "causes a visible flicker or brightness change.");
    toggle(s1, "level_lock", "Match each clip's opening to the clip before it",
           "Corrects the opening and fades the correction out.");
    const f1 = number(s1, "level_lock_frames", "Frames to correct over",
                      "24 frames = one second. Longer also flattens real "
                      + "lighting changes; shorter can look like a ramp.",
                      { min: 2, max: 120 });
    const f2 = toggle(s1, "level_lock_flicker", "Also smooth flicker",
                      "Some joins don't jump, but wobble for a few frames. "
                      + "This smooths them out.", { indent: true });
    const f2b = toggle(s1, "level_lock_local",
                       "Correct regions separately",
                       "Normally the whole frame is corrected by one "
                       + "amount. This lets different parts of the "
                       + "picture be corrected by different amounts, "
                       + "which helps when only part of the frame "
                       + "changed. Needs crossfade switched on, because "
                       + "that is what measures where the difference is.",
                       { indent: true });
    // two masters, so dependOn (single master) will not do
    rows.push({ paint: () => {
        const on = get("level_lock") !== false && get("crossfade") !== false;
        f2b.el.style.opacity = on ? "1" : "0.45";
        f2b.input.disabled = !on;
        f2b.el.style.pointerEvents = on ? "" : "none";
    } });
    dependOn("level_lock", [f1, f2]);

    // NOT "spreads the difference out": that described the first
    // version, which faded from the parent onto the child's own
    // brightness by simply not matching, and so inherited the incoming
    // rendering's own wobbly level path -- a swell with a flash in it
    // where there had been a step. The incoming frames are matched to
    // the parent's level first. With the level lock on the fade STAYS
    // on the parent and the lock takes the level from there; with it
    // off the match target ramps onto the child instead, so the fade
    // carries the level over itself along a curve we choose rather
    // than the model's. See crossfade.handover_ramp.
    const s2 = section("Crossfade",
        "When a clip continues another, it re-generates the last moment of "
        + "the clip before it. That gives two versions of the same moment, "
        + "so instead of switching from one to the other in a single "
        + "frame, they can be blended across it.");
    toggle(s2, "crossfade", "Blend across the overlap",
           "Works together with the level lock, not instead of it: this "
           + "smooths the picture across the join, the level lock fixes "
           + "the brightness after it.");
    const f3 = number(s2, "crossfade_frames", "Fade length",
                      "0 = the whole stored overlap.",
                      { min: 0, max: 240 });
    dependOn("crossfade", [f3]);
    // Measured on clip_00047 -> clip_00053: with the ramp, crossfade
    // alone takes the step from 4.15 to 0.03. But the child then
    // decays 126 -> 122 over the following ~10 frames on its own, so
    // the join is stepless and still swells. With the level lock the
    // child is pulled DOWN to where the parent was heading and nothing
    // moves: 0.11. Hence "better together", not "no fix".
    const warn = document.createElement("div");
    Object.assign(warn.style, {
        marginTop: "10px", marginLeft: "24px", padding: "6px 9px",
        borderRadius: "4px", fontSize: "12px", lineHeight: "1.5",
        background: "rgba(201,151,59,0.15)",
        border: "1px solid rgba(201,151,59,0.5)",
    });
    warn.textContent = "On its own, blending carries the brightness "
        + "across the join as well — but the clip after it still "
        + "settles for about half a second. Turn the level lock on too "
        + "and it won't.";
    s2.appendChild(warn);
    rows.push({ paint: () => {
        warn.style.display = (get("crossfade") !== false
                              && get("level_lock") === false)
            ? "block" : "none";
    } });

    const s3 = section("Audio",
        "A blended join blends its sound too. Only guided joins can be "
        + "blended, so on a masked or both-mode sequence this is the "
        + "only audio treatment there is.");
    toggle(s3, "audio_declick", "De-click cuts with no overlap",
           "Tapers 5ms out of the outgoing clip and 5ms into the "
           + "incoming one. Removes the click at the join; it cannot "
           + "hide a change in room tone.");

    const s4 = section("Joins in this sequence");
    const measured = document.createElement("div");
    Object.assign(measured.style, { marginTop: "8px", fontSize: "12px",
                                    lineHeight: "1.7", color: PAL.sub,
                                    whiteSpace: "pre-line" });
    const list = Object.values(seams || {});
    if (!list.length) {
        measured.textContent = "Nothing to check yet. Add two clips where "
            + "one continues the other.";
    } else {
        const n = (k) => list.filter((s) => s.reads_as === k).length;
        const fixable = list.filter((s) => s.fixable).length;
        const found = [
            [n("step"), "a brightness jump"],
            [n("flicker"), "flicker"],
            [n("step + flicker"), "both a brightness jump and flicker"],
        ].filter(([c]) => c > 0);
        const lines = [
            `Checked ${list.length} join${list.length === 1 ? "" : "s"} `
            + `between clips.`,
        ];
        if (!found.length) {
            lines.push("None of them show a brightness jump or flicker.");
        } else {
            for (const [c, what] of found) {
                lines.push(`• ${c} ${c === 1 ? "has" : "have"} `
                           + `${what}.`);
            }
        }
        if (fixable) {
            lines.push(`${fixable} can be improved by the settings above.`);
        }
        measured.textContent = lines.join("\n");
    }
    s4.appendChild(measured);

    if (scope) {
        // A control that cannot act on THIS join is hidden, not greyed:
        // the repairs each need something of the join itself, and there
        // is nothing the reader could do to make an inapplicable one
        // work. What is left is exactly what this seam can be given.
        for (const r of rows.slice()) {
            if (!r.name) continue;
            if (scope.applies && !scope.applies(r.name)) {
                r.el.style.display = "none";
                continue;
            }
            // every remaining control gets its inherited/own marker, in
            // one pass, so a control added later cannot forget one
            ownMark(r);
        }
        // a section with nothing left in it goes too, heading and all
        for (const sec of [s1, s2, s3]) {
            const mine = rows.filter((r) => r.name && r.host === sec);
            if (mine.length
                    && mine.every((r) => r.el.style.display === "none")) {
                sec.style.display = "none";
            }
        }
        // the sequence-wide readout belongs to the timeline's dialog,
        // not to one join
        s4.style.display = "none";
    }

    // What the current sequence actually looks like, so the settings are
    // read against this cut rather than in the abstract. Written as
    // sentences, not a table of category counts: the counts only mean
    // something to someone who already knows what the categories are.
    const foot = document.createElement("div");
    Object.assign(foot.style, {
        padding: "12px 18px", borderTop: "1px solid " + PAL.edge,
        display: "flex", justifyContent: "flex-end", gap: "8px",
        flexShrink: "0",
    });
    if (scope) {
        // the way back to inheriting everything, in one action -- the
        // per-row "clear" is for changing your mind about one thing
        const all = document.createElement("button");
        all.textContent = "Reset to timeline defaults";
        Object.assign(all.style, {
            padding: "6px 14px", borderRadius: "5px", cursor: "pointer",
            border: "1px solid " + PAL.edge, background: "none",
            color: PAL.text, font: "13px sans-serif",
            marginRight: "auto",
        });
        const paintAllBtn = () => {
            const n = scope.count();
            all.style.display = n ? "block" : "none";
        };
        all.addEventListener("click", () => {
            scope.clearAll();
            repaint();
            paintAllBtn();
        });
        rows.push({ paint: paintAllBtn });
        paintAllBtn();
        foot.appendChild(all);
    }
    const done = document.createElement("button");
    done.textContent = "Done";
    Object.assign(done.style, {
        padding: "6px 18px", borderRadius: "5px", cursor: "pointer",
        border: "1px solid transparent", background: TL_ROLE.extend.bg,
        color: "#fff", font: "600 13px sans-serif",
    });
    foot.appendChild(done);

    panel.append(head, body, foot);
    overlay.appendChild(panel);
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        overlay.remove();
        document.removeEventListener("keydown", onKey, true);
        // Escape and the backdrop close it too, so the OWNER has to be
        // told -- otherwise its "already open?" flag stays set and the
        // button needs two clicks to reopen.
        onClose?.();
    };
    const onKey = (ev) => {
        if (ev.key === "Escape") { ev.stopPropagation(); close(); }
    };
    document.addEventListener("keydown", onKey, true);
    overlay.addEventListener("mousedown", (ev) => {
        if (ev.target === overlay) close();
    });
    done.addEventListener("click", close);
    document.body.appendChild(overlay);
    paintAll();
    return close;
}

// The everyday half of tlSeamDialog: one control, the audio de-click.
//
// Why a second dialog and not a mode of the first. The picture repairs
// (level lock, crossfade) can only act on a GUIDED join, and guided mode
// is withheld from this UI (SHOW_GUIDED) -- so five of the six controls
// in the full dialog cannot do anything on the route people actually
// run. The de-click is the exact opposite: it applies to every join that
// is NOT blended, which on a masked or both-mode sequence is all of
// them. The one setting that always matters was buried among five that
// usually cannot act.
//
// Deliberately self-contained rather than a `scope`-style variant of
// tlSeamDialog: that dialog still serves a join that carries overrides
// of its own, so nothing about the full editor has to change shape
// because this one exists. The cost is a copy of the panel chrome,
// which is the cheap half; the wording -- where the actual thinking is
// -- is not duplicated, because the two say different things.
// It used to offer "Advanced..." into the full editor; that went when
// guided mode was withheld, since none of the six controls there can
// act on a masked or both-mode join.
export function tlAudioSeamDialog({ get, set, seams, onChange, onClose }) {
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
        width: "min(520px, 95vw)", maxHeight: "92vh",
        display: "flex", flexDirection: "column", overflow: "hidden",
    });

    const head = document.createElement("div");
    Object.assign(head.style, {
        padding: "14px 18px", borderBottom: "1px solid " + PAL.edge,
        flexShrink: "0",
    });
    const h = document.createElement("div");
    h.textContent = "Seam Audio";
    Object.assign(h.style, { fontSize: "17px", fontWeight: "600" });
    const sub = document.createElement("div");
    sub.textContent = "How the sound is handled where one clip meets the "
        + "next, when the full preview and the export are built.";
    Object.assign(sub.style, { color: PAL.sub, marginTop: "5px",
                               fontSize: "13px", lineHeight: "1.5" });
    head.append(h, sub);

    const body = document.createElement("div");
    Object.assign(body.style, {
        padding: "16px 18px", overflowY: "auto", flex: "1",
    });

    // Writes are immediate, like the full dialog: there is no OK/Cancel,
    // because a Cancel would have to undo a rebuild the preview cache
    // has already keyed on.
    const row = document.createElement("label");
    Object.assign(row.style, {
        display: "flex", gap: "9px", alignItems: "flex-start",
        cursor: "pointer",
    });
    const box = document.createElement("input");
    box.type = "checkbox";
    // Absent reads as ON, matching the widget default.
    box.checked = get("audio_declick") !== false;
    box.style.marginTop = "2px";
    box.style.flexShrink = "0";
    const text = document.createElement("div");
    const lab = document.createElement("div");
    lab.textContent = "De-click the joins";
    lab.style.fontWeight = "500";
    const desc = document.createElement("div");
    desc.textContent = "Fades 5ms out of the outgoing clip and 5ms into "
        + "the incoming one, on both sides of every join. That removes "
        + "the click \u2014 the jump from one clip's last sample to the "
        + "next clip's first \u2014 and 10ms is short enough that no gap "
        + "is audible. It cannot hide a change in room tone; that needs "
        + "real overlapping sound.";
    Object.assign(desc.style, { color: PAL.sub, fontSize: "12px",
                                lineHeight: "1.55", marginTop: "3px" });
    text.append(lab, desc);
    row.append(box, text);
    body.appendChild(row);
    box.addEventListener("change", () => {
        set("audio_declick", box.checked);
        onChange?.();
    });

    const note = document.createElement("div");
    Object.assign(note.style, {
        marginTop: "16px", padding: "9px 11px", borderRadius: "5px",
        border: "1px solid " + PAL.edge, color: PAL.sub,
        fontSize: "12px", lineHeight: "1.6",
    });
    note.textContent = "A join whose picture is blended blends its sound "
        + "across the same span and needs none of this. Only a guided "
        + "join can be blended \u2014 it is the one that re-generates the "
        + "moment it joins at, so there are two recordings of it to fade "
        + "between. A masked or both-mode join keeps the source exactly, "
        + "which is why it looks seamless, but it leaves nothing to fade "
        + "across: on those sequences this applies to every join.";
    body.appendChild(note);

    const list = Object.values(seams || {});
    if (list.length) {
        const count = document.createElement("div");
        Object.assign(count.style, { marginTop: "14px", color: PAL.sub,
                                     fontSize: "12px", lineHeight: "1.6" });
        count.textContent = `This sequence has ${list.length} join`
            + `${list.length === 1 ? "" : "s"} between clips.`;
        body.appendChild(count);
    }

    const foot = document.createElement("div");
    Object.assign(foot.style, {
        padding: "12px 18px", borderTop: "1px solid " + PAL.edge,
        display: "flex", justifyContent: "flex-end", gap: "8px",
        flexShrink: "0",
    });
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        overlay.remove();
        document.removeEventListener("keydown", onKey, true);
        // Escape and the backdrop close it too, so the OWNER has to be
        // told -- otherwise its "already open?" flag stays set and the
        // button needs two clicks to reopen.
        onClose?.();
    };
    const done = document.createElement("button");
    done.textContent = "Done";
    Object.assign(done.style, {
        padding: "6px 18px", borderRadius: "5px", cursor: "pointer",
        border: "1px solid transparent", background: TL_ROLE.extend.bg,
        color: "#fff", font: "600 13px sans-serif",
    });
    foot.appendChild(done);

    panel.append(head, body, foot);
    overlay.appendChild(panel);
    const onKey = (ev) => {
        if (ev.key === "Escape") { ev.stopPropagation(); close(); }
    };
    document.addEventListener("keydown", onKey, true);
    overlay.addEventListener("mousedown", (ev) => {
        if (ev.target === overlay) close();
    });
    done.addEventListener("click", close);
    document.body.appendChild(overlay);
    return close;
}

// The collapsed details of a load-settings row: a toggle, which the
// caller puts INSIDE the row (under its Current text -- a row of its own
// started below the row's full height, a two-line node name included,
// which read as a gap), then one row per thing that differs (a schema
// field's default, a preset's value) in the dialog's OWN columns -- what
// under Setting, the current and the take's under Current and New --
// hidden until the toggle opens them, and a spacer closing the block.
// Rows of the main table rather than a table inside a <details>, which
// could not line up with the columns above it.
export function tlDetailsRows(details, PAL) {
    const cell = (text, style) => {
        const td = document.createElement("td");
        Object.assign(td.style, { padding: "2px 10px 2px 0", verticalAlign: "top" });
        if (text != null) {
            const d = document.createElement("div");
            d.textContent = String(text);
            Object.assign(d.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere",
                                     lineHeight: "1.4", fontSize: "12px",
                                     maxHeight: "min(200px, 30vh)", overflowY: "auto" },
                          style || {});
            td.appendChild(d);
        }
        return td;
    };
    const toggle = document.createElement("div");
    const label = details.summary || details.lines.length + " change(s)";
    Object.assign(toggle.style, { cursor: "pointer", color: PAL.sub, fontSize: "12px",
                                  userSelect: "none", marginTop: "3px",
                                  width: "fit-content" });
    toggle.title = "Show or hide what differs";

    const lines = details.lines.map((line) => {
        const tr = document.createElement("tr");
        tr.append(cell(null),
                  cell(line.what, { color: PAL.sub, paddingLeft: "12px", maxHeight: "none" }),
                  cell(line.from, { opacity: "0.7" }),
                  cell(line.to, {}),
                  cell(null));
        return tr;
    });
    let open = false;
    const show = () => {
        toggle.textContent = (open ? "▾ " : "▸ ") + label;
        for (const tr of lines) tr.style.display = open ? "" : "none";
    };
    toggle.addEventListener("click", () => { open = !open; show(); });
    show();
    // air after the block, open or closed, before the next row
    const spacer = document.createElement("tr");
    const gap = document.createElement("td");
    gap.colSpan = 5;
    Object.assign(gap.style, { height: "10px", padding: "0" });
    spacer.appendChild(gap);
    return { toggle, rows: [...lines, spacer] };
}

export function tlSeamCapability(L, R) {
    if (!L || !R || L.gap != null || R.gap != null) return null;
    const ex = tlExtendParent(R.meta);
    const extending = !!(ex && L.meta && ex.id === L.meta.self_id);
    // A prepend is the same join read backwards: the take on the LEFT
    // was rendered to arrive at the clip on the RIGHT, so the level
    // lock corrects the take's CLOSING instead of the child's opening.
    // The crossfade still cannot run -- it needs a stored overlap at
    // the join, which only an extend has.
    const pr = tlPrependChild(L.meta);
    const prepending = !!(pr && R.meta && pr.id === R.meta.self_id);
    const delivered = Number(L.meta?.delivered_frames ?? 0) || 0;
    // A window encoded from PIXELS may sit anywhere in its source, so
    // there the natural place is the exit the lineage derives and not
    // only the clip's end (crossfade.usable, same exception).
    const pixelExit = tlPixelJoin(L, R) && ex
        ? ex.join - (Number(L.meta?.pinned_head_frames ?? 0) || 0) : null;
    const natural = extending && !R.enter
        && (L.exit == null
            || (delivered && Number(L.exit) === delivered)
            || (pixelExit != null && Number(L.exit) === pixelExit));
    const fade = !!(natural && Number(R.meta?.overlap_frames ?? 0) > 0);
    // The prepend mirror: the take on the LEFT kept the re-render, and
    // the target must still enter where its lineage says -- a manual cut
    // moves the join away from the moment the overlap was rendered for.
    const tnatural = prepending && L.exit == null
        && Number(L.meta?.delivered_frames ?? 0) > 0;
    const tfade = !!(tnatural
                     && Number(L.meta?.overlap_tail_frames ?? 0) > 0);
    const anyFade = fade || tfade;
    return { lock: extending || prepending, fade: anyFade,
             local: anyFade, declick: !anyFade };
}

// mirrors nodes_assemble._derive_seam; returns cuts for the RIGHT clip's
// enter and the LEFT clip's exit, plus a display verdict

export function tlDeriveSeam(lh, rh) {
    if (!lh || !rh) return { exitL: null, enterR: 0, kind: "butt",
                             note: "no sidecar data: plays back-to-back" };
    const num = (m, k) => Number(m[k] ?? 0) || 0;
    // Every real lineage link is GREEN: a trim-point/auto-shifted join
    // is still a correct, intentional join (the note keeps the exact
    // cut frame). Amber in the RESULT PREVIEW means measured motion
    // quality -- a different axis; coloring geometry cuts amber here
    // read as a quality warning and confused the two.
    const ex = tlExtendParent(rh);
    if (ex && ex.id === lh.self_id) {
        const exitF = ex.join - num(lh, "pinned_head_frames");
        const delivered = num(lh, "delivered_frames");
        const clean = exitF === delivered;
        // a window that ends at the parent's end but hands over a latent
        // step inside it (handover_edge, nodes_masked.handover_frames):
        // the parent stops short of its decode edge -- the join, not a cut
        const pin = tlPins(rh).find((s) => s.place === "before" &&
            s.source_id === lh.self_id && s.handover_edge);
        const edge = !!pin && (Number(pin.source_start) || 0)
            + (Number(pin.source_frames) || 0)
            - num(lh, "pinned_head_frames") === delivered;
        return { exitL: clean ? null : exitF, enterR: 0,
                 kind: "seamless",
                 note: clean ? "extends: seamless"
                     : edge ? `extends: seamless, hands over at frame ${exitF}`
                     : `extends at a cut: exits at frame ${exitF}` };
    }
    const pr = tlPrependChild(lh);
    if (pr && pr.id === rh.self_id) {
        const enter = pr.join - num(rh, "pinned_head_frames");
        return { exitL: null, enterR: enter,
                 kind: "seamless",
                 note: enter === 0 ? "prepends: seamless"
                     : `prepends: enters at frame ${enter}` };
    }
    return { exitL: null, enterR: 0, kind: "butt",
             note: "no recorded relation: plays back-to-back" };
}
