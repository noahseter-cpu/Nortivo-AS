import { startProduct } from '/assets/product-client.js';

if (!await startProduct()) await import('./app.js');
