// Rule tests.  node games/test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const rules = (id, names) => {
  const src = readFileSync(new URL(id + '.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const m = src.match(/\/\*<rules>\*\/\n([\s\S]*?)\/\*<\/rules>\*\//);
  return new Function(`${m[1]}\nreturn { ${names} };`)();
};
let n = 0;
const test = (name, fn) => { const t = Date.now(); fn(); n++; console.log(`ok  ${name} (${Date.now() - t} ms)`); };
const seeded = (s) => () => ((s = (s * 48271) % 2147483647) / 2147483647);

// ---------------- chess
const { Chess } = rules('mains-chess', 'Chess');
const sq = (a) => (8 - a[1]) * 8 + 'abcdefgh'.indexOf(a[0]);
const uci = (p, t) => {
  const m = Chess.legal(p).find((x) => (x & 63) === sq(t.slice(0, 2)) && (x >> 6 & 63) === sq(t.slice(2, 4)) && (t[4] ? x >> 12 === ' pnbrqk'.indexOf(t[4]) - 0 : true));
  assert.ok(m !== undefined, 'illegal ' + t);
  return m;
};
const line = (start, text) => {
  let p = start;
  const seen = [Chess.key(p)];
  for (const t of text.split(' ')) { p = Chess.make(p, uci(p, t)); seen.push(Chess.key(p)); }
  return { p, seen, status: Chess.status(p, seen) };
};
test('chess perft from the start: 20, 400, 8902, 197281', () => {
  [20, 400, 8902, 197281].forEach((v, i) => assert.equal(Chess.perft(Chess.start(), i + 1), v));
});
test('chess perft on castling, en passant, pin and promotion positions', () => {
  const kiwi = Chess.fen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  assert.deepEqual([1, 2, 3].map((d) => Chess.perft(kiwi, d)), [48, 2039, 97862]);
  const ends = Chess.fen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
  assert.deepEqual([1, 2, 3, 4].map((d) => Chess.perft(ends, d)), [14, 191, 2812, 43238]);
  const promo = Chess.fen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1');
  assert.deepEqual([1, 2, 3].map((d) => Chess.perft(promo, d)), [6, 264, 9467]);
});
test('chess mate, stalemate, repetition, fifty moves, bare material', () => {
  assert.equal(line(Chess.start(), 'f2f3 e7e5 g2g4 d8h4').status, 'mate');
  assert.equal(Chess.status(Chess.fen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), []), 'stalemate');
  const shuffle = 'g1f3 g8f6 f3g1 f6g8';
  assert.equal(line(Chess.start(), shuffle).status, '');
  assert.equal(line(Chess.start(), `${shuffle} ${shuffle}`).status, 'repetition');
  assert.equal(Chess.status(Chess.fen('k7/8/8/8/8/8/8/KR6 w - - 100 80'), []), 'fifty');
  assert.equal(Chess.status(Chess.fen('k7/8/8/8/8/8/8/KB6 w - - 0 1'), []), 'material');
  assert.equal(Chess.status(Chess.fen('k7/8/8/8/8/8/8/KP6 w - - 0 1'), []), '');
});
const run = (gen) => { let r, steps = 0, worst = 0; do { const t = performance.now(); r = gen.next(); worst = Math.max(worst, performance.now() - t); steps++; } while (!r.done); return { move: r.value, steps, worst }; };
test('chess computer: legal at every level, takes a mate in one, never blocks long', () => {
  const mid = line(Chess.start(), 'e2e4 e7e5 g1f3 b8c6 f1c4').p;
  for (const level of [0, 1, 2]) {
    const r = run(Chess.search(mid, level, [Chess.key(mid)]));
    assert.ok(Chess.legal(mid).includes(r.move));
    console.log(`      level ${level}: ${r.steps} slices, longest ${r.worst.toFixed(1)} ms`);
    assert.ok(r.worst < 60);
  }
  const mate = Chess.fen('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
  for (const level of [1, 2]) assert.equal(run(Chess.search(mate, level, [])).move, sq('d1') | sq('d8') << 6);
});

// ---------------- sudoku
const su = rules('nine-outlets', 'solve, generate, box');
test('sudoku: every generated puzzle has exactly one answer', () => {
  const rand = seeded(7);
  for (const clues of [40, 32, 26]) for (let k = 0; k < 8; k++) {
    const { puzzle, full } = su.generate(clues, rand), out = [];
    assert.equal(su.solve(puzzle, 2, out), 1);
    assert.deepEqual(out, full);
    assert.ok(puzzle.filter(Boolean).length <= clues + 6);
    for (let v = 1; v <= 9; v++) assert.equal(full.filter((x) => x === v).length, 9);
  }
});
test('sudoku solver sees two answers and clashes', () => {
  assert.equal(su.solve(Array(81).fill(0), 2), 2);
  const bad = Array(81).fill(0); bad[0] = bad[1] = 5;
  assert.equal(su.solve(bad, 2), 0);
});

// ---------------- solitaire
const so = rules('cable-drawer', 'deal, canMove, move, draw, target, won');
const C = (s, r) => s * 13 + r; // 0 spade, 1 heart, 2 club, 3 diamond
test('solitaire deal and moves', () => {
  const s = so.deal(Array.from({ length: 52 }, (_, i) => i));
  assert.deepEqual(s.p.slice(6).map((c) => c.length), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(s.p[0].length, 24);
  const t = { p: Array.from({ length: 13 }, () => []), down: [0, 0, 0, 0, 0, 0, 0], moves: 0 };
  t.p[6] = [C(2, 5), C(0, 8)]; t.down[0] = 1;       // black nine on top
  t.p[7] = [C(1, 7)];                               // red eight
  t.p[8] = [C(2, 7)];                               // black eight
  t.p[9] = [C(3, 12)];                              // red king
  t.p[1] = [C(1, 0)];                               // ace of hearts
  assert.ok(so.canMove(t, 7, 0, 6), 'red on black');
  assert.ok(!so.canMove(t, 8, 0, 6), 'black on black');
  assert.ok(!so.canMove(t, 6, 0, 10), 'face-down cards stay');
  assert.ok(so.canMove(t, 9, 0, 10), 'king to empty column');
  assert.ok(!so.canMove(t, 7, 0, 10), 'only kings to empty columns');
  assert.ok(so.canMove(t, 1, 0, 3), 'ace to its foundation');
  assert.ok(!so.canMove(t, 1, 0, 2), 'not to another suit');
  assert.ok(!so.canMove(t, 1, 0, 0), 'nothing goes to the stock');
  so.move(t, 7, 0, 6);
  t.p[10] = [C(3, 9)]; // red ten takes the black nine and the eight on it
  assert.ok(so.canMove(t, 6, 1, 10));
  so.move(t, 6, 1, 10);
  assert.equal(t.down[0], 0, 'card under a lifted run turns face up');
});
test('solitaire stock cycles without losing cards; random play keeps 52', () => {
  const rand = seeded(11);
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i; i--) { const j = rand() * (i + 1) | 0; [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const s = so.deal(deck), first = s.p[0].slice();
  for (let i = 0; i < 25; i++) so.draw(s);
  assert.deepEqual(s.p[0], first);
  for (let n = 0; n < 4000; n++) {
    const a = rand() * 13 | 0, k = rand() * s.p[a].length | 0, b = rand() * 13 | 0;
    if (so.canMove(s, a, k, b)) so.move(s, a, k, b); else if (rand() < .1) so.draw(s);
  }
  assert.equal(new Set(s.p.flat()).size, 52);
  assert.equal(s.p.flat().length, 52);
});

// ---------------- reversi
const rv = rules('polarity', 'flips, legal, play, start, total, choose');
test('reversi opening moves, flips and full games', () => {
  const b = rv.start();
  assert.deepEqual(rv.legal(b, 1), [19, 26, 37, 44]);
  assert.deepEqual(rv.flips(b, 19, 1), [27]);
  assert.deepEqual(rv.flips(b, 0, 1), []);
  assert.deepEqual(rv.flips(b, 27, 1), [], 'taken square');
  const edge = Array(64).fill(0); edge[7] = -1; edge[8] = 1;
  assert.deepEqual(rv.flips(edge, 6, 1), [], 'no wrapping round the edge');
  const rand = seeded(3);
  for (const level of [0, 1, 2]) {
    let g = rv.start(), who = 1, passes = 0, worst = 0;
    while (passes < 2) {
      if (!rv.legal(g, who).length) { who = -who; passes++; continue; }
      passes = 0;
      const t = performance.now();
      const m = rv.choose(g, who, level, rand);
      worst = Math.max(worst, performance.now() - t);
      assert.ok(rv.legal(g, who).includes(m));
      g = rv.play(g, m, who); who = -who;
    }
    console.log(`      level ${level}: ${rv.total(g, 1)}-${rv.total(g, -1)}, slowest move ${worst.toFixed(0)} ms`);
  }
});

// ---------------- four in a row
const four = rules('four-pins', 'landing, winner, choose, replay');
test('four in a row: gravity, wins, illegal drops, blocking', () => {
  assert.equal(four.replay([0, 0, 0, 0, 0, 0, 0], 1), null, 'seventh into a full column');
  const win = four.replay([0, 1, 0, 1, 0, 1, 0], 1);
  assert.ok(four.winner(win.b));
  assert.equal(four.replay([0, 1, 0, 1, 0, 1, 0, 1], 1), null, 'no play after a win');
  assert.ok(four.winner(four.replay([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3], 1).b), 'diagonal');
  for (const level of [1, 2]) {
    assert.equal(four.choose(four.replay([0, 6, 0, 6, 0], 1).b, -1, level, seeded(5)), 0, 'blocks');
    assert.equal(four.choose(four.replay([6, 0, 6, 0, 5, 0, 5], 1).b, -1, level, seeded(5)), 0, 'wins');
  }
});

// ---------------- the rest
const mw = rules('live-wires', 'SIZES, around, lay, count, open, cleared');
test('live wires: first tap is safe, flood opens, clearing is detected', () => {
  const rand = seeded(9);
  for (const [w, h, k] of mw.SIZES) for (let t = 0; t < 200; t++) {
    const first = rand() * w * h | 0, live = mw.lay(w, h, k, first, rand), view = Array(w * h).fill(0);
    assert.equal(live.filter(Boolean).length, k);
    assert.equal(mw.count(live, first, w, h), 0);
    assert.ok(mw.open(live, view, first, w, h));
    live.forEach((v, i) => { if (v) assert.equal(view[i], 0); else mw.open(live, view, i, w, h); });
    assert.ok(mw.cleared(live, view));
    assert.ok(!mw.open(live, view, live.indexOf(1), w, h));
  }
});
const lo = rules('blackout', 'toggle, solve, puzzle');
test('blackout: every puzzle is solvable and at least as long as its level', () => {
  const rand = seeded(13);
  for (const level of [0, 1, 2]) for (let t = 0; t < 60; t++) {
    const a = lo.puzzle(level, rand), sol = lo.solve(a);
    assert.ok(sol.length >= [3, 6, 9][level]);
    sol.forEach((i) => lo.toggle(a, i));
    assert.ok(a.every((v) => !v));
  }
  const one = Array(25).fill(0); one[0] = 1;
  assert.equal(lo.solve(one), null, 'a lone lamp cannot be darkened');
});
const cr = rules('cord-run', 'generate, flow, turnBits');
test('cord run: scrambled boards start unsolved and can be solved by twisting', () => {
  const rand = seeded(17);
  for (const [w, h] of [[5, 6], [6, 7], [7, 9]]) for (let t = 0; t < 50; t++) {
    const p = cr.generate(w, h, rand);
    assert.ok(!cr.flow(p).out);
    p.rot = p.tiles.map(() => 0);
    assert.ok(cr.flow(p).out);
  }
});
const fb = rules('fuse-box', 'load, LIMIT');
test('fuse box: exactly 13 clears, more blows', () => {
  const s = { c: [8, 12, 0, 0], score: 0, fuses: 3, chain: 0 };
  assert.equal(fb.load(s, 0, 5), 'clear'); assert.equal(s.score, 13);
  assert.equal(fb.load(s, 2, 8), 'load'); assert.equal(s.c[2], 8);
  assert.equal(fb.load(s, 1, 2), 'blow'); assert.equal(s.fuses, 2); assert.equal(s.c[1], 0);
});
console.log(`${n} test groups passed`);
