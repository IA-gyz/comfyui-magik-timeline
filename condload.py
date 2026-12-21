# Magik Timeline -- ported from comfyui-obvpm-timeline v0.1.4
# (GPL-3.0). Provenance and identity mapping: docs/MAGIK_PORT.md
"""Getting a take's CONDITIONING back, for a refine pass.

One source: `clip_00086.cond.safetensors`, the encoded tensors the take
was actually sampled with. Exact, and needs no model. Without it the
take is refused BY NAME: a refine pass that quietly conditions on the
wrong thing is the failure this whole area exists to prevent, and the
take is still perfectly playable -- it simply cannot be refined.

WHY NOT REBUILD. Two recipes were considered and both decay.

Re-running the prompt graph (the sidecar carries it) fails months later:
a node class the tracer does not know, one of our own loaders changing
its resize, `pasted/image.png` overwritten by the next paste.

Re-encoding the reference PIXELS a recorder node had saved beside the
take (this module's second source until 2026-09-14) was exact to 2.6e-5 for
image and audio references, but it could never cover video references,
and reference adapters -- "refmods", pooled or trained latents that
other packs append to `minimax_refs` -- have no pixels to record at
all. A conditioning that is partly recipe and partly unrecoverable is
worse than none: it rebuilds something that looks right and is missing
a block. The `.cond` stores the whole `minimax_refs` list as it was,
refmod blocks included, so it is the one record that stays faithful
whatever the conditioning was built from.
"""

import logging
import os

from . import condstore

_LOG = logging.getLogger("magik.h3")


def has_conditioning(video_path):
    """Whether this take can be refined at all."""
    return condstore.has_conditioning(video_path)


def load_for_clip(video_path):
    """The saved conditioning of a take, or a refusal that names it."""
    name = os.path.basename(video_path)
    if not has_conditioning(video_path):
        raise ValueError(
            "%s has no .cond beside it, so there is nothing to condition a "
            "refine on. It was saved with save_conditioning off or with "
            "no conditioning wired, or the .cond was deleted. The take is "
            "fine; it just cannot be refined." % name)
    conditioning, meta = condstore.load_conditioning(
        condstore.cond_path(video_path))
    # The .cond is saved PAIRED to the take: nodes_save stores the
    # video's content hash as self_id. Refining on an unpaired .cond
    # conditions on whatever the file held, silently, after the take
    # was re-encoded or swapped -- the mctx loader refuses the same
    # scenario at its sidecar pairing check, so this route refuses too.
    # A meta without self_id predates the pairing and cannot be
    # checked: it passes, as before.
    saved_id = meta.get("self_id")
    if saved_id is not None:
        from .nodes_load import _cached_hash
        try:
            actual = _cached_hash(video_path)
        except OSError as exc:
            raise ValueError(
                "%s's .cond pairs with a take that is no longer where it "
                "was saved (%s), so the pairing cannot be verified."
                % (name, exc))
        if saved_id != actual:
            raise ValueError(
                "%s's .cond does not pair with the video: it was "
                "re-encoded, edited or swapped since the take was saved, "
                "and a refine would condition on the wrong thing. The "
                "take is still playable; re-save it with conditioning "
                "wired to make it refinable." % name)
    _LOG.info("magik.h3: %s -- conditioning from its .cond", name)
    return conditioning
