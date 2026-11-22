import { randomBytes, randomUUID, createHash, createHmac, timingSafeEqual } from 'node:crypto';
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const reject = (s, c, m) => {
  throw new ApiError(s, c, m);
};
export const missing = () => reject(404, 'NOT_FOUND', 'Record unavailable.');
export const invalid = () => reject(400, 'INVALID_INPUT', 'Check the supplied fields.');
export const token = () => randomBytes(32).toString('base64url');
export const id = (p) => p + '-' + randomUUID();
export const hash = (v) => createHash('sha256').update(v).digest('hex');
export const mac = (k, s) => createHmac('sha256', k).update(s).digest('hex');
export function equal(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.length <= 2048 &&
    b.length <= 2048 &&
    timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)))
  );
}
export function fields(obj, names) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.keys(obj).some((k) => !names.includes(k))
  )
    invalid();
}
export function str(x, min = 1, max = 180) {
  if (
    typeof x !== 'string' ||
    x.trim().length < min ||
    x.length > max ||
    /[\u0000-\u0008\u000b-\u001f\u007f]/.test(x)
  )
    invalid();
  return x.trim();
}
export function one(x, values) {
  if (!values.includes(x)) invalid();
  return x;
}
export const iso = (n) => new Date(n).toISOString();
export const DAY = 86_400_000;
export function instant(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    invalid();
  return Date.parse(value);
}
export function location(v) {
  if (v == null) return null;
  fields(v, ['lat', 'lon', 'label', 'precision', 'derivation']);
  if (!Number.isFinite(v.lat) || Math.abs(v.lat) > 90 || !Number.isFinite(v.lon) || Math.abs(v.lon) > 180)
    invalid();
  return {
    lat: v.lat,
    lon: v.lon,
    label: str(v.label, 1, 90),
    precision: str(v.precision ?? 'approximate', 1, 80),
    derivation: str(v.derivation ?? 'Configured asset location', 1, 160),
  };
}
const read = ['workspace.read'],
  ticket = [...read, 'ticket.write'],
  analyst = [...ticket, 'asset.write', 'asset.check', 'investigation.write', 'ticket.internal'];
export const ROLES = {
  viewer: read,
  customer: ticket,
  support: [...ticket, 'ticket.internal'],
  analyst,
  admin: [...analyst, 'audit.read', 'source.manage', 'grant.manage', 'export.read'],
};
export const privileged = (role) => ['support', 'analyst', 'admin'].includes(role);
export function requireCap(org, cap) {
  if (!org?.capabilities.includes(cap)) reject(403, 'FORBIDDEN', 'Permission required.');
}
export async function bodyText(req, max = 16384) {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    reject(415, 'JSON_REQUIRED', 'Use JSON.');
  if (Number(req.headers.get('content-length') || 0) > max) reject(413, 'TOO_LARGE', 'Request too large.');
  if (!req.body) return '';
  const reader = req.body.getReader(),
    chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      reject(413, 'TOO_LARGE', 'Request too large.');
    }
    chunks.push(Buffer.from(value));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
  } catch {
    invalid();
  }
}
export function parse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    invalid();
  }
}
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  return value;
}
