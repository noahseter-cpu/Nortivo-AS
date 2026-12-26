#!/usr/bin/env node
// Nortivo Universal Broker Bridge — Reference Open-Protocol Starter (Node 24, Zero Dependencies).
// Connect literally ANY local/regional broker (IBKR TWS, Nordnet, Futu/Moomoo OpenD, NinjaTrader,
// ThinkOrSwim, cTrader, or custom institutional EMS) directly into Nortivo Terminal Pro!
//
// Usage:
//   NORTIVO_BRIDGE_SECRET="replace-with-32-char-random-secret" PORT=8787 node scripts/nortivo-broker-bridge-example.mjs
// Expose over HTTPS (Cloudflare Tunnel / Caddy / Fly.io / Railway / Render) and enter the URL + secret
// under Terminal Pro → Broker Hub → "Nortivo Universal Broker Bridge".
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const SECRET = process.env.NORTIVO_BRIDGE_SECRET || '';
if (SECRET.length < 16) {
  console.error('Set NORTIVO_BRIDGE_SECRET (>= 16 chars) before starting the Nortivo Bridge.');
  process.exit(1);
}

function verifySignature(req, body) {
  const ts = String(req.headers['x-nortivo-timestamp'] || '');
  const sig = String(req.headers['x-nortivo-signature'] || '');
  const nowSec = Math.floor(Date.now() / 1000);
  if (!/^\d{9,12}$/.test(ts) || Math.abs(nowSec - Number(ts)) > 60) return false;
  const expected = crypto.createHmac('sha256', SECRET).update(`${ts}.${req.method.toUpperCase()}.${req.url}.${body}`, 'utf8').digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Replace these 3 handlers with calls to your local broker SDK (IBKR TWS, OpenD, NinjaTrader, etc.):
const demoOrders = new Map();
async function onSync(mode) {
  return {
    accountId: `custom-${mode}-01`,
    accountLabel: 'Custom Broker Bridge',
    balances: { currency: 'USD', cash: '25000.00', equity: '39183.00', buyingPower: '25000.00' },
    positions: [{ symbol: 'NVDA', assetClass: 'equity', quantity: '100', marketValue: '14183.00', averageEntryPrice: '130.00', currentPrice: '141.83', currency: 'USD' }],
    orders: [...demoOrders.values()],
  };
}
async function onPlaceOrder(order) {
  const id = `brg-${Date.now()}`;
  const rec = { id, symbol: order.symbol, side: order.side, quantity: order.quantity, filledQuantity: '0', type: order.type, limitPrice: order.limitPrice || null, status: 'accepted', updatedAt: new Date().toISOString() };
  demoOrders.set(id, rec);
  return { brokerOrderId: id, status: 'accepted', filledQuantity: '0', averageFillPrice: null };
}
async function onCancelOrder(orderId) {
  demoOrders.delete(orderId);
  return { canceled: true, brokerOrderId: orderId };
}

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!verifySignature(req, raw)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid X-Nortivo-Signature or stale timestamp' }));
    return;
  }
  const mode = req.headers['x-nortivo-mode'] === 'live' ? 'live' : 'paper';
  res.setHeader('Content-Type', 'application/json');
  try {
    if (req.method === 'GET' && req.url === '/sync') {
      res.end(JSON.stringify(await onSync(mode)));
    } else if (req.method === 'POST' && req.url === '/order') {
      res.end(JSON.stringify(await onPlaceOrder(JSON.parse(raw || '{}'))));
    } else if (req.method === 'DELETE' && req.url.startsWith('/order/')) {
      res.end(JSON.stringify(await onCancelOrder(decodeURIComponent(req.url.slice(7)))));
    } else {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not found' }));
    }
  } catch (err) {
    res.writeHead(422);
    res.end(JSON.stringify({ error: String(err?.message || 'Bridge error').slice(0, 140) }));
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Nortivo Universal Broker Bridge listening on http://127.0.0.1:${PORT}`);
});
