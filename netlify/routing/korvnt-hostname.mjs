export function isKorvntHostname(hostname){
 return ['korvnt.no','www.korvnt.no','korvnt.nortivo.no','security.nortivo.no','korvnt.localhost','security.localhost'].includes(hostname.toLowerCase().replace(/\.$/,''));
}
