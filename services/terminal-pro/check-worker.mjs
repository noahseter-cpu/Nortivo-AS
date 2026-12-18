// Load the complete worker dependency graph without creating any jobs or clients.
import { createSupabaseStore } from '../../netlify/terminal/store.mjs';
import { createDurableWorker } from '../../netlify/product/worker.mjs';
import assert from 'node:assert/strict';
assert.ok(Number(process.versions.node.split('.')[0]) >= 24, 'Terminal Pro worker requires Node.js 24 or newer');
assert.equal(typeof createSupabaseStore, 'function');
assert.equal(typeof createDurableWorker, 'function');
console.log('Terminal Pro worker dependencies loaded. Worker was not started.');
