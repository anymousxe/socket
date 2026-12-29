// Socket core: pure logic shared by both interfaces. See CONTRACT.md.
export { createStore, DEFAULT_BREAKERS } from './store.js';
export { ENGINES, SHORTCUTS, customEngine, resolveInput, cleanUrl, hostnameOf } from './url.js';
export { calc } from './calc.js';
export { suggest, ACTIONS } from './suggest.js';
export { BLOCK_RULES, isBlocked } from './block.js';
