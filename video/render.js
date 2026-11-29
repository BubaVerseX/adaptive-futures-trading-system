"use strict";
/* global Mp4Muxer */
/*
 * The bot film: both bots' real records played back as one dashboard, frame by frame,
 * from /data.json. In record mode it encodes an MP4 in the browser and posts it to
 * make.cjs.
 *
 *   /?record=1   render every frame, encode, upload   (what make.cjs opens)
 *   /?t=12.5     draw one frame at 12.5 s             (stills / checks)
 *   /?play=1     play it live in the page
 *
 * Layout: header and clock on top; THE CHAIN in the main window (a real 3D scene,
 * see scene.js: every chapter of the story forges one link, woven from its trades)
 * with instrument panels down the right side; a P&L stream and three panels along
 * the bottom. Results are shown in percent only, never in dollars or SOL. The
 * replay runs from the first trade to today and slows down on real highlights.
 */

const W = 1080;
const H = 1920;
const FPS = 30;
const FONT = "'Inter', 'Helvetica Neue', Arial, sans-serif"; // one typeface; see hud.js for how it is used
const COL = {
  bg: "#03050a",
  green: "#55f0ac",
  red: "#ff5c7c",
  gold: "#ffd88a",
};
const LOOK = {
  bybit: { name: "BYBIT FUTURES", short: "BYBIT", color: "#ffb454" },
  pump: { name: "PUMP.FUN", short: "PUMP", color: "#5cd6ff" },
};

// layout: the main window (the chain) and the column of modules beside it
const RING = { x: 36, y: 312, w: 676, h: 1004 };
const SIDE = { x: 730, w: 314 };
const RING_CX = RING.x + RING.w / 2;
const RING_CY = RING.y + RING.h / 2 + 6;

let DUR = 30;
const HUD_IN = 1.0; // the panels start sliding in
const T0 = 2.2; // replay starts: after the opening shot, once the panels have docked
let T1 = 25.4; // replay ends, the final shot begins
let R = T1 - T0;

const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d", { alpha: false });
const statusEl = document.getElementById("status");
const barEl = document.querySelector("#bar i");
const mk = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

// ------------------------------------------------------------------ helpers

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const easeOut = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
function upperBound(arr, v) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (arr[m] <= v) lo = m + 1;
    else hi = m;
  }
  return lo;
}
function num(v, dec = 0) {
  const [i, d] = Math.abs(v).toFixed(dec).split(".");
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (d ? "." + d : "");
}
const sign = (v) => (v > 0 ? "+" : v < 0 ? "−" : "");
const pct = (v, dec = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${sign(v)}${num(v, dec)}%`);
const pctPlain = (v, dec = 0) => (v === null || !Number.isFinite(v) ? "—" : `${num(v, dec)}%`);
const pad2 = (n) => String(n).padStart(2, "0");
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const dateText = (ms) => {
  const d = new Date(ms);
  return `${pad2(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
const timeText = (ms) => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
const signColor = (v) => (v > 0 ? COL.green : v < 0 ? COL.red : "#e6edf7");

function txt(c, s, x, y, o = {}) {
  const { size = 16, weight = 400, font = FONT, color = "rgba(234, 241, 250, 0.95)", align = "left", alpha = 1, spacing = 0, glow = 0 } = o;
  if (alpha <= 0.002 || !s) return 0;
  c.save();
  c.globalAlpha *= clamp(alpha, 0, 1);
  c.font = `${weight} ${size}px ${font}`;
  c.fillStyle = color;
  c.textBaseline = "alphabetic";
  if (glow) {
    c.shadowColor = color;
    c.shadowBlur = glow;
  }
  let width;
  if (!spacing) {
    c.textAlign = align;
    c.fillText(s, x, y);
    width = c.measureText(s).width;
  } else {
    const chars = [...s];
    const ws = chars.map((ch) => c.measureText(ch).width);
    width = ws.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
    let cx = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
    c.textAlign = "left";
    chars.forEach((ch, i) => {
      c.fillText(ch, cx, y);
      cx += ws[i] + spacing;
    });
  }
  c.restore();
  return width;
}

// ------------------------------------------------------------------ data prep

let D;
let BOTS;
let CLOCK;
let ALL;
let PLAN;

function buildClock() {
  // Replay position p (0..1) for a moment in time. Mostly "how much has happened by
  // then" (each bot gets an equal share, trades count most, watched coins a little),
  // plus a little real time so long pauses still take a moment.
  const ev = [];
  for (const b of D.bots) {
    const items = [];
    for (const l of b.lines) items.push([l.t, 0.05]);
    for (const t of b.trades) {
      if (t.open) items.push([t.open, 0.5]);
      items.push([t.close, 1]);
    }
    for (const f of b.fails) items.push([f.t, 0.3]);
    const total = items.reduce((s2, x) => s2 + x[1], 0) || 1;
    for (const [t, w] of items) ev.push([t, w / total]);
  }
  ev.sort((a, b) => a[0] - b[0]);
  const times = Float64Array.from(ev.map((e) => e[0]));
  const cumW = new Float64Array(ev.length);
  let run = 0;
  ev.forEach((e, i) => (cumW[i] = run += e[1]));
  const totalW = run || 1;
  const start = ev.length ? times[0] : D.story.start;
  const end = ev.length ? times[times.length - 1] : D.story.end;
  const span = Math.max(1, end - start);
  const LIN = 0.04;
  const pOf = (ms) => {
    if (ms <= start) return 0;
    if (ms >= end) return 1;
    const i = upperBound(times, ms);
    const before = i > 0 ? cumW[i - 1] : 0;
    const t0 = i > 0 ? times[i - 1] : start;
    const frac = (ms - t0) / Math.max(1, times[i] - t0);
    const q = (before + (cumW[i] - before) * frac) / totalW;
    return LIN * ((ms - start) / span) + (1 - LIN) * q;
  };
  const K = 4000;
  const tab = new Float64Array(K + 1);
  for (let k = 0; k <= K; k++) {
    let lo = start;
    let hi = end;
    for (let it = 0; it < 60; it++) {
      const mid = (lo + hi) / 2;
      if (pOf(mid) < k / K) lo = mid;
      else hi = mid;
    }
    tab[k] = (lo + hi) / 2;
  }
  const msOf = (p) => {
    const f = clamp(p, 0, 1) * K;
    const j = Math.min(K - 1, Math.floor(f));
    return tab[j] + (tab[j + 1] - tab[j]) * (f - j);
  };
  return { start, end, span, pOf, msOf };
}

function prepBot(bot, index) {
  const B = { ...bot, look: LOOK[bot.key] || LOOK.pump, index };
  const L = B.lines;
  B.pAppear = Float64Array.from(L.map((l) => CLOCK.pOf(l.t)));
  B.pClose = Float64Array.from(B.trades.map((t) => CLOCK.pOf(t.close)));
  B.pOpen = Float64Array.from(B.trades.map((t, i) => (t.open ? Math.min(CLOCK.pOf(t.open), B.pClose[i]) : B.pClose[i])));
  B.tradeOfLine = new Int32Array(L.length).fill(-1);
  B.trades.forEach((t, i) => {
    if (t.line >= 0 && t.line < L.length) B.tradeOfLine[t.line] = i;
  });
  // P&L shape in units of this bot's average stake (no money shown, only the shape)
  const stake = B.trades.reduce((s, t) => s + (t.stake || 0), 0);
  const avgStake = B.trades.length && stake > 0 ? stake / B.trades.length : 1;
  let r = 0;
  B.shape = Float64Array.from(B.trades.map((t) => (r += t.pnl / avgStake)));
  // when the bot was busy, on the real calendar (for the timeline)
  B.cal = new Float32Array(240);
  for (const t of B.trades) B.cal[Math.min(239, Math.floor(((t.close - CLOCK.start) / CLOCK.span) * 240))]++;
  for (const l of B.lines) B.cal[Math.min(239, Math.floor(((l.t - CLOCK.start) / CLOCK.span) * 240))] += 0.02;
  return B;
}

function prep() {
  DUR = D.seconds || 30;
  T1 = DUR - 4.6;
  R = T1 - T0;
  CLOCK = buildClock();
  BOTS = D.bots.map((b, i) => prepBot(b, i));
  ALL = [];
  BOTS.forEach((B) => B.trades.forEach((t, i) => ALL.push({ B, i, p: B.pClose[i], t })));
  ALL.sort((a, b) => a.p - b.p);
  ALL.p = Float64Array.from(ALL.map((x) => x.p));
  // P&L shape across both bots, each trade in units of its bot's average stake
  const avgStake = new Map(
    BOTS.map((B) => {
      const s = B.trades.reduce((sum, t) => sum + (t.stake || 0), 0);
      return [B, B.trades.length && s > 0 ? s / B.trades.length : 1];
    }),
  );
  let run = 0;
  ALL.shape = Float64Array.from(ALL.map((x) => (run += x.t.pnl / avgStake.get(x.B))));
  ALL.min = Math.min(0, ...ALL.shape);
  ALL.max = Math.max(0, ...ALL.shape);
  buildChapters();
  PLAN = planStory();
  buildScene();
}

// ------------------------------------------------------------------ story plan: highlights + slow motion

const E_HL = 1.15; // extra seconds of slow motion per highlight
const E_GAP = 2.6; // seconds an intermission takes
function buildMap(sel) {
  const K = 4000;
  const extra = sel.reduce((s, h) => s + (h.kind === "gap" ? E_GAP : E_HL), 0);
  const base = R - extra;
  if (base < 0.4 * R) return null;
  const m = new Float64Array(K).fill(base / K);
  for (const h of sel) {
    if (h.kind === "gap") {
      const a = Math.floor(h.p0 * K);
      const b = Math.max(a + 1, Math.ceil(h.p1 * K));
      for (let i = a; i < b && i < K; i++) m[i] += E_GAP / (b - a);
    } else {
      const c = h.p * K;
      const wb = 12;
      const ws = [];
      let sum = 0;
      for (let i = Math.floor(c - wb); i <= Math.ceil(c + wb); i++) {
        const w = 0.5 + 0.5 * Math.cos((Math.PI * (i - c)) / (wb + 1));
        ws.push([i, w]);
        sum += w;
      }
      for (const [i, w] of ws) m[clamp(i, 0, K - 1)] += (E_HL * w) / sum;
    }
  }
  const S = new Float64Array(K + 1);
  for (let i = 0; i < K; i++) S[i + 1] = S[i] + m[i];
  const secOf = (p) => {
    const f = clamp(p, 0, 1) * K;
    const j = Math.min(K - 1, Math.floor(f));
    return T0 + S[j] + (S[j + 1] - S[j]) * (f - j);
  };
  const pAt = (sec) => {
    const s = clamp(sec - T0, 0, S[K]);
    const j = Math.max(0, upperBound(S, s) - 1);
    if (j >= K) return 1;
    return (j + (s - S[j]) / Math.max(1e-12, S[j + 1] - S[j])) / K;
  };
  return { secOf, pAt };
}

function windowOf(h, map) {
  if (h.kind === "gap") return [map.secOf(h.p0) - 0.25, map.secOf(h.p1) + 0.4];
  const s = map.secOf(h.p);
  return [s - 0.15, s + 1.95];
}

function planStory() {
  const bots = Object.fromEntries(BOTS.map((B) => [B.key, B]));
  const cands = [];
  for (const h of D.story.highlights) {
    const c = { ...h };
    if (h.kind === "gap") {
      const g = D.story.gaps.find((x) => Math.abs(x.from + 1 - h.t) < 2);
      if (!g) continue;
      c.p0 = CLOCK.pOf(g.from);
      c.p1 = CLOCK.pOf(g.to);
      c.p = c.p0;
      c.gap = g;
    } else {
      const B = bots[h.bot];
      if (!B) continue;
      c.B = B;
      c.p = CLOCK.pOf(h.t);
      c.line = h.trade !== undefined ? B.trades[h.trade].line : h.line;
      if (c.line === undefined || c.line < 0) continue;
      c.chapter = D.story.chapters.findIndex((ch) => h.t >= ch.from - 1 && h.t <= ch.to + 1) + 1;
    }
    cands.push(c);
  }
  // intermissions first: they are the turning points of the story
  const rank = (h) => (h.kind === "gap" ? 100 : h.priority);
  cands.sort((a, b) => rank(b) - rank(a) || a.t - b.t);
  let sel = [];
  for (const c of cands) {
    const trial = [...sel, c];
    const map = buildMap(trial);
    if (!map) continue;
    const ws = trial.map((h) => windowOf(h, map)).sort((a, b) => a[0] - b[0]);
    let ok = ws[0][0] >= T0 - 0.25 && ws[ws.length - 1][1] <= T1 + 0.3;
    for (let i = 1; i < ws.length && ok; i++) if (ws[i][0] < ws[i - 1][1] + 0.12) ok = false;
    if (ok) sel = trial;
  }
  const map = buildMap(sel) || buildMap([]);
  sel.sort((a, b) => a.p - b.p);
  for (const h of sel) {
    h.win = windowOf(h, map);
    h.s = h.kind === "gap" ? map.secOf(h.p0) : map.secOf(h.p);
  }
  return { sel, map };
}

const progressAt = (sec) => (sec < T0 ? -1 : sec >= T1 ? 1 : PLAN.map.pAt(sec));

// ------------------------------------------------------------------ state at a point of the replay

function stateAt(p) {
  const bots = BOTS.map((B) => {
    const n = upperBound(B.pClose, p);
    let wins = 0;
    let pnl = 0;
    let stake = 0;
    let best = null;
    let worst = null;
    let peak = 0;
    let exit = 0;
    let peakN = 0;
    const why = {};
    for (let i = 0; i < n; i++) {
      const t = B.trades[i];
      if (t.pnl > 0) wins++;
      pnl += t.pnl;
      stake += t.stake || 0;
      if (t.pct !== null) {
        best = best === null ? t.pct : Math.max(best, t.pct);
        worst = worst === null ? t.pct : Math.min(worst, t.pct);
      }
      if (t.peak !== null && t.peak !== undefined && t.pct !== null) {
        peak += t.peak;
        exit += t.pct;
        peakN++;
      }
      if (t.why) why[t.why] = (why[t.why] || 0) + 1;
      else if (B.key === "bybit") why["~" + t.side] = (why["~" + t.side] || 0) + 1;
    }
    const lines = upperBound(B.pAppear, p);
    return {
      n,
      wins,
      ret: stake > 0 ? (pnl / stake) * 100 : null,
      best,
      worst,
      avgPeak: peakN ? peak / peakN : null,
      avgExit: peakN ? exit / peakN : null,
      why,
      lines,
      watched: B.watched === null ? null : Math.min(B.watched, lines * B.perLine),
    };
  });
  const m = upperBound(ALL.p, p);
  let won = 0;
  let put = 0;
  let priced = true;
  for (let i = 0; i < m; i++) {
    const t = ALL[i].t;
    if (t.usdStake === null || t.usdStake === undefined) priced = false;
    won += t.usd || 0;
    put += t.usdStake || 0;
  }
  return {
    bots,
    m,
    trades: bots.reduce((s, b) => s + b.n, 0),
    wins: bots.reduce((s, b) => s + b.wins, 0),
    ret: priced && put > 0 && D.story.priced ? (won / put) * 100 : null,
  };
}

// ------------------------------------------------------------------ the scene: the chain (WebGL, see scene.js)

let SCENE;
let CHS; // the chapters as stretches of the replay: { p0, p1, s0, s1, bots, color, ticks }
let MOVES; // camera moves from one link to the next: [fromSec, toSec]
const CLOSE_DIST = 5.8; // camera distance while a link is being forged
const FINAL_TOP = 1340; // top of the result card in the final shot
const ANCHOR_OPEN = [W / 2, 900]; // where the camera's target sits in the frame: opening shot
const ANCHOR_END = [W / 2, 725]; // ...and final shot (docked, it is the centre of the main window)
const hex3 = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
// light colours: more saturated than the labels, because light adds up towards white
const SCENE_COLORS = {
  bybit: { base: [1.0, 0.55, 0.18], tint1: [1.0, 0.72, 0.3], tint2: [1.0, 0.4, 0.25], win: [1.0, 0.84, 0.36], loss: [1.0, 0.14, 0.2] },
  pump: { base: [0.24, 0.6, 1.0], tint1: [0.2, 1.0, 0.78], tint2: [0.62, 0.45, 1.0], win: [0.22, 1.0, 0.62], loss: [1.0, 0.16, 0.46] },
};

function buildChapters() {
  CHS = D.story.chapters.map((c) => {
    const p0 = CLOCK.pOf(c.from);
    const p1 = CLOCK.pOf(c.to);
    const color = c.bots.length === 1 ? hex3((LOOK[c.bots[0]] || LOOK.pump).color) : hex3(COL.gold);
    // a tick on the ring for every day of the chapter (every few days when it is long)
    const ticks = [];
    const step = Math.max(1, Math.ceil((c.to - c.from) / 86400000 / 60));
    const d = new Date(c.from);
    d.setHours(0, 0, 0, 0);
    for (let t = d.getTime() + 86400000, i = 0; t < c.to; t += 86400000, i++) {
      if (i % step === 0) ticks.push((CLOCK.pOf(t) - p0) / Math.max(1e-9, p1 - p0));
    }
    return { ...c, p0, p1, color, ticks };
  });
  if (!CHS.length) CHS = [{ from: CLOCK.start, to: CLOCK.end, p0: 0, p1: 1, bots: BOTS.map((b) => b.key), color: hex3(COL.gold), ticks: [] }];
}

function buildScene() {
  CHS.forEach((c, k) => {
    c.s0 = PLAN.map.secOf(c.p0);
    c.s1 = PLAN.map.secOf(c.p1);
    c.ignite = k === 0 ? 0.6 : c.s0 - 0.3; // the forge lights up just before its link starts
  });
  MOVES = [];
  for (let k = 1; k < CHS.length; k++) {
    const m0 = CHS[k - 1].s1 - 0.1;
    MOVES.push([m0, Math.max(m0 + 1.5, CHS[k].s0 + 0.3)]);
  }
  SCENE = BotScene.create({ width: W, height: H });
  SCENE.build({
    chapters: CHS,
    bots: BOTS.map((B) => ({
      colors: SCENE_COLORS[B.key] || SCENE_COLORS.pump,
      lines: B.lines,
      pAppear: B.pAppear,
      tradeOfLine: B.tradeOfLine,
      trades: B.trades,
      pOpen: B.pOpen,
      pClose: B.pClose,
    })),
  });
}

// which link is being forged, and how far around it the forge has come
function headAt(p) {
  let k = 0;
  for (let i = 0; i < CHS.length; i++) if (p >= CHS[i].p0) k = i;
  const c = CHS[k];
  return { k, f: clamp((p - c.p0) / Math.max(1e-9, c.p1 - c.p0), 0, 1) };
}

function anchorOf(h) {
  if (h.trade !== undefined) return SCENE.tradeAnchor(h.B.index, h.trade);
  const t = h.B.tradeOfLine[h.line];
  return t >= 0 ? SCENE.tradeAnchor(h.B.index, t) : SCENE.lineAnchor(h.B.index, h.line);
}

function envelope(h, sec) {
  if (h.kind === "gap") return 0;
  return smooth((sec - (h.s - 0.3)) / 0.45) * (1 - smooth((sec - (h.s + 1.35)) / 0.55));
}

// 0 = the picture fills the frame (opening and final shot), 1 = docked into the dashboard
function dockAt(sec) {
  return smooth((sec - HUD_IN) / 1.2) * (1 - smooth((sec - T1 - 0.05) / 1.0));
}
// how strongly a highlight has the stage right now (0..1)
function highlightAt(sec) {
  let e = 0;
  for (const h of PLAN.sel) e = Math.max(e, envelope(h, sec));
  return e;
}

function cameraAt(sec, p) {
  const K = CHS.length;
  const GAP = BotScene.LINK_GAP;
  let kf = 0;
  for (const [m0, m1] of MOVES) kf += smooth((sec - m0) / (m1 - m0));
  const fin = smooth((sec - T1 + 0.2) / 2.0); // 0 during the replay, 1 in the final shot
  const open = 1 - smooth(sec / 2.8); // 1 at the very start: a macro shot at the forge
  const head = headAt(Math.max(0, p));
  const hp = SCENE.forgePoint(head.k, head.f);
  // look at the link being forged, leaning towards the forge point (all the way, in the macro shot)
  const lean = (0.16 + 0.7 * open) * (1 - fin);
  let tx = hp[0] * lean;
  let ty = -kf * GAP + (hp[1] + kf * GAP) * lean;
  let tz = hp[2] * lean;
  let dist = CLOSE_DIST * (1 - 0.52 * open);
  // the end: step back until the whole chain stands above the result card
  const chainH = (K - 1) * GAP + 3.02;
  const fitDist = Math.max(CLOSE_DIST * 0.9, (SCENE.pxPerUnit(1) * chainH) / (FINAL_TOP - 190));
  dist += (fitDist - dist) * fin;
  ty += (-((K - 1) * GAP) / 2 - ty) * fin;
  tx *= 1 - fin;
  tz *= 1 - fin;
  // focus: on the forge, shallow in the macro shot, everything sharp at the end
  const focus = [hp[0], hp[1], hp[2]];
  let aperture = (0.3 + 0.3 * open) * (1 - 0.88 * fin);
  let roll = 0.035 * Math.sin(sec * 0.11 + 0.7);
  // real highlights: the camera pushes in, tilts a little and pulls focus to that thread
  let zoom = 1;
  for (const h of PLAN.sel) {
    const e = envelope(h, sec);
    if (e <= 0) continue;
    const a = anchorOf(h);
    zoom -= 0.16 * e;
    tx += (a[0] - tx) * 0.34 * e;
    ty += (a[1] - ty) * 0.34 * e;
    tz += (a[2] - tz) * 0.34 * e;
    for (let i = 0; i < 3; i++) focus[i] += (a[i] - focus[i]) * e;
    aperture += 0.22 * e;
    roll += (h.trade % 2 ? 0.05 : -0.05) * e;
  }
  if (fin > 0) for (let i = 0; i < 3; i++) focus[i] += ([0, -((K - 1) * GAP) / 2, 0][i] - focus[i]) * fin;
  return {
    target: [tx, ty, tz],
    yaw: 0.74 + 0.36 * Math.sin(sec * 0.17 + 0.5) + 0.05 * Math.sin(sec * 0.41 + 2) + 0.2 * open,
    pitch: 0.1 + 0.08 * Math.sin(sec * 0.13 + 1) + 0.2 * open,
    roll,
    dist: dist * zoom,
    focus,
    aperture,
  };
}

// everything the scene needs to draw this frame
function sceneState(sec, p) {
  const cam = cameraAt(sec, p);
  const head = headAt(Math.max(0, p));
  const dock = dockAt(sec);
  const hoops = [];
  CHS.forEach((c, k) => {
    if (k !== head.k) return;
    // the forge ignites with a flash just before its link starts
    const on = c.ignite;
    if (sec < on) return;
    const gain = smooth((sec - on) / 0.25) * (1 + 2.5 * Math.exp(-(sec - on) / 0.3)) * (1 - smooth((sec - c.s1) / 0.5));
    hoops.push({ k, f: head.f, color: c.color, gain });
  });
  const start = (k) => (k === 0 ? 0 : MOVES[k - 1][0] - 0.1);
  const linkGain = CHS.map((c, k) => smooth((sec - start(k)) / 0.5));
  // day ticks switch on in a sweep around the ring
  const sweep = CHS.map((c, k) => 1.1 * clamp((sec - start(k) - 0.05) / 1.0, 0, 1));
  // a link flares the moment it is finished
  const linkBoost = CHS.map((c) => (sec >= c.s1 ? 1.5 * Math.exp(-(sec - c.s1) / 0.5) : 0));
  linkBoost.forEach((b, k) => (linkGain[k] *= 1 + 2 * b));
  let hot = null;
  for (const h of PLAN.sel) {
    const e = envelope(h, sec);
    if (e > 0 && h.trade !== undefined) hot = { bi: h.B.index, close: h.B.pClose[h.trade], gain: e };
  }
  // where the camera's target sits in the frame
  const free = sec < T1 ? ANCHOR_OPEN : ANCHOR_END;
  const ax = free[0] + (RING_CX - free[0]) * dock;
  const ay = free[1] + (RING_CY - free[1]) * dock;
  const fin = smooth((sec - T1) / 1.5);
  const forging = hoops.length ? Math.min(1, hoops[0].gain) : 0;
  const hl = highlightAt(sec);
  return {
    p,
    sec,
    R,
    cam,
    ox: (ax - W / 2) / (W / 2),
    oy: -(ay - H / 2) / (H / 2),
    focus: cam.focus,
    aperture: cam.aperture,
    hoops,
    linkGain,
    sweep,
    hot,
    gain: clamp(CLOSE_DIST / cam.dist, 0.3, 1.15),
    linkBoost,
    mask: dock,
    // light shafts: from the forge while it works, from the heart of the chain at the end
    rays: { point: fin > 0 ? [0, -((CHS.length - 1) * BotScene.LINK_GAP) / 2, 0] : SCENE.forgePoint(head.k, head.f), gain: Math.max(forging * (1 - fin), 0.6 * fin) + 0.6 * Math.max(...linkBoost) },
    exposure: 1 + 0.12 * hl,
  };
}


// world point -> pixel in the frame (once the scene has this frame's camera)
function toScreen(w) {
  const s = SCENE.project(w[0], w[1], w[2]);
  return { x: s.x, y: s.y };
}

// ------------------------------------------------------------------ film look

let GRAIN = null;
function makeGrain() {
  GRAIN = [];
  for (let k = 0; k < 4; k++) {
    const c = mk(256, 256);
    const g = c.getContext("2d");
    const img = g.createImageData(256, 256);
    let s = 1234 + k * 999;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1103515245 + 12345) % 2147483648;
      const v = (s / 2147483648) * 255;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 10;
    }
    g.putImageData(img, 0, 0);
    GRAIN.push(ctx.createPattern(c, "repeat"));
  }
}

function filmLook(frame) {
  const v = ctx.createRadialGradient(W / 2, H / 2, 520, W / 2, H / 2, 1300);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.45)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.fillStyle = GRAIN[frame % GRAIN.length];
  ctx.translate((frame * 37) % 256, (frame * 91) % 256);
  ctx.fillRect(-256, -256, W + 512, H + 512);
  ctx.restore();
}

function background() {
  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(RING_CX, RING_CY, 0, RING_CX, RING_CY, 1100);
  g.addColorStop(0, "rgba(40, 70, 130, 0.10)");
  g.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// ------------------------------------------------------------------ frame

function drawFrame(sec, frame = Math.round(sec * FPS)) {
  const p = progressAt(sec);
  background();
  const view = sceneState(sec, p);
  SCENE.prepare(view); // fixes this frame's camera, so the HUD can find points of the scene
  const L = hudLayout(sec); // where every module and card sits: they dock, step back, leave
  view.panels = L.glass; // the scene blurs itself behind them
  SCENE.render(view);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = smooth(sec / 0.45); // the picture fades in from black
  ctx.drawImage(SCENE.canvas, 0, 0);
  ctx.restore();
  hudDraw(sec, p, stateAt(p), view.cam, L);
  filmLook(frame);
}

// ------------------------------------------------------------------ record / play

const yieldNow = () => new Promise((r) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => r();
  ch.port2.postMessage(0);
});

async function pickCodec() {
  for (const codec of ["avc1.640034", "avc1.640033", "avc1.640032", "avc1.4d0034", "avc1.42e034", "avc1.640028"]) {
    try {
      const s = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate: 16e6, framerate: FPS, avc: { format: "avc" } });
      if (s.supported) return codec;
    } catch {
      /* try the next */
    }
  }
  return null;
}

async function record() {
  if (typeof VideoEncoder === "undefined" || typeof Mp4Muxer === "undefined") {
    throw new Error("this browser can't make videos — open the same link in Google Chrome");
  }
  const codec = await pickCodec();
  if (!codec) throw new Error("this browser has no H.264 video encoder — open the same link in Google Chrome");
  const muxer = new Mp4Muxer.Muxer({
    target: new Mp4Muxer.ArrayBufferTarget(),
    video: { codec: "avc", width: W, height: H, frameRate: FPS },
    fastStart: "in-memory",
  });
  let failure = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failure = e) });
  enc.configure({ codec, width: W, height: H, bitrate: 16e6, framerate: FPS, avc: { format: "avc" } });
  const frames = Math.round(FPS * DUR);
  const startedAt = performance.now();
  for (let i = 0; i < frames; i++) {
    if (failure) throw failure;
    drawFrame(i / FPS, i);
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    enc.encode(frame, { keyFrame: i % FPS === 0 });
    frame.close();
    while (enc.encodeQueueSize > 3) await yieldNow();
    if (i % 10 === 0) {
      const done = (i / frames) * 100;
      statusEl.textContent = `making the film… ${done.toFixed(0)}%  (keep this tab open)`;
      barEl.style.width = `${done}%`;
      if (i % 60 === 0) fetch("/progress", { method: "POST", body: String(Math.round(done)) }).catch(() => {});
      await yieldNow();
    }
  }
  await enc.flush();
  if (failure) throw failure;
  muxer.finalize();
  const buf = muxer.target.buffer;
  statusEl.textContent = "saving…";
  const res = await fetch("/upload", { method: "POST", body: buf });
  if (!res.ok) throw new Error(`could not save the video (${res.status})`);
  statusEl.textContent = `done in ${((performance.now() - startedAt) / 1000).toFixed(0)}s — saved. You can close this tab.`;
  barEl.style.width = "100%";
  window.__done = true;
}

async function main() {
  D = await (await fetch("/data.json")).json();
  try {
    await Promise.all(["200 20px Inter", "400 20px Inter", "600 20px Inter"].map((f) => document.fonts.load(f)));
  } catch {
    /* system fonts then */
  }
  prep();
  makeGrain();
  const q = new URLSearchParams(location.search);
  if (q.has("t")) {
    drawFrame(Number(q.get("t")));
    statusEl.textContent = `frame at ${q.get("t")}s`;
    window.__plan = PLAN.sel.map((h) => ({ kind: h.kind, title: h.title, s: +h.s.toFixed(2), win: h.win.map((x) => +x.toFixed(2)) }));
    window.__ready = true;
    return;
  }
  if (q.has("record")) {
    try {
      await record();
    } catch (e) {
      statusEl.textContent = `✗ ${e.message}`;
      fetch("/failed", { method: "POST", body: e.message }).catch(() => {});
      window.__error = e.message;
    }
    return;
  }
  statusEl.textContent = "playing (preview) — the saved film is made with ?record=1";
  const t0 = performance.now();
  const tick = () => {
    drawFrame(((performance.now() - t0) / 1000) % DUR);
    requestAnimationFrame(tick);
  };
  tick();
}

main().catch((e) => {
  statusEl.textContent = `✗ ${e.message}`;
  window.__error = e.message;
});
