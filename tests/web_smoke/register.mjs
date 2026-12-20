// Registers the resolve hook that stubs ComfyUI's frontend modules, so
// the pack's web/ modules can be loaded under bare node:
//
//   node --import ./tests/web_smoke/register.mjs tests/web_smoke/smoke.mjs
import { registerHooks } from "node:module";

const STUBS = {
    "scripts/app.js": new URL("./stubs/app.js", import.meta.url).href,
    "scripts/api.js": new URL("./stubs/api.js", import.meta.url).href,
};

registerHooks({
    resolve(specifier, context, nextResolve) {
        for (const [suffix, url] of Object.entries(STUBS)) {
            if (specifier === suffix || specifier.endsWith("/" + suffix)) {
                return { url, shortCircuit: true, format: "module" };
            }
        }
        return nextResolve(specifier, context);
    },
});