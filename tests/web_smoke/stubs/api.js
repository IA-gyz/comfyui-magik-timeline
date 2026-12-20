// Stub of ComfyUI frontend's scripts/api.js. Only the pieces the web
// modules touch at LOAD time need to exist; runtime calls would hit the
// throwing fetchApi rather than hang.
export const api = {
    apiURL(route) {
        return route;
    },
    async fetchApi(route) {
        throw new Error("web_smoke stub: no server behind " + route);
    },
    addEventListener() {},
    removeEventListener() {},
};