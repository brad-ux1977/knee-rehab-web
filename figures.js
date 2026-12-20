// Exercise drawings, copied verbatim from rehab-plan-reference.html (keyed by the 'figure' field in exercises.json).
(function(){
const F='<line class="fl" x1="6" y1="88" x2="154" y2="88" stroke-width="2"/>';
const P=p=>`<polyline points="${p}" fill="none" class="b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
const A=p=>`<polyline points="${p}" fill="none" stroke="#ff7a1a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
const H=(x,y)=>`<circle class="h" cx="${x}" cy="${y}" r="6.5" stroke-width="3"/>`;
const B=(a,b,c,d)=>`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#1f8fcf" stroke-width="2.5" stroke-dasharray="5 4"/>`;
const R=(a,b,c,d)=>`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#1f8fcf" stroke-width="1.6" marker-end="url(#ar)"/>`;
const K=(x,y,w,h)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="none" class="fl" stroke-width="2"/>`;
const C=(x,y,r)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="none" class="fl" stroke-width="2"/>`;
const V=x=>`<line class="fl" x1="${x}" y1="20" x2="${x}" y2="88" stroke-width="3"/>`;
const ICE=(x,y)=>`<rect x="${x}" y="${y}" width="12" height="9" rx="2" fill="#8fd0f5" stroke="#1f8fcf" stroke-width="1"/>`;
const lying=F+H(18,78)+P('25,80 72,82');
const fig={
 elev:F+K(98,66,44,22)+H(18,78)+P('25,80 72,82')+A('72,82 104,70 142,62')+ICE(98,62),
 pump:lying+A('72,82 134,84')+P('134,84 138,72')+'<path d="M146 70 Q152 78 146 86" fill="none" stroke="#1f8fcf" stroke-width="1.6" marker-end="url(#ar)"/>',
 quad:lying+A('72,82 140,84')+R(106,64,106,76),
 ext:lying+A('72,82 110,79 138,74')+C(138,81,6)+R(108,62,108,74),
 slr:lying+P('72,82 96,62 116,86')+A('72,82 134,58'),
 slide30:lying+A('72,82 102,74 132,86')+R(140,80,122,80),
 slide60:lying+A('72,82 96,58 120,86')+R(140,80,118,80),
 glute:lying+A('72,82 140,84')+'<circle cx="72" cy="78" r="9" fill="none" stroke="#ff7a1a" stroke-width="1.6" stroke-dasharray="3 3"/>',
 crutch:F+H(80,12)+P('80,19 80,50')+P('80,27 64,38')+P('80,27 98,38')+P('64,38 58,88')+P('98,38 106,88')+P('80,50 78,88')+A('80,50 90,70 94,82'),
 side:F+H(18,66)+P('25,70 80,78')+P('18,72 16,86')+P('80,80 142,85')+A('80,76 138,54'),
 prone:F+H(20,78)+P('27,82 82,84')+P('30,82 30,88')+A('82,84 138,70'),
 sarc:lying+C(100,79,8)+A('72,82 100,71 140,70')+R(140,82,140,72),
 clam:F+H(20,58)+P('27,62 78,70')+P('20,66 18,86')+P('78,72 104,80 82,86')+A('78,70 110,56 86,82')+B(104,80,110,56),
 shift:F+H(80,12)+P('80,19 80,50')+P('80,27 64,38')+P('80,27 98,38')+P('64,38 58,88')+P('98,38 106,88')+P('80,50 74,88')+A('80,50 88,88')+R(110,60,138,60)+R(50,60,22,60),
 squat:F+V(130)+P('100,36 130,40')+H(96,22)+P('96,29 86,54')+A('86,54 104,62 98,88'),
 wall:F+'<line class="fl" x1="40" y1="8" x2="40" y2="88" stroke-width="2"/>'+H(50,22)+P('48,29 48,56')+P('48,36 62,50')+A('48,56 76,64 82,88'),
 bridge:F+H(16,80)+P('22,84 34,86')+A('24,82 80,64')+P('80,64 106,58 110,86'),
 tke:F+V(26)+B(26,64,86,66)+H(94,12)+P('94,19 94,48')+P('94,26 84,40')+A('94,48 88,66 92,88')+P('94,48 104,68 106,88'),
 balance:F+V(130)+P('80,30 128,40')+H(80,14)+P('80,21 80,52')+P('80,29 64,44')+A('80,52 83,70 80,88')+P('80,52 96,64 108,70'),
 bike:F+C(112,70,15)+'<line class="fl" x1="70" y1="44" x2="112" y2="70" stroke-width="2.5"/><line class="fl" x1="112" y1="70" x2="120" y2="32" stroke-width="2.5"/><line class="fl" x1="60" y1="88" x2="80" y2="52" stroke-width="2.5"/><line class="fl" x1="62" y1="44" x2="80" y2="44" stroke-width="3"/>'+H(84,12)+P('80,19 70,42')+P('82,26 118,32')+A('70,42 98,56 108,74')+P('70,42 88,66 100,80'),
 step:F+K(84,68,56,20)+H(98,10)+P('98,17 98,46')+P('98,24 86,40')+P('98,24 110,38')+A('98,46 112,56 110,68')+P('98,46 90,66 82,88'),
 band:F+H(80,22)+P('80,29 78,54')+P('80,36 66,48')+P('80,36 94,48')+A('78,54 62,70 56,88')+P('78,54 96,70 102,88')+B(60,78,99,78)+R(112,56,140,56),
 heel:F+H(80,10)+P('80,17 80,48')+P('80,25 68,40')+P('80,25 92,40')+A('80,48 76,68 76,82 82,86')+P('80,48 86,68 86,82 92,86')+R(110,80,110,62),
 wobble:F+'<path d="M58 80 Q80 98 102 80" fill="none" class="fl" stroke-width="2.5"/><line x1="52" y1="80" x2="108" y2="80" class="b" stroke-width="3"/>'+H(80,8)+P('80,15 80,44')+P('80,22 62,34')+P('80,22 98,34')+A('80,44 84,62 80,79')+P('80,44 94,56 104,62'),
 rdl:F+A('82,52 82,88')+P('82,52 42,42')+H(34,39)+P('48,44 48,66')+P('82,52 132,42'),
 split:F+H(80,14)+P('80,21 80,50')+P('80,28 72,46')+A('80,50 104,64 104,88')+P('80,50 70,74 46,86'),
 splank:F+P('18,86 32,86')+P('32,86 36,62')+H(28,52)+A('36,62 132,85'),
 pallof:F+V(18)+B(18,40,92,40)+H(108,14)+P('108,21 108,52')+P('108,28 94,40')+A('108,52 98,70 96,88')+P('108,52 118,70 120,88')
};
const svg=d=>`<svg class="fig" viewBox="0 0 160 96" aria-hidden="true"><defs><marker id="ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M2 1L8 5L2 9" fill="none" stroke="#1f8fcf" stroke-width="1.6"/></marker></defs>${d}</svg>`;
window.figureSVG=name=>fig[name]?svg(fig[name]):svg(F);
})();

/* Movement for the exercise player. Each part moves between pose a (start / rest) and pose b (the
   position in the printed drawing). mode 'rep' = moves back and forth once per repetition (period in s),
   'hold' = goes to pose b while holding and back to a while relaxing. Movements stay within the drawing:
   heel slides stop at the drawn 30° / 60°, squats at the drawn depth. Figures not listed stay still. */
window.figureMotion = {
 pump:   { mode: 'rep', period: 1.2, parts: [{ sel: 'polyline[points="134,84 138,72"]', points: ['134,84 138,72', '134,84 147,79'] }] },
 quad:   { mode: 'hold', parts: [{ sel: 'polyline[points="72,82 140,84"]', pulse: [4.5, 8] }] },
 glute:  { mode: 'hold', parts: [{ sel: 'circle[r="9"]', attrs: { r: [9, 7] }, pulse: [1.6, 3.4] }] },
 slr:    { mode: 'rep', period: 3.2, parts: [{ sel: 'polyline[points="72,82 134,58"]', points: ['72,82 140,83', '72,82 134,58'] }] },
 slide30:{ mode: 'rep', period: 3.6, parts: [{ sel: 'polyline[points="72,82 102,74 132,86"]', points: ['72,82 106,83 140,85', '72,82 102,74 132,86'] }] },
 slide60:{ mode: 'rep', period: 4.2, parts: [{ sel: 'polyline[points="72,82 96,58 120,86"]', points: ['72,82 106,83 140,85', '72,82 96,58 120,86'] }] },
 crutch: { mode: 'rep', period: 2.4, parts: [{ sel: 'polyline[points="80,50 90,70 94,82"]', points: ['80,50 90,70 94,82', '80,50 77,70 73,85'] }] },
 side:   { mode: 'rep', period: 3.2, parts: [{ sel: 'polyline[points="80,76 138,54"]', points: ['80,76 142,80', '80,76 138,54'] }] },
 prone:  { mode: 'rep', period: 3, parts: [{ sel: 'polyline[points="82,84 138,70"]', points: ['82,84 140,86', '82,84 138,70'] }] },
 sarc:   { mode: 'rep', period: 5, plateau: 0.45, parts: [{ sel: 'polyline[points="72,82 100,71 140,70"]', points: ['72,82 100,71 128,87', '72,82 100,71 140,70'] }] },
 clam:   { mode: 'rep', period: 3, parts: [
   { sel: 'polyline[points="78,70 110,56 86,82"]', points: ['78,70 104,77 84,84', '78,70 110,56 86,82'] },
   { sel: 'line[x1="104"][y1="80"]', attrs: { x2: [104, 110], y2: [77, 56] } }] },
 shift:  { mode: 'rep', period: 3.2, parts: [{ sel: 'polyline, circle.h', translate: [[-5, 0], [5, 0]] }] },
 squat:  { mode: 'rep', period: 3.6, parts: [
   { sel: 'circle.h', attrs: { cx: [94, 96], cy: [14, 22] } },
   { sel: 'polyline[points="96,29 86,54"]', points: ['94,21 90,46', '96,29 86,54'] },
   { sel: 'polyline[points="86,54 104,62 98,88"]', points: ['90,46 100,66 98,88', '86,54 104,62 98,88'] },
   { sel: 'polyline[points="100,36 130,40"]', points: ['98,28 130,32', '100,36 130,40'] }] },
 wall:   { mode: 'hold', parts: [
   { sel: 'circle.h', attrs: { cy: [12, 22] } },
   { sel: 'polyline[points="48,29 48,56"]', points: ['48,19 48,48', '48,29 48,56'] },
   { sel: 'polyline[points="48,36 62,50"]', points: ['48,26 60,42', '48,36 62,50'] },
   { sel: 'polyline[points="48,56 76,64 82,88"]', points: ['48,48 60,68 66,88', '48,56 76,64 82,88'] }] },
 bridge: { mode: 'rep', period: 3.6, parts: [
   { sel: 'polyline[points="24,82 80,64"]', points: ['24,82 80,84', '24,82 80,64'] },
   { sel: 'polyline[points="80,64 106,58 110,86"]', points: ['80,84 102,62 110,86', '80,64 106,58 110,86'] }] },
 tke:    { mode: 'rep', period: 3, parts: [
   { sel: 'polyline[points="94,48 88,66 92,88"]', points: ['94,48 101,67 92,88', '94,48 88,66 92,88'] },
   { sel: 'line[x1="26"][y1="64"]', attrs: { x2: [99, 86] } }] },
 balance:{ mode: 'rep', period: 4, parts: [{ sel: 'polyline, circle.h', translate: [[-1.5, 0], [1.5, 0]] }] },
 wobble: { mode: 'rep', period: 3.4, parts: [{ sel: 'polyline, circle.h', translate: [[-2, 0], [2, 0]] }] },
 bike:   { mode: 'rep', period: 1.4, parts: [
   { sel: 'polyline[points="70,42 98,56 108,74"]', points: ['70,42 98,56 108,74', '70,42 88,66 100,80'] },
   { sel: 'polyline[points="70,42 88,66 100,80"]', points: ['70,42 88,66 100,80', '70,42 98,56 108,74'] }] },
 step:   { mode: 'rep', period: 3.6, parts: [
   { sel: 'circle.h, polyline[points="98,17 98,46"], polyline[points="98,24 86,40"], polyline[points="98,24 110,38"]', translate: [[0, 0], [0, -6]] },
   { sel: 'polyline[points="98,46 112,56 110,68"]', points: ['98,46 112,56 110,68', '98,40 106,54 110,68'] },
   { sel: 'polyline[points="98,46 90,66 82,88"]', points: ['98,46 90,66 82,88', '98,40 100,56 104,66'] }] },
 band:   { mode: 'rep', period: 2.4, parts: [
   { sel: 'polyline[points="78,54 62,70 56,88"]', points: ['78,54 66,70 62,88', '78,54 62,70 56,88'] },
   { sel: 'polyline[points="78,54 96,70 102,88"]', points: ['78,54 92,70 96,88', '78,54 96,70 102,88'] },
   { sel: 'line[x1="60"][y1="78"]', attrs: { x1: [64, 60], x2: [94, 99] } }] },
 heel:   { mode: 'rep', period: 3, parts: [
   { sel: 'circle.h, polyline[points="80,17 80,48"], polyline[points="80,25 68,40"], polyline[points="80,25 92,40"]', translate: [[0, 0], [0, -6]] },
   { sel: 'polyline[points="80,48 76,68 76,82 82,86"]', points: ['80,48 76,68 76,82 82,86', '80,42 76,62 78,79 83,86'] },
   { sel: 'polyline[points="80,48 86,68 86,82 92,86"]', points: ['80,48 86,68 86,82 92,86', '80,42 86,62 88,79 93,86'] }] },
 rdl:    { mode: 'rep', period: 4, parts: [
   { sel: 'circle.h', attrs: { cx: [82, 34], cy: [16, 39] } },
   { sel: 'polyline[points="82,52 42,42"]', points: ['82,52 82,23', '82,52 42,42'] },
   { sel: 'polyline[points="48,44 48,66"]', points: ['82,30 84,52', '48,44 48,66'] },
   { sel: 'polyline[points="82,52 132,42"]', points: ['82,52 86,88', '82,52 132,42'] }] },
 split:  { mode: 'rep', period: 3.6, parts: [
   { sel: 'circle.h, polyline[points="80,21 80,50"], polyline[points="80,28 72,46"]', translate: [[0, -6], [0, 0]] },
   { sel: 'polyline[points="80,50 104,64 104,88"]', points: ['80,44 100,66 104,88', '80,50 104,64 104,88'] },
   { sel: 'polyline[points="80,50 70,74 46,86"]', points: ['80,44 66,70 46,86', '80,50 70,74 46,86'] }] },
 splank: { mode: 'hold', parts: [{ sel: 'polyline[points="36,62 132,85"]', pulse: [4.5, 7] }] },
 pallof: { mode: 'rep', period: 3, parts: [
   { sel: 'polyline[points="108,28 94,40"]', points: ['108,28 94,40', '108,28 82,34'] },
   { sel: 'line[x1="18"][y1="40"]', attrs: { x2: [92, 82], y2: [40, 34] } }] }
};

/* Binds a motion spec to a rendered <svg>; returns set(v) with v in 0..1 (0 = pose a, 1 = pose b). */
window.bindFigureMotion = function (svgEl, name) {
  const M = window.figureMotion[name];
  if (!M || !svgEl) return null;
  const nums = s => s.trim().split(/[\s,]+/).map(Number);
  const parts = [];
  M.parts.forEach(p => {
    const els = Array.from(svgEl.querySelectorAll(p.sel));
    els.forEach(el => parts.push({ el, p, A: p.points && nums(p.points[0]), B: p.points && nums(p.points[1]) }));
  });
  const lerp = (a, b, v) => a + (b - a) * v;
  function set(v) {
    parts.forEach(({ el, p, A, B }) => {
      if (A) { const o = []; for (let i = 0; i < A.length; i += 2) o.push(lerp(A[i], B[i], v).toFixed(1) + ',' + lerp(A[i + 1], B[i + 1], v).toFixed(1)); el.setAttribute('points', o.join(' ')); }
      if (p.attrs) for (const k in p.attrs) el.setAttribute(k, lerp(p.attrs[k][0], p.attrs[k][1], v).toFixed(1));
      if (p.translate) el.setAttribute('transform', `translate(${lerp(p.translate[0][0], p.translate[1][0], v).toFixed(2)} ${lerp(p.translate[0][1], p.translate[1][1], v).toFixed(2)})`);
      if (p.pulse) el.style.strokeWidth = lerp(p.pulse[0], p.pulse[1], v).toFixed(2);
    });
  }
  return { mode: M.mode, period: M.period || 3, plateau: M.plateau || 0.12, set, count: parts.length };
};
