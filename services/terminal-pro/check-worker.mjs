// Load the complete worker dependency graph without creating any jobs or clients.
import { createSupabaseStore } from '../../netlify/terminal/store.mjs';
import { createDurableWorker } from '../../netlify/product/worker.mjs';
import assert from 'node:assert/strict';
assert.equal(typeof createSupabaseStore, 'function');
assert.equal(typeof createDurableWorker, 'function');
console.log('Terminal Pro worker dependencies loaded. Worker was not started.');
