// The cords: every page on screen is wired to its plug in the strip, so you can always see what feeds what.
import { Spring, FEEL, clamp } from './motion.js';

export function createCords(app) {
  const el = document.getElementById('cords'), NS = 'http://www.w3.org/2000/svg';
  const make = (cls) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', cls); el.append(p); return p; };
  const main = make('cord'), mainEnd = make('jack'), second = make('cord'), secondEnd = make('jack');
  const port = new Spring({ y: 200 }, draw, { k: 210, c: 17 });
  let placed = false;
  function draw() {
    if (!app.strip || !app.stage) return;
    const [a, b] = app.stage.visible(), rs = app.stage.rects(), A = app.strip.anchor(a), ra = rs.get(a);
    if (!A || !ra) return;
    const y2 = port.x.y, x2 = ra.x, mid = (A.x + x2) / 2, bend = clamp((A.y - y2) * 0.25, -26, 26);
    main.setAttribute('d', `M${A.x - 3} ${A.y}C${mid + 3} ${A.y + bend * 0.4} ${mid - 3} ${y2 - bend * 0.4} ${x2 - 4} ${y2}`);
    mainEnd.setAttribute('d', `M${x2 - 2.5} ${y2 - 8}V${y2 + 8}`);
    if (b === undefined) { second.setAttribute('d', ''); secondEnd.setAttribute('d', ''); return; }
    const B = app.strip.anchor(b), rb = rs.get(b); if (!B || !rb) return;
    const gx = ra.x - 7, low = innerHeight - 4.5, bx = rb.x + 34, r = 6, by = rb.y + rb.h + 1.5;
    second.setAttribute('d', `M${B.x - 3} ${B.y}H${gx - r}Q${gx} ${B.y} ${gx} ${B.y + r}V${low - r}Q${gx} ${low} ${gx + r} ${low}H${bx - 3}Q${bx} ${low} ${bx} ${by + 1}`);
    secondEnd.setAttribute('d', `M${bx - 9} ${by}H${bx + 9}`);
  }
  function update() {
    const A = app.strip?.anchor(app.stage.visible()[0]), a = app.stage.area(); if (!A) return;
    const y = clamp(A.goal, a.y + 26, a.y + a.h - 26);
    placed ? port.to({ y }) : port.set({ y }); placed = true; draw();
  }
  return { update, draw };
}
