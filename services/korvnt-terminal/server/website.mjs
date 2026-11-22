import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP, BlockList } from 'node:net';
import { reject, invalid } from './common.mjs';
const refused = () => reject(400, 'DESTINATION_DENIED', 'Use a permitted public HTTPS hostname.');
export function hostname(value) {
  if (
    typeof value !== 'string' ||
    value !== value.toLowerCase() ||
    value.length > 253 ||
    isIP(value) ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(value)
  )
    refused();
  return value;
}
const blocked = new BlockList();
for (const [ip, p] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
])
  blocked.addSubnet(ip, p, 'ipv4');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const reservedV6 = new BlockList();
for (const [ip, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
])
  reservedV6.addSubnet(ip, prefix, 'ipv6');
export function publicAddress(addr) {
  if (isIP(addr) === 4) return !blocked.check(addr, 'ipv4');
  return isIP(addr) === 6 && globalV6.check(addr, 'ipv6') && !reservedV6.check(addr, 'ipv6');
}
export const proofPath = '/.well-known/korvnt-verification.txt';
export async function readWebsite({ hostname: host, mode, allowHosts, resolve = lookup }) {
  hostname(host);
  if (!allowHosts?.includes(host))
    reject(409, 'SETUP_REQUIRED', 'The local administrator must allow this hostname before a check.');
  if (mode !== 'proof' && mode !== 'check') invalid();
  let timer;
  try {
    const addresses = await Promise.race([
      resolve(host, { all: true, verbatim: true }),
      new Promise((_, bad) => {
        timer = setTimeout(() => bad(new Error()), 3000);
      }),
    ]);
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address))) refused();
    const pinned = addresses[0];
    return await new Promise((ok, bad) => {
      const done = (fn, v) => {
        clearTimeout(deadline);
        fn(v);
      };
      const req = https.request(
        {
          hostname: host,
          port: 443,
          servername: host,
          path: mode === 'proof' ? proofPath : '/',
          method: mode === 'proof' ? 'GET' : 'HEAD',
          agent: false,
          rejectUnauthorized: true,
          autoSelectFamily: false,
          maxHeaderSize: 16384,
          headers: {
            'user-agent': 'KORVNT-Owned-Asset-Check/1',
            accept: 'text/plain',
            'accept-encoding': 'identity',
          },
          lookup: (_name, options, cb) =>
            options.all ? cb(null, [pinned]) : cb(null, pinned.address, pinned.family),
        },
        (res) => {
          const chunks = [];
          let size = 0;
          res.on('error', (e) => done(bad, e));
          res.on('data', (b) => {
            size += b.length;
            if (size > 2048) {
              res.destroy(new Error());
              return;
            }
            chunks.push(b);
          });
          const certificate = res.socket.getPeerCertificate();
          const tls = {
            authorized: res.socket.authorized === true,
            validTo: new Date(certificate.valid_to).toISOString(),
            fingerprint256: certificate.fingerprint256,
          };
          res.on('end', () =>
            done(ok, {
              status: res.statusCode,
              body: Buffer.concat(chunks).toString('utf8'),
              hasCsp: typeof res.headers['content-security-policy'] === 'string',
              hasHsts: typeof res.headers['strict-transport-security'] === 'string',
              tls,
            }),
          );
        },
      );
      const deadline = setTimeout(() => req.destroy(new Error()), 5000);
      req.on('error', (e) => done(bad, e));
      req.end();
    });
  } catch (e) {
    if (e.code === 'DESTINATION_DENIED') throw e;
    reject(503, 'CHECK_UNAVAILABLE', 'The HTTPS observation could not be completed.');
  } finally {
    clearTimeout(timer);
  }
}
