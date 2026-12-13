// Translate the server's display copy. The decision fields, prices, time stamps,
// observed numbers and unrecognized provider labels stay as received.
const nb = new Map([
  ['uptrend', 'Stigende trend'],
  ['downtrend', 'Fallende trend'],
  ['mixed', 'Blandede signaler'],
  ['unknown', 'Uavklart'],
  ['Simulated · Local preview', 'Simulerte data · Lokal forhåndsvisning'],
  ['Nortivo Data · Alpaca IEX (single venue)', 'Nortivo Data · Alpaca IEX (én handelsplass)'],
  ['Consolidated coverage unverified.', 'Det er ikke bekreftet om dataene dekker alle handelsplassene.'],
  ['US subset feed; consolidated coverage unverified', 'Data fra deler av det amerikanske markedet. Full dekning er ikke bekreftet.'],
  ['IEX trades and volume only; not consolidated US prices, NBBO, or market-wide volume. Private owner use.',
    'Kun handler og volum på IEX. Dataene viser verken samlede amerikanske kurser, beste kjøps- og salgskurs (NBBO) eller hele markedets volum. Kun til privat bruk for eieren.'],

  ['Adjusted close', 'Justert sluttkurs'],
  ['20-session mean', 'Snitt over 20 børsdager'],
  ['50-session mean', 'Snitt over 50 børsdager'],
  ['5-session change', 'Endring over 5 børsdager'],
  ['20-session change', 'Endring over 20 børsdager'],
  ['From 20-session peak close', 'Fra høyeste sluttkurs på 20 børsdager'],
  ['14-session mean true range', 'Gjennomsnittlig kursutslag (TR) over 14 børsdager'],
  ['Last quote', 'Siste kurs'],
  ['Opening 15 min', 'Kursintervall de første 15 min'],
  ['Session VWAP estimate', 'Anslått VWAP i dag'],
  ['Last two closes', 'Siste to sluttkurser'],
  ['Prior swing highs', 'Siste to kurstopper'],
  ['Prior swing lows', 'Siste to kursbunner'],
  ['Volume vs previous 5 bars', 'Volum mot snittet for de 5 foregående stolpene'],
  ['Minutes to close', 'Minutter til børsen stenger'],

  ['The adjusted close, moving averages and 20-session change give mixed evidence.',
    'Justert sluttkurs, glidende gjennomsnitt og endringen over 20 børsdager peker i ulike retninger.'],
  ['The adjusted close is above the 20-session average, which is above the 50-session average.',
    'Justert sluttkurs ligger over snittet for 20 børsdager, som igjen ligger over snittet for 50 børsdager.'],
  ['The adjusted close is below the 20-session average, which is below the 50-session average.',
    'Justert sluttkurs ligger under snittet for 20 børsdager, som igjen ligger under snittet for 50 børsdager.'],
  ['The five-session move runs against the longer trend.',
    'Kursen de siste fem børsdagene har beveget seg mot den langsiktige trenden.'],
  ['Both averages use overlapping closes, so their alignment is not independent confirmation.',
    'Snittene bygger delvis på de samme sluttkursene. De gir derfor ikke to uavhengige bekreftelser.'],
  ['Adjusted history can change after corporate actions. It does not show executable prices.',
    'Selskapshendelser kan endre den justerte kurshistorikken. Kursene i historikken er ikke priser du kan handle til.'],

  ['Price, opening range, estimated VWAP and volume do not all confirm a direction.',
    'Kursen, åpningsintervallet, anslått VWAP og volumet peker ikke entydig i samme retning.'],
  ['Two completed closes and the latest quote are above the opening range and estimated VWAP by more than the assumed costs.',
    'De to siste sluttkursene og siste noterte kurs ligger over både åpningsintervallet og anslått VWAP. Avstanden overstiger de antatte kostnadene.'],
  ['Two completed closes and the latest quote are below the opening range and estimated VWAP by more than the assumed costs.',
    'De to siste sluttkursene og siste noterte kurs ligger under både åpningsintervallet og anslått VWAP. Avstanden overstiger de antatte kostnadene.'],
  ['The latest volume is below the recent average.', 'Volumet i siste intervall ligger under snittet for de foregående intervallene.'],
  ['A return inside the opening range or a cross back through estimated VWAP would weaken a breakout.',
    'Bruddet svekkes hvis kursen går tilbake i åpningsintervallet eller krysser anslått VWAP i motsatt retning.'],
  ['Bar-based VWAP approximates individual trades. No bid/ask spread, market depth or news has been verified.',
    'VWAP er beregnet fra kursstolper og er derfor et anslag. Forskjellen mellom kjøps- og salgskurs, markedsdybde og nyheter er ikke kontrollert.'],
  ['Five-minute structure is unclear. The last two swing highs and lows must move in the same direction.',
    'Kursmønsteret på femminuttersgrafen er uklart. De to siste toppene og bunnene må peke i samme retning.'],
  ['An earlier five-minute close already broke this swing level. New structure is unclear.',
    'Sluttkursen i en tidligere femminuttersstolpe brøt nivået. Det nye kursmønsteret er uklart.'],
  ['After rising swings, the reference is the latest swing low.',
    'Toppene og bunnene har steget. Siste bunn er referansen.'],
  ['After falling swings, the reference is the latest swing high.',
    'Toppene og bunnene har falt. Siste topp er referansen.'],
  ['The last five-minute bar closed beyond it.', 'Siste femminuttersstolpe stengte på den andre siden av nivået.'],
  ['The last five-minute bar closed exactly at that level. No break.',
    'Siste femminuttersstolpe stengte nøyaktig på nivået. Nivået ble ikke brutt.'],
  ['Only the wick crossed it. No closing break.', 'Bare skyggen krysset nivået. Sluttkursen bekreftet ikke bruddet.'],
  ['The last five-minute bar opened beyond it and closed back inside.',
    'Siste femminuttersstolpe åpnet på den andre siden av nivået og stengte innenfor igjen.'],
  ['The last five-minute bar stayed on the same side of that level.',
    'Siste femminuttersstolpe holdt seg på samme side av nivået.'],
  ['One-minute bars and cross-index comparisons were not checked for confirmation.',
    'Analysen er ikke kontrollert mot ettminuttsstolper eller sammenligninger mellom indekser.'],

  ['The trading calendar is unavailable.', 'Børskalenderen er utilgjengelig.'],
  ['The daily feed delay is unverified.', 'Forsinkelsen i dagsdataene er ikke bekreftet.'],
  ['The calendar cannot confirm 50 consecutive completed sessions.', 'Børskalenderen kan ikke bekrefte 50 sammenhengende, avsluttede børsdager.'],
  ['The daily history has not refreshed since the latest close and publication buffer.',
    'Dagshistorikken er ennå ikke oppdatert etter børsens stengetid og ventetiden for publisering.'],
  ['Need 50 consecutive completed US sessions including the latest published close.',
    'Analysen krever 50 sammenhengende, avsluttede amerikanske børsdager med siste publiserte sluttkurs.'],
  ['The regular US equity session is closed or the trading calendar is unavailable.',
    'Det er utenfor ordinær åpningstid for amerikanske aksjer, eller børskalenderen er utilgjengelig.'],
  ['The opening time could not be verified.', 'Åpningstidspunktet kunne ikke bekreftes.'],
  ['Wait for six complete five-minute bars after the regular open.',
    'Vent til seks hele femminuttersintervaller har gått siden ordinær børsåpning.'],
  ['Intraday screening stops 15 minutes before the scheduled close.',
    'Intradagsanalysen stopper 15 minutter før planlagt stengetid.'],
  ['Need a current, undelayed quote from the last 30 seconds at or after the last completed bar.',
    'Analysen krever en sanntidskurs fra de siste 30 sekundene, registrert tidligst da siste hele intervall ble avsluttet.'],
  ['The five-minute history was not confirmed after the last interval closed.',
    'Kurshistorikken for femminuttersintervallene er ikke bekreftet etter at siste intervall ble avsluttet.'],
  ['The regular session has missing or unfinished five-minute bars.',
    'En eller flere femminuttersstolper fra ordinær handel mangler eller er ufullstendige.'],
  ['Session volume is missing or zero in at least one interval.', 'Handelsvolumet mangler eller er null i minst ett intervall.'],
  ['The licensed feed is delayed or its delay is unverified.', 'Kursdataene er forsinket, eller forsinkelsen er ikke bekreftet.'],
  ['The feed delay changed during analysis.', 'Forsinkelsen i kursdataene endret seg under analysen.'],
]);

function translate(text) {
  if (typeof text !== 'string') return text;
  if (nb.has(text)) return nb.get(text);
  if (text.startsWith('After ')) {
    const end = text.indexOf('. ')+1;
    const reference = nb.get(text.slice(0,end)), outcome = nb.get(text.slice(end+1));
    if (reference && outcome) return reference+' '+outcome;
  }
  return text
    .replace(/^Completed adjusted daily bars through (\d{4}-\d{2}-\d{2})\.$/, 'Avsluttede, justerte dagsstolper til og med $1.')
    .replace(/^The last five sessions changed by ([+-]?[\d.]+%) versus ([+-]?[\d.]+%) over twenty sessions\.$/,
      'Kursen endret seg med $1 de siste fem børsdagene og $2 de siste tjue.')
    .replace(/^The quote is ([+-]?[\d.]+%) from the session’s volume-weighted typical bar price\.$/,
      'Siste kurs avviker med $1 fra dagens volumvektede snitt av stolpenes typiske pris.')
    .replace(/^The latest five-minute volume is ([\d.]+×) the average of the previous five intervals\.$/,
      'Volumet i siste femminuttersintervall er $1 snittet for de fem foregående intervallene.')
    .replace(/^Illustrative round trip of ([\d.e+-]+) bps costs (\$[\d.]+) per share\. Actual spreads, slippage and fees can differ\.$/,
      'Eksempelet antar en samlet kostnad på $1 basispunkter for kjøp og salg, tilsvarende $2 per aksje. Kursspredning, prisglidning og gebyrer kan variere.');
}

export function localizeStock(a, L) {
  if (L('en', 'nb') !== 'nb') return a;
  return {
    ...a, regime:translate(a.regime), source:translate(a.source), coverage:translate(a.coverage),
    summary:translate(a.summary), evidence:a.evidence.map(translate), counterevidence:a.counterevidence.map(translate),
    blockers:a.blockers.map(translate), metrics:a.metrics.map(m=>({...m,label:translate(m.label),value:translate(m.value)})),
  };
}
