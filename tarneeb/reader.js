// Reads the phone game through a camera. Look finds the phone in a picture and reads cards, bids and counters.
// Track turns those readings into the round, waiting until a reading has held still before it believes it.
'use strict';
const Look = (() => {
  let W = null;
  function load(raw) { // raw: { net: [{shape, scale, data(base64 int8)}] }
    W = {};
    for (const k in raw) W[k] = raw[k].map(t => { const s = typeof atob === 'function' ? atob(t.data) : Buffer.from(t.data, 'base64').toString('binary'), n = s.length, a = new Float32Array(n), row = n / t.shape[0];
      for (let i = 0; i < n; i++) a[i] = (s.charCodeAt(i) << 24 >> 24) * t.scale[i / row | 0]; return { shape: t.shape, a }; });
  }
  // ---- small networks; pictures are stored row by row, channels last ----
  function conv(x, h, w, c, K, B, st) {
    const o = K.shape[0], k = K.a, b = B.a, H = Math.ceil(h / st), Wd = Math.ceil(w / st), y = new Float32Array(H * Wd * o), n = 9 * c, buf = new Float32Array(n);
    for (let i = 0; i < H; i++) for (let j = 0; j < Wd; j++) {
      let p = 0; for (let di = -1; di < 2; di++) { const r = i * st + di; for (let dj = -1; dj < 2; dj++) { const q = j * st + dj; if (r < 0 || q < 0 || r >= h || q >= w) { for (let e = 0; e < c; e++) buf[p++] = 0; } else { let s = (r * w + q) * c; for (let e = 0; e < c; e++) buf[p++] = x[s++]; } } }
      const at = (i * Wd + j) * o;
      for (let f = 0; f < o; f++) { let s = b[f], q = f * n, e = 0; for (; e < n - 2; e += 3) s += buf[e] * k[q + e] + buf[e + 1] * k[q + e + 1] + buf[e + 2] * k[q + e + 2]; y[at + f] = s > 0 ? s : 0; }
    }
    return [y, H, Wd, o];
  }
  function dense(x, K, B, relu) { const [o, n] = K.shape, y = new Float32Array(o); for (let f = 0; f < o; f++) { let s = B.a[f]; for (let e = 0, q = f * n; e < n; e++) s += x[e] * K.a[q + e]; y[f] = relu && s < 0 ? 0 : s; } return y; }
  const STEP = { card: [1, 2, 1, 2, 2], misc: [1, 2, 1, 2, 2], find: [2, 2, 1, 2, 1, 2], tune: [2, 2, 1, 2, 2, 1] };
  function run(net, x, h, w) {
    const T = W[net]; let c = 3, i = 0; let m = 0, v = 0; const n = x.length; for (let e = 0; e < n; e++) m += x[e]; m /= n; for (let e = 0; e < n; e++) { const d = x[e] - m; v += d * d; } const g = 1 / (Math.sqrt(v / (n - 1)) + 0.08);
    for (let e = 0; e < n; e++) x[e] = (x[e] - m) * g;
    for (const st of STEP[net]) { [x, h, w, c] = conv(x, h, w, c, T[i], T[i + 1], st); i += 2; }
    return dense(dense(x, T[i], T[i + 1], true), T[i + 2], T[i + 3], false);
  }
  // ---- geometry ----
  function homog(s, d) { // 3x3 taking four points s to four points d
    const A = []; for (let i = 0; i < 4; i++) { const [x, y] = s[i], [u, v] = d[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); }
    for (let i = 0; i < 8; i++) { let p = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; const q = A[i][i] || 1e-12; for (let c = i; c < 9; c++) A[i][c] /= q; for (let r = 0; r < 8; r++) if (r !== i) { const f = A[r][i]; if (f) for (let c = i; c < 9; c++) A[r][c] -= f * A[i][c]; } }
    return [...A.map(r => r[8]), 1];
  }
  const at = (H, x, y) => { const z = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z]; };
  // Cut a box out of the picture: H takes box coordinates to camera pixels. Each output dot averages ss x ss samples.
  function cut(F, H, x0, y0, bw, bh, h, w, ss) {
    const o = new Float32Array(h * w * 3), { d, w: FW, h: FH } = F, k = 1 / (255 * ss * ss);
    for (let i = 0; i < h * ss; i++) for (let j = 0; j < w * ss; j++) {
      const x = x0 + (j + 0.5) / (w * ss) * bw, y = y0 + (i + 0.5) / (h * ss) * bh, z = H[6] * x + H[7] * y + H[8], u = (H[0] * x + H[1] * y + H[2]) / z - 0.5, v = (H[3] * x + H[4] * y + H[5]) / z - 0.5;
      const a = Math.floor(u), b = Math.floor(v); if (a < 0 || b < 0 || a >= FW - 1 || b >= FH - 1) continue;
      const fx = u - a, fy = v - b, p = (b * FW + a) * 4, q = p + FW * 4, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy, t = ((i / ss | 0) * w + (j / ss | 0)) * 3;
      for (let c = 0; c < 3; c++) o[t + c] += (d[p + c] * A + d[p + 4 + c] * B + d[q + c] * C + d[q + 4 + c] * D) * k;
    }
    return o;
  }
  const SW = 592, SH = 1280, BOX = [[0, 0], [SW, 0], [SW, SH], [0, SH]];
  const soft = (o, a, b) => { let m = -1e9; for (let i = a; i < b; i++) m = Math.max(m, o[i]); let s = 0; const r = []; for (let i = a; i < b; i++) s += r[i - a] = Math.exp(o[i] - m); return r.map(x => x / s); };
  // Where is the phone? side: 0 upright, 1 or 3 when it is held on its side.
  function find(F, side) {
    const view = side ? F.w : F.h, wide = view * 1.78, X = side ? F.h : F.w, off = side ? (wide - X) / 2 : 0, full = side ? wide : F.w; // the upright view uses the whole picture
    const turnPt = (x, y) => side === 1 ? [y, F.h - (x - off)] : side === 3 ? [F.w - y, x - off] : [x, y];
    const H = homog([[0, 0], [1, 0], [1, 1], [0, 1]], [[0, 0], [full, 0], [full, view], [0, view]].map(p => turnPt(...p)));
    const o = run('find', cut(F, H, 0, 0, 1, 1, 96, 160, 4), 96, 160), q = []; for (let i = 0; i < 4; i++) q.push(turnPt((o[2 * i] + 0.5) * full, (o[2 * i + 1] + 0.5) * view));
    return { q, ok: 1 / (1 + Math.exp(-o[8])) };
  }
  function tune(F, q) { // nudge the four corners
    const H = homog([[0, 0], [1, 0], [1, 1], [0, 1]], q), o = run('tune', cut(F, H, -0.1, -0.1, 1.2, 1.2, 224, 112, 3), 224, 112), n = []; let move = 0;
    for (let i = 0; i < 4; i++) { const a = o[2 * i], b = o[2 * i + 1]; move = Math.max(move, Math.abs(a), Math.abs(b)); n.push(at(H, [0, 1, 1, 0][i] + a, [0, 0, 1, 1][i] + b)); }
    return { q: n, ok: 1 / (1 + Math.exp(-o[8])), move };
  }
  const area = q => { let s = 0; for (let i = 0; i < 4; i++) { const [a, b] = q[i], [c, d] = q[i + 1 & 3]; s += a * d - b * c; } return s / 2; };
  function locate(F, was) { // was: corners from the last picture
    const good = r => r.ok > 0.5 && r.move < 0.05 && area(r.q) > F.w * F.h * 0.05;
    if (was) { let r = tune(F, was); if (r.move > 0.012) r = tune(F, r.q); if (good(r)) return r; }
    let top = null; for (const side of [0, 1, 3]) { let r = find(F, side); if (r.ok < 0.3 || area(r.q) <= 0) continue; for (let i = 0; i < 4 && area(r.q) > 0; i++) r = tune(F, r.q); if (good(r) && (!top || r.move < top.move)) top = r; if (top && !side) break; }
    return top;
  }
  // ---- reading ----  seats: 0 me, 1 right, 2 top, 3 left. suits: spades hearts diamonds clubs.
  const TAB = [[251, 606], [323, 506], [251, 405], [180, 506]], MIN = [[515, 251], [549, 220], [515, 195], [481, 220]], AV = [[96, 1160], [523, 577], [296, 262], [68, 577]], BUB = [[96, 1164], [495, 583], [296, 270], [95, 584]], WON = [[464, 1134], [481, 664], [339, 352], [112, 666]];
  const spots = n => { const p = n > 1 ? Math.min(85.5, 449 / (n - 1)) : 0, x = 296.5 - (128 + p * (n - 1)) / 2; return Array.from({ length: n }, (_, i) => x + i * p); };
  function read(F, q, hint = {}) {
    const H = homog(BOX, q);
    const card = (x, y, w, h) => { const o = run('card', cut(F, H, x, y, w, h, 40, 20, 2), 40, 20), r = soft(o, 0, 14), s = soft(o, 14, 18); return { none: r[13], r: r.slice(0, 13), s }; };
    const misc = (x, y, z) => { const r = soft(run('misc', cut(F, H, x - z / 2, y - z / 2, z, z, 32, 32, 2), 32, 32), 0, 21); let k = 0; for (let i = 1; i < 21; i++) if (r[i] > r[k]) k = i; return { k, p: r[k] }; };
    const memo = new Map(), hc = x => { const k = Math.round(x); if (!memo.has(k)) memo.set(k, card(x, 901, 37, 77)); return memo.get(k); };
    // The hand: try the number of cards we expect first, then every other number.
    const score = n => { let s = 0; for (const x of spots(n)) { s += Math.log(1 - hc(x).none + 1e-4); if (s < -3) return -9; } return s / n; };
    let n = 0, best = -0.12; const beside = m => { const s = spots(m); return s[0] > 40 ? hc(s[0] - 40).none : 1; };
    for (const m of [...new Set([hint.n, hint.n - 1, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])]) if (m > 0 && m < 14) { const v = score(m); if (v > -0.12 && (m === hint.n || beside(m) > 0.5) && v > best + (n > m ? 0.05 : 0)) { best = v; n = m; if (m === hint.n && v > -0.05 && m > 6) break; } }
    const out = { n, hand: n ? spots(n).map(hc) : [], table: TAB.map(([x, y]) => card(x, y, 26, 54)), last: MIN.map(([x, y]) => card(x, y, 28, 53)), bub: BUB.map(([x, y]) => misc(x, y, 56)), won: WON.map(([x, y]) => misc(x, y, 30)), suit: misc(453, 1202, 36), bid: misc(478, 1203, 36), turn: -1, ask: 0 };
    const t = AV.map(([x, y], i) => { const m = misc(x, y, 64); return m.k === 1 ? m.p : 0; }), g = Math.max(...t); if (g > 0.7 && t.filter(x => x > 0.5).length === 1) out.turn = t.indexOf(g);
    // The bid window: yellow buttons with the numbers still allowed.
    const seen = new Set(); let yellow = 0;
    for (const cy of [515, 544, 572, 601, 629]) for (const cx of [238, 296, 354]) { const p = cut(F, H, cx - 18, cy - 18, 36, 36, 4, 4, 2); let r = 0, gg = 0, b = 0; for (let i = 0; i < 48; i += 3) { r += p[i]; gg += p[i + 1]; b += p[i + 2]; }
      if (r > b * 1.9 && gg > b * 1.45 && r / 16 > 0.35) { yellow++; const m = misc(cx, cy, 44); if (m.k >= 10 && m.k <= 16 && m.p > 0.7) seen.add(m.k - 3); } }
    if (seen.size && yellow >= seen.size) { const lo = Math.min(...seen); if (seen.size >= 14 - lo - 1) out.ask = lo; }
    return out;
  }
  return { load, find, tune, locate, read, area, homog, at };
})();

const Track = (() => {
  const nx = p => p + 1 & 3, id = c => c.s * 13 + c.r, HOLD = 2;
  const beats = (a, b, trump) => a.s === b.s ? a.r > b.r : a.s === trump;
  const win = (t, trump) => { let w = 0; for (let i = 1; i < t.cards.length; i++) if (beats(t.cards[i], t.cards[w], trump)) w = i; return t.leader + w & 3; };
  // Adds up what a spot has shown over several pictures; a card counts once it is clear and has held.
  class Spot {
    constructor() { this.clear(); }
    clear() { this.r = new Float64Array(13); this.s = new Float64Array(4); this.n = 0; this.off = 0; this.top = -1; }
    put(c) {
      if (c.none > 0.5) { if (++this.off >= HOLD) { const o = this.off; this.clear(); this.off = o; } return; }
      const a = c.r.indexOf(Math.max(...c.r)), b = c.s.indexOf(Math.max(...c.s)), k = b * 13 + a, sure = c.r[a] * c.s[b] / (1 - c.none);
      if (sure > 0.8) { if (k !== this.top) { if (this.n) { this.odd = (this.odd || 0) + 1; if (this.odd < 2) return; } this.clear(); this.top = k; } this.odd = 0; }
      for (let i = 0; i < 13; i++) this.r[i] += Math.log(c.r[i] + 0.01); for (let i = 0; i < 4; i++) this.s[i] += Math.log(c.s[i] + 0.01); this.n++; this.off = 0;
    }
    get(need = HOLD) { if (this.n < need) return null; const pick = v => { let a = 0; for (let i = 1; i < v.length; i++) if (v[i] > v[a]) a = i; let g = 1e9; for (let i = 0; i < v.length; i++) if (i !== a) g = Math.min(g, v[a] - v[i]); return [a, g]; }; const [r, g] = pick(this.r), [s, h] = pick(this.s); return g > 2.5 && h > 2.5 ? { s, r } : null; }
  }
  class Same { // a plain value that must repeat
    constructor(need = HOLD) { this.need = need; this.v = null; this.n = 0; this.on = null; }
    put(v) { if (v === this.v) this.n++; else { this.v = v; this.n = 1; } if (this.n >= this.need) this.on = v; return this.on; }
  }
  const make = (auction) => {
    let T; const reset = () => { T = { hand: [], hn: new Same(), table: [0, 1, 2, 3].map(() => new Spot()), last: [0, 1, 2, 3].map(() => new Spot()), bub: [0, 1, 2, 3].map(() => new Same()), done: [null, null, null, null], turn: new Same(3), ask: new Same(3), vote: [0, 0, 0, 0], blank: 0, bid: new Same(3), won: [0, 1, 2, 3].map(() => new Same(3)), late: 0, off: 0, lost: 0, panel: '' }; }; reset();
    const handNow = () => { // cards read from the hand once every one is clear and they make sense together
      const c = T.hand.map(x => x.get(3)); if (!c.length || c.some(x => !x)) return null; const ids = c.map(id); if (new Set(ids).size !== ids.length) return null;
      const seen = new Set(); for (let i = 0; i < c.length; i++) { if (i && c[i].s === c[i - 1].s) { if (c[i].r <= c[i - 1].r) return null; } else { if (seen.has(c[i].s)) return null; seen.add(c[i].s); } } return c; };
    // Who led: count back from whose turn it is over the cards on the table.
    const lead = turn => { if (turn < 0) return -1; const on = T.table.map(x => x.get()); let p = turn; for (let k = 0; k < 3 && on[p + 3 & 3]; k++) p = p + 3 & 3; return on.some((x, q) => x && (q - p + 4 & 3) >= (turn - p + 4 & 3)) ? -1 : p; };
    // The little trump picture is hard to see, so its readings are added up.
    const vote = R => { const v = T.vote; if (R.suit.k >= 17 && R.bid.k >= 10) { v[R.suit.k - 17] += R.suit.p; T.blank = 0; } else if (R.suit.k === 0 && R.bid.k === 0) { if (++T.blank > 5) v.fill(0); } const m = Math.max(...v); if (m > 40) for (let i = 0; i < 4; i++) v[i] /= 2; return m > 2 && v.filter(x => x > m * 0.4).length === 1 ? v.indexOf(m) : -1; };
    // Change the round G to match the new reading. Returns true when something changed.
    function feed(G, R) {
      let ch = false; const n = T.hn.put(R.n);
      if (R.n !== T.hand.length) { if (n === R.n) T.hand = R.hand.map(() => new Spot()); } if (R.n === T.hand.length) R.hand.forEach((c, i) => T.hand[i].put(c));
      R.table.forEach((c, i) => T.table[i].put(c)); R.last.forEach((c, i) => T.last[i].put(c));
      const sure = (m, lo, hi) => m.p > 0.75 && m.k >= lo && m.k <= hi ? m.k : -1;
      const turn = T.turn.put(R.turn), ask = T.ask.put(R.ask), oSuit = vote(R), oBid = T.bid.put(sure(R.bid, 10, 16) - 3), won = R.won.map((m, i) => T.won[i].put(sure(m, 3, 16) - 3)), bub = R.bub.map((m, i) => T.bub[i].put(m.p > 0.75 && (m.k === 2 || m.k >= 10) ? m.k : 0));
      const order = oSuit >= 0 && oBid >= 7, hand = handNow(), sum = won.every(x => x >= 0) ? won[0] + won[1] + won[2] + won[3] : -1;
      const inHand = c => G.hand[c.s] >> c.r & 1, played = () => { const m = new Set(); for (const t of G.tricks) for (const c of t.cards) m.add(id(c)); return m; };
      const masks = cs => { const h = [0, 0, 0, 0]; for (const c of cs) h[c.s] |= 1 << c.r; return h; }, cur = () => G.tricks[G.tricks.length - 1], miss = G.miss || 0;

      // A fresh hand of 13 after a finished round starts the next one.
      if (hand && hand.length === 13 && !order && (G.stage === 'done' || (G.stage !== 'cards' && hand.filter(inHand).length < 7))) { if (++T.fresh > 3) { Object.assign(G, { stage: 'cards', hand: [0, 0, 0, 0], log: [], con: null, tricks: [], miss: 0, gone: null, base: null, lead: null, askBy: false, guess: false }); T.done = [null, null, null, null]; } else return false; } else T.fresh = 0;
      if (G.stage === 'done') return false;

      if (G.stage === 'cards') {
        if (!hand) return false;
        if (hand.length === 13) { G.hand = masks(hand); G.log = []; G.stage = 'bid'; G.guess = false; ch = true; if (turn >= 0) G.dealer = turn + 3 & 3; }
        else { // joined in the middle of the play: the counters must agree with the cards left in the hand
          const mine = T.table[0].get(); if (!order || sum < 0 || hand.length + (mine ? 1 : 0) + sum !== 13) return false;
          if (turn < 0) return false; return join(G, hand, won, sum, oBid, oSuit, turn); }
      }
      // ---- bids ----
      if (G.stage === 'bid' || G.stage === 'trump') {
        const a = () => auction(G.dealer, G.log), put = (p, b, sureOf = true) => { G.log.push({ p, b, ...(sureOf ? {} : { q: 1 }) }); ch = true; };
        for (let i = 0; i < 4; i++) { const p = (G.log.length ? nx(G.log[G.log.length - 1].p) : turn >= 0 ? turn : 0) + i & 3, v = bub[p]; if (G.stage === 'bid' && G.log.length && a().turn < 0) break; if (v === 0) { T.done[p] = null; continue; } if (v == null || T.done[p] === v) continue; 
          if (v >= 17) { T.done[p] = v; if (!order) { const b = G.log.filter(l => l.b).pop(); if (b && b.p === p) { G.con = { bid: b.b, by: p, trump: v - 17 }; G.stage = 'play'; ch = true; } } continue; }
          if (G.stage !== 'bid') continue; T.done[p] = v; const b = v === 2 ? 0 : v - 3, x = a(); if (b && b <= x.high && G.log.some(l => !l.q)) continue;
          if (!G.log.length) G.dealer = p + 3 & 3; else for (let k = 0; k < 3 && a().turn >= 0 && a().turn !== p; k++) put(a().turn, 0, false);
          put(p, b); const y = a(); if (y.turn < 0 && !y.thrown) { G.con = { bid: y.high, by: y.who, trump: -1 }; G.stage = 'trump'; } }
        if (G.stage === 'bid' && !G.log.length && turn >= 0 && G.dealer !== (turn + 3 & 3) && !ask) { G.dealer = turn + 3 & 3; ch = true; }
        if (G.stage === 'bid' && ask && turn <= 0) { // my turn, and the window shows the lowest bid allowed
          const high = ask - 1 < 7 ? 0 : ask - 1, x = a();
          const stale = G.log.length && (ask <= x.high || x.turn < 0); if (stale) return ch; if (x.high < high) { const q = G.log.filter(l => l.q).pop(); if (q) { q.b = high; delete q.q; } else { const l = G.log.filter(l => l.b && l.p).pop(); if (l) l.b = high; else { G.log = [{ p: 3, b: high }]; G.dealer = 2; } } G.guess = true; ch = true; }
          for (let k = 0; k < 3 && a().turn > 0; k++) if (G.log.length) put(a().turn, 0, false); else { G.dealer = 3; ch = true; }
        }
        if (order) { const b = G.log.filter(l => l.b).pop(), out = new Set(G.log.filter(l => !l.b && !l.q).map(l => l.p)), left = [0, 1, 2, 3].filter(p => !out.has(p)), by = b && b.b === oBid && !b.q && !G.guess ? b.p : left.length === 1 ? left[0] : sum === 0 ? lead(turn) : b && b.b === oBid ? b.p : -1; if (by >= 0) { if (!b || b.b !== oBid || b.p !== by) { G.log = [{ p: by, b: oBid }]; G.dealer = by + 3 & 3; } G.guess = false; G.con = { bid: oBid, by, trump: oSuit }; G.stage = 'play'; ch = true; T.late = 1; } }
        if (order && G.stage !== 'play' && sum > 0 && turn >= 0 && hand && hand.length + (T.table[0].get() ? 1 : 0) + sum === 13) { const h = masks(hand); G.con = null; return join(G, hand, won, sum, oBid, oSuit, turn, G.hand.map((m, s) => m & ~h[s])); } // the bidder was never seen, so the player is asked
        if (G.stage !== 'play') return ch;
      }
      // ---- cards ----
      if (order && !G.tricks.length && !miss && (G.con.trump !== oSuit || G.con.bid !== oBid)) { G.con.trump = oSuit; G.con.bid = oBid; ch = true; }
      // Looked away for the first tricks: the counters say how many went by.
      if (T.late && !G.tricks.length && !miss) { if (sum === 0) T.late = 0; else if (sum > 0) { if (hand && turn >= 0 && hand.length + (T.table[0].get() ? 1 : 0) + sum === 13) { T.late = 0; const h = masks(hand), old = G.hand.map((m, s) => m & ~h[s]); return join(G, hand, won, sum, G.con.bid, G.con.trump, turn, old); } return ch; } }
      const next = () => { const t = cur(); return !t ? G.lead ?? G.con.by : t.cards.length === 4 ? win(t, G.con.trump) : t.leader + t.cards.length & 3; };
      const add = (p, c) => { const t = cur(); if (!t || t.cards.length === 4) G.tricks.push({ leader: p, cards: [c] }); else t.cards.push(c); ch = true; };
      const gone = c => G.gone && G.gone[c.s] >> c.r & 1, count = () => miss + G.tricks.filter(t => t.cards.length === 4).length;
      // The small picture of the last trick settles anything missed or misread.
      const L = T.last.map(x => x.get()), key = L.every(x => x) ? L.map(id).join() : '';
      if (key && key !== T.panel && new Set(L.map(id)).size === 4) { T.panel = key;
        const same = t => t.cards.filter((c, i) => id(c) === id(L[t.leader + i & 3])).length, near = G.tricks.slice(-2).filter(t => same(t) >= Math.min(2, t.cards.length)).pop(), used = new Set(G.tricks.filter(t => t !== near).flatMap(t => t.cards.map(id)));
        if (near) { if (!L.some(c => used.has(id(c))) && (near.cards.length < 4 || same(near) < 4)) { near.cards = [0, 1, 2, 3].map(i => L[near.leader + i & 3]); ch = true; } }
        else if (!L.some(c => used.has(id(c)) || gone(c))) { const t = cur(); if ((!t || t.cards.length === 4) && count() < 13) { const p = next(); G.tricks.push({ leader: p, cards: [0, 1, 2, 3].map(i => L[p + i & 3]) }); ch = true; } }
      }
      for (let k = 0; k < 4 && count() < 13; k++) { const p = next(), t = cur(), done = played(); let c = T.table[p].get();
        if (c && (done.has(id(c)) || gone(c) || (p === 0) !== !!inHand(c))) c = null;
        if (!c && p === 0 && hand) { const left = G.hand.map((m, s) => { for (const x of done) if ((x / 13 | 0) === s) m &= ~(1 << x % 13); return m; }), now = masks(hand), g = left.map((m, s) => m & ~now[s]), one = g.reduce((a, m) => a + (m ? 1 + (m & m - 1 ? 1 : 0) : 0), 0); if (one === 1 && now.every((m, s) => !(m & ~left[s]))) { const s = g.findIndex(m => m); c = { s, r: 31 - Math.clz32(g[s]) }; } }
        if (!c && !t && !miss) { for (let q = 1; q < 4 && !c; q++) { const x = T.table[p + q & 3].get(4); if (x && turn === (p + q + 1 & 3) && [0, 1, 2, 3].every(z => z === (p + q & 3) || !T.table[z].n)) { G.con.by = p + q & 3; G.log = [{ p: G.con.by, b: G.con.bid }]; G.dealer = G.con.by + 3 & 3; c = x; add(G.con.by, x); } } if (c) continue; }
        if (!c) break; add(p, c); }
      { const t = cur(), n = G.tricks.length; if (n === 13 && t.cards.length === 3 && !miss && T.table.every(x => !x.n) && R.n === 0) { const m = played(); for (let k = 0; k < 52; k++) if (!m.has(k)) { add(next(), { s: k / 13 | 0, r: k % 13 }); break; } } } // the very last card is the only one left
      // Tricks went by unseen: start again from what is on the screen now.
      if (hand && sum >= 0 && turn >= 0 && G.stage === 'play') { const mine = T.table[0].get() ? 1 : 0; if (hand.length + mine + sum === 13 && Math.abs(sum - count()) >= 1 && ++T.off > 6) { T.off = 0; const old = [0, 0, 0, 0]; for (const t of G.tricks) for (const c of t.cards) old[c.s] |= 1 << c.r; if (G.gone) G.gone.forEach((m, s) => old[s] |= m); return join(G, hand, won, sum, G.con.bid, G.con.trump, turn, old); } else if (sum === count()) T.off = 0; }
      return ch;
    }
    function join(G, hand, won, sum, bid, trump, turn, old = [0, 0, 0, 0]) {
      const on = [0, 1, 2, 3].map(p => T.table[p].get()), cards = []; let p = turn + 3 & 3; while (cards.length < 3 && on[p]) { cards.unshift(on[p]); p = p + 3 & 3; } const leader = p + 1 & 3;
      const h = [0, 0, 0, 0]; for (const c of hand) h[c.s] |= 1 << c.r; if (on[0] && cards.includes(on[0])) h[on[0].s] |= 1 << on[0].r;
      const L = T.last.map(x => x.get()), gone = old.slice(); if (L.every(x => x)) for (const c of L) gone[c.s] |= 1 << c.r; for (const c of cards) gone[c.s] &= ~(1 << c.r); for (let s = 0; s < 4; s++) gone[s] &= ~h[s];
      T.panel = L.every(x => x) ? L.map(id).join() : ''; const by = G.con ? G.con.by : -1;
      Object.assign(G, { stage: 'play', hand: h, miss: sum, base: [won[0] + won[2], won[1] + won[3]], gone, tricks: cards.length ? [{ leader, cards }] : [], con: { bid, by: by >= 0 ? by : 0, trump }, askBy: by < 0, lead: leader }); if (by < 0) { G.log = []; } return true;
    }
    return { feed, reset, state: () => T };
  };
  return { make, win };
})();

if (typeof importScripts === 'function') { // running as a worker: a picture in, a reading out
  Look.load(self.READER_WEIGHTS); let q = null, cv = null, cx = null;
  onmessage = ({ data: m }) => {
    if (m.forget) { q = null; return; }
    const b = m.pic; if (!cv || cv.width !== b.width || cv.height !== b.height) { cv = new OffscreenCanvas(b.width, b.height); cx = cv.getContext('2d', { willReadFrequently: true }); }
    cx.drawImage(b, 0, 0); const F = { d: cx.getImageData(0, 0, b.width, b.height).data, w: b.width, h: b.height }; b.close();
    if (m.corners) q = m.corners; const r = Look.locate(F, q); q = r && r.q;
    postMessage({ q, w: F.w, h: F.h, read: q ? Look.read(F, q, { n: m.n }) : null });
  };
}
if (typeof module !== 'undefined') module.exports = { Look, Track };
