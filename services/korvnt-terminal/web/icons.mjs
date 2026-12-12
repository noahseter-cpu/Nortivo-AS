/* Line icons adapted from Feather, Copyright (c) 2013-2017 Cole Bemis.
 * See assets/Feather-LICENSE.txt. All icon names are local constants.
 */
const strokes={
  chart:'<path d="M3 3v18h18M6 14l5-6 4 3 6-7M16 4h5v5"/>',
  book:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/>',
  compare:'<path d="M3 8h17l-4-4M21 16H4l4 4"/>',
  proceed:'<path d="M5 19 19 5M6 5h13v13"/>',
  left:'<path d="m15 18-6-6 6-6"/>',
  layers:'<path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  activity:'<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  target:'<circle cx="12" cy="12" r="9"/><path d="M12 3v3m9 6h-3m-6 9v-3m-9-6h3"/><circle cx="12" cy="12" r="2"/>',
  resolved:'<path d="M20 12a8 8 0 1 1-8-8M9 11l3 3L22 4"/>',
  cash:'<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.2M18 12h.2"/>',
  shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/>',
  network:'<circle cx="12" cy="5" r="3"/><circle cx="5" cy="18" r="3"/><circle cx="19" cy="18" r="3"/><path d="m10.5 7.6-4 7.8m7-7.8 4 7.8M8 18h8"/>',
  support:'<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 16v2a2 2 0 0 1-2 2h-1v-7h1a2 2 0 0 1 2 2M3 16v2a2 2 0 0 0 2 2h1v-7H5a2 2 0 0 0-2 2"/>',
  sources:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .9 1.6-2 2.7-1.9-.5-1.5.9-.4 2.1H10l-.5-2.1-1.5-.9-2 .5-2-2.7.9-1.6-.2-2.1L3 11.6l.7-3.2 2-.5 1.2-1.5-.1-2 3-1.4 1.4 1.4h1.6L14.3 3l3 1.4-.1 2 1.2 1.5 2 .5.7 3.2-1.7 1.3z"/>',
  search:'<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  server:'<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01"/>',
  arrow:'<path d="M3 12h18m-7-7 7 7-7 7"/>',back:'<path d="M21 12H3m7-7-7 7 7 7"/>',
  down:'<path d="m6 9 6 6 6-6"/>',right:'<path d="m9 6 6 6-6 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
  menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  focus:'<circle cx="12" cy="12" r="8"/><path d="M22 12h-4M6 12H2M12 2v4M12 18v4"/>',plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',lock:'<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  play:'<path d="m7 4 13 8-13 8z"/>',pause:'<path d="M8 5v14M16 5v14"/>',globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>'
};
export const icon=name=>'<svg class="ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(strokes[name]||'')+'</svg>';
