import snapshot from '../korvnt-regions.json' with { type: 'json' };

export function regionTape(t, preview) {
  const labels = {
    EU: t('Europe','Europa'), NA: t('North America','Nord-Amerika'), AS: 'Asia',
    SA: t('South America','Sør-Amerika'), AF: t('Africa','Afrika'),
    OC: t('Oceania','Oseania'), AN: t('Antarctica','Antarktis'), OTHER: t('Unassigned','Ukjent')
  };
  const format = new Intl.NumberFormat(t('en-GB','nb-NO'));
  const stamp = new Intl.DateTimeFormat(t('en-GB','nb-NO'), {
    timeZone:'UTC',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'
  });
  const rows = (compact) => Object.entries(labels).map(([id,label]) => {
    const n = snapshot.regions[id];
    const item = `data-region="${id}" data-count="${n ?? ''}"${n == null ? ' hidden' : ''}`;
    const value = `<span>${label}</span><b>${n == null ? '—' : format.format(n)}</b><span class="ks-change"></span>`;
    return compact ? `<button type="button" ${item}>${value}</button>`
      : `<div ${item}>${value}<span class="ks-weight" aria-hidden="true"></span></div>`;
  }).join('');
  const since = `<time datetime="${snapshot.asOf}">${stamp.format(new Date(snapshot.asOf))} UTC</time>`;
  const icon = `<svg class="ks-radar" viewBox="0 0 28 28" fill="none" stroke="currentColor" width="26" height="26" aria-hidden="true">
    <circle cx="14" cy="14" r="11.5" opacity=".65"/><circle cx="14" cy="14" r="6.8" opacity=".36"/>
    <path d="M14 1v3m0 20v3M1 14h3m20 0h3" opacity=".8"/>
    <g class="ks-sweep"><path d="M14 14V2.5A11.5 11.5 0 0 1 24 8.25Z" fill="currentColor" stroke="none" opacity=".25"/><path d="M14 14 24 8.25"/></g>
    <g fill="currentColor" stroke="none"><circle cx="14" cy="14" r="1.4"/><circle cx="8" cy="17" r="1.2"/><circle cx="21" cy="9.9" r="1.3"/></g>
  </svg>`;
  const title = t('Cyber activity','Nettaktivitet');
  const breakdown = t('View 24-hour honeypot hits by source continent','Se treff på lokketjenester per kontinent siste døgn');
  return `<aside class="ks-tape"${preview?'':' data-source="/api/korvnt-regions"'} aria-label="${title}">
    <button type="button" aria-haspopup="dialog" aria-controls="ks-regions" class="ks-tape-open" aria-label="${title}. ${breakdown}">
      <span class="ks-tape-title">${icon}<span>${title}</span></span>
      <span class="ks-tape-period">${t('Hits','Treff')} · 24h</span>
    </button>
    <div class="ks-tape-window" role="group" aria-label="${t('Show a continent on the chart','Vis et kontinent i grafen')}">
      <div class="ks-tape-track"><div class="ks-tape-run">${rows(true)}</div></div>
    </div>
    <button type="button" class="ks-tape-state" aria-haspopup="dialog" aria-controls="ks-regions" aria-label="${breakdown}">
      <span data-source-state>${t('Snapshot','Øyeblikksbilde')}</span>
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><path d="M2 14 13 3M3 3h10v10"/></svg>
    </button>
    <button class="ks-tape-pause" type="button" hidden>
      <svg viewBox="0 0 18 18" width="17" height="17" stroke="currentColor" stroke-width="1.6" fill="none" aria-hidden="true"><path d="M6 4v10m6-10v10"/><path d="M5 3l9 6-9 6Z"/></svg>
    </button>
    <dialog id="ks-regions" aria-labelledby="ks-regions-title">
      <form method="dialog"><button aria-label="${t('Close','Lukk')}" autofocus>×</button></form>
      <h2 id="ks-regions-title">${t('Honeypot hits','Treff på lokketjenester')}</h2>
      <p>${t('Previous 24 hours by source continent','Siste 24 timer etter opphavskontinent')}</p>
      <div class="ks-regions-list">
        <div class="ks-regions-columns"><span>${t('Continent','Kontinent')}</span><span>${t('Hits','Treff')}</span><span data-comparison>${t('Share','Andel')}</span></div>
        ${rows(false)}
      </div>
      <p data-change-note hidden></p>
      <p>${t('Latest observation','Siste observasjon')} · ${since}</p>
      <p data-source-note>${t('Saved snapshot','Lagret øyeblikksbilde')}</p>
      <p>${t('OffSeq sensors record requests to decoy services, including automated scans and repeat visits. A hit does not establish a breach or identify an attacker.','OffSeq registrerer forespørsler til lokketjenester, inkludert automatiske søk og gjentatte besøk. Et treff dokumenterer ikke et innbrudd eller hvem som sto bak.')}</p>
      <p>${t('KORVNT groups the top','KORVNT grupperer de')} <span data-country-count>${snapshot.countries}</span> ${t('source countries by continent. Regions without observations are omitted.','mest registrerte avsenderlandene etter kontinent. Regioner uten observasjoner vises ikke.')}</p>
      <p><a href="https://mirage.offseq.com/data" target="_blank" rel="noopener noreferrer">OffSeq Cybersecurity · Mirage</a> &nbsp; <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer" target="_blank">CC BY 4.0</a></p>
    </dialog>
  </aside>`;
}
