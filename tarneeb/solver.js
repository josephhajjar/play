// Exact card-play solver: given all four hands, finds how many tricks each side takes with perfect play.
// Players 0..3 in playing order, teams are even / odd. Suit 0..3, rank 0..12 (12 = ace).
// Zero-window search. Positions are remembered by who owns the top cards that actually mattered.
'use strict';
const Solver = (() => {
  const POP = new Uint8Array(8192), TOP = new Int8Array(8192).fill(-1);
  for (let i = 1; i < 8192; i++) { POP[i] = POP[i >> 1] + (i & 1); TOP[i] = 31 - Math.clz32(i); }
  const H = new Int32Array(16);          // cards by player*4+suit
  const OWN = new Int32Array(4);         // owner of each remaining card, best card in the top two bits (26 bits)
  const REM = new Int32Array(14 * 4);    // cards left at the start of each trick, by tricks left
  const TS = new Int32Array(56), TR = new Int32Array(56); // cards on the table, by tricks left and seat
  let trump = 0, REL = 0;                // REL: lowest rank that mattered in each suit, one nibble each (13 = none)
  const NONE = 0xDDDD, FULL = (1 << 26) - 1;
  const minRel = (a, b) => {
    let r = 0;
    for (let s = 0; s < 16; s += 4) { const x = (a >> s) & 15, y = (b >> s) & 15; r |= (x < y ? x : y) << s; }
    return r;
  };
  const low = (rel, s, r) => ((rel >> (s * 4)) & 15) > r ? (rel & ~(15 << (s * 4))) | (r << (s * 4)) : rel;

  const HB = 17, HN = 1 << HB, EN = 1 << 19;
  const head = new Int32Array(HN), next = new Int32Array(EN), key1 = new Int32Array(EN), key2 = new Int32Array(EN);
  const pat = new Int32Array(EN * 4), cnt = new Int32Array(EN), bnd = new Int32Array(EN), hint = new Int32Array(HN);
  let used = 1, nodes = 0;
  const clear = () => { head.fill(0); used = 1; };
  const topMask = k => k ? (FULL << (26 - 2 * k)) & FULL : 0;
  const TM = Int32Array.from({ length: 14 }, (_, k) => topMask(k));
  function kth(mask, k) { while (--k > 0) mask ^= 1 << TOP[mask]; return TOP[mask]; }

  function start(leader, need, left) { // can the even team take `need` of the `left` tricks?
    if (need <= 0) { REL = NONE; return true; }
    if (need > left) { REL = NONE; return false; }
    nodes++;
    const b = left * 4;
    const r0 = REM[b] = H[0] | H[4] | H[8] | H[12], r1 = REM[b + 1] = H[1] | H[5] | H[9] | H[13];
    const r2 = REM[b + 2] = H[2] | H[6] | H[10] | H[14], r3 = REM[b + 3] = H[3] | H[7] | H[11] | H[15];
    // Certain tricks: top trumps in one hand, plus winners the leader can cash before anyone can ruff.
    if (REM[b + trump]) { // one side owns the top trumps: the longer hand of the two takes that many tricks
      let m = REM[b + trump], t = TOP[m], a0 = 0, a1 = 0, lo = t;
      const side = (H[trump] | H[8 + trump]) >> t & 1 ? 0 : 4, x = H[side + trump], y = H[side + 8 + trump];
      while (m) { t = TOP[m]; if (x >> t & 1) a0++; else if (y >> t & 1) a1++; else break; lo = t; m ^= 1 << t; }
      const k = a0 > a1 ? a0 : a1;
      if (side) { if (left - k < need) { REL = low(NONE, trump, lo); return false; } }
      else if (k >= need) { REL = low(NONE, trump, lo); return true; }
    }
    for (let turn = 0; turn < 2; turn++) { // winners the leader can cash, or partner after being led to
      const w = turn ? leader + 2 & 3 : leader, W = w * 4;
      let sure = 0, rel = NONE, reach = !turn;
      for (let s = 0; s < 4; s++) {
        let m = REM[b + s]; const mine = H[W + s]; if (!mine) continue;
        let cap = 13;
        if (s !== trump) for (let q = 0; q < 4; q++) if (q !== w && H[q * 4 + trump]) { const n = POP[H[q * 4 + s]]; if (n < cap) cap = n; }
        let t, lo = -1, k = 0;
        while (k < cap && m && (mine >> (t = TOP[m]) & 1)) { k++; lo = t; m ^= 1 << t; }
        if (k) { sure += k; rel = low(rel, s, lo); if (H[leader * 4 + s]) reach = true; }
      }
      if (!reach) continue;
      if (leader & 1) { if (left - sure < need) { REL = rel; return false; } }
      else if (sure >= need) { REL = rel; return true; }
    }
    const c = i => POP[H[i]];
    const k1 = c(0) | c(4) << 4 | c(8) << 8 | c(12) << 12 | c(1) << 16 | c(5) << 20 | c(9) << 24 | c(13) << 28;
    const k2 = c(2) | c(6) << 4 | c(10) << 8 | c(14) << 12 | leader << 16 | trump << 18 | left << 20;
    let h = Math.imul(k1, 0x9E3779B1) ^ Math.imul(k2, 0x85EBCA77); h = (h ^ h >>> 15) * 1 >>> 0 & HN - 1;
    const o0 = OWN[0], o1 = OWN[1], o2 = OWN[2], o3 = OWN[3];
    if (left > 1) for (let e = head[h]; e; e = next[e]) {
      if (key1[e] !== k1 || key2[e] !== k2) continue;
      const n = cnt[e], q = e * 4;
      if ((o0 ^ pat[q]) & TM[n & 15] || (o1 ^ pat[q + 1]) & TM[n >> 4 & 15] || (o2 ^ pat[q + 2]) & TM[n >> 8 & 15] || (o3 ^ pat[q + 3]) & TM[n >> 12 & 15]) continue;
      const lo = bnd[e] & 15, hi = bnd[e] >> 4;
      if (lo >= need || hi < need) {
        let r = 0;
        r |= (n & 15 ? kth(r0, n & 15) : 13); r |= (n >> 4 & 15 ? kth(r1, n >> 4 & 15) : 13) << 4;
        r |= (n >> 8 & 15 ? kth(r2, n >> 8 & 15) : 13) << 8; r |= (n >> 12 & 15 ? kth(r3, n >> 12 & 15) : 13) << 12;
        REL = r; return lo >= need;
      }
    }
    const ok = play(0, leader, -1, leader, -1, -1, need, left, h);
    if (left > 1) {
      if (used >= EN) clear();
      const r = REL, e = used++;
      cnt[e] = POP[r0 >> (r & 15)] | POP[r1 >> (r >> 4 & 15)] << 4 | POP[r2 >> (r >> 8 & 15)] << 8 | POP[r3 >> (r >> 12 & 15)] << 12;
      key1[e] = k1; key2[e] = k2; const q = e * 4;
      pat[q] = o0; pat[q + 1] = o1; pat[q + 2] = o2; pat[q + 3] = o3;
      bnd[e] = ok ? need | left << 4 : (need - 1) << 4;
      next[e] = head[h]; head[h] = e;
    }
    return ok;
  }

  const MC = new Int32Array(56 * 16), MV = new Int32Array(56 * 16); // move lists by tricks left and seat
  function moves(k, p, led, wp, ws, wr, left, h) {
    const base = (left * 4 + k) * 16, P = p * 4, R = left * 4;
    let n = 0;
    const follow = led >= 0 && H[P + led];
    const partner = (p + 2 & 3) * 4, n1 = (p + 1 & 3) * 4, n3 = (p + 3 & 3) * 4;
    const mateWins = k > 0 && !((wp ^ p) & 1);
    for (let s = 0; s < 4; s++) {
      if (follow && s !== led) continue;
      let m = H[P + s]; if (!m) continue;
      const rem = REM[R + s], len = POP[m];
      while (m) {
        const lo = 31 - Math.clz32(m & -m); let hi = lo; m &= m - 1;
        while (m) { const t = 31 - Math.clz32(m & -m); if (rem & ((1 << t) - 1) & ~((2 << hi) - 1)) break; hi = t; m &= m - 1; }
        let v;
        if (k === 0) {
          const best = hi === TOP[rem];
          const oppRuff = s !== trump && ((!H[n1 + s] && H[n1 + trump]) || (!H[n3 + s] && H[n3 + trump]));
          v = best ? 40 : -lo;
          if (!best && TOP[H[partner + s]] === TOP[rem] && H[partner + s]) v += 28;
          if (s !== trump && !H[partner + s] && H[partner + trump]) v += best ? 4 : 30;
          if (oppRuff) v -= 35;
          if (s === trump) v += 6;
        } else {
          const beats = s === ws ? lo > wr : s === trump;
          let holds = beats;
          if (beats && k < 3) { // will the next opponent beat it?
            const o = n1;
            if (H[o + led]) { if (s === led && TOP[H[o + led]] > hi) holds = false; }
            else if (H[o + trump] && (s !== trump || TOP[H[o + trump]] > hi)) holds = false;
          }
          let mateSafe = mateWins;
          if (mateWins && k < 3) {
            const o = n1;
            if (H[o + led]) { if (ws === led && TOP[H[o + led]] > wr) mateSafe = false; }
            else if (H[o + trump] && (ws !== trump || TOP[H[o + trump]] > wr)) mateSafe = false;
          }
          if (mateSafe) v = beats ? -20 - lo : 20 - lo;
          else if (holds) v = 50 - lo;
          else if (beats) v = k === 1 ? 5 - lo : -10 - lo;
          else v = 10 - lo;
          if (s !== led) v += s === trump ? (beats ? 0 : -15) : len;
        }
        const code = s << 8 | hi << 4 | lo;
        if (k === 0 && hint[h] === (s << 4 | lo) + 1) v += 100;
        let i = base + n++;
        while (i > base && MV[i - 1] < v) { MV[i] = MV[i - 1]; MC[i] = MC[i - 1]; i--; }
        MV[i] = v; MC[i] = code;
      }
    }
    return n;
  }
  function drop(s, r, rem) { // remove a played card from the owner string
    const p = POP[rem >> r + 1], keep = TM[p];
    OWN[s] = OWN[s] & keep | (OWN[s] << 2) & FULL & ~keep;
  }
  function play(k, p, led, wp, ws, wr, need, left, h) {
    if (k === 4) {
      const a = OWN[0], b = OWN[1], c = OWN[2], d = OWN[3], T = left * 4;
      const x0 = REM[T], x1 = REM[T + 1], x2 = REM[T + 2], x3 = REM[T + 3];
      let same = 0;
      for (let i = 0; i < 4; i++) { const s = TS[T + i], r = TR[T + i]; if (s === ws) same++; drop(s, r, REM[T + s]); REM[T + s] ^= 1 << r; }
      const ok = start(wp, need - (wp & 1 ^ 1), left - 1);
      OWN[0] = a; OWN[1] = b; OWN[2] = c; OWN[3] = d; REM[T] = x0; REM[T + 1] = x1; REM[T + 2] = x2; REM[T + 3] = x3;
      if (same > 1) REL = low(REL, ws, wr);
      return ok;
    }
    const n = moves(k, p, led, wp, ws, wr, left, h), base = (left * 4 + k) * 16, want = !(p & 1);
    let acc = NONE;
    for (let i = 0; i < n; i++) {
      const c = MC[base + i], s = c >> 8, hi = c >> 4 & 15, lo = c & 15, at = p * 4 + s;
      H[at] ^= 1 << lo; TS[left * 4 + k] = s; TR[left * 4 + k] = lo;
      const wins = k === 0 || (s === ws ? lo > wr : s === trump);
      const ok = wins ? play(k + 1, p + 1 & 3, k ? led : s, p, s, lo, need, left, h) : play(k + 1, p + 1 & 3, led, wp, ws, wr, need, left, h);
      H[at] ^= 1 << lo;
      if (ok === want) { if (k === 0) hint[h] = (s << 4 | lo) + 1; return ok; }
      const t = REL >> s * 4 & 15;
      if (t > lo && t <= hi) REL = low(REL, s, lo); // equal cards must stay equal
      acc = minRel(acc, REL);
    }
    REL = acc; return !want;
  }

  // hands: 16 masks of cards still in hand; table: cards already on the table [{s,r}] led by `leader`.
  function setup(hands, table, leader, tr) {
    trump = tr; H.set(hands);
    for (let i = 0; i < table.length; i++) H[(leader + i & 3) * 4 + table[i].s] |= 1 << table[i].r;
    for (let s = 0; s < 4; s++) {
      let o = 0, n = 0;
      for (let r = 12; r >= 0; r--) for (let p = 0; p < 4; p++) if (H[p * 4 + s] >> r & 1) { o |= p << 24 - 2 * n; n++; }
      OWN[s] = o;
    }
    const p = leader + table.length & 3;
    const left = POP[H[p * 4]] + POP[H[p * 4 + 1]] + POP[H[p * 4 + 2]] + POP[H[p * 4 + 3]];
    for (let s = 0; s < 4; s++) REM[left * 4 + s] = H[s] | H[4 + s] | H[8 + s] | H[12 + s];
    let ws = -1, wr = -1, wp = leader;
    for (let i = 0; i < table.length; i++) {
      const { s, r } = table[i], q = leader + i & 3;
      H[q * 4 + s] ^= 1 << r; TS[left * 4 + i] = s; TR[left * 4 + i] = r;
      if (i === 0 || (s === ws ? r > wr : s === trump)) { ws = s; wr = r; wp = q; }
    }
    return { left, p, led: table.length ? table[0].s : -1, ws, wr, wp };
  }
  function exact(test, left, guess) { // largest need for which test(need) holds
    let g = Math.max(0, Math.min(left, guess | 0));
    if (g && !test(g)) { g--; while (g && !test(g)) g--; return g; }
    while (g < left && test(g + 1)) g++;
    return g;
  }
  // Tricks the even team takes from here, before anyone plays.
  function tricks(hands, leader, tr, guess = 6) {
    const { left } = setup(hands, [], leader, tr);
    return left ? exact(n => start(leader, n, left), left, guess) : 0;
  }
  // For every legal card of the player to move: tricks the even team takes from here (this trick included).
  function each(hands, table, leader, tr, guess = 6) {
    const st = setup(hands, table, leader, tr), { left, p, led, ws, wr, wp } = st, k = table.length, out = [];
    const n = moves(k, p, led, wp, ws, wr, left, 0), list = Array.from(MC.subarray((left * 4 + k) * 16, (left * 4 + k) * 16 + n));
    const mask = hands.slice(p * 4, p * 4 + 4);
    let g = guess;
    for (const c of list) {
      const s = c >> 8, hi = c >> 4 & 15, lo = c & 15;
      H[p * 4 + s] ^= 1 << lo; TS[left * 4 + k] = s; TR[left * 4 + k] = lo;
      const wins = k === 0 || (s === ws ? lo > wr : s === trump);
      g = exact(x => wins ? play(k + 1, p + 1 & 3, k ? led : s, p, s, lo, x, left, 0) : play(k + 1, p + 1 & 3, led, wp, ws, wr, x, left, 0), left, g);
      H[p * 4 + s] ^= 1 << lo;
      for (let r = lo; r <= hi; r++) if (mask[s] >> r & 1) out.push({ s, r, t: g });
    }
    return out;
  }
  return { tricks, each, clear, POP, TOP, get nodes() { return nodes; }, get used() { return used; } };
})();
if (typeof module !== 'undefined') module.exports = Solver;
