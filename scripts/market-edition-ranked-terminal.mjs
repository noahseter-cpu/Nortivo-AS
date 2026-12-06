// The archive's playable terminal is otherwise imported as authored. These
// upgrades keep its ranked transport in sync with the authoritative Nortivo game.
export function adaptRankedTerminal(source) {
  if (!source.includes('window.AndraLeague')) return source;
  const start = source.indexOf('async function Sl(t){');
  const end = source.indexOf('function Al(){', start);
  if (start < 0 || end < 0 || !source.slice(start, end).includes('action:"order"')) {
    throw new Error('The ranked terminal polling or order entry changed; update the import adapter.');
  }
  const transport = `
let leagueDay = null;
async function Sl(info) {
  leagueDay = info.day;
  const savedFills = info.fills || [];
  let nextFill = 0;
  for (;gt && !et && se < D;) {
    const response = await Se.play({ action: "bars", from: se, day: leagueDay });
    if (Array.isArray(response?.bars)) {
      (response.news || []).forEach(event => {
        const entry = ne.find(item => item.m === event.m);
        if (entry && entry.act == null) entry.act = event.act == null ? "" : event.act;
      });
      response.bars.forEach((bar, offset) => xl(response.from + offset, bar));
      se = response.from + response.bars.length;
      Mt = true;
      if (nextFill < savedFills.length || info.served > 0) {
        je = true;
        while (nextFill < savedFills.length && savedFills[nextFill].bar < se) {
          const fill = savedFills[nextFill++];
          const distance = fill.bar - (Q + At);
          if (distance > 0) aa(distance);
          Ce(fill.k, fill.sd, +fill.q, +fill.price, "MKT", { srv: true, serverBar: fill.bar });
        }
        const restore = Math.min(se, info.served) - 1 - (Q + At);
        if (restore > 0) aa(restore);
        je = false;
      }
    } else if (response?.error && response.error !== "offline" && response.error !== "server") {
      $t("League", En[response.error] || "The session stopped.", true);
      return;
    }
    await new Promise(resolve => setTimeout(resolve, Math.max(120, response?.wait ?? Xa)));
  }
}
let Ms = Promise.resolve();
function Ll(symbol, side, quantity, tag, criteria) {
  const position = X[symbol];
  if (position.busy) return false;
  position.busy = true;
  const requestId = globalThis.crypto?.randomUUID?.();
  const from = se;
  Ms = Ms.then(async () => {
    const order = { action: "order", day: leagueDay, k: symbol, sd: side, q: quantity, from, requestId };
    let response = await Se.play(order);
    // A lost response may follow a saved fill. Ask with the same receipt ID.
    if (requestId && response?.error === "offline") response = await Se.play(order);
    if (response?.ok) {
      Ce(symbol, side, +response.q, +response.price, tag, { ...criteria, srv: true, serverBar: response.bar });
      return;
    }
    const messages = { power: "not enough buying power.", closed: "the session is over.",
      stale: "prices moved while you were placing the order. Review the new quote and try again." };
    $t("Order rejected", symbol + ": " + (messages[response?.error] || "the league did not take it. Try again."), true);
    Vt(220, .15);
  }).catch(() => {
    $t("Order rejected", symbol + ": the result could not be confirmed. Refresh the session before trying again.", true);
  }).finally(() => {
    position.busy = false;
    Mt = true;
  });
  return true;
}
`;
  return (source.slice(0, start) + transport + source.slice(end))
    .replace('Se.play({action:"finish"})', 'Se.play({action:"finish",day:leagueDay})')
    .replace('Your session is kept and will be scored:', 'Your fills are saved. Resume the session to submit your score, or')
    .replace('d:Q,t:ea(),k:t,sd:e,q:a,price:n,tag:s', 'd:c.serverBar??Q,t:Number.isInteger(c.serverBar)&&St[c.serverBar]?Ja(St[c.serverBar].getTime()):ea(),k:t,sd:e,q:a,price:n,tag:s')
    .replace('En={signin:', 'En={verify:"Verify your Nortivo email to play a ranked session.",signin:')
    .replace('I&&xn(.5),ja(),da(),P.addEventListener', 'I&&xn(.5),ja(),da(),Dn&&Se.session?.().then(()=>{if(!st&&!Wa)da()}),P.addEventListener');
}
