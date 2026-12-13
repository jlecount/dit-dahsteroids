// Builds the INSTALL page as one 1280-wide canvas, then slices it into rows (each slice is the same
// artwork with a different viewBox) so the right-hand buttons can be separate, individually linked images.
import fs from 'node:fs';
const OUT = process.env.OUT ?? new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const C = { bg:'#04201a', fg:'#f1fff6', dim:'#9fe0bd', edge:'#1fa86a', pink:'#ff4fa3', lemon:'#f4ff3a', mint:'#7dffc4', cyan:'#3cf0ff' };
const font = `font-family="'DejaVu Sans Mono','Courier New',monospace" font-weight="700"`;
const f1 = n => n.toFixed(1);
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const markup = s => esc(s).replace(/\[\[([^\]]+)\]\]/g, `<tspan class="blink" fill="${C.lemon}">$1</tspan>`).replace(/\{([^}]+)\}/g, `<tspan fill="${C.lemon}">$1</tspan>`);

const W = 1280, SZ = 28, LH = 42, HS = 34;
const BX = 76, BR = 1204, TX = BX + 40, SPLIT_X = 944, RIGHT = SPLIT_X - 30;   // box edges, text x, slice x, text/pips right limit
const BTN_X = (SPLIT_X + BR) / 2;

const sections = [
  { id: 'easy',   h: 'EASY · JUST WANNA PLAY?',   pips: 1, col: C.lemon, kind: 'text', items: ['A hosted site is coming [[soon]].'],                    btn: 'PLAY NOW' },
  { id: 'normal', h: 'NORMAL · BUILD A STATIC COPY', pips: 2, col: C.cyan,  kind: 'code', items: ['pnpm build', 'pnpm preview'],                          btn: 'BUILD IT' },
  { id: 'hard',   h: 'HARD · HOST YOUR OWN SERVER',  pips: 3, col: C.pink,  kind: 'text', items: ['Shared high scores.', 'Runs in Docker.', 'Make it your own.'],              btn: 'HOST IT' },
];

// ---- layout (final canvas coordinates) ----
let body = '';
const hudY = 80, titleY = 176, subY = 222;
const boxTop1 = 256;
let y = boxTop1;
const sec = {};
function section(s, top) {
  let yy = top + 22 + HS;                                  // heading baseline
  body += `<text x="${TX}" y="${yy}" ${font} font-size="${HS}" letter-spacing="3" fill="${s.col}" filter="url(#glow)">${s.h}</text>`;
  for (let i = 0; i < 3; i++) body += `<rect x="${RIGHT - 28 - i * 38}" y="${yy - 26}" width="28" height="28" rx="4" fill="${i >= 3 - s.pips ? s.col : 'none'}" stroke="${s.col}" stroke-width="2.5" opacity="${i >= 3 - s.pips ? 1 : .55}"/>`;
  body += `<line x1="${TX}" y1="${yy + 16}" x2="${RIGHT}" y2="${yy + 16}" stroke="${s.col}" stroke-width="2.5" stroke-dasharray="3 8" stroke-linecap="round" opacity=".7"/>`;
  yy += 22;
  for (const it of s.items) {
    yy += LH;
    if (s.kind === 'code') body += `<text x="${TX}" y="${yy}" ${font} font-size="${SZ}" fill="${s.col}">$</text>`;
    body += `<text x="${s.kind === 'code' ? TX + 48 : TX}" y="${yy}" ${font} font-size="${SZ}" fill="${s.kind === 'code' ? C.mint : C.fg}">${markup(it)}</text>`;
  }
  return yy + 26;                                          // bottom of the section's area
}
const [easy, normal, hard] = sections;
const easyEnd = section(easy, boxTop1);
const split1 = easyEnd;                                    // EASY / NORMAL slice boundary (inside the shared box)
const normalEnd = section(normal, split1);
const boxBot1 = normalEnd;
const boxTop2 = boxBot1 + 28;
const hardEnd = section(hard, boxTop2);
const boxBot2 = hardEnd;
const footY = boxBot2 + 14 + 50;
const H = footY + 52;
const b0 = boxTop1 - 14, b2 = boxBot1 + 14, b3 = boxBot2 + 14;
const rows = {
  easy:   { y0: b0, y1: split1, mid: (boxTop1 + split1) / 2 },
  normal: { y0: split1, y1: b2, mid: (split1 + boxBot1) / 2 },
  hard:   { y0: b2, y1: b3, mid: (boxTop2 + boxBot2) / 2 },
};
const box = (t, b) => `<rect x="${BX}" y="${t}" width="${BR - BX}" height="${b - t}" rx="20" fill="#02100c" fill-opacity=".55" stroke="${C.edge}" stroke-width="3"/>`;

// stars
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let stars = '';
for (let i = 0; i < 130; i++) { const tw = rnd() < .3;
  stars += `<circle cx="${f1(36 + rnd() * 1208)}" cy="${f1(36 + rnd() * (H - 72))}" r="${f1(rnd() * 1.8 + .4)}" fill="${['#fff', '#ffd1ec', '#d9ffe6', '#c8f4ff'][i % 4]}" opacity="${(rnd() * .5 + .25).toFixed(2)}"${tw ? ` class="tw" style="--d:${-(rnd() * 4).toFixed(1)}s"` : ''}/>`; }

const button = (s, cy) => {
  const cx = BTN_X, c = s.col;
  return `<circle class="r" cx="${cx}" cy="${f1(cy - 14)}" r="46" fill="none" stroke="${c}" stroke-width="3" filter="url(#glow)"/>
<circle cx="${cx}" cy="${f1(cy - 14)}" r="36" fill="${c}" fill-opacity=".25" stroke="${c}" stroke-width="5" filter="url(#glow)"/><circle cx="${cx}" cy="${f1(cy - 17)}" r="27" fill="${c}" fill-opacity=".55"/><ellipse cx="${cx - 8}" cy="${f1(cy - 30)}" rx="12" ry="6" fill="#fff" fill-opacity=".45"/>
<text x="${cx}" y="${f1(cy + 58)}" text-anchor="middle" ${font} font-size="22" letter-spacing="2" fill="#fff">${s.btn}</text>`;
};

const art = (withButtons) => `<defs>
 <radialGradient id="n1"><stop offset="0" stop-color="#0f9d58" stop-opacity=".5"/><stop offset="1" stop-color="#0f9d58" stop-opacity="0"/></radialGradient>
 <radialGradient id="n2"><stop offset="0" stop-color="#0d6b8f" stop-opacity=".45"/><stop offset="1" stop-color="#0d6b8f" stop-opacity="0"/></radialGradient>
 <radialGradient id="n3"><stop offset="0" stop-color="#ff4fa3" stop-opacity=".22"/><stop offset="1" stop-color="#ff4fa3" stop-opacity="0"/></radialGradient>
 <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
 <filter id="glow2" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
 <pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="2" fill="#000" opacity=".16"/></pattern>
 <clipPath id="scr"><rect x="36" y="36" width="1208" height="${H - 72}" rx="14"/></clipPath>
</defs>
<style>
 .tw{animation:tw 3s ease-in-out infinite;animation-delay:var(--d)}@keyframes tw{50%{opacity:.1}}
 .neb{animation:neb 14s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:center}@keyframes neb{from{opacity:.7;transform:scale(1)}to{opacity:1;transform:scale(1.12)}}
 .tglow{animation:tg 3.5s ease-in-out infinite alternate}@keyframes tg{from{opacity:.55}to{opacity:1}}
 .blink{animation:bl 1.1s steps(2,jump-none) infinite}@keyframes bl{50%{opacity:0}}
 .r{animation:ring 1.6s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:center}@keyframes ring{from{opacity:.25;transform:scale(1)}to{opacity:.9;transform:scale(1.12)}}
 @media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<rect x="1.5" y="1.5" width="1277" height="${H - 3}" rx="26" fill="#0d2a22" stroke="${C.edge}" stroke-width="3"/>
<rect x="16" y="16" width="1248" height="${H - 32}" rx="26" fill="#0a1f19" stroke="${C.edge}" stroke-width="6" filter="url(#glow)"/>
<g clip-path="url(#scr)"><rect x="36" y="36" width="1208" height="${H - 72}" fill="${C.bg}"/>
<circle class="neb" cx="330" cy="200" r="420" fill="url(#n1)"/><circle class="neb" cx="1000" cy="${H - 160}" r="440" fill="url(#n2)" style="animation-delay:-6s"/><circle class="neb" cx="960" cy="80" r="280" fill="url(#n3)" style="animation-delay:-3s"/>
${stars}
<text x="64" y="${hudY}" ${font} font-size="22" fill="${C.fg}">PAGE <tspan fill="${C.lemon}">01</tspan>   MODE <tspan fill="${C.lemon}">INSTALL</tspan></text>
<text class="blink" x="1216" y="${hudY}" text-anchor="end" ${font} font-size="22" fill="${C.lemon}">INSERT COIN</text>
<text class="tglow" x="640" y="${titleY}" text-anchor="middle" ${font} font-size="76" letter-spacing="8" fill="${C.mint}" filter="url(#glow2)">INSTALL</text><text x="640" y="${titleY}" text-anchor="middle" ${font} font-size="76" letter-spacing="8" fill="none" stroke="#fff" stroke-width="1.2" opacity=".85">INSTALL</text>
<text x="640" y="${subY}" text-anchor="middle" ${font} font-size="25" letter-spacing="4" fill="${C.dim}">choose your setup</text>
${box(boxTop1, boxBot1)}${box(boxTop2, boxBot2)}
${body}
${withButtons ? sections.map(s => button(s, rows[s.id].mid)).join('\n') : ''}
<text x="640" y="${footY}" text-anchor="middle" ${font} font-size="22" fill="${C.dim}">hear it. answer it. blow it up.</text>
<rect x="36" y="36" width="1208" height="${H - 72}" fill="url(#scan)"/>
</g>`;

const slice = (name, x, y0, w, y1, label, withButtons) => {
  fs.writeFileSync(`${OUT}/${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${y1 - y0}" viewBox="${x} ${y0} ${w} ${y1 - y0}" role="img" aria-label="${label}">${art(withButtons)}</svg>`);
};
slice('install-top', 0, 0, W, b0, 'Install. Choose your setup.', false);
for (const s of sections) {
  const r = rows[s.id];
  slice(`install-${s.id}`, 0, r.y0, SPLIT_X, r.y1, `${s.h}`, false);
  slice(`btn-install-${s.id}`, SPLIT_X, r.y0, W - SPLIT_X, r.y1, s.btn, true);
}
slice('install-foot', 0, b3, W, H, 'hear it. answer it. blow it up.', false);
console.log({ H, b0, split1, b2, b3 });
