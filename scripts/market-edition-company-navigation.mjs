// This initializer replaces the tab controller in the imported company bundle.
function mountCompanyNavigation() {
  const list = document.querySelector('.co-tabs');
  if (!list) return;
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const panels = new Map(tabs.map(tab => [tab, document.getElementById(tab.getAttribute('aria-controls'))]));

  // Prefer a punctuation boundary over breaking inside a word in a legal name.
  const heading = document.querySelector('.co-head--logo .page__title');
  if (heading && !heading.childElementCount && /\w\(|\)\w/.test(heading.textContent)) {
    const parts = heading.textContent.split(/(\([^()]+\))/).filter(Boolean);
    heading.replaceChildren(parts[0]);
    for (const part of parts.slice(1)) heading.append(document.createElement('wbr'), part);
  }

  const returnsTable = document.querySelector('.co-ret')?.closest('.co-tab__wrap');
  if (returnsTable) {
    const label = returnsTable.closest('section')?.getAttribute('aria-labelledby');
    if (label) {
      returnsTable.setAttribute('role', 'region');
      returnsTable.setAttribute('aria-labelledby', label);
    }
    const setTableFocus = () => { returnsTable.tabIndex = returnsTable.scrollWidth > returnsTable.clientWidth ? 0 : -1; };
    if ('ResizeObserver' in window) new ResizeObserver(setTableFocus).observe(returnsTable);
    else returnsTable.tabIndex = 0;
  }

  function select(active) {
    for (const [tab, panel] of panels) {
      const selected = tab === active;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      if (panel) {
        panel.hidden = !selected;
        panel.tabIndex = -1;
        panel.setAttribute('aria-labelledby', tab.id);
      }
    }
    const bounds = list.getBoundingClientRect();
    const button = active.getBoundingClientRect();
    if (button.left < bounds.left) list.scrollLeft += button.left - bounds.left;
    else if (button.right > bounds.right) list.scrollLeft += button.right - bounds.right;
    window.dispatchEvent(new Event('co-tab'));
  }

  function activate(tab) {
    select(tab);
    const key = tab.dataset.tab;
    history.replaceState(null, '', key === 'overview' ? location.pathname + location.search : '#' + key);
  }

  for (const tab of tabs) tab.addEventListener('click', () => activate(tab));
  list.addEventListener('keydown', event => {
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length,
      Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    activate(tabs[next]);
    tabs[next].focus({ preventScroll: true });
  });

  function fromFragment() {
    let id = location.hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* Fall back to overview for invalid fragments. */ }
    const target = id && document.getElementById(id);
    const key = (target && target.closest('.co-pane')?.dataset.tab) || id;
    const active = tabs.find(tab => tab.dataset.tab === key) || tabs[0];
    if (!active) return;
    select(active);
    if (target && panels.get(active)?.contains(target)) {
      if (target === panels.get(active)) target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    }
  }
  window.addEventListener('hashchange', fromFragment);
  fromFragment();

  // The archive advertises monitoring and alerts via placeholder buttons. Offer
  // actions that have a working destination on this specific company's page.
  const actions = document.querySelector('.co-acts');
  if (!actions || actions.querySelectorAll('button[data-soon]').length !== 2) return;
  const replacements = [['price', 'View price history'], ['valuation', 'Explore valuation']].map(([key, label]) => {
    const tab = tabs.find(item => item.dataset.tab === key);
    const panel = panels.get(tab);
    if (!panel) return null;
    const link = document.createElement('a');
    link.className = key === 'price' ? 'btn' : 'btn btn--ghost';
    link.href = '#' + panel.id;
    link.textContent = label;
    return link;
  });
  if (replacements.every(Boolean)) actions.replaceChildren(...replacements);
}

export function adaptCompanyNavigation(source) {
  if (source.includes('function mountCompanyNavigation(')) return source;
  const end = source.indexOf('})(),(function(){');
  if (end < 0 || !source.startsWith('(function(){"use strict";var S=document.querySelector(".co-tabs")')) {
    throw new Error('Review the imported company tabs before replacing their controller.');
  }
  return '(' + mountCompanyNavigation.toString() + ')()' + source.slice(end + '})()'.length);
}

export const companyLayout = `
.co-pane :is(.co-two, .co-split) > * { min-inline-size: 0; }
.co .co-tab__wrap:focus-visible { outline: 1px solid currentColor; outline-offset: 1px; }
.co .page__title { min-inline-size: 0; overflow-wrap: anywhere; }
.co .co-tabs [role=tab]:focus-visible { outline: 1px solid currentColor; outline-offset: -3px; }
.co .co-tabs [aria-selected=true] { box-shadow: inset 0 -2px currentColor; }
.co-pane, .co-pane :is(section, h2, h3)[id] { scroll-margin-block-start: calc(var(--nav-h, 64px) + 64px); }
.co-acts .btn { max-inline-size: 100%; white-space: normal; }
@media (max-width: 480px) {
  .co-head--logo > .dd__crumbs { grid-area: 1 / 1; align-self: center; }
  .co-head--logo > .co-logo { grid-area: 1 / 2; width: 48px; height: 48px; }
  .co-head--logo > .page__title { grid-column: 1 / -1; }
}
@media (scripting: none) { .co-acts:has(button[data-soon]) { display: none; } }
`;
