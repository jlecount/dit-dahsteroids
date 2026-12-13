import fs from 'node:fs';
const OUT = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const C = { bg:'#04201a', fg:'#f1fff6', dim:'#9fe0bd', edge:'#1fa86a', pink:'#ff4fa3', orange:'#ff8a3c', lemon:'#f4ff3a', mint:'#7dffc4', cyan:'#3cf0ff' };
const font = `font-family="'DejaVu Sans Mono','Courier New',monospace" font-weight="700"`;
const f1 = n => n.toFixed(1);
const poly = (r) => { const n = 11, p = []; for (let i = 0; i < n; i++) { const a = i/n*Math.PI*2, k = r*(.78+rnd()*.3); p.push(`${f1(Math.cos(a)*k)},${f1(Math.sin(a)*k)}`); } return p.join(' '); };
const rock = (r, col, ch, spin, dim=1) => `<g opacity="${dim}"><polygon class="spin" style="animation-duration:${spin}s" points="${poly(r)}" fill="${col}" fill-opacity=".1" stroke="${col}" stroke-width="3" stroke-linejoin="round" filter="url(#glow)"/><text y="${f1(r*.33)}" text-anchor="middle" font-size="${f1(r*.95)}" ${font} fill="${C.fg}">${ch}</text></g>`;
const defs = `<defs>
 <radialGradient id="n1"><stop offset="0" stop-color="#0f9d58" stop-opacity=".5"/><stop offset="1" stop-color="#0f9d58" stop-opacity="0"/></radialGradient>
 <radialGradient id="n2"><stop offset="0" stop-color="#0d6b8f" stop-opacity=".45"/><stop offset="1" stop-color="#0d6b8f" stop-opacity="0"/></radialGradient>
 <radialGradient id="n3"><stop offset="0" stop-color="#ff4fa3" stop-opacity=".25"/><stop offset="1" stop-color="#ff4fa3" stop-opacity="0"/></radialGradient>
 <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
 <filter id="glow2" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
 <clipPath id="scr"><rect x="170" y="40" width="940" height="390" rx="14"/></clipPath>
</defs>`;

const stars = (n, rmax, layerW) => { let s = ''; const one = []; for (let i = 0; i < n; i++) one.push({ x: rnd()*layerW, y: 40+rnd()*390, r: rnd()*rmax+.3, c: ['#fff','#ffd1ec','#d9ffe6','#c8f4ff'][i%4], o: rnd()*.6+.3, tw: rnd() < .3, d: -(rnd()*4).toFixed(1) });
  for (const off of [0, layerW]) for (const t of one) s += `<circle cx="${f1(t.x+off)}" cy="${f1(t.y)}" r="${f1(t.r)}" fill="${t.c}" opacity="${t.o.toFixed(2)}"${t.tw?` class="tw" style="--d:${t.d}s"`:''}/>`;
  return s; };

const css = `<style>
 .spin{animation:spin linear infinite;transform-box:fill-box;transform-origin:center}
 @keyframes spin{to{transform:rotate(360deg)}}
 .tw{animation:tw 3s ease-in-out infinite;animation-delay:var(--d)}
 @keyframes tw{50%{opacity:.1}}
 .far{animation:drift 120s linear infinite}
 .near{animation:drift 60s linear infinite}
 @keyframes drift{to{transform:translateX(-940px)}}
 .neb{animation:neb 14s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:center}
 @keyframes neb{from{opacity:.7;transform:scale(1)}to{opacity:1;transform:scale(1.12)}}
 .amb{animation:amb linear infinite}
 @keyframes amb{from{transform:translate(var(--sx),var(--sy))}to{transform:translate(var(--ex),var(--ey))}}
 .hero{animation:hero 20s linear infinite;animation-delay:var(--d)}
 @keyframes hero{0%{opacity:1;transform:translate(var(--sx),var(--sy))}30%{opacity:1;transform:translate(var(--px),var(--py))}30.2%{opacity:0}100%{opacity:0;transform:translate(var(--sx),var(--sy))}}
 .halo{animation:halo 4s linear infinite;transform-box:fill-box;transform-origin:center}
 @keyframes halo{to{transform:rotate(360deg)}}
 .beam{opacity:0;animation:beam 20s linear infinite;animation-delay:var(--d)}
 @keyframes beam{0%,29.4%{opacity:0}29.6%{opacity:1}31%,100%{opacity:0}}
 .ring{opacity:0;animation:ring 20s linear infinite;animation-delay:var(--d);transform-box:fill-box;transform-origin:center}
 @keyframes ring{0%,30%{opacity:0;transform:scale(.3)}30.3%{opacity:1;transform:scale(.4)}38%{opacity:0;transform:scale(2.6)}100%{opacity:0}}
 .frag{opacity:0;animation:frag 20s linear infinite;animation-delay:var(--d)}
 @keyframes frag{0%,30%{opacity:0;transform:translate(0,0)}30.3%{opacity:1;transform:translate(0,0)}40%{opacity:0;transform:translate(var(--dx),var(--dy))}100%{opacity:0}}
 .pts{opacity:0;animation:pts 20s linear infinite;animation-delay:var(--d)}
 @keyframes pts{0%,30%{opacity:0;transform:translateY(0)}31%{opacity:1}42%{opacity:0;transform:translateY(-46px)}100%{opacity:0}}
 .ship{animation:bob 5s ease-in-out infinite alternate}
 @keyframes bob{to{transform:translate(0,-6px)}}
 .flame{animation:fl .18s linear infinite alternate;transform-box:fill-box;transform-origin:top center}
 @keyframes fl{to{transform:scaleY(1.5)}}
 .tglow{animation:tg 3.5s ease-in-out infinite alternate}
 @keyframes tg{from{opacity:.55}to{opacity:1}}
 .blink{animation:bl 1.1s steps(2,jump-none) infinite}
 @keyframes bl{50%{opacity:0}}
 @media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>`;

// ---------- screens ----------
for (const V of [{ file: 'screen', title: 'DIT-DAHSTEROIDS', sub: 'hear it. answer it. blow it up.', hud: `SCORE <tspan fill="${C.lemon}">004200</tspan>   STREAK <tspan fill="${C.lemon}">7</tspan>   LIVES <tspan fill="${C.lemon}">▲▲▲</tspan>` }, { file: 'demo', title: 'DEMOS', sub: 'pick a mode. watch it played.', hud: `PAGE <tspan fill="${C.lemon}">01</tspan>   MODE <tspan fill="${C.lemon}">DEMOS</tspan>` }]) {
  seed = 3;
  const K = 1248 / 980;   // inner console frame (980 wide) scaled to fill the outer panel with a 16px margin
  let b = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="578" viewBox="0 0 1280 578">${defs}${css}`;
  b += `<rect x="1.5" y="1.5" width="1277" height="600" rx="26" fill="#0d2a22" stroke="${C.edge}" stroke-width="3"/>`;
  b += `<g transform="translate(${f1(16-150*K)} ${f1(16-20*K)}) scale(${K})">`;
  b += `<rect x="150" y="20" width="980" height="430" rx="26" fill="#0a1f19" stroke="${C.edge}" stroke-width="6" filter="url(#glow)"/>`;
  b += `<g clip-path="url(#scr)"><rect x="170" y="40" width="940" height="390" fill="${C.bg}"/>`;
  b += `<circle class="neb" cx="330" cy="140" r="330" fill="url(#n1)"/><circle class="neb" cx="990" cy="400" r="340" fill="url(#n2)" style="animation-delay:-6s"/><circle class="neb" cx="900" cy="60" r="220" fill="url(#n3)" style="animation-delay:-3s"/>`;
  b += `<g class="far">${stars(70, 1.0, 940).replace(/cx="([\d.]+)"/g,(m,x)=>`cx="${(+x+170).toFixed(1)}"`)}</g>`;
  b += `<g class="near">${stars(40, 1.6, 940).replace(/cx="([\d.]+)"/g,(m,x)=>`cx="${(+x+170).toFixed(1)}"`)}</g>`;
  // ambient rocks, dim, drifting across
  const amb = [[56,C.pink,'K',24,'-30s',60,'-90px','300px','1060px','280px',.55],[44,C.orange,'M',18,'-70s',90,'1220px','395px','-120px','330px',.5],[34,C.pink,'M',15,'-12s',70,'-90px','290px','1220px','405px',.4]];
  for (const [r,col,ch,spin,delay,dur,sx,sy,ex,ey,dim] of amb)
    b += `<g class="amb" style="--sx:${sx};--sy:${sy};--ex:${ex};--ey:${ey};animation-duration:${dur}s;animation-delay:${delay}">${rock(r,col,ch,spin,dim)}</g>`;
  // heroes
  const hero = (ch, col, sx, sy, px, py, d) => {
    let s = `<g class="hero" style="--sx:${sx};--sy:${sy};--px:${px};--py:${py};--d:${d}">${rock(52,col,ch,40)}<circle class="halo" r="70" fill="none" stroke="${C.lemon}" stroke-width="3" stroke-dasharray="14 10" filter="url(#glow)"/></g>`;
    s += `<line class="beam" style="--d:${d}" x1="640" y1="352" x2="${parseInt(px)}" y2="${parseInt(py)}" stroke="${C.lemon}" stroke-width="5" stroke-linecap="round" filter="url(#glow2)"/>`;
    s += `<g transform="translate(${parseInt(px)} ${parseInt(py)})"><circle class="ring" style="--d:${d}" r="50" fill="none" stroke="${C.lemon}" stroke-width="4" filter="url(#glow)"/>`;
    for (let i = 0; i < 9; i++) { const a = i/9*Math.PI*2+.3, dist = 70+rnd()*40; s += `<polygon class="frag" style="--d:${d};--dx:${f1(Math.cos(a)*dist)}px;--dy:${f1(Math.sin(a)*dist)}px" points="0,-8 6,5 -6,5" fill="none" stroke="${[C.pink,C.orange,C.lemon][i%3]}" stroke-width="2.5"/>`; }
    s += `<text class="pts" style="--d:${d}" y="-60" text-anchor="middle" ${font} font-size="26" fill="${C.lemon}">+100</text></g>`;
    return s; };
  b += hero('K', C.pink, '100px', '170px', '350px', '300px', '0s');
  b += hero('M', C.orange, '1200px', '200px', '930px', '300px', '-10s');
  // ship
  b += `<g class="ship"><g transform="translate(640 358)" filter="url(#glow)"><path d="M0,-26 L17,20 L0,10 L-17,20 Z" fill="none" stroke="#e9fff2" stroke-width="3" stroke-linejoin="round"/><path class="flame" d="M-7,16 L0,34 L7,16" fill="none" stroke="${C.pink}" stroke-width="3"/></g></g>`;
  // title
  b += `<text class="tglow" x="640" y="165" text-anchor="middle" ${font} font-size="66" letter-spacing="4" fill="${C.mint}" filter="url(#glow2)">${V.title}</text><text x="640" y="165" text-anchor="middle" ${font} font-size="66" letter-spacing="4" fill="none" stroke="#fff" stroke-width="1" opacity=".85">${V.title}</text>`;
  b += `<text x="640" y="205" text-anchor="middle" ${font} font-size="20" fill="${C.dim}">${V.sub}</text>`;
  b += `<text x="198" y="70" ${font} font-size="17" fill="${C.fg}">${V.hud}</text>`;
  b += `<text class="blink" x="1082" y="70" text-anchor="end" ${font} font-size="17" fill="${C.lemon}">INSERT COIN</text>`;
  b += `</g></g></svg>`;
  fs.writeFileSync(`${OUT}/${V.file}.svg`, b);
}

// Button frame: filled body with rounded bottom outer corners (first/last button), plus the green edge line.
const frame = (w, h, i, n, edge) => {
  const R = 26, bl = i === 0, br = i === n - 1, o = R + 1.5;
  const fill = `M0,0H${w}V${br ? h - o : h}${br ? `A${o},${o} 0 0 1 ${w - o},${h}` : ''}H${bl ? o : 0}${bl ? `A${o},${o} 0 0 1 0,${h - o}` : ''}Z`;
  const line = `${bl ? `M1.5,0V${h - 1.5 - R}A${R},${R} 0 0 0 ${1.5 + R},${h - 1.5}` : `M0,${h - 1.5}`}H${br ? w - 1.5 - R : w}${br ? `A${R},${R} 0 0 0 ${w - 1.5},${h - 1.5 - R}V0` : ''}M0,1.5H${w}`;
  return `<path d="${fill}" fill="#0d2a22"/><rect y="3" width="${w}" height="10" fill="#0a1f19"/><path d="${line}" fill="none" stroke="${edge}" stroke-width="3"/>`;
};
// ---------- buttons ----------
const btns = [['demo',C.pink,'DEMO'],['install',C.orange,'INSTALL'],['how-to-play',C.mint,'HOW TO PLAY'],['requirements',C.cyan,'REQUIREMENTS']];
btns.forEach(([id,col,label],i) => {
  const w = 320, h = 200;
  let b = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<style>@keyframes ring{from{opacity:.25;transform:scale(1)}to{opacity:.9;transform:scale(1.12)}}.r{animation:ring 1.6s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:center;animation-delay:${-i*.4}s}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>`;
  b += frame(w, h, i, btns.length, C.edge);
  const cx = w/2, cy = 85;
  b += `<circle class="r" cx="${cx}" cy="${cy}" r="62" fill="none" stroke="${col}" stroke-width="3" filter="url(#glow)"/>`;
  b += `<circle cx="${cx}" cy="${cy}" r="50" fill="${col}" fill-opacity=".25" stroke="${col}" stroke-width="6" filter="url(#glow)"/><circle cx="${cx}" cy="${cy-4}" r="38" fill="${col}" fill-opacity=".55"/><ellipse cx="${cx-10}" cy="${cy-20}" rx="16" ry="8" fill="#fff" fill-opacity=".45"/>`;
  b += `<text x="${cx}" y="172" text-anchor="middle" ${font} font-size="${label.length>9?21:25}" letter-spacing="2" fill="#fff">${label}</text></svg>`;
  fs.writeFileSync(`${OUT}/btn-${id}.svg`, b);
});
