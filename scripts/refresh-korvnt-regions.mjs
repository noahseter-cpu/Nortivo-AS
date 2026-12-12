// Optional, manual refresh of the static, dated homepage fallback. Never called by the build.
// Source: OffSeq Cybersecurity https://mirage.offseq.com/data (CC BY 4.0). Regional aggregation by KORVNT.
import { writeFile } from 'node:fs/promises';
import { fetchRegionalCounts } from '../netlify/functions/korvnt-regions.mjs';

const snapshot = await fetchRegionalCounts();
await writeFile(new URL('./korvnt-regions.json', import.meta.url), JSON.stringify(snapshot, null, 2) + '\n');
console.log('Updated regional totals through', snapshot.asOf);
