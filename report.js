// the page F4 saves: everything the analyzer saw on one shared timeline, in one file that opens anywhere
const CSS = `:root{color-scheme:light dark;--page:#e9ebef;--box:#fff;--text:#1b1d22;--dim:#5d626d;--line:#c9cdd6;--mark:#7d8492;--pink:#cf0a6c}
@media (prefers-color-scheme:dark){:root{--page:#15171c;--box:#1f2229;--text:#eceef2;--dim:#a0a6b3;--line:#383d48;--mark:#8b92a1;--pink:#f0318c}}
*{box-sizing:border-box}body{margin:0 auto;max-width:1200px;padding:1rem;background:var(--page);color:var(--text);font:15px/1.45 system-ui,sans-serif}
h1{font-size:1.5rem;margin:0}h2{font-size:1.05rem;margin:1.4rem 0 .5rem}p{margin:.2rem 0;color:var(--dim)}
#moment{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:1rem;margin-top:1rem}@media(max-width:760px){#moment{grid-template-columns:1fr}}
#shot{width:100%;aspect-ratio:16/9;object-fit:contain;background:#000;display:block}
.bar{display:grid;grid-template-columns:9rem 1fr 4.5rem;gap:.5rem;align-items:center}.bar i{display:block;height:.6rem;background:var(--mark);border-radius:0 3px 3px 0}.bar i.hot{background:var(--pink)}.bar span:last-child{text-align:right;font-variant-numeric:tabular-nums}
.row{display:grid;grid-template-columns:8.5rem 1fr;gap:.5rem;align-items:center;margin-bottom:4px}.row div{font-size:.85rem}.row small{display:block;color:var(--dim)}
svg{display:block;width:100%;height:54px;background:var(--box);cursor:crosshair;touch-action:none}svg.big{height:120px}path{fill:none;stroke:var(--mark)}path.late{stroke:var(--pink)}line{stroke:var(--dim);stroke-dasharray:4 4;vector-effect:non-scaling-stroke}line.at{stroke:var(--text);stroke-dasharray:none}
#film{display:flex;gap:4px;overflow-x:auto;padding-bottom:.4rem}button{font:inherit;color:inherit;background:var(--box);border:2px solid var(--line);border-radius:3px;padding:.2rem .6rem;cursor:pointer}button[aria-pressed=true]{border-color:var(--pink)}
#film button{padding:0;flex:none;font-size:.75rem}#film img{display:block;width:160px;height:90px;object-fit:cover}#worst{display:flex;flex-wrap:wrap;gap:.4rem}
pre{background:var(--box);padding:.6rem;margin:.4rem 0;overflow:auto;max-height:22rem;font-size:.78rem}#near{max-height:11rem;white-space:pre-wrap}`;

// runs inside the saved page, so it can only use what it is given
function viewer({ rows, pics, events, times, work }) {
  const $ = (q) => document.querySelector(q), make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const W = 1000, t0 = rows[0].at - rows[0].span / 1000, t1 = rows.at(-1).at, x = (t) => ((t - t0) / (t1 - t0 || 1)) * W;
  const worst = (r) => Math.max(...r.ms), clock = (t) => `${(t - t0).toFixed(1)} s`;
  const charts = [['Slowest picture', 'ms', worst, 20, true], ['Pictures a second', 'fps', (r) => (1000 * r.ms.length) / r.ms.reduce((a, b) => a + b, 0)],
    ...Object.entries({ ...times, ...work }).filter(([k]) => rows.some((r) => r[k] > 0)).map(([k, name]) => [name, times[k] ? 'ms' : '', (r) => r[k]])];
  const lines = [], cells = [];
  for (const [name, unit, value, limit, big] of charts) {
    const v = rows.map(value), top = big ? Math.min(Math.max(...v, 40), 400) : Math.max(...v, unit === 'ms' ? 5 : 1), y = (n) => 100 - (Math.min(n, top) / top) * 96;
    const draw = (late) => rows.map((r, i) => ((limit ? v[i] > limit : false) === late ? `M${x(r.at - r.span / 2000).toFixed(1)} 100V${y(v[i]).toFixed(1)}` : '')).join('');
    const box = document.createElement('div');
    const wide = Math.max(0.8, (W / rows.length) * 0.75);
    box.innerHTML = `<svg viewBox="0 0 ${W} 100" preserveAspectRatio="none" class="${big ? 'big' : ''}"><path stroke-width="${wide}" d="${draw(false)}"/><path class="late" stroke-width="${wide}" d="${draw(true)}"/>${big ? `<line x2="${W}" y1="${y(16.7)}" y2="${y(16.7)}"/>` : ''}<line class="at" y2="100"/></svg>`;
    const cell = make('small'), svg = box.firstChild;
    lines.push(svg.querySelector('.at')); cells.push([cell, v, unit, top]);
    const go = (e) => { const b = svg.getBoundingClientRect(); pick(t0 + ((e.clientX - b.left) / b.width) * (t1 - t0)); };
    svg.onpointermove = go; svg.onpointerdown = go;
    $('#charts').append(make('div', { className: 'row' }, make('div', {}, name, cell), box));
  }
  const near = (list, t) => list.reduce((a, b) => (Math.abs(b.at - t) < Math.abs(a.at - t) ? b : a), list[0]);
  const film = pics.map((p) => { const b = make('button', { onclick: () => pick(p.at) }, make('img', { src: p.src, alt: '' }), clock(p.at)); $('#film').append(b); return b; });
  let now = t1;
  function pick(t) {
    now = Math.min(t1, Math.max(t0, t));
    const i = Math.max(0, rows.findIndex((r) => r.at >= now)), r = rows[i], p = near(pics, now);
    lines.forEach((l) => { l.setAttribute('x1', x(now)); l.setAttribute('x2', x(now)); });
    cells.forEach(([c, v, unit, top]) => { c.textContent = `${v[i].toFixed(v[i] < 10 ? 1 : 0)} ${unit} (highest ${Math.max(...v).toFixed(0)}${top < Math.max(...v) ? ', cut off' : ''})`; });
    if (p) { $('#shot').src = p.src; $('#shot').alt = `The game at ${clock(p.at)}`; }
    $('#when').textContent = `${clock(now)}: ${r.verdict}${p ? `. Picture taken at ${clock(p.at)}` : '. No picture was taken'}`;
    const most = Math.max(33, ...Object.keys(times).map((k) => r[k])), hot = Object.keys(times).filter((k) => k !== 'idle').reduce((a, b) => (r[b] > r[a] ? b : a));
    $('#bars').replaceChildren(...Object.entries(times).map(([k, name]) => { const m = make('i', { className: k === hot ? 'hot' : '' }); m.style.width = `${(r[k] / most) * 100}%`; return make('div', { className: 'bar' }, make('span', {}, name), make('span', {}, m), make('span', {}, `${r[k].toFixed(1)} ms`)); }));
    $('#near').textContent = events.filter((e) => Math.abs(e.at - now) < 2).map((e) => `${clock(e.at)}  ${e.line}`).join('\n') || 'The game logged nothing special within 2 seconds of this moment.';
    film.forEach((b, j) => b.setAttribute('aria-pressed', pics[j] === p));
  }
  [...rows].sort((a, b) => worst(b) - worst(a)).slice(0, 8).forEach((r) => $('#worst').append(make('button', { onclick: () => pick(r.at - r.span / 2000) }, `${worst(r).toFixed(0)} ms at ${clock(r.at)}`)));
  addEventListener('keydown', (e) => { const d = { ArrowLeft: -0.5, ArrowRight: 0.5 }[e.key]; if (d) { e.preventDefault(); pick(now + d); } });
  pick(t1);
}

const esc = (s) => s.replace(/[&<]/g, (c) => ({ '&': '&amp;', '<': '&lt;' })[c]);
export function reportPage(data, summary, text) {
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Splattershot frame report</title><style>${CSS}</style>
<h1>Frame report</h1><p>${esc(summary)}</p>
<div id="moment"><div><img id="shot" alt=""><p id="when"></p></div><div><h2 style="margin-top:0">Where the time went</h2><div id="bars"></div><h2>What the game logged</h2><pre id="near"></pre></div></div>
<h2>Timeline</h2><p>Point at any chart to see that moment. Left and right arrows step through it. Pink is slower than 20 ms, the dashed line is 60 fps.</p><div id="charts"></div>
<h2>Slowest moments</h2><div id="worst"></div><h2>Pictures</h2><div id="film"></div>
<details><summary>All numbers and the log</summary><pre id="text">${esc(text)}</pre></details>
<script>(${viewer})(${JSON.stringify(data).replace(/</g, '\\u003c')})</script></html>`;
}
