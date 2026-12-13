// Selected SEC Form 13F-HR share counts. Each cell sums all non-option SH rows
// for one CUSIP within one filing, including rows for included managers.
// Counts describe quarter-end positions. They cannot identify intervening trades,
// current portfolios, short exposure or manager performance. No split adjustment.
const listings = new Map([
  ['XNAS:AAPL:USD','037833100'], ['XNAS:MSFT:USD','594918104'],
  ['XNAS:NVDA:USD','67066G104'], ['XNAS:AMZN:USD','023135106'],
  ['XNAS:GOOGL:USD','02079K305'], // Alphabet Class A
  ['XNAS:GOOG:USD','02079K107'],  // Alphabet Class C
  ['XNAS:META:USD','30303M102'], ['XNAS:TSLA:USD','88160R101'],
  ['XNAS:AMD:USD','007903107'], ['XNAS:AVGO:USD','11135F101'],
  ['XNAS:INTC:USD','458140100'], ['XNAS:MU:USD','595112103'],
  ['XNAS:NFLX:USD','64110L106'], ['XNYS:BAC:USD','060505104'],
  ['XNYS:CRM:USD','79466L302'],
]);

// All four managers have the same filing dates for this pair of quarters.
// Admit data at 05:00 UTC the next day, after the whole US Eastern filing day.
const quarters = [
  {period:'2026-06-30', filed:'2026-08-14'},
  {period:'2026-09-30', filed:'2026-11-16'},
].map(({period,filed})=>({period,available:Date.parse(filed+'T05:00:00Z')+86400000}));

// Each pair follows the order of quarters above. A missing observation stays
// unknown. Never carry an old holding forward or treat an omission as a sale.
const managers = [
  {
    manager:'Berkshire Hathaway Inc.', cik:1067983,
    tables:['000119312526352200/xslForm13F_X02/56757.xml','000119312526463399/xslForm13F_X02/60471.xml'],
    counts:{
      '037833100':[227917808,227917808], '02079K305':[78791167,78791167],
      '02079K107':[27188433,27188433], '060505104':[483394015,455860908],
    },
  },
  {
    // CIK 1336528 filed notices referring to parent CIK 2026053.
    // The parent's June amendment 0001172661-26-005426 adds a different holding.
    manager:'Pershing Square Inc.', cik:2026053,
    tables:['000117266126003790/xslForm13F_X02/infotable.xml','000117266126005427/xslForm13F_X02/infotable.xml'],
    counts:{
      '023135106':[8563857,8505779], '30303M102':[3196062,2833299],
      '594918104':[6206730,4064779], '64110L106':[13081465,15412744],
    },
  },
  {
    manager:'Tiger Global Management LLC', cik:1167483,
    tables:['000091957426005427/xslForm13F_X02/infotable.xml','000091957426008062/xslForm13F_X02/infotable.xml'],
    counts:{
      '007903107':[674727,674727], '02079K305':[5805687,3349218],
      '023135106':[9683558,9279060], '11135F101':[1754062,1754062],
      '458140100':[4252690,5544368], '30303M102':[2823180,2248337],
      '594918104':[2266913,2266913], '67066G104':[11198773,12000000],
    },
  },
  {
    manager:'Coatue Management LLC', cik:1135730,
    tables:['000091957426005478/xslForm13F_X02/infotable.xml','000091957426007862/xslForm13F_X02/infotable.xml'],
    counts:{
      '007903107':[95987,null], '02079K305':[4856251,4287677],
      '02079K107':[908395,785791], '023135106':[11834799,11618033],
      '11135F101':[5846831,6666450], '458140100':[12084027,15652205],
      '30303M102':[2526048,4514481], '595112103':[3142269,3274831],
      '594918104':[2936409,6458119], '64110L106':[4710420,4710420],
      '67066G104':[6055197,6252100], '79466L302':[null,8032477],
      '88160R101':[59963,179934],
    },
  },
];

export function managerPositions(instrumentId, now) {
  const cusip=listings.get(instrumentId);
  if(!cusip || !Number.isSafeInteger(now) || !Number.isFinite(new Date(now).getTime())) return [];
  const index=quarters.findLastIndex(q=>q.available<=now);
  if(index<0) return [];
  const {period,available}=quarters[index];
  const availableAt=new Date(available).toISOString();
  const rows=[];
  for(const {manager,cik,tables,counts} of managers){
    const shares=counts[cusip]?.[index];
    if(!Number.isSafeInteger(shares) || shares<=0) continue;
    const previousShares=index>0 ? counts[cusip][index-1] : null;
    const changePct=previousShares>0 ? Number((100*(shares/previousShares-1)).toFixed(4)) : null;
    const url='https://www.sec.gov/Archives/edgar/data/'+cik+'/'+tables[index];
    rows.push({manager,period,availableAt,url,shares,previousShares,changePct});
  }
  return rows;
}
