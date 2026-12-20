// Offline smoke test: the published entry points must load in both
// CommonJS and ESM. Run after `npm run build` via `npm run test:imports`.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// CommonJS entry (exports["."].require) and types subpath
const cjs = require('../dist/index.js');
assert.equal(typeof cjs.FreeFireAPI, 'function', 'CJS: FreeFireAPI missing');
assert.match(cjs.DEFAULT_OB_VERSION, /^OB\d+$/, 'CJS: DEFAULT_OB_VERSION invalid');

const cjsTypes = require('../dist/types/index.js');
assert.equal(typeof cjsTypes.getErrorMessage, 'function', 'CJS types: getErrorMessage missing');
console.log('[✓] CommonJS import (dist/index.js, dist/types/index.js)');

// ESM entry (exports["."].import) and types subpath
const esm = await import('../dist/index.mjs');
assert.equal(typeof esm.FreeFireAPI, 'function', 'ESM: FreeFireAPI missing');
assert.match(esm.DEFAULT_OB_VERSION, /^OB\d+$/, 'ESM: DEFAULT_OB_VERSION invalid');

const esmTypes = await import('../dist/types/index.mjs');
assert.equal(typeof esmTypes.getErrorMessage, 'function', 'ESM types: getErrorMessage missing');
console.log('[✓] ESM import (dist/index.mjs, dist/types/index.mjs)');

console.log(`[✓] Import smoke test passed (default OB: ${esm.DEFAULT_OB_VERSION})`);
