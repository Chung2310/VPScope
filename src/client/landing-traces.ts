// A projected sample surface. Draw far rows first so nearer ridges hide them.
export function sampleSurface(mode: 'rack' | 'waterfall', readings: readonly number[]): string {
  const rows = mode === 'rack' ? 45 : 18;
  const paths = Array.from({length: rows}, (_, row) => {
    const depth = row / (rows - 1);
    const points = Array.from({length: readings.length}, (_, i) => {
      const x = i / (readings.length - 1);
      const ridge = Math.exp(-((x - .52 - .14 * Math.sin(depth * 5)) ** 2) / .015);
      const shoulder = Math.exp(-((x - .28) ** 2 + (depth - .58) ** 2) / .024);
      const height = mode === 'rack'
        ? (ridge * (65 + 74 * Math.sin(depth * Math.PI)) + shoulder * 70)
        : readings[i] * (1.1 + .38 * Math.cos(depth * 5 + x * 8));
      const px = 36 + x * 510 + (1-depth) * 86;
      const py = 135 + depth * 128 - height;
      return px.toFixed(1) + ',' + py.toFixed(1);
    });
    const color = row % 8 === 0 ? 'var(--accent,#ffab73)' : 'currentColor';
    return '<polyline points="'+points.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="1.5"/>';
  });
  return '<svg class="sample-surface" viewBox="0 0 670 280" aria-hidden="true">'+paths.join('')+'</svg>';
}

export const incidentTrace = `<svg class="incident-trace" viewBox="0 0 420 94" aria-hidden="true">
  <path class="trace-baseline" d="M5 62H415"/>
  <path class="trace-segment" d="M5 49h20l6-10 8 18 9-36 9 30 12-5h28l9-11 7 15 9-21 7 19h15"/>
  <path class="trace-segment" d="M161 64h98" stroke-dasharray="4 6"/>
  <path class="trace-segment" d="M274 49h16l7-12 8 23 8-36 7 26 9-6h23l7-8 7 12 8-19 9 18h31"/>
</svg>`;
