/** The few browser globals the game's code touches when it runs without a page. Import this first. */
const none = { addEventListener() {}, removeEventListener() {} };
const g = globalThis as unknown as Record<string, unknown>;
g.window ??= none;
g.document ??= { ...none, pointerLockElement: null };
export {};
