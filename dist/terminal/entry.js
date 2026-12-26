const entryResponse = fetch('/.netlify/functions/terminal?action=product-entry', {
  credentials: 'same-origin'
}).catch(() => null);

const { startProduct } = await import('/assets/product-client.js?v=38');
if (!await startProduct({ entryResponse })) await import('./app.js');
