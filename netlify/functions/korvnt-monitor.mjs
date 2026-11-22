// Netlify invokes scheduled functions internally; they have no public URL route.
// https://docs.netlify.com/build/functions/scheduled-functions/
export const config = { schedule: '*/10 * * * *' };

export function createKorvntMonitor({ env = process.env, operationsFactory, successSink = line => console.info(line) } = {}) {
  return async function monitor() {
    if (env.KORVNT_OPERATIONS_ENABLED !== 'true') return;
    try {
      const operations = operationsFactory
        ? await operationsFactory({ env })
        : (await import('../korvnt-terminal/hosted.mjs')).createHostedOperations({ env });
      // The backend owns the fixed authorized-host list. No request data is read.
      const result = await operations.observeOwnedWebsites();
      if (Array.isArray(result?.results)) {
        const hosts = result.results.filter(row => ['nortivo.no','korvnt.no','invest.nortivo.no'].includes(row.hostname))
          .map(row => ({ hostname:row.hostname, status:row.status === 'observed' ? 'observed' : 'failed', stored:row.stored === true }));
        try { await successSink(JSON.stringify({ version:1, event:'operations_monitor_completed', timestamp:new Date().toISOString(), checked:hosts.length, hosts })); }
        catch { /* A diagnostic failure does not undo an already committed observation. */ }
      }
    } catch {
      console.warn(JSON.stringify({ version: 1, event: 'operations_monitor_unavailable', reason: 'OBSERVATION_FAILED' }));
      throw Error('Owned website observation did not complete.');
    }
  };
}

export default createKorvntMonitor();
