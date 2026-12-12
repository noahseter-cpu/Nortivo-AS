// Each symbol has a silhouette and a quieter second pass for facets and detail.
const symbols = {
  positioning: [
    'M3 14h4v5H3zM5 12v2m0 5v2M10 10h4v6h-4zM12 8v2m0 6v3M17 5h4v7h-4zM19 2v3m0 7v3',
    'M2 9.5 7 5l3 1 5-4M3 16h4v3H3zM17 7h4v5h-4z',
  ],
  insiders: [
    'M5 2.5h9.5L19 7v14.5H5zM14 3v4.5h4.5M8 17.5l2.5-3.5.5 3 2.5-1.5 2.5.5',
    'M8 7.5h3M8 11h8M14.5 3 18 7h-3.5z',
  ],
  predictions: [
    'M2 12h3c5 0 4-7 9-7h7m-3-3 3 3-3 3M5 12c5 0 4 7 9 7h7m-3-3 3 3-3 3',
    'M11 12h2m3 0h1m3 0h1',
  ],
  power: [
    'M6 22 12 2l6 20M3 12l2.5-3h13l2.5 3H3ZM3 12v2m18-2v2M6 6h12M6 6v1m12-1v1',
    'm9 12 8 7H7l8-7',
  ],
  attention: [
    'M1.5 12Q12-2.5 22.5 12 12 26.5 1.5 12ZM16.5 12a4.5 4.5 0 1 1-4.5-4.5',
    'M14 12a2 2 0 1 1-2-2v2zM16 7v2m-1-1h2',
  ],
  ships: [
    'm6 18-3-6 9-3 9 3-3 6M6 11V6h12v5M10 6V3h4v3M12 9v9M2 21q2.5 0 5-1.5 5 3 10 0 2.5 1.5 5 1.5',
    'M12 9 3 12l3 6 6-2z',
  ],
  orbit: [
    'm7 11 4-4 6 6-4 4zM14 5l4-4 5 5-4 4zM5 14l5 5-4 4-5-5zM7.5 16.5 10 14m4-4 2.5-2.5M13.5 18.5a6 6 0 0 0 5-5',
    'm16 3 5 5M3 16l5 5m3-14 2 10 4-4z',
  ],
  jets: [
    'M2 16.5 3.5 15l4 .5 3-4L2 7l2-2 11 2 4-4Q23.5.5 21 5l-4 4 2 11-2 2-4.5-8.5-4 3 .5 4L7.5 22l-2-3.5z',
    'M6 18 19 5',
  ],
};

export function datasetSymbol(tool) {
  const [shape, detail] = symbols[tool];
  return `<svg class="hf-symbol" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="${shape}"/><path d="${detail}" opacity=".64" fill="currentColor" fill-opacity=".34" stroke-width="1.1"/></svg>`;
}
