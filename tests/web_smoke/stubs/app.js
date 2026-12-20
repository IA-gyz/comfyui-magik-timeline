// Stub of ComfyUI frontend's scripts/app.js: enough surface for the
// pack's web modules to LOAD under bare node. registerExtension collects
// the extension objects so the smoke test can assert they registered;
// the extension callbacks themselves are never invoked here.
export const extensions = [];

export const app = {
    registerExtension(ext) {
        extensions.push(ext);
        return ext;
    },
    canvas: null,
    rootGraph: null,
    graph: null,
    extensionManager: null,
};