// Builds docs/banner/install.svg and requirements.svg in the same arcade style as how-to-play.svg
import fs from 'node:fs';
const OUT = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const C = { bg:'#04201a', fg:'#f1fff6', dim:'#9fe0bd', edge:'#1fa86a', pink:'#ff4fa3', orange:'#ff8a3c', lemon:'#f4ff3a', mint:'#7dffc4', cyan:'#3cf0ff' };
const font = `font-family="'DejaVu Sans Mono','Courier New',monospace" font-weight="700"`;
const f1 = n => n.toFixed(1);
const SZ = 22, CW = SZ * 0.602, LH = 34;

// ---- content ----
const pages = {
  install: { title: 'INSTALL', mode: 'INSTALL', sections: [
    { h: 'JUST WANNA PLAY?', col: C.lemon, kind: 'text', items: ['A hosted site is coming soon.'] },
    { h: 'TO RUN A SERVER LOCALLY', col: C.pink, kind: 'code', items: ['pnpm install', 'pnpm dev'] },
    { h: 'TO BUILD A STATIC COPY', col: C.cyan, kind: 'code', items: ['pnpm build', 'pnpm preview'] },
  ] },
  requirements: { title: 'REQUIREMENTS', mode: 'REQUIREMENTS', sections: [
    { h: 'WHAT YOU NEED TO PLAY', col: C.lemon, kind: 'bullets', items: [
      'A current desktop browser with sound (tested in Chrome and Firefox).',
      'Speakers or headphones: receive mode is played entirely by ear.',
      { opt: true, t: '{(OPTIONAL)} A paddle. A Lakey (USB mouse adapter) or a Vail (keyboard keys) works, or play with the keyboard alone.' },
    ] },
  ] },
};

// ---- layout helpers ----
const X0 = 170, W = 940, PAD = 50;
const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
const plain = w => w.replace(/[{}]/g, '');
const wrap = (text, px) => { const max = Math.floor(px / CW); const lines = []; let cur = [];
  for (const w of text.split(' ')) { const len = [...cur, w].map(plain).join(' ').length; if (len > max && cur.length) { lines.push(cur.join(' ')); cur = [w]; } else cur.push(w); }
  lines.push(cur.join(' ')); return lines; };
const markup = (s, base) => esc(s).replace(/\{([^}]+)\}/g, `<tspan fill="${C.lemon}">$1</tspan>`);

for (const [name, P] of Object.entries(pages)) {
  seed = 11;
  let y = 0, body = '';
  const text = (x, yy, s, fill, extra = '') => `<text x="${f1(x)}" y="${f1(yy)}" ${font} font-size="${SZ}" fill="${fill}" ${extra}>${markup(s)}</text>`;
  const heading = (label, col) => { y += 26;
    body += `<text x="${X0+PAD}" y="${y}" ${font} font-size="28" letter-spacing="3" fill="${col}" filter="url(#glow)">${label}</text>`;
    body += `<line x1="${X0+PAD}" y1="${y+12}" x2="${X0+W-PAD}" y2="${y+12}" stroke="${col}" stroke-width="2" stroke-dasharray="3 7" stroke-linecap="round" opacity=".7"/>`;
    y += 22; };

  y = 40 + 30;                       // top HUD baseline
  const hudY = y;
  y += 78;                           // title baseline
  const titleY = y;
  y += 40;

  for (const sec of P.sections) {
    heading(sec.h, sec.col);
    for (const it of sec.items) { const opt = typeof it === 'object', item = opt ? it.t : it, ls = wrap(item, W - PAD*2 - 40);
      if (sec.kind === 'bullets') body += `<text x="${X0+PAD}" y="${y+LH}" ${font} font-size="${SZ}" fill="${C.mint}">■</text>`;
      if (sec.kind === 'code') body += `<text x="${X0+PAD}" y="${y+LH}" ${font} font-size="${SZ}" fill="${sec.col}">$</text>`;
      const fill = sec.kind === 'code' ? C.mint : C.fg, x = sec.kind === 'text' ? X0+PAD : X0+PAD+40;
      ls.forEach(l => { y += LH; body += text(x, y, l, fill); }); y += 6; }
    y += 52;
  }
  y -= 12;
  const footY = y; y += 26;
  const H = y + 20, SH = H - 40 - 20;  // screen height inside frame

  const stars = (n, rmax) => { let s = ''; for (let i = 0; i < n; i++) { const tw = rnd() < .3;
    s += `<circle cx="${f1(X0+rnd()*W)}" cy="${f1(40+rnd()*SH)}" r="${f1(rnd()*rmax+.3)}" fill="${['#fff','#ffd1ec','#d9ffe6','#c8f4ff'][i%4]}" opacity="${(rnd()*.5+.25).toFixed(2)}"${tw?` class="tw" style="--d:${-(rnd()*4).toFixed(1)}s"`:''}/>`; } return s; };

  let b = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="${H}" viewBox="0 0 1280 ${H}" role="img" aria-label="${P.title}">
  <defs>
   <radialGradient id="n1"><stop offset="0" stop-color="#0f9d58" stop-opacity=".5"/><stop offset="1" stop-color="#0f9d58" stop-opacity="0"/></radialGradient>
   <radialGradient id="n2"><stop offset="0" stop-color="#0d6b8f" stop-opacity=".45"/><stop offset="1" stop-color="#0d6b8f" stop-opacity="0"/></radialGradient>
   <radialGradient id="n3"><stop offset="0" stop-color="#ff4fa3" stop-opacity=".22"/><stop offset="1" stop-color="#ff4fa3" stop-opacity="0"/></radialGradient>
   <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
   <filter id="glow2" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
   <pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="2" fill="#000" opacity=".16"/></pattern>
   <clipPath id="scr"><rect x="${X0}" y="40" width="${W}" height="${SH}" rx="14"/></clipPath>
  </defs>
  <style>
   .tw{animation:tw 3s ease-in-out infinite;animation-delay:var(--d)}
   @keyframes tw{50%{opacity:.1}}
   .neb{animation:neb 14s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:center}
   @keyframes neb{from{opacity:.7;transform:scale(1)}to{opacity:1;transform:scale(1.12)}}
   .tglow{animation:tg 3.5s ease-in-out infinite alternate}
   @keyframes tg{from{opacity:.55}to{opacity:1}}
   .blink{animation:bl 1.1s steps(2,jump-none) infinite}
   @keyframes bl{50%{opacity:0}}
   @media (prefers-reduced-motion:reduce){*{animation:none!important}}
  </style>
  <rect width="1280" height="${H}" fill="#02100c"/>
  <rect x="150" y="20" width="980" height="${H-40}" rx="26" fill="#0a1f19" stroke="${C.edge}" stroke-width="6" filter="url(#glow)"/>
  <g clip-path="url(#scr)"><rect x="${X0}" y="40" width="${W}" height="${SH}" fill="${C.bg}"/>
  <circle class="neb" cx="330" cy="140" r="330" fill="url(#n1)"/><circle class="neb" cx="990" cy="${H-100}" r="340" fill="url(#n2)" style="animation-delay:-6s"/><circle class="neb" cx="900" cy="60" r="220" fill="url(#n3)" style="animation-delay:-3s"/>
  ${stars(90, 1.4)}
  <text x="${X0+28}" y="${hudY}" ${font} font-size="17" fill="${C.fg}">PAGE <tspan fill="${C.lemon}">01</tspan>   MODE <tspan fill="${C.lemon}">${P.mode}</tspan></text>
  <text class="blink" x="${X0+W-28}" y="${hudY}" text-anchor="end" ${font} font-size="17" fill="${C.lemon}">INSERT COIN</text>
  <text class="tglow" x="640" y="${titleY}" text-anchor="middle" ${font} font-size="${P.title.length>9?50:60}" letter-spacing="6" fill="${C.mint}" filter="url(#glow2)">${P.title}</text><text x="640" y="${titleY}" text-anchor="middle" ${font} font-size="${P.title.length>9?50:60}" letter-spacing="6" fill="none" stroke="#fff" stroke-width="1" opacity=".85">${P.title}</text>
  ${body}
  <text x="640" y="${footY}" text-anchor="middle" ${font} font-size="18" fill="${C.dim}">hear it. answer it. blow it up.</text>
  <rect x="${X0}" y="40" width="${W}" height="${SH}" fill="url(#scan)"/>
  </g></svg>`;
  fs.writeFileSync(`${OUT}/${name}.svg`, b);

}


// Button frame: filled body with rounded bottom outer corners (first/last button), plus the green edge line.
const frame = (w, h, i, n, edge) => {
  const R = 26, bl = i === 0, br = i === n - 1, o = R + 1.5;
  const fill = `M0,0H${w}V${br ? h - o : h}${br ? `A${o},${o} 0 0 1 ${w - o},${h}` : ''}H${bl ? o : 0}${bl ? `A${o},${o} 0 0 1 0,${h - o}` : ''}Z`;
  const line = `${bl ? `M1.5,0V${h - 1.5 - R}A${R},${R} 0 0 0 ${1.5 + R},${h - 1.5}` : `M0,${h - 1.5}`}H${br ? w - 1.5 - R : w}${br ? `A${R},${R} 0 0 0 ${w - 1.5},${h - 1.5 - R}V0` : ''}M0,1.5H${w}`;
  return `<path d="${fill}" fill="#0d2a22"/><rect y="3" width="${w}" height="10" fill="#0a1f19"/><path d="${line}" fill="none" stroke="${edge}" stroke-width="3"/>`;
};
// ---- demo page buttons: 3 console buttons, same style as btn-*.svg ----
const demoBtns = [['learn', C.mint, 'LEARN'], ['practice-receiving', C.pink, 'PRACTICE RECEIVING'], ['practice-sending', C.orange, 'PRACTICE SENDING']];
demoBtns.forEach(([id, col, label], i) => {
  const w = i === 2 ? 426 : 427, h = 200, cx = w / 2, cy = 85;  // 427+427+426 = 1280, same scale as the screen
  const sz = label.length > 12 ? 17 : 25, ls = label.length > 12 ? 1 : 2;
  const b = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}"><defs>
 <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<style>@keyframes ring{from{opacity:.25;transform:scale(1)}to{opacity:.9;transform:scale(1.12)}}.r{animation:ring 1.6s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:center;animation-delay:${-i*.4}s}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>
${frame(w, h, i, 3, C.edge)}
<circle class="r" cx="${cx}" cy="${cy}" r="62" fill="none" stroke="${col}" stroke-width="3" filter="url(#glow)"/><circle cx="${cx}" cy="${cy}" r="50" fill="${col}" fill-opacity=".25" stroke="${col}" stroke-width="6" filter="url(#glow)"/><circle cx="${cx}" cy="${cy-4}" r="38" fill="${col}" fill-opacity=".55"/><ellipse cx="${cx-10}" cy="${cy-20}" rx="16" ry="8" fill="#fff" fill-opacity=".45"/>
<text x="${cx}" y="172" text-anchor="middle" ${font} font-size="${sz}" letter-spacing="${ls}" fill="#fff">${label}</text></svg>`;
  fs.writeFileSync(`${OUT}/btn-${id}.svg`, b);
});
