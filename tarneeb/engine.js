// Decides bids, trump and cards. Seat 0 is always the player being advised, 2 is their partner.
// It deals the hidden cards many ways that fit everything seen, solves each deal exactly, and adds up the results.
'use strict';
if (typeof importScripts === 'function' && typeof Solver === 'undefined') importScripts('solver.js');
const Eng = ((S) => {
  const { POP, TOP } = S;
  const rnd = Math.random;
  // Expected team tricks when this hand names trump t (fitted on exactly solved deals).
  function strength(h, o, t) {
    const m = h[o + t];
    let e = 2.53 + 0.5 * POP[m] + 1.25 * (m >> 12 & 1) + 0.89 * (m >> 11 & 1) + 0.62 * (m >> 10 & 1) + 0.18 * (m >> 9 & 1);
    for (let s = 0; s < 4; s++) if (s !== t) {
      const x = h[o + s], n = POP[x];
      e += 0.98 * (x >> 12 & 1) + (n > 1 ? 0.62 * (x >> 11 & 1) : 0) + (n > 2 ? 0.49 * (x >> 10 & 1) : 0) + (n === 0 ? 1.4 : n === 1 ? 0.83 : n === 2 ? 0.36 : 0);
    }
    return e;
  }
  function best(h, o) { let t = 0, e = -9; for (let s = 0; s < 4; s++) { const x = strength(h, o, s); if (x > e) { e = x; t = s; } } return { t, e }; }

  // Quick estimate of a side's tricks once all four hands are known, fitted on 6,076 exactly solved contracts.
  // On deals it had not seen it is off by about 0.9 tricks with no lean either way.
  const FW = [-3.0577,0.4115,0.2758,-0.4757,-0.6648,1.7289,1.3331,0.8122,0.5129,0.2762,-0.07,1.5319,0.8864,0.4208,0.2443,0.0638,0.2062,0.1459,0.3249,0.1924,0.0381,0.3321,0.0354,-0.0664,-0.2108,-0.0885,0.1357,0.0211,0.0922,-0.0676,-0.0469];
  // Numbers describing the declaring side: trump length and honours, side honours, short suits.
  function feat(h,p,t){const a=p*4,b=(p+2&3)*4,c=(p+1&3)*4,d=(p+3&3)*4,f=[1];const la=POP[h[a+t]],lb=POP[h[b+t]],lc=POP[h[c+t]],ld=POP[h[d+t]],T=h[a+t]|h[b+t];
  f.push(la+lb,Math.max(la,lb),Math.max(lc,ld),Math.max(0,la+lb-8),T>>12&1,T>>11&1,T>>10&1,T>>9&1,T>>8&1,(T>>11&3)===3?1:0);
  let A=0,K=0,Q=0,J=0,X=0,AK=0,KQ=0,ra=0,rb=0,ro=0,sh=0,dup=0,len=0,kx=0,qx=0;
  for(let s=0;s<4;s++)if(s!==t){const m=h[a+s]|h[b+s],na=POP[h[a+s]],nb=POP[h[b+s]],nc=POP[h[c+s]],nd=POP[h[d+s]],lo=Math.min(nc,nd),n=Math.max(na,nb);
    const o=i=>m>>i&1;A+=o(12);K+=o(11);Q+=o(10);J+=o(9);X+=o(8);AK+=o(12)&o(11);KQ+=o(11)&o(10);
    ra+=Math.min(la,Math.max(0,3-na));rb+=Math.min(lb,Math.max(0,3-nb));ro+=Math.min(lc,Math.max(0,3-nc))+Math.min(ld,Math.max(0,3-nd));
    sh+=Math.min(la,na===0?1:0)+Math.min(lb,nb===0?1:0);dup+=Math.max(0,n-3)*(o(12)+o(11)+o(10));len+=Math.max(0,n-4);
    kx+=o(12)*(lo===0?1:0)+o(11)*(lo<2?1:0);qx+=o(10)*(lo<3?1:0)+(Math.min(na,nb)===0?1:0)*(o(11)+o(10))}
  f.push(A,K,Q,J,X,AK,KQ,ra,rb,ro,sh,dup,len,kx,qx,Math.min(la,lb),ra*(la+lb-7),rb*(la+lb-7),A*K,(A+K)*(la+lb-7));return f}
  const guess = (h, p, t) => { const f = feat(h, p, t); let e = 0; for (let i = 0; i < f.length; i++) e += f[i] * FW[i]; return e; };

  // ---- auction ----
  // rules: { oneRound, forced }  log: [{p, b}] in order, b 0 = pass. dealer: seat.
  function auction(rules, dealer, log) {
    const out = [0, 0, 0, 0]; let high = 0, who = -1, p = dealer + 1 & 3;
    for (const { p: q, b } of log) { if (b) { high = b; who = q; } if (!b || rules.oneRound) out[q] = 1; p = q; }
    if (log.length) { let k = 0; do { p = p + 1 & 3; k++; } while (out[p] && k < 5); }
    const live = 4 - out[0] - out[1] - out[2] - out[3];
    const over = high === 13 && !(rules.oneRound && live === 1 && p === dealer) || live === 0 || (who >= 0 && live === 1 && !out[who]);
    const last = live === 1 && who < 0;
    const min = Math.max(7, rules.oneRound && p === dealer ? high : high + 1);
    return { high, who, turn: over ? -1 : p, min, mustBid: last && p === dealer && !!rules.forced, thrown: over && who < 0 };
  }
  const sig = x => 1 / (1 + Math.exp(-x / 0.6));
  function mood(p, high, who, bidsBy) { // how much a player adds or holds back because of partner's bids
    const q = p + 2 & 3; let a = 0;
    if (bidsBy[q]) a += 0.7 + 0.3 * (bidsBy[q] - 7);
    if (who === q) a -= 1.7;
    return a;
  }
  function logLike(rules, dealer, log, e) { // chance the players would have bid like this with these hands
    let w = 1, high = 0, who = -1; const by = [0, 0, 0, 0];
    for (const { p, b } of log) {
      if (p !== 0) {
        const min = Math.max(7, rules.oneRound && p === dealer ? high : high + 1), x = e[p] + mood(p, high, who, by);
        if (b) w *= Math.max(0.02, sig(x - b) * (1 - (b === min ? 0.35 : 0.7) * sig(x - b - 1)));
        else w *= Math.max(0.02, 1 - sig(x - min));
      }
      if (b) { high = b; who = p; by[p] = b; }
    }
    return w;
  }

  // ---- dealing the hidden cards, evenly over every possible deal ----
  const C = Array.from({ length: 14 }, () => new Float64Array(14));
  for (let n = 0; n < 14; n++) { C[n][0] = 1; for (let k = 1; k <= n; k++) C[n][k] = C[n - 1][k - 1] + (k < n ? C[n - 1][k] : 0); }
  function dealer4(unseen, need, voids) { // unseen: 4 masks; need: cards for seats 1..3; voids[p] bitmask of suits
    const F = Array.from({ length: 5 }, () => new Float64Array(196)); F[4][0] = 1;
    const left = [0, 0, 0, 0, 0]; for (let s = 3; s >= 0; s--) left[s] = left[s + 1] + POP[unseen[s]];
    const ways = (s, a, b, c) => { const n = POP[unseen[s]]; return (a && voids[1] >> s & 1) || (b && voids[2] >> s & 1) || (c && voids[3] >> s & 1) ? 0 : C[n][a] * C[n - a][b]; };
    for (let s = 3; s >= 0; s--) { const n = POP[unseen[s]];
      for (let A = 0; A <= 13; A++) for (let B = 0; B <= 13 && A + B <= left[s]; B++) { let t = 0;
        for (let a = 0; a <= n && a <= A; a++) for (let b = 0; a + b <= n && b <= B; b++) { const f = F[s + 1][(A - a) * 14 + B - b]; if (f) t += f * ways(s, a, b, n - a - b); }
        F[s][A * 14 + B] = t; } }
    const total = F[0][need[1] * 14 + need[2]];
    const cards = unseen.map(m => { const l = []; for (let r = 0; r < 13; r++) if (m >> r & 1) l.push(r); return l; });
    return { total, deal(h) { let A = need[1], B = need[2];
      for (let s = 0; s < 4; s++) { const l = cards[s], n = l.length; let x = rnd() * F[s][A * 14 + B], a = 0, b = 0, fa = -1, fb = 0;
        out: for (a = 0; a <= n && a <= A; a++) for (b = 0; a + b <= n && b <= B; b++) { const f = F[s + 1][(A - a) * 14 + B - b] * ways(s, a, b, n - a - b); if (f > 0) { fa = a; fb = b; x -= f; if (x <= 0) break out; } }
        a = fa; b = fb;
        for (let i = 0; i < a + b; i++) { const j = i + (rnd() * (n - i) | 0), t = l[i]; l[i] = l[j]; l[j] = t; }
        let m1 = 0, m2 = 0; for (let i = 0; i < a; i++) m1 |= 1 << l[i]; for (let i = a; i < a + b; i++) m2 |= 1 << l[i];
        h[4 + s] = m1; h[8 + s] = m2; h[12 + s] = unseen[s] & ~m1 & ~m2; A -= a; B -= b; } } };
  }

  // Many possible deals with how believable each one is.
  // Joined late: some tricks were never seen, so some cards are gone without anyone knowing which. Low cards are likelier gone.
  function poolLate(me, unseen, need, voids) {
    const list = []; unseen.forEach((m, s) => { for (let r = 0; r < 13; r++) if (m >> r & 1) list.push([s, r]); });
    const lost = list.length - need[1] - need[2] - need[3]; if (lost < 0) return null;
    const deals = [], W = [];
    for (let g = 0; g < 400 && deals.length < 3000; g++) {
      const u = unseen.slice(), k = list.map(c => [Math.pow(rnd(), 1 / (1.4 - c[1] * 0.05)), c]).sort((a, b) => b[0] - a[0]); for (let i = 0; i < lost; i++) u[k[i][1][0]] &= ~(1 << k[i][1][1]);
      const D = dealer4(u, need, voids); if (!(D.total > 0)) continue;
      for (let i = 0; i < 15; i++) { const h = new Int32Array(16); D.deal(h); for (let s = 0; s < 4; s++) h[s] = me[s]; deals.push(h); W.push(1); }
    }
    return deals.length ? { deals, W, sum: W.length, all: false, total: Infinity, pick: () => deals[rnd() * deals.length | 0] } : null;
  }
  function pool(st) {
    const { rules, dealer, log, contract, tricks = [], miss = 0, gone = [0, 0, 0, 0] } = st, me = st.hand; // me: 4 masks still in hand
    const played = new Int32Array(16), voids = [0, 0, 0, 0], need = [0, 13 - miss, 13 - miss, 13 - miss], hints = [];
    const later = [];
    for (const t of tricks) { let ws = -1, wr = -1, wp = -1;
      t.cards.forEach((c, i) => { const p = t.leader + i & 3, led = t.cards[0].s;
        if (p) { need[p]--;
          if (c.s !== led) voids[p] |= 1 << led;
          const wins = i === 0 || (c.s === ws ? c.r > wr : c.s === contract.trump);
          const mate = i > 0 && !((wp ^ p) & 1);
          if (i && !wins && c.s === led && c.r) hints.push([p, c.s, (1 << c.r) - 1, 0.3, later.length]); // lost with a higher card than needed
          if (i === 3 && !wins && !mate && c.s === led && ws === led) hints.push([p, c.s, 8191 & ~((2 << wr) - 1), 0.2, later.length]); // could have won, did not
          if (i === 3 && wins && c.s === led && ws === led) hints.push([p, c.s, (1 << c.r) - 1 & ~((2 << wr) - 1), 0.4, later.length]); // could have won cheaper
        }
        played[p * 4 + c.s] |= 1 << c.r; later.push([p, c.s, c.r]);
        if (i === 0 || (c.s === ws ? c.r > wr : c.s === contract.trump)) { ws = c.s; wr = c.r; wp = p; }
      }); }
    // A hint is settled if the card was shown later by the same player.
    const live = hints.filter(([p, s, m, , at]) => !later.slice(at + 1).some(([q, z, r]) => q === p && z === s && m >> r & 1));
    const unseen = [0, 1, 2, 3].map(s => { let m = 8191 & ~me[s] & ~gone[s]; for (let p = 0; p < 4; p++) m &= ~played[p * 4 + s]; return m; });
    if (miss) return poolLate(me, unseen, need, voids);
    let D = dealer4(unseen, need, voids);
    if (!(D.total > 0)) return null; // the cards entered cannot all be right
    const all = D.total <= 1500, M = all ? Math.ceil(D.total * 10) + 20 : 5000;
    const deals = [], W = []; const seen = all ? new Set() : null, full = new Int32Array(16);
    for (let i = 0; i < M; i++) {
      const h = new Int32Array(16); D.deal(h); for (let s = 0; s < 4; s++) h[s] = me[s];
      if (all) { const k = h.join(); if (seen.has(k)) continue; seen.add(k); }
      for (let j = 0; j < 16; j++) full[j] = h[j] | played[j];
      let w = 1;
      if (log.length) { const e = [0, 0, 0, 0]; let bt = 0;
        for (let p = 1; p < 4; p++) { const b = best(full, p * 4); e[p] = b.e; if (contract && contract.by === p) bt = b.e; }
        w = logLike(rules, dealer, log, e);
        if (contract && contract.by) w *= Math.max(0.02, Math.exp((strength(full, contract.by * 4, contract.trump) - bt) / 0.4));
      }
      for (const [p, s, m, f] of live) if (h[p * 4 + s] & m) w *= f;
      deals.push(h); W.push(w);
    }
    let sum = 0; const cum = W.map(w => sum += w);
    return { deals, W, sum, all, total: D.total, pick() { const x = rnd() * sum; let a = 0, b = cum.length - 1; while (a < b) { const m = a + b >> 1; cum[m] < x ? a = m + 1 : b = m; } return deals[a]; } };
  }

  // ---- what a finished round is worth: winning the round first, points only to break ties ----
  function points(bid, t) { // [bidders, others]
    if (t >= bid) return [t === 13 ? (bid === 13 ? 26 : 16) : t, 0];
    return bid === 13 ? [-16, 2 * (13 - t)] : [-bid, 13 - t];
  }
  const value = (bid, t, pt = 0.0001) => { const [a, b] = points(bid, t); return (t >= bid ? 1 : 0) + pt * (a - b); }; // for the bidders
  const RISK = 0.015; // while bidding, points at risk count for more, so a hopeless hand does not overbid

  // Playing for the whole game: the chance that a side with a points beats one with b, from how rounds usually end (140 played rounds, seen from both sides).
  const ENDS = [[7,0,2],[8,0,19],[9,0,25],[10,0,26],[11,0,10],[12,0,10],[16,0,2],[-7,7,2],[-8,6,13],[-8,7,5],[-8,8,1],[-9,5,14],[-9,6,6],[-9,7,4],[-9,8,1],[-10,4,1],[-10,7,1],[-11,3,1]];
  const LOW = -40, games = {};
  function ahead(target) { if (games[target]) return games[target];
    const N = target - LOW, W = new Float64Array(N * N).fill(0.5), all = ENDS.reduce((x, e) => x + 2 * e[2], 0);
    const at = (a, b) => a >= target || b >= target ? (a > b ? 1 : a < b ? 0 : 0.5) : W[(Math.max(a, LOW) - LOW) * N + Math.max(b, LOW) - LOW];
    for (let k = 0, off = 1; k < 60 && off > 1e-5; k++) { off = 0;
      for (let a = target - 1; a >= LOW; a--) for (let b = a; b >= LOW; b--) { let v = 0; for (const [x, y, n] of ENDS) v += n * (at(a + x, b + y) + at(a + y, b + x));
        v /= all; const i = (a - LOW) * N + b - LOW; off = Math.max(off, Math.abs(v - W[i])); W[(b - LOW) * N + a - LOW] = 1 - v; W[i] = v; } }
    return games[target] = at; }
  // What a round's result is worth to us, on a scale where making a bid instead of just missing it is about 1. Null when only the round counts.
  function worth(st) { if (!st.game) return null; const [a, b] = st.game.score, T = st.game.target; if (Math.max(a, b) >= T) return null;
    const W = ahead(T), get = (us, bid, t) => { const [x, y] = points(bid, t); return us ? W(a + x, b + y) : W(a + y, b + x); };
    const size = Math.max(1e-4, (get(true, 8, 8) - get(true, 8, 7) + get(false, 8, 7) - get(false, 8, 8)) / 2), memo = new Map();
    return { now: W(a, b) / size,
      // one contract while cards are played: r.win says who wins the round, this is the rest
      play(us, bid) { const lo = us ? get(true, bid, bid - 1) : get(false, bid, bid), gap = Math.max(1e-6, (us ? get(true, bid, bid) : get(false, bid, bid - 1)) - lo); return (t, won) => (get(us, bid, t) - lo) / gap - won; },
      // a contract still to be played, with the bidders' tricks estimated as e
      bid(us, bid, e) { const key = (us ? 0 : 1e5) + bid * 1000 + Math.round(e * 20); let o = memo.get(key); if (o !== undefined) return o; let v = 0, sum = 0;
        for (let t = 0; t < 14; t++) { const z = (t - e) / 0.95, p = Math.exp(-z * z / 2); sum += p; v += p * get(us, bid, t); } memo.set(key, o = v / sum / size); return o; } }; }

  // Average value and winning chance of a contract whose tricks are estimated as e.
  const memoV = new Map();
  function outlook(bid, e) { const key = bid * 1000 + Math.round(e * 20); let o = memoV.get(key); if (o) return o;
    let v = 0, win = 0, sum = 0; for (let t = 0; t < 14; t++) { const z = (t - e) / 0.95, p = Math.exp(-z * z / 2); sum += p; v += p * value(bid, t, RISK); if (t >= bid) win += p; }
    memoV.set(key, o = [v / sum, win / sum]); return o; }

  // How a round looks from seat 0 while another player (st.mover) is to move. Uses only what seat 0 can know.
  function watch(st, P, res, row, next) {
    const p = st.mover, r = row(0), add = (w, win, t) => { r.win += w * win; r.v += w * win; r.t += w * t; res.n++; res.w += w; return true; };
    if (st.kind === 'play') {
      const cur = st.tricks[st.tricks.length - 1], table = cur && cur.cards.length < 4 ? cur.cards : [], leader = table.length ? cur.leader : p;
      const { bid, by, trump, won } = st.contract, us = !(by & 1); let g = 6;
      return { res, step() { const d = next(); if (!d) return false; const [h, w] = d;
        const need = us ? bid - won : 14 - bid - won; // only win or lose is asked, which is quick to solve
        if (need <= 0) return add(w, 1, 0);
        if (table.length) { const ts = S.each(h, table, leader, trump, g, need).map(c => c.t); g = p & 1 ? Math.min(...ts) : Math.max(...ts); } else g = S.tricks(h, leader, trump, g, need);
        return add(w, g, 0); } };
    }
    return { res, step() { const d = next(); if (!d) return false; const [h, w] = d, own = [0, 1, 2, 3].map(q => best(h, q * 4)), log = [...st.log]; let who = p, high = st.bid;
      if (st.kind === 'bid') for (;;) { const a = auction(st.rules, st.dealer, log); who = a.who; high = a.high;
        if (a.turn < 0) { if (a.thrown) return add(w, 0.5, 6.5); break; }
        const by = [0, 0, 0, 0]; for (const l of log) if (l.b) by[l.p] = l.b;
        log.push({ p: a.turn, b: a.mustBid || rnd() < sig(own[a.turn].e + mood(a.turn, a.high, a.who, by) - a.min) ? a.min : 0 }); }
      const k = guess(h, who, own[who].t), y = outlook(high, k)[1], us = !(who & 1); return add(w, us ? y : 1 - y, us ? k : 13 - k); } };
  }

  // Every deal says who wins the round; every fourth one is also counted to the last trick, for the points that break ties.
  // If all choices always win, or always lose, only the points are left to decide, so then every deal is counted.
  const part = res => res.n % 4 === 3 || res.n > 7 && (Object.values(res.rows).every(r => r.win >= res.w - 1e-9) || Object.values(res.rows).every(r => !r.win));

  // ---- one job = one decision. step() solves one more deal and adds to the totals ----
  function job(st, idx = 0, of = 1) {
    const P = pool(st); if (!P) return null;
    const res = { n: 0, w: 0, we: 0, game: false, kind: st.kind, rows: {}, all: P.all, total: P.total };
    const row = k => res.rows[k] || (res.rows[k] = { v: 0, win: 0, t: 0, p: 0, pp: 0, mine: null });
    const U = st.mover ? null : worth(st); res.game = !!U;
    let at = idx;
    const next = () => { if (!P.all) return [P.pick(), 1]; if (at >= P.deals.length) return null; const r = [P.deals[at], P.W[at]]; at += of; return r; };
    if (st.mover) return watch(st, P, res, row, next); // someone else to move: only how good things look for us
    if (st.kind === 'play') {
      const cur = st.tricks[st.tricks.length - 1], table = cur && cur.cards.length < 4 ? cur.cards : [], leader = table.length ? cur.leader : 0;
      const { bid, by, trump, won } = st.contract, us = !(by & 1), need = Math.max(0, us ? bid - won : 14 - bid - won); let g = 6; // need: tricks we still want to win the round. won: tricks our side already has
      const extra = U && U.play(us, bid);
      const left = POP[st.hand[0]] + POP[st.hand[1]] + POP[st.hand[2]] + POP[st.hand[3]];
      res.lead = !table.length;
      return { res, step() { const d = next(); if (!d) return false; const [h, w] = d;
        if (left <= 7 || part(res)) { res.we += w;
          for (const c of S.each(h, table, leader, trump, Math.min(g, left))) { g = c.t; const ours = won + c.t, t = us ? ours : 13 - ours, [a, b] = points(bid, t), r = row(c.s * 13 + c.r), y = us === t >= bid ? 1 : 0, x = extra ? extra(t, y) : us ? a - b : b - a;
            r.win += w * y; r.p += w * x; r.pp += w * x * x; r.t += w * ours; }
        } else for (const c of S.each(h, table, leader, trump, 6, need)) row(c.s * 13 + c.r).win += w * c.t;
        res.n++; res.w += w; return true; } };
    }
    const mineE = [0, 1, 2, 3].map(t => strength(st.hand, 0, t)), top = Math.max(...mineE);
    const suits = [0, 1, 2, 3].filter(t => mineE[t] > top - 1.8);
    const extraT = U && st.kind === 'trump' && U.play(true, st.bid);
    if (st.kind === 'trump') return { res, step() { const d = next(); if (!d) return false; const [h, w] = d;
      if (part(res)) { res.we += w; for (const t of suits) { const k = S.tricks(h, 0, t, 8), r = row(t), [a, b] = points(st.bid, k), y = k >= st.bid ? 1 : 0, x = extraT ? extraT(k, y) : a - b; r.win += w * y; r.p += w * x; r.pp += w * x * x; r.t += w * k; } }
      else for (const t of suits) row(t).win += w * S.tricks(h, 0, t, 8, st.bid);
      res.n++; res.w += w; return true; } };
    // Bidding: finish the auction in each deal for every bid we could make, then estimate the final contract. Thousands of deals matter more here than exact play.
    const now = auction(st.rules, st.dealer, st.log), acts = now.mustBid ? [] : [0]; for (let b = now.min; b <= 13; b++) acts.push(b);
    return { res, step() { const d = next(); if (!d) return false; const [h, w] = d;
      const own = [0, 1, 2, 3].map(p => best(h, p * 4)), memo = {}, luck = Array.from({ length: 80 }, rnd);
      const solve = (p, t) => { const k = p * 4 + t; if (!(k in memo)) { memo[k] = guess(h, p, t); } return memo[k]; };
      for (const act of acts) {
        const log = [...st.log, { p: 0, b: act }], r = row(act); r.mine ||= [0, 1, 2, 3].map(() => [0, 0, 0]);
        for (;;) { const a = auction(st.rules, st.dealer, log);
          if (a.turn < 0) {
            if (a.thrown) { r.v += w * (U ? U.now : 0.5); r.win += w * 0.5; }
            else if (a.who === 0) { r.me = (r.me || 0) + w; for (const t of suits) { const k = solve(0, t), m = r.mine[t], [v, y] = outlook(a.high, k); m[0] += w * (U ? U.bid(true, a.high, k) : v); m[1] += w * y; m[2] += w * k; } }
            else { const k = solve(a.who, own[a.who].t), [v, y] = outlook(a.high, k), us = !(a.who & 1); r.v += w * (U ? U.bid(us, a.high, k) : us ? v : 1 - v); r.win += w * (us ? y : 1 - y); }
            break;
          }
          const by = [0, 0, 0, 0]; for (const l of log) if (l.b) by[l.p] = l.b;
          const yes = a.mustBid || luck[a.turn * 20 + a.min] < sig(own[a.turn].e + mood(a.turn, a.high, a.who, by) - a.min);
          log.push({ p: a.turn, b: yes ? a.min : 0 });
        } }
      res.n++; res.w += w; return true; } };
  }
  // Add up the totals from several workers and rank the choices.
  function rank(list) {
    const L = list.filter(Boolean); let n = 0, w = 0, we = 0; const R = {};
    for (const r of L) { n += r.n; w += r.w; we += r.we; for (const k in r.rows) { const a = r.rows[k], b = R[k] || (R[k] = { v: 0, win: 0, t: 0, p: 0, me: 0, pp: 0, mine: null });
      b.v += a.v; b.win += a.win; b.t += a.t; b.p += a.p; b.pp += a.pp; b.me += a.me || 0; if (a.mine) { b.mine ||= [0, 1, 2, 3].map(() => [0, 0, 0]); a.mine.forEach((m, i) => m.forEach((x, j) => b.mine[i][j] += x)); } } }
    if (!w) return { n: 0, rows: [] };
    if (L[0].kind !== 'bid') for (const k in R) { const r = R[k]; r.v = r.win + (we ? (L[0].game ? 1 : 0.0001) * r.p / we * w : 0); r.sd = we ? Math.max(0, r.pp / we - (r.p / we) ** 2) / we : 1; r.t = we ? r.t / we * w : 0; }
    const rows = Object.keys(R).map(k => { const r = R[k]; let t = -1, m = [0, 0, 0];
      if (r.mine && r.me) r.mine.forEach((x, i) => { if (x[2] && (t < 0 || x[0] > m[0])) { t = i; m = x; } });
      return { k: +k, v: (r.v + m[0]) / w, win: (r.win + m[1]) / w, t: r.me ? m[2] / r.me : r.t / w, trump: t, sd: r.sd }; });
    const bids = L[0].kind === 'bid';
    // equal cards: lead the top one so partner can read it, otherwise spend the lowest
    const up = L[0].lead ? -1 : 1;
    rows.sort((a, b) => Math.abs(b.v - a.v) > 1e-9 ? b.v - a.v : bids ? a.k - b.k : up * (a.k % 13 - b.k % 13));
    if (bids) { // near-ties are luck of the sample: take the lowest bid among them
      const tol = 0.3 / Math.sqrt(n), top = rows[0].v; let i = 0;
      rows.forEach((r, j) => { if (r.v >= top - tol && r.k < rows[i].k) i = j; });
      rows.unshift(...rows.splice(i, 1));
    }
    // Settled: no other choice is likely to be better, or not by enough to matter.
    const x = rows[0], settled = bids ? n >= 3000 : n >= 24 && rows.every(y => { if (L[0].game) { const d = x.v - y.v, se = Math.sqrt((x.win === y.win ? 0 : (x.win * (1 - x.win) + y.win * (1 - y.win)) / n) + (d ? x.sd + y.sd : 0)); return d < 1e-9 || d > 2.5 * se || 2 * se < 0.01 + d; }
      const d = x.win - y.win, se = Math.sqrt((x.win * (1 - x.win) + y.win * (1 - y.win)) / n); return Math.abs(x.v - y.v) < 1e-9 || (d ? d > 2.5 * se || 2 * se < 0.01 + d : n >= 200); });
    return { n, settled, rows, all: L[0].all, total: L[0].total };
  }
  return { job, rank, ahead, auction, points, strength, best, pool, guess };
})(typeof Solver !== 'undefined' ? Solver : require('./solver.js'));

if (typeof importScripts === 'function') { // running as a worker
  let live = 0;
  const wait = new MessageChannel(); let go = null; wait.port1.onmessage = () => go && go();
  onmessage = ({ data: { id, st, idx, of, ms, max } }) => {
    live = id; go = null; if (!st) return;
    const j = Eng.job(st, idx, of); if (!j) return postMessage({ id, bad: true });
    const end = performance.now() + ms; let said = performance.now() - 60; // first answer after a moment, then ten a second
    go = () => { if (live !== id) return;
      const from = performance.now(); let more, t, done; do { more = j.step(); t = performance.now(); done = !more || t > end || j.res.n >= max; } while (!done && t - from < 10);
      if (done || t - said > 100) { said = t; postMessage({ id, res: j.res, done }); }
      if (done) go = null; else wait.port2.postMessage(0); };
    wait.port2.postMessage(0);
  };
}
if (typeof module !== 'undefined') module.exports = Eng;
