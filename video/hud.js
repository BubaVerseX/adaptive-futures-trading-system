"use strict";
/* global W, H, D, DUR, BOTS, CLOCK, ALL, PLAN, CHS, LOOK, COL, RING, SIDE, RING_CX, RING_CY, T0, T1, R, HUD_IN, REW0, FINAL_TOP, SCENE, ctx,
   txt, rgba, num, pct, pctPlain, pad2, clamp, smooth, easeOut, upperBound, signColor, dateText, timeText, MONTHS,
   dockAt, highlightAt, insertAt, isInsert, progressAt, headAt, envelope, anchorOf, toScreen */
/*
 * Everything drawn over the 3D scene: the instrument around the chain.
 *
 * Design: one typeface (Inter) used the way instrument panels use type: large figures
 * in a light weight, small tracked capitals for labels, tabular numerals so changing
 * numbers do not jitter. Panels are frosted glass (the scene behind them is blurred by
 * scene.js; here they only get a sheen and a hairline). Charts are thin strokes, round
 * caps and small markers rather than blocks. Results are in percent only.
 */

const ink = (a) => `rgba(234, 241, 250, ${a})`;
const MONTHS_LONG = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const SIDE_H = [150, 150, 132, 184, 100, 112, 104]; // heights of the side modules (their sum + gaps = the main window)
const GAP = 12;
const FIGURE = /^([+−-]?[\d.,]+)(%)( per trade)?$/; // a highlight that is a percentage is set as a large figure

// ------------------------------------------------------------------ primitives

function rr(x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}

// a glass panel: the blur behind it comes from the scene; this adds the sheen and the edge
function glass(g, accent = null) {
  const a = g.ga === undefined ? g.a : g.ga;
  if (a <= 0.004) return;
  ctx.save();
  ctx.globalAlpha = a;
  rr(g.x, g.y, g.w, g.h, 18);
  const fill = ctx.createLinearGradient(0, g.y, 0, g.y + g.h);
  fill.addColorStop(0, "rgba(255,255,255,0.055)");
  fill.addColorStop(0.5, "rgba(255,255,255,0.018)");
  fill.addColorStop(1, "rgba(255,255,255,0.03)");
  ctx.fillStyle = fill;
  ctx.fill();
  rr(g.x + 0.5, g.y + 0.5, g.w - 1, g.h - 1, 18);
  const edge = ctx.createLinearGradient(g.x, g.y, g.x + g.w * 0.4, g.y + g.h);
  edge.addColorStop(0, accent ? rgba(accent, 0.75) : "rgba(255,255,255,0.30)");
  edge.addColorStop(0.35, accent ? rgba(accent, 0.22) : "rgba(255,255,255,0.09)");
  edge.addColorStop(1, "rgba(255,255,255,0.05)");
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

// how wide a piece of text will be
function widthOf(s, size, weight = 400, spacing = 0) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${FONT}`;
  const chars = [...s];
  const w = spacing ? chars.reduce((a, ch) => a + ctx.measureText(ch).width, 0) + spacing * (chars.length - 1) : ctx.measureText(s).width;
  ctx.restore();
  return w;
}

// small tracked capitals: every label
function cap(s, x, y, o = {}) {
  return txt(ctx, s, x, y, { size: 10.5, weight: 600, spacing: 2.4, color: ink(0.42), ...o });
}

// a figure with its unit set smaller and lighter beside it
function figure(value, unit, x, y, o = {}) {
  const { size = 56, weight = 250, color = ink(0.96), alpha = 1, align = "left", unitColor = ink(0.5) } = o;
  const us = Math.round(size * 0.4);
  ctx.save();
  ctx.font = `${weight} ${size}px ${FONT}`;
  const track = -size * 0.02;
  const vw = [...value].reduce((s, ch) => s + ctx.measureText(ch).width + track, 0) - track;
  ctx.font = `400 ${us}px ${FONT}`;
  const uw = unit ? ctx.measureText(unit).width + size * 0.06 : 0;
  ctx.restore();
  const x0 = align === "right" ? x - vw - uw : align === "center" ? x - (vw + uw) / 2 : x;
  txt(ctx, value, x0, y, { size, weight, color, alpha, spacing: track });
  if (unit) txt(ctx, unit, x0 + vw + size * 0.06, y, { size: us, weight: 400, color: unitColor, alpha });
  return vw + uw;
}

// Mathematics, set the way a paper sets it: italic letters, upright figures and signs.
// A formula is a list of pieces: "text" (upright), ["i", "p"] (an italic letter),
// ["bar", "W"] (a letter under a bar: an average), ["sub", "1"], ["sup", "2"], ["sqrt", [pieces]].
const MATH_I = "'KaTeX_Math', 'Times New Roman', serif";
const MATH_R = "'KaTeX_Main', 'Times New Roman', serif";
function math(pieces, x, y, size, o = {}) {
  const { color = ink(0.9), alpha = 1, align = "left", draw = true } = o;
  if (draw && alpha <= 0.002) return 0;
  if (draw && align !== "left") {
    const w = math(pieces, 0, 0, size, { draw: false });
    return math(pieces, align === "right" ? x - w : x - w / 2, y, size, { ...o, align: "left" });
  }
  let cx = x;
  const put = (text, font, style, dy = 0, sz = size) => {
    ctx.font = `${style} ${sz}px ${font}`;
    const w = ctx.measureText(text).width;
    if (draw) ctx.fillText(text, cx, y + dy);
    cx += w;
    return w;
  };
  ctx.save();
  ctx.globalAlpha *= clamp(alpha, 0, 1);
  ctx.fillStyle = color;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const rule = Math.max(1, size * 0.055);
  for (const t of pieces) {
    if (typeof t === "string") put(t, MATH_R, "normal");
    else if (t[0] === "i") put(t[1], MATH_I, "italic");
    else if (t[0] === "bar") {
      const x0 = cx;
      const w = put(t[1], MATH_I, "italic");
      if (draw) ctx.fillRect(x0 + w * 0.14, y - size * 0.86, w * 0.92, rule);
    } else if (t[0] === "sub") put(t[1], MATH_R, "normal", size * 0.24, size * 0.66);
    else if (t[0] === "sup") put(t[1], MATH_R, "normal", -size * 0.4, size * 0.66);
    else if (t[0] === "sqrt") {
      put("√", MATH_R, "normal");
      const x0 = cx - size * 0.03;
      cx += math(t[1], cx, y, size, { color, draw }) + size * 0.06;
      if (draw) ctx.fillRect(x0, y - size * 0.822, cx - x0, rule);
    }
  }
  ctx.restore();
  return cx - x;
}

// module header: index, name, optional note on the right
function head(g, index, name, note = "") {
  const w = txt(ctx, index, g.x + 20, g.y + 30, { size: 10.5, weight: 500, spacing: 1.5, color: ink(0.26), alpha: g.a });
  cap(name, g.x + 20 + w + 10, g.y + 30, { alpha: g.a });
  if (note) cap(note, g.x + g.w - 20, g.y + 30, { alpha: g.a, align: "right", color: ink(0.3), weight: 500 });
}

// thin meter 0..1 with a bright tip
function meter(x, y, w, v, color, a) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.lineCap = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
  if (v !== null && v > 0.002) {
    const x1 = x + w * clamp(v, 0, 1);
    const gr = ctx.createLinearGradient(x, 0, x1, 0);
    gr.addColorStop(0, rgba(color, 0.35));
    gr.addColorStop(1, color);
    ctx.strokeStyle = gr;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(x1, y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// meter around a centre mark, -1..1
function meterDiv(x, y, w, v, a) {
  const cx = x + w / 2;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.lineCap = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
  ctx.fillStyle = ink(0.5);
  ctx.fillRect(cx - 0.5, y - 6, 1, 12);
  if (v !== null && Math.abs(v) > 0.004) {
    const color = signColor(v);
    const x1 = cx + clamp(v, -1, 1) * (w / 2);
    const gr = ctx.createLinearGradient(cx, 0, x1, 0);
    gr.addColorStop(0, rgba(color, 0.3));
    gr.addColorStop(1, color);
    ctx.strokeStyle = gr;
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(x1, y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// one row of a module: name, meter, value
function row(g, y, name, color, drawMeter, value, valueColor = ink(0.92)) {
  txt(ctx, name, g.x + 20, y + 4, { size: 11, weight: 600, spacing: 2, color, alpha: g.a });
  drawMeter(g.x + 96, g.w - 96 - 84);
  txt(ctx, value, g.x + g.w - 20, y + 5, { size: 14, weight: 500, color: valueColor, align: "right", alpha: g.a });
}

function emblem(x, y, r, alpha, line = 1.6) {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.lineWidth = line;
  ctx.strokeStyle = LOOK.bybit.color;
  ctx.beginPath();
  ctx.arc(x - r * 0.45, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = LOOK.pump.color;
  ctx.beginPath();
  ctx.arc(x + r * 0.45, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function chapterAt(ms) {
  const chs = D.story.chapters;
  for (let i = 0; i < chs.length; i++) if (ms >= chs[i].from - 1 && ms <= chs[i].to + 1) return { n: i + 1, ch: chs[i] };
  return null;
}
const chapterColor = (c) => (c.bots.length === 1 ? (LOOK[c.bots[0]] || LOOK.pump).color : COL.gold);
const chapterName = (c) => c.bots.map((k) => (LOOK[k] || LOOK.pump).name).join(" + ");

// ------------------------------------------------------------------ layout: where everything sits this frame

function hudLayout(sec) {
  const ins = insertAt(sec); // a trade has the whole frame: the panels are away
  const d = dockAt(sec) * (1 - ins);
  // the header: comes in when time starts to run back, stays through the replay
  const dh = Math.max(dockAt(sec), sec < T1 ? smooth((sec - (REW0 - 0.25)) / 0.45) : 0);
  const calm = 1 - 0.4 * highlightAt(sec);
  const sx = (1 - d) * 420;
  const by = (1 - d) * 640;
  const on = (k, t0) => d * smooth((sec - HUD_IN - t0 - k * 0.08) / 0.5);
  const side = [];
  let y = RING.y;
  SIDE_H.forEach((h, k) => {
    side.push({ x: SIDE.x + sx, y, w: SIDE.w, h, a: on(k, 0.1) * calm, ga: on(k, 0.1) });
    y += h + GAP;
  });
  const stream = { x: 36, y: 1330 + by, w: W - 72, h: 96, a: d };
  const bw = (W - 72 - GAP * 2) / 3;
  const bottom = [0, 1, 2].map((k) => ({ x: 36 + k * (bw + GAP), y: 1438 + by, w: bw, h: 422, a: on(k, 0.3) * calm, ga: on(k, 0.3) }));

  // cards over the scene: a highlight, the pause between links, the final result
  const cards = [];
  for (const h of PLAN.sel) {
    const [a0, a1] = h.win;
    if (sec < a0 || sec > a1) continue;
    if (h.kind === "gap") {
      const a = smooth((sec - a0) / 0.3) * (1 - smooth((sec - (a1 - 0.3)) / 0.3));
      cards.push({ kind: "pause", h, f: (sec - a0) / (a1 - a0), g: { x: RING_CX - 290, y: RING_CY - 88, w: 580, h: 176, a } });
    } else if (isInsert(h)) {
      const a = smooth((sec - a0 - 0.1) / 0.35) * (1 - smooth((sec - (a1 - 0.45)) / 0.4));
      cards.push({ kind: "insert", h, anchor: toScreen(anchorOf(h)), t: sec - a0 - 0.1, a, g: { x: 0, y: 0, w: 0, h: 0, a: 0 } });
    } else {
      const inA = easeOut((sec - a0) / 0.3);
      const a = inA * (1 - smooth((sec - (a1 - 0.35)) / 0.35));
      const anchor = toScreen(anchorOf(h));
      const isFigure = FIGURE.test(h.value);
      const need = Math.max(widthOf(h.title, 14, 600, 2.4), widthOf(h.sub.toUpperCase(), 9.5, 600, 1.8), isFigure ? 0 : widthOf(h.value, 30, 300, 0.5)) + 46;
      const cw = clamp(need, 300, 470);
      const ch = 140;
      const left = anchor.x > RING_CX;
      const cx = (left ? RING.x + 26 : RING.x + RING.w - 26 - cw) + (1 - inA) * (left ? -24 : 24);
      const cy = clamp(anchor.y - ch / 2, RING.y + 96, RING.y + RING.h - ch - 70);
      cards.push({ kind: "highlight", h, anchor, left, t: sec - a0, g: { x: cx, y: cy, w: cw, h: ch, a } });
    }
  }
  const t = sec - T1;
  let outro = 0;
  if (t > 0.9) {
    const n = D.story.totals.length;
    const both = D.story.overallRet !== null && n > 1;
    const bh = 132 + n * 86 + (both ? 102 : 0) + 54;
    const leave = DUR - T1 - 2.1; // the result makes room for the name
    outro = smooth((t - leave - 0.25) / 0.5);
    cards.push({ kind: "final", t, both, g: { x: 90, y: FINAL_TOP + (1 - easeOut((t - 1.0) / 0.9)) * 50, w: W - 180, h: bh, a: smooth((t - 1.0) / 0.7) * (1 - smooth((t - leave) / 0.4)) } });
  }
  // the glass itself (blur, sheen) keeps its own presence: a panel stays a solid sheet while its text steps back
  const glassList = [...side, stream, ...bottom, ...cards.map((c) => c.g)].map((g) => ({ x: g.x, y: g.y, w: g.w, h: g.h, a: g.ga === undefined ? g.a : g.ga })).filter((g) => g.a > 0.004);
  return { d, dh, ins, calm, side, stream, bottom, cards, outro, glass: glassList };
}

// ------------------------------------------------------------------ header

function hudHeader(a, sec, p) {
  if (a <= 0.004) return;
  // status, timecode (the name beside them is always on screen: see hudBrand)
  const tc = `${pad2(Math.floor(sec / 60))}:${pad2(Math.floor(sec % 60))}:${pad2(Math.floor((sec % 1) * 30))}`;
  const tw = txt(ctx, tc, W - 36, 58, { size: 13, weight: 400, spacing: 1.2, color: ink(0.55), align: "right", alpha: a });
  const status = D.demo ? "SAMPLE DATA" : "REAL TRADES";
  const sc = D.demo ? LOOK.bybit.color : COL.green;
  const sw = cap(status, W - 36 - tw - 22, 57.5, { alpha: a, align: "right", color: sc, spacing: 2.6 });
  ctx.save();
  ctx.globalAlpha = a * (0.55 + 0.45 * Math.sin(sec * 5) ** 2);
  ctx.fillStyle = sc;
  ctx.shadowColor = sc;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(W - 36 - tw - 22 - sw - 12, 53.5, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // the bots' working parts: a dot lights when that part just acted
  const recent = (B, arr, need) => {
    for (let i = 0; i < arr.length; i++) {
      const dt = (p - arr[i]) * R;
      if (dt >= 0 && dt < 0.22 && (!need || need(B.trades[i]))) return true;
    }
    return false;
  };
  let x = 36;
  for (const B of BOTS) {
    const parts = [];
    if (B.key === "bybit") {
      parts.push(["closed-pnl", recent(B, B.pClose)]);
      for (const name of ["supertrend", "pullback", "breakout"]) parts.push([name, recent(B, B.pClose, (t) => t.why === name)]);
    } else {
      const n = upperBound(B.pAppear, p);
      const fresh = n > 0 && (p - B.pAppear[n - 1]) * R < 0.12;
      parts.push(["feed", fresh], ["tracker", fresh], ["buy", recent(B, B.pOpen, (t) => t.open)], ["sell", recent(B, B.pClose)]);
    }
    for (const [name, on] of parts) {
      ctx.save();
      ctx.globalAlpha = a * (on ? 1 : 0.4);
      ctx.fillStyle = on ? B.look.color : ink(0.5);
      if (on) {
        ctx.shadowColor = B.look.color;
        ctx.shadowBlur = 8;
      }
      ctx.beginPath();
      ctx.arc(x + 3, 89, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      x += 12 + cap(name.toUpperCase(), x + 12, 93, { alpha: a, size: 9.5, spacing: 1.8, color: on ? ink(0.9) : ink(0.3) }) + 16;
    }
    x += 10;
  }

  // the date, set like a title
  const ms = CLOCK.msOf(Math.max(0, p));
  const dt = new Date(ms);
  const dw = txt(ctx, pad2(dt.getDate()), 30, 218, { size: 132, weight: 200, spacing: -5, color: ink(0.97), alpha: a });
  const mx = 30 + dw + 26;
  txt(ctx, MONTHS_LONG[dt.getMonth()], mx, 152, { size: 27, weight: 500, spacing: 8, color: ink(0.95), alpha: a });
  txt(ctx, String(dt.getFullYear()), mx, 190, { size: 27, weight: 300, spacing: 8, color: ink(0.55), alpha: a });
  cap(WEEKDAYS[dt.getDay()], mx + 1, 216, { alpha: a, color: ink(0.34), spacing: 3.2 });
  // the time, and which day of the story this is
  const day = Math.floor((ms - CLOCK.start) / 86400000) + 1;
  const days = Math.max(1, Math.ceil(CLOCK.span / 86400000));
  cap(`DAY ${day}  /  ${days}`, W - 36, 126, { alpha: a, align: "right", color: ink(0.42) });
  txt(ctx, timeText(ms), W - 32, 216, { size: 96, weight: 200, spacing: -2.5, color: ink(0.97), align: "right", alpha: a });

  // timeline: the real calendar, when each bot was busy, where the replay is
  const x0 = 36;
  const w = W - 72;
  const y = 264;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.fillRect(x0, y, w, 1);
  for (const B of BOTS) {
    const max = Math.max(1, ...B.cal);
    for (let i = 0; i < B.cal.length; i++) {
      if (!B.cal[i]) continue;
      const v = Math.sqrt(B.cal[i] / max);
      ctx.fillStyle = rgba(B.look.color, 0.35 + 0.6 * v);
      ctx.fillRect(x0 + (i / B.cal.length) * w, y - 1 - v * 13, 2, v * 13);
    }
  }
  ctx.restore();
  const d0 = new Date(CLOCK.start);
  let m = new Date(d0.getFullYear(), d0.getMonth() + 1, 1);
  while (m.getTime() < CLOCK.end) {
    const tx = x0 + ((m.getTime() - CLOCK.start) / CLOCK.span) * w;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = ink(0.3);
    ctx.fillRect(tx, y + 1, 1, 6);
    ctx.restore();
    cap(MONTHS[m.getMonth()], tx + 6, y + 19, { alpha: a, size: 9.5, color: ink(0.32) });
    m = new Date(m.getFullYear(), m.getMonth() + 1, 1);
  }
  const px = x0 + clamp((ms - CLOCK.start) / CLOCK.span, 0, 1) * w;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = "#fff";
  ctx.shadowColor = "#fff";
  ctx.shadowBlur = 10;
  ctx.fillRect(px - 0.75, y - 20, 1.5, 28);
  ctx.beginPath();
  ctx.moveTo(px, y - 26);
  ctx.lineTo(px + 4, y - 21);
  ctx.lineTo(px, y - 16);
  ctx.lineTo(px - 4, y - 21);
  ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------------ the viewfinder around the chain

function hudViewfinder(a, sec, p, cam, L) {
  if (a <= 0.004) return;
  const { x, y, w, h } = RING;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.strokeStyle = ink(0.34);
  ctx.lineWidth = 1;
  const k = 26;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, y + k); ctx.lineTo(x + 0.5, y + 0.5); ctx.lineTo(x + k, y + 0.5);
  ctx.moveTo(x + w - k, y + 0.5); ctx.lineTo(x + w - 0.5, y + 0.5); ctx.lineTo(x + w - 0.5, y + k);
  ctx.moveTo(x + 0.5, y + h - k); ctx.lineTo(x + 0.5, y + h - 0.5); ctx.lineTo(x + k, y + h - 0.5);
  ctx.moveTo(x + w - k, y + h - 0.5); ctx.lineTo(x + w - 0.5, y + h - 0.5); ctx.lineTo(x + w - 0.5, y + h - k);
  ctx.stroke();
  ctx.restore();

  // the labels sit on a soft shade, so the weave can run behind them
  ctx.save();
  ctx.globalAlpha = a;
  const shadeTop = ctx.createLinearGradient(0, y - 30, 0, y + 124);
  shadeTop.addColorStop(0, "rgba(3,5,10,0.85)");
  shadeTop.addColorStop(0.3, "rgba(3,5,10,0.72)");
  shadeTop.addColorStop(1, "rgba(3,5,10,0)");
  ctx.fillStyle = shadeTop;
  const edge = L.side[0].x - 6; // up to the side panels, wherever they are right now
  ctx.fillRect(0, y - 30, W, 30); // right across, above the side panels
  ctx.fillRect(0, y, edge, 124);
  const shadeBottom = ctx.createLinearGradient(0, y + h - 96, 0, y + h + 8);
  shadeBottom.addColorStop(0, "rgba(3,5,10,0)");
  shadeBottom.addColorStop(1, "rgba(3,5,10,0.8)");
  ctx.fillStyle = shadeBottom;
  ctx.fillRect(0, y + h - 96, edge, 104);
  ctx.restore();

  // chain map: a small ring per link, its arc showing how much of it is forged
  const head = headAt(Math.max(0, p));
  const from = Math.max(0, Math.min(head.k - 1, CHS.length - 2));
  let cx = x + 36;
  const cy = y + 42;
  const last = Math.min(CHS.length, from + 2);
  for (let i = from; i < last; i++) {
    const c = CHS[i];
    const done = p < 0 ? 0 : i < head.k ? 1 : i === head.k ? head.f : 0;
    const on = i === head.k && sec >= T0 && sec < T1;
    const al = a * (done > 0 || on ? 1 : 0.4);
    const color = chapterColor(c);
    ctx.save();
    ctx.globalAlpha = al;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.stroke();
    if (done > 0) {
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * done);
      ctx.stroke();
    }
    ctx.restore();
    cap(`LINK ${pad2(i + 1)}`, cx + 24, cy - 5, { alpha: al, size: 9.5, color: ink(0.36) });
    const tw = txt(ctx, chapterName(c), cx + 24, cy + 13, { size: 15, weight: 600, spacing: 2.6, color, alpha: al });
    const state = done >= 1 ? "FORGED" : on ? `${Math.round(done * 100)}%` : "NEXT";
    const sw = cap(state, cx + 24 + tw + 12, cy + 12.5, { alpha: al, size: 9.5, color: on ? ink(0.9) : ink(0.34) });
    cx += 24 + tw + 12 + sw + 22;
    if (i < last - 1) {
      ctx.save();
      ctx.globalAlpha = a * 0.5;
      ctx.fillStyle = ink(0.4);
      ctx.fillRect(cx - 10, cy, 22, 1);
      ctx.restore();
      cx += 34;
    }
  }

  // left rule: how far around the current link the forge has come
  const ry0 = y + 110;
  const ry1 = y + h - 80;
  ctx.save();
  ctx.globalAlpha = a;
  for (let i = 0; i <= 20; i++) {
    const ty = ry0 + ((ry1 - ry0) * i) / 20;
    ctx.fillStyle = ink(i % 5 === 0 ? 0.4 : 0.18);
    ctx.fillRect(x + 12, ty, i % 5 === 0 ? 10 : 5, 1);
  }
  ctx.restore();
  for (const [v, label] of [[0, "0"], [0.5, "50"], [1, "100"]]) cap(label, x + 28, ry0 + (ry1 - ry0) * v + 3.5, { alpha: a, size: 9, color: ink(0.3), spacing: 1 });
  const forging = sec >= T0 && sec < T1 && p >= CHS[head.k].p0 && p <= CHS[head.k].p1;
  if (forging) {
    const my = ry0 + (ry1 - ry0) * head.f;
    const color = chapterColor(CHS[head.k]);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(x + 4, my - 4.5);
    ctx.lineTo(x + 11, my);
    ctx.lineTo(x + 4, my + 4.5);
    ctx.fill();
    ctx.fillRect(x + 12, my - 0.5, 12, 1);
    ctx.restore();
  }

  // what a thread means, and where the camera is
  cap("STRAND = TRADE · THREAD = WATCHED · NEEDLE = REFUSED", x + 16, y + h - 32, { alpha: a, size: 9.5, color: ink(0.3), spacing: 2 });
  cap("OUT = WIN · IN = LOSS", x + 16, y + h - 16, { alpha: a, size: 9.5, color: ink(0.3), spacing: 2 });
  hudLiveTag(a * (1 - highlightAt(sec)), sec);
  cap(`ORBIT ${((cam.yaw * 180) / Math.PI).toFixed(1)}°   TILT ${((cam.pitch * 180) / Math.PI).toFixed(1)}°`, x + w - 16, y + h - 16, { alpha: a, size: 9.5, color: ink(0.3), align: "right", spacing: 2 });
  // what the chain is made of so far
  const pp = Math.max(0, p);
  const made = BOTS.reduce((m, B) => [m[0] + upperBound(B.pClose, pp), m[1] + upperBound(B.pAppear, pp), m[2] + upperBound(B.rejectP, pp)], [0, 0, 0]);
  ctx.save();
  ctx.globalAlpha = a;
  rr(x + w - 172, y + 18, 164, 178, 10);
  ctx.fillStyle = "rgba(3,5,10,0.62)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.09)";
  ctx.fillRect(x + w - 160, y + 78, 140, 1);
  ctx.restore();
  [["STRANDS", made[0]], ["THREADS", made[1]], ["NEEDLES", made[2]]].forEach(([name, n], i) => {
    cap(name, x + w - 84, y + 36 + i * 17, { alpha: a, size: 9.5, color: ink(0.36), align: "right", spacing: 2 });
    txt(ctx, num(n), x + w - 18, y + 36 + i * 17, { size: 11, weight: 500, spacing: 0.6, color: ink(0.8), align: "right", alpha: a });
  });
  // ...and the numbers of the moment: the forge's angle, the mean, the spread, the skew, the tails
  const stt = L.st;
  const sgn = (v, d) => `${v < 0 ? "−" : ""}${num(v, d)}`;
  [
    [["i", "θ"], `${(head.f * 360 * 0.985).toFixed(1)}°`],
    [["i", "μ"], stt && stt.mean !== null ? sgn(stt.mean, 3) : "—"],
    [["i", "σ"], stt && stt.std !== null ? num(stt.std, 3) : "—"],
    [["i", "γ"], stt && stt.skew !== null ? sgn(stt.skew, 2) : "—"],
    [["i", "κ"], stt && stt.kurt !== null ? sgn(stt.kurt, 2) : "—"],
    [["i", "S"], stt && stt.sharpe !== null ? sgn(stt.sharpe, 3) : "—"],
  ].forEach(([sym, value], i) => {
    math([sym], x + w - 84, y + 97 + i * 17, 14, { alpha: a, align: "right", color: ink(0.62) });
    math([value], x + w - 18, y + 97 + i * 17, 13, { alpha: a, align: "right", color: ink(0.9) });
  });
  hudRingMarks(a, p, head);
}

// Dates written inside the ring's own opening, in the scene's space (they turn with the
// camera), and the forge's angle travelling round near the centre.
function hudRingMarks(a, p, head) {
  if (a <= 0.004 || p < 0) return;
  const c = CHS[head.k];
  const at = (f, r) => SCENE.project(...SCENE.rimPoint(head.k, f, r, Math.PI));
  const inside = (s) => s.w > 0.3 && s.x > RING.x + 40 && s.x < RING.x + RING.w - 40 && s.y > RING.y + 130 && s.y < RING.y + RING.h - 70;
  const color = chapterColor(c);
  // a date at every seventh day tick (every tick when the link is only a few days long)
  const every = c.ticks.length > 8 ? 7 : 1;
  c.ticks.forEach((f, i) => {
    if (i % every) return;
    const s = at(f, 2.12);
    if (!inside(s)) return;
    const done = f <= head.f;
    const s0 = at(f, 1.5);
    const s1 = at(f, 1.82);
    ctx.save();
    ctx.globalAlpha = a * (done ? 0.7 : 0.3);
    ctx.strokeStyle = done ? color : ink(0.7);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(s0.x, s0.y);
    ctx.lineTo(s1.x, s1.y);
    ctx.stroke();
    ctx.restore();
    const d = new Date(c.tickMs[i]);
    cap(`${pad2(d.getDate())} ${MONTHS[d.getMonth()]}`, s.x, s.y + 3, { alpha: a * (done ? 0.95 : 0.4), size: 8.5, align: "center", color: done ? color : ink(0.6), spacing: 1.4 });
  });
  // where the forge is, as an angle
  if (p >= c.p0 && p <= c.p1) {
    const s = at(head.f, 2.72);
    if (inside(s)) math([["i", "θ"], ` = ${(head.f * 360 * 0.985).toFixed(1)}°`], s.x, s.y + 4, 13, { alpha: a * 0.95, align: "center", color: ink(0.95) });
  }
}

// ------------------------------------------------------------------ side modules: the analysis

// the plot area inside a module, and where a trade sits across it (trades in the order they closed)
const plot = (g, top, bottom = 16) => ({ x: g.x + 20, y: g.y + top, w: g.w - 40, h: g.h - top - bottom });
const xOfTrade = (pl, i) => pl.x + ((i + 1) / Math.max(1, ALL.length)) * pl.w;

// the figures an analyst asks for first
function modPerformance(g, st) {
  glass(g);
  head(g, "01", "PERFORMANCE", st.trades ? `${num(st.trades)} TRADES` : "");
  const win = st.trades ? (st.wins / st.trades) * 100 : null;
  cap("WIN RATE", g.x + 20, g.y + 53, { alpha: g.a, size: 9, color: ink(0.36) });
  const fw = figure(win === null ? "—" : num(win, 1), win === null ? "" : "%", g.x + 18, g.y + 96, { size: 44, alpha: g.a });
  // how sure that number is: 95% of the time the true rate is within this
  if (st.pErr !== null && st.trades > 5) math([`±${num(st.pErr, 1)}`], g.x + 22 + fw, g.y + 96, 13, { alpha: g.a, color: ink(0.5) });
  const ret = st.ret !== null ? st.ret : BOTS.length === 1 ? st.bots[0].ret : null;
  cap("RETURN / TRADE", g.x + g.w - 20, g.y + 53, { alpha: g.a, size: 9, color: ink(0.36), align: "right" });
  figure(ret === null ? "—" : `${ret > 0 ? "+" : ret < 0 ? "−" : ""}${num(ret, 2)}`, ret === null ? "" : "%", g.x + g.w - 20, g.y + 94, {
    size: 29, weight: 300, alpha: g.a, align: "right", color: ret === null ? ink(0.5) : signColor(ret), unitColor: ret === null ? ink(0.5) : rgba(signColor(ret), 0.6),
  });
  ctx.save();
  ctx.globalAlpha = g.a;
  ctx.fillStyle = "rgba(255,255,255,0.09)";
  ctx.fillRect(g.x + 20, g.y + 108, g.w - 40, 1);
  ctx.restore();
  const payoff = st.avgWin !== null && st.avgLoss ? st.avgWin / Math.abs(st.avgLoss) : null;
  const pf = st.profitFactor;
  [
    [0, "PROFIT FACTOR", pf === null ? "—" : num(pf, 2), pf === null ? ink(0.5) : pf >= 1 ? COL.green : COL.red],
    [122, "PAYOFF", payoff === null ? "—" : num(payoff, 2), ink(0.94)],
    [196, "STREAKS", st.trades ? `W${st.bestW} · L${st.bestL}` : "—", ink(0.94)],
  ].forEach(([dx, label, value, color]) => {
    cap(label, g.x + 20 + dx, g.y + 124, { alpha: g.a, size: 8.5, color: ink(0.36), spacing: 1.8 });
    txt(ctx, value, g.x + 20 + dx, g.y + 141, { size: 15, weight: 500, color, alpha: g.a });
  });
}

// The running result; ahead of it, where it could go: 48 simulated futures, each one
// made by drawing the trades so far again at random (a bootstrap). Under it, how far
// the result sits below its best so far.
function modEquity(g, st) {
  glass(g);
  head(g, "02", "EQUITY · MONTE CARLO", "×48");
  const pl = plot(g, 46, 14);
  const h1 = Math.round(pl.h * 0.66);
  const y1 = pl.y + h1 + 9;
  const h2 = pl.h - h1 - 9;
  const span = Math.max(1e-9, ALL.max - ALL.min);
  const lo = ALL.min - span * 0.22;
  const hi = ALL.max + span * 0.22;
  const yE = (v) => pl.y + h1 - ((v - lo) / (hi - lo)) * h1;
  const yD = (v) => y1 + (v / ALL.ddMin) * h2;
  const n = st.m;
  const N = ALL.length;
  ctx.save();
  ctx.globalAlpha = g.a;
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pl.x, yE(0));
  ctx.lineTo(pl.x + pl.w, yE(0));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.fillRect(pl.x, y1, pl.w, 1);
  if (n >= 12 && n < N) {
    // the fan of simulated futures, its middle 80% and its median
    ctx.save();
    ctx.beginPath();
    ctx.rect(pl.x, pl.y - 4, pl.w + 2, h1 + 8);
    ctx.clip();
    const stepN = Math.max(1, Math.ceil((N - n) / 56));
    const cols = [];
    for (let i = n; i < N; i += stepN) cols.push(i);
    if (cols[cols.length - 1] !== N - 1) cols.push(N - 1);
    const start = ALL.shape[n - 1];
    const paths = ALL.mc.map((u) => {
      const out = new Float32Array(cols.length);
      let v = start;
      let ci = 0;
      for (let i = n; i < N; i++) {
        v += ALL.unit[Math.floor(u[i] * n)];
        if (i === cols[ci]) out[ci++] = v;
      }
      return out;
    });
    const x0 = xOfTrade(pl, n - 1);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255,255,255,0.075)";
    for (const path of paths) {
      ctx.beginPath();
      ctx.moveTo(x0, yE(start));
      cols.forEach((c, k) => ctx.lineTo(xOfTrade(pl, c), yE(path[k])));
      ctx.stroke();
    }
    const q = (k, f) => {
      const col = paths.map((path) => path[k]).sort((a2, b2) => a2 - b2);
      return col[Math.round(f * (col.length - 1))];
    };
    const band = cols.map((c, k) => [xOfTrade(pl, c), q(k, 0.1), q(k, 0.5), q(k, 0.9)]);
    ctx.beginPath();
    ctx.moveTo(x0, yE(start));
    band.forEach(([x, , , top]) => ctx.lineTo(x, yE(top)));
    for (let k = band.length - 1; k >= 0; k--) ctx.lineTo(band[k][0], yE(band[k][1]));
    ctx.closePath();
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.fill();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.beginPath();
    ctx.moveTo(x0, yE(start));
    band.forEach(([x, , median]) => ctx.lineTo(x, yE(median)));
    ctx.stroke();
    ctx.restore();
  }
  if (n) {
    // the real line, in the colour of the bot that made each trade
    ctx.lineWidth = 1.6;
    ctx.lineJoin = "round";
    let px = pl.x;
    let py = yE(0);
    let run = null;
    for (let i = 0; i < n; i++) {
      const color = ALL[i].B.look.color;
      if (color !== run) {
        if (run) ctx.stroke();
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(px, py);
        run = color;
      }
      px = xOfTrade(pl, i);
      py = yE(ALL.shape[i]);
      ctx.lineTo(px, py);
    }
    if (run) ctx.stroke();
    // the drawdown hangs from its own line
    ctx.beginPath();
    ctx.moveTo(pl.x, y1);
    for (let i = 0; i < n; i++) ctx.lineTo(xOfTrade(pl, i), yD(ALL.dd[i]));
    ctx.lineTo(xOfTrade(pl, n - 1), y1);
    ctx.closePath();
    const under = ctx.createLinearGradient(0, y1, 0, y1 + h2);
    under.addColorStop(0, rgba(COL.red, 0.3));
    under.addColorStop(1, rgba(COL.red, 0.85));
    ctx.fillStyle = under;
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.shadowColor = ALL[n - 1].B.look.color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(px, py, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  cap("DRAWDOWN", pl.x + pl.w, y1 + h2 + 1, { alpha: g.a, size: 8, color: rgba(COL.red, 0.75), align: "right", spacing: 1.6 });
}

// how the results of single trades spread, with the average win and the average loss
function modDistribution(g, st, p) {
  glass(g);
  head(g, "03", "DISTRIBUTION");
  if (st.std !== null) math([["i", "μ"], ` = ${st.mean < 0 ? "−" : ""}${num(st.mean, 2)}   `, ["i", "σ"], ` = ${num(st.std, 2)}`], g.x + g.w - 20, g.y + 31, 13, { alpha: g.a, align: "right", color: ink(0.62) });
  // twelve even steps across a scale that fits the trades so far (small moves on Bybit, big ones on pump.fun)
  let big = 0;
  for (let i = 0; i < st.m; i++) if (ALL[i].t.pct !== null) big = Math.max(big, Math.abs(ALL[i].t.pct));
  const ext = [3, 5, 10, 20, 40, 60, 100, 200].find((v) => v >= big * 0.9) || 400;
  const counts = new Array(12).fill(0);
  const bucket = (v) => clamp(Math.floor(((v + ext) / (2 * ext)) * 12), 0, 11);
  let lastB = -1;
  let lastAge = 9;
  for (let i = 0; i < st.m; i++) {
    const v = ALL[i].t.pct;
    if (v === null) continue;
    const b = bucket(v);
    counts[b]++;
    if (i === st.m - 1) {
      lastB = b;
      lastAge = (p - ALL[i].p) * R;
    }
  }
  const max = Math.max(1, ...counts);
  const x0 = g.x + 22;
  const bw = (g.w - 44) / counts.length;
  const base = g.y + g.h - 38;
  const hmax = g.h - 92;
  const X = (v) => x0 + ((clamp(v, -ext, ext) + ext) / (2 * ext)) * (g.w - 44);
  ctx.save();
  ctx.globalAlpha = g.a;
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.fillRect(x0, base + 0.5, g.w - 44, 1);
  counts.forEach((c, b) => {
    const hh = Math.max(c ? 2 : 0, Math.sqrt(c / max) * hmax);
    if (!hh) return;
    const color = b < 6 ? COL.red : COL.green;
    const bx = x0 + b * bw + bw / 2;
    const gr = ctx.createLinearGradient(0, base - hh, 0, base);
    gr.addColorStop(0, color);
    gr.addColorStop(1, rgba(color, 0.12));
    ctx.strokeStyle = gr;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(bx, base - 4);
    ctx.lineTo(bx, base - Math.max(5, hh));
    ctx.stroke();
  });
  // the bell curve with the same mean and spread: where the bars leave it, the results are not "normal"
  if (st.std !== null && st.n > 5) {
    const k = (st.n * ((2 * ext) / 12)) / (st.std * Math.sqrt(2 * Math.PI));
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const v = -ext + (2 * ext * i) / 64;
      const c = k * Math.exp(-0.5 * ((v - st.mean) / st.std) ** 2);
      ctx.lineTo(X(v), base - Math.min(1.12, Math.sqrt(c / max)) * hmax);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.62)";
    ctx.lineWidth = 1.2;
    ctx.lineCap = "butt";
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // centre mark, the two averages, and a dot where the latest trade landed
  ctx.fillStyle = ink(0.4);
  ctx.fillRect(x0 + 6 * bw - 0.5, base - hmax - 6, 1, hmax + 12);
  for (const [v, color] of [[st.avgLoss, COL.red], [st.avgWin, COL.green]]) {
    if (v === null) continue;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(X(v), base + 3);
    ctx.lineTo(X(v) + 4, base + 9);
    ctx.lineTo(X(v) - 4, base + 9);
    ctx.fill();
  }
  if (lastB >= 0 && lastAge < 0.8) {
    const color = lastB < 6 ? COL.red : COL.green;
    ctx.globalAlpha = g.a * (1 - lastAge / 0.8);
    ctx.fillStyle = "#fff";
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(x0 + lastB * bw + bw / 2, base - Math.sqrt(counts[lastB] / max) * hmax - 9, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  cap(`−${ext}`, x0, base + 25, { alpha: g.a, size: 9, color: ink(0.3) });
  cap(`+${ext}`, g.x + g.w - 22, base + 25, { alpha: g.a, size: 9, color: ink(0.3), align: "right" });
  if (st.avgLoss !== null) cap(`AVG ${pct(st.avgLoss, 1)}`, x0 + 3.4 * bw, base + 25, { alpha: g.a, size: 9, color: rgba(COL.red, 0.9), align: "center", spacing: 1.2 });
  if (st.avgWin !== null) cap(`AVG ${pct(st.avgWin, 1)}`, x0 + 8.6 * bw, base + 25, { alpha: g.a, size: 9, color: rgba(COL.green, 0.9), align: "center", spacing: 1.2 });
}

// is it getting better or worse: the share won of the last 30 trades, trade by trade
function modRolling(g, st) {
  glass(g);
  const n = st.m;
  head(g, "05", "WIN RATE · LAST 30", n ? pctPlain(ALL.roll[n - 1] * 100) : "");
  const pl = plot(g, 42, 12);
  const lo = 0.15;
  const hi = 0.85;
  const yOf = (v) => pl.y + pl.h - ((clamp(v, lo, hi) - lo) / (hi - lo)) * pl.h;
  const mid = yOf(0.5);
  ctx.save();
  ctx.globalAlpha = g.a;
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pl.x, mid);
  ctx.lineTo(pl.x + pl.w, mid);
  ctx.stroke();
  ctx.setLineDash([]);
  if (n > 1) {
    // one line, green where it is above half and red where it is below
    for (const [top, height, color] of [[pl.y - 4, mid - pl.y + 4, COL.green], [mid, pl.y + pl.h - mid + 4, COL.red]]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(pl.x - 2, top, pl.w + 4, height);
      ctx.clip();
      ctx.beginPath();
      for (let i = 0; i < n; i++) ctx.lineTo(xOfTrade(pl, i), yOf(ALL.roll[i]));
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.lineTo(xOfTrade(pl, n - 1), mid);
      ctx.lineTo(xOfTrade(pl, 0), mid);
      ctx.closePath();
      ctx.fillStyle = rgba(color, 0.12);
      ctx.fill();
      ctx.restore();
    }
  }
  if (n) {
    ctx.fillStyle = "#fff";
    ctx.shadowColor = ALL.roll[n - 1] >= 0.5 ? COL.green : COL.red;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(xOfTrade(pl, n - 1), yOf(ALL.roll[n - 1]), 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  cap("50%", pl.x + pl.w, mid - 5, { alpha: g.a, size: 8.5, color: ink(0.3), align: "right", spacing: 1.2 });
}

// The mathematics: three formulas, each with the trades' own numbers put in.
function modMath(g, st) {
  glass(g);
  head(g, "04", "THE MATH", "PER TRADE · IN %");
  const has = st.p !== null && st.n > 1;
  const f3 = (v) => num(v, 3);
  const W = st.avgWin === null ? 0 : st.avgWin;
  const L = st.avgLoss === null ? 0 : Math.abs(st.avgLoss);
  const rows = [
    {
      // what one trade is worth on average
      formula: [["i", "E"], " = ", ["i", "p"], " ⋅ ", ["bar", "W"], " − (1 − ", ["i", "p"], ") ⋅ ", ["bar", "L"]],
      with: has ? [`= ${f3(st.p)} ⋅ ${num(W, 2)} − ${f3(1 - st.p)} ⋅ ${num(L, 2)}`] : null,
      value: has ? pct(st.expectancy, 2) : "—",
      color: has ? signColor(st.expectancy) : ink(0.4),
    },
    {
      // how much of the account the formula of Kelly would put on one trade
      formula: [["i", "f"], ["sup", "∗"], " = ", ["i", "p"], " − (1 − ", ["i", "p"], ") / ", ["i", "b"]],
      with: has && st.payoffB !== null ? [["i", "b"], " = ", ["bar", "W"], " / ", ["bar", "L"], ` = ${num(st.payoffB, 2)}`] : null,
      value: !has || st.kelly === null ? "—" : st.kelly <= 0 ? "NO EDGE" : pctPlain(st.kelly * 100, 1),
      color: !has || st.kelly === null ? ink(0.4) : st.kelly <= 0 ? COL.red : COL.green,
      small: has && st.kelly !== null && st.kelly <= 0,
    },
    {
      // is the win rate different from a coin flip, or could it be luck
      formula: [["i", "z"], " = (", ["i", "p"], " − 0.5) / ", ["sqrt", ["0.25 / ", ["i", "n"]]]],
      with: has ? [["i", "P"], "(|", ["i", "Z"], "| > |", ["i", "z"], `|) = ${num(st.pValue, 2)}    `, ["i", "n"], ` = ${num(st.n)}`] : null,
      value: has ? `${st.z > 0 ? "+" : st.z < 0 ? "−" : ""}${num(st.z, 2)}` : "—",
      color: !has ? ink(0.4) : Math.abs(st.z) < 1.96 ? ink(0.92) : signColor(st.z),
    },
  ];
  rows.forEach((r, k) => {
    const y = g.y + 62 + k * 43;
    math(r.formula, g.x + 20, y, 17.5, { alpha: g.a });
    if (r.with) math(r.with, g.x + 20, y + 17, 11.5, { alpha: g.a, color: ink(0.46) });
    if (r.small) cap(r.value, g.x + g.w - 20, y - 1, { alpha: g.a, align: "right", color: r.color, size: 11, spacing: 2 });
    else txt(ctx, r.value, g.x + g.w - 20, y + 1, { size: 19, weight: 400, color: r.color, align: "right", alpha: g.a });
  });
}

// when it trades: a cell for every hour of every weekday, green or red by what those trades made
function modMatrix(g, st, p) {
  glass(g);
  head(g, "06", "HOUR × WEEKDAY", "RESULT");
  const net = new Float64Array(7 * 24);
  const count = new Uint16Array(7 * 24);
  for (let i = 0; i < st.m; i++) {
    const c = ALL.wday[i] * 24 + ALL.hour[i];
    net[c] += ALL.unit[i];
    count[c]++;
  }
  let max = 1e-9;
  for (const v of net) max = Math.max(max, Math.abs(v));
  const x0 = g.x + 36;
  const y0 = g.y + 42;
  const cw = (g.w - 56) / 24;
  const ch = 7.4;
  const now = p >= 0 ? new Date(CLOCK.msOf(p)) : null;
  ctx.save();
  ctx.globalAlpha = g.a;
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const c = d * 24 + h;
      ctx.fillStyle = count[c] ? rgba(net[c] >= 0 ? COL.green : COL.red, 0.28 + 0.72 * Math.sqrt(Math.abs(net[c]) / max)) : "rgba(255,255,255,0.045)";
      ctx.fillRect(x0 + h * cw, y0 + d * ch, cw - 1.6, ch - 1.6);
    }
  }
  if (now) {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + now.getHours() * cw - 1.3, y0 + ((now.getDay() + 6) % 7) * ch - 1.3, cw + 1, ch + 1);
  }
  ctx.restore();
  ["M", "T", "W", "T", "F", "S", "S"].forEach((d, i) => cap(d, g.x + 20, y0 + i * ch + 6, { alpha: g.a, size: 7.5, color: ink(0.3), spacing: 0 }));
  for (const h of [0, 6, 12, 18, 23]) cap(pad2(h), x0 + h * cw + cw / 2 - 1, y0 + 7 * ch + 10, { alpha: g.a, size: 8, color: ink(0.3), align: "center", spacing: 0.8 });
}

// which strategy opened the trades (Bybit, from its logs) or how they ended (pump.fun): share and average result.
// Drawn inside another module, from the line y down.
function groupRows(g, y0, index, st) {
  const lastBot = st.m ? ALL[st.m - 1].B : BOTS[0];
  const ls = st.bots[BOTS.indexOf(lastBot)];
  const tagged = Object.entries(ls.why).filter(([k]) => !k.startsWith("~"));
  const useTags = lastBot.key !== "bybit" || tagged.length > 0;
  const title = lastBot.key === "bybit" ? (useTags ? "BY STRATEGY" : "BY DIRECTION") : "BY EXIT";
  head({ ...g, y: y0 - 30 }, index, title, lastBot.look.short);
  const rows = (useTags ? tagged : Object.entries(ls.why)).sort((a2, b2) => b2[1] - a2[1]).slice(0, 4);
  const total = Math.max(1, rows.reduce((s2, x2) => s2 + x2[1], 0));
  rows.forEach(([key, n], k) => {
    const y = y0 + 27 + k * 21.5;
    const avg = ls.whyPct[key] && ls.whyPct[key][1] ? ls.whyPct[key][0] / ls.whyPct[key][1] : null;
    txt(ctx, key.replace(/^~/, "").toLowerCase(), g.x + 20, y + 4, { size: 12.5, weight: 400, color: ink(0.74), alpha: g.a });
    meter(g.x + 126, y, 70, n / total, lastBot.look.color, g.a);
    txt(ctx, pctPlain((n / total) * 100), g.x + 238, y + 4.5, { size: 12.5, weight: 500, color: ink(0.7), align: "right", alpha: g.a });
    txt(ctx, avg === null ? "—" : pct(avg, 1), g.x + g.w - 20, y + 4.5, { size: 13, weight: 500, color: avg === null ? ink(0.4) : signColor(avg), align: "right", alpha: g.a });
  });
  if (!rows.length) cap("WAITING FOR THE FIRST TRADE", g.x + 20, y0 + 30, { alpha: g.a, color: ink(0.3) });
}

// the last trades, newest first
function feedRows(g, y0, rows, st, p) {
  for (let k = 0; k < rows; k++) {
    const i = st.m - 1 - k;
    if (i < 0) break;
    const e = ALL[i];
    const y = y0 + k * 27;
    const age = (p - e.p) * R;
    const fa = g.a * (1 - k * 0.17);
    const color = signColor(e.t.pnl);
    if (k === 0 && age < 0.5) {
      ctx.save();
      ctx.globalAlpha = g.a * 0.16 * (1 - age / 0.5);
      rr(g.x + 10, y - 18, g.w - 20, 25, 8);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha = fa;
    ctx.fillStyle = e.B.look.color;
    ctx.fillRect(g.x + 20, y - 11, 2, 13);
    ctx.restore();
    const label = e.B.key === "bybit" ? e.t.label.replace(/USDT$/, "") : e.t.label;
    const lw = txt(ctx, label.slice(0, 11), g.x + 32, y, { size: 13.5, weight: 500, color: ink(0.94), alpha: fa });
    const tag = e.B.key === "bybit" ? e.t.side : e.t.why;
    cap(tag.slice(0, 14), g.x + 32 + lw + 9, y - 0.5, { alpha: fa, size: 9, color: ink(0.34), spacing: 1.6 });
    txt(ctx, pct(e.t.pct), g.x + g.w - 20, y, { size: 13.5, weight: 500, color, align: "right", alpha: fa });
  }
}

// every day of the story as a cell, a week per column: green or red by that day's result
let DAYGRID = null;
function dayGrid() {
  if (DAYGRID) return DAYGRID;
  const DAY = 86400000;
  const d0 = new Date(CLOCK.start);
  d0.setHours(0, 0, 0, 0);
  const n = Math.max(1, Math.ceil((CLOCK.end - d0.getTime()) / DAY));
  const days = Array.from({ length: n }, () => ({ sum: 0, trades: 0, seen: 0 }));
  const at = (ms) => days[clamp(Math.floor((ms - d0.getTime()) / DAY), 0, n - 1)];
  ALL.forEach((e, i) => {
    const d = at(e.t.close);
    d.sum += ALL.shape[i] - (i ? ALL.shape[i - 1] : 0); // in units of the bot's usual stake: no amounts
    d.trades++;
  });
  for (const B of BOTS) for (const l of B.lines) at(l.t).seen++;
  const first = (d0.getDay() + 6) % 7; // rows run Monday to Sunday
  DAYGRID = { t0: d0.getTime(), days, first, weeks: Math.ceil((n + first) / 7), max: Math.max(1e-9, ...days.map((d) => Math.abs(d.sum))) };
  return DAYGRID;
}

function modDays(g, p) {
  glass(g);
  head(g, "07", "DAYS", "RESULT PER DAY");
  const G = dayGrid();
  const today = Math.floor((CLOCK.msOf(Math.max(0, p)) - G.t0) / 86400000);
  const x0 = g.x + 20;
  const y0 = g.y + 44;
  const cw = Math.min(14, (g.w - 40) / G.weeks);
  const ch = (g.h - 58) / 7;
  ctx.save();
  ctx.globalAlpha = g.a;
  G.days.forEach((d, i) => {
    const col = Math.floor((i + G.first) / 7);
    const row = (i + G.first) % 7;
    const x = x0 + col * cw;
    const y = y0 + row * ch;
    const w = Math.max(1.5, cw - 2);
    const h = Math.max(1.5, ch - 2);
    if (p < 0 || i > today) ctx.fillStyle = "rgba(255,255,255,0.045)"; // not yet
    else if (d.trades) ctx.fillStyle = rgba(d.sum >= 0 ? COL.green : COL.red, 0.3 + 0.7 * Math.sqrt(Math.abs(d.sum) / G.max));
    else if (d.seen) ctx.fillStyle = "rgba(255,255,255,0.17)"; // watched, did not trade
    else ctx.fillStyle = "rgba(255,255,255,0.045)";
    ctx.fillRect(x, y, w, h);
    if (p >= 0 && i === today) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
    }
  });
  ctx.restore();
}

// ------------------------------------------------------------------ bottom modules

// every trade as a mark, in the order they closed: up for a win, down for a loss
function modTape(g, st, p) {
  glass(g);
  cap("EVERY TRADE", g.x + 20, g.y + 24, { alpha: g.a });
  cap("RESULT IN %  ·  IN THE ORDER THEY CLOSED", g.x + g.w - 20, g.y + 24, { alpha: g.a, align: "right", color: ink(0.28), weight: 500 });
  const pl = { x: g.x + 20, y: g.y + 36, w: g.w - 40, h: g.h - 48 };
  const mid = pl.y + pl.h / 2;
  // small results and large ones on one strip: the scale tightens towards the ends
  const yOf = (v) => mid - Math.sign(v) * Math.sqrt(Math.min(1, Math.abs(v) / ALL.ext)) * (pl.h / 2);
  const n = st.m;
  ctx.save();
  ctx.globalAlpha = g.a;
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(pl.x, mid, pl.w, 1);
  // where a new link of the chain starts
  CHS.forEach((c, k) => {
    if (!k) return;
    const first = upperBound(ALL.p, c.p0 - 1e-9);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(xOfTrade(pl, first) - 1, pl.y - 2, 1, pl.h + 4);
  });
  for (let i = 0; i < n; i++) {
    const t = ALL[i].t;
    const v = t.pct !== null ? t.pct : t.pnl > 0 ? ALL.ext * 0.02 : -ALL.ext * 0.02;
    const x = xOfTrade(pl, i);
    const y = yOf(v);
    const color = t.pnl > 0 ? COL.green : COL.red;
    ctx.fillStyle = rgba(color, 0.22);
    ctx.fillRect(x - 0.5, Math.min(y, mid), 1, Math.abs(y - mid));
    ctx.fillStyle = color;
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }
  if (p >= 0 && n) {
    const t = ALL[n - 1].t;
    const v = t.pct !== null ? t.pct : t.pnl > 0 ? ALL.ext * 0.02 : -ALL.ext * 0.02;
    ctx.fillStyle = "#fff";
    ctx.shadowColor = t.pnl > 0 ? COL.green : COL.red;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(xOfTrade(pl, n - 1), yOf(v), 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  cap(`+${num(ALL.ext, 0)}%`, pl.x, pl.y + 8, { alpha: g.a, size: 8.5, color: ink(0.26), spacing: 1.2 });
  cap(`−${num(ALL.ext, 0)}%`, pl.x, pl.y + pl.h, { alpha: g.a, size: 8.5, color: ink(0.26), spacing: 1.2 });
}

function modResults(g, st) {
  glass(g);
  head(g, "08", "RESULTS BY BOT");
  const cx = g.x + g.w / 2;
  const cy = g.y + 132;
  const r = 70;
  const segs = [];
  BOTS.forEach((B, k) => {
    const s = st.bots[k];
    segs.push([s.wins, B.look.color, 1], [s.n - s.wins, B.look.color, 0.28]);
  });
  const total = segs.reduce((s, x2) => s + x2[0], 0);
  ctx.save();
  ctx.globalAlpha = g.a;
  // a fine scale inside the ring; lit as far as the share of trades won
  const won = st.trades ? st.wins / st.trades : 0;
  for (let i = 0; i < 60; i++) {
    const ang = -Math.PI / 2 + (i / 60) * Math.PI * 2;
    ctx.strokeStyle = i / 60 < won ? ink(0.55) : ink(0.13);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * (r - 14), cy + Math.sin(ang) * (r - 14));
    ctx.lineTo(cx + Math.cos(ang) * (r - (i % 5 === 0 ? 22 : 19)), cy + Math.sin(ang) * (r - (i % 5 === 0 ? 22 : 19)));
    ctx.stroke();
  }
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  if (!total) {
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  let ang = -Math.PI / 2;
  for (const [n, color, strength] of segs) {
    if (!n) continue;
    const da = (n / total) * Math.PI * 2;
    if (da > 0.12) {
      ctx.strokeStyle = rgba(color, strength);
      if (strength === 1) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;
      } else ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(cx, cy, r, ang + 0.055, ang + da - 0.055);
      ctx.stroke();
    }
    ang += da;
  }
  ctx.restore();
  const wonText = st.trades ? num(won * 100, 0) : "—";
  figure(wonText, st.trades ? "%" : "", cx, cy + 13, { size: wonText.length > 2 ? 34 : 42, weight: 200, alpha: g.a, align: "center" });
  cap("WON", cx, cy + 31, { alpha: g.a, align: "center", color: ink(0.36), spacing: 3.4, size: 8.5 });
  BOTS.forEach((B, k) => {
    const s = st.bots[k];
    const y = g.y + 238 + k * 26;
    ctx.save();
    ctx.globalAlpha = g.a;
    ctx.fillStyle = B.look.color;
    ctx.beginPath();
    ctx.arc(g.x + 24, y - 4, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    txt(ctx, B.look.short, g.x + 36, y, { size: 11, weight: 600, spacing: 2, color: B.look.color, alpha: g.a });
    txt(ctx, s.n ? pctPlain((s.wins / s.n) * 100) : "—", g.x + g.w - 124, y + 1, { size: 13.5, weight: 500, align: "right", alpha: g.a });
    if (s.n) cap("WON", g.x + g.w - 118, y, { alpha: g.a, size: 8.5, color: ink(0.34), spacing: 1.6 });
    txt(ctx, s.ret === null ? "—" : pct(s.ret, 2), g.x + g.w - 20, y + 1, { size: 13.5, weight: 500, align: "right", alpha: g.a, color: s.ret === null ? ink(0.4) : signColor(s.ret) });
  });
  ctx.save();
  ctx.globalAlpha = g.a;
  ctx.fillStyle = "rgba(255,255,255,0.09)";
  ctx.fillRect(g.x + 20, g.y + 282, g.w - 40, 1);
  ctx.restore();
  groupRows(g, g.y + 304, "09", st);
}

function modRange(g, st) {
  glass(g);
  head(g, "10", "RANGE PER TRADE");
  const rows = [];
  BOTS.forEach((B, k) => {
    const s = st.bots[k];
    rows.push({ name: B.look.short, color: B.look.color, lo: s.worst, mid: s.ret, hi: s.best, kind: "range" });
  });
  const pump = BOTS.findIndex((B) => B.key === "pump");
  if (pump >= 0) {
    const s = st.bots[pump];
    const has = s.avgPeak !== null;
    rows.push({ name: "PUMP · PEAK VS EXIT", color: LOOK.pump.color, lo: has ? s.avgExit : null, hi: has ? s.avgPeak : null, kind: "peak" });
  }
  rows.forEach((r, k) => {
    const y = g.y + 76 + k * 114;
    txt(ctx, r.name, g.x + 20, y, { size: 11, weight: 600, spacing: 2, color: r.color, alpha: g.a });
    const x0 = g.x + 26;
    const w = g.w - 52;
    const ty = y + 36;
    const ext = Math.max(5, Math.abs(r.lo || 0), Math.abs(r.hi || 0)) * 1.12;
    const X = (v) => x0 + ((clamp(v, -ext, ext) + ext) / (2 * ext)) * w;
    ctx.save();
    ctx.globalAlpha = g.a;
    ctx.fillStyle = "rgba(255,255,255,0.10)";
    ctx.fillRect(x0, ty, w, 1);
    for (let i = 0; i <= 8; i++) {
      ctx.fillStyle = ink(i === 4 ? 0.5 : 0.16);
      ctx.fillRect(x0 + (w * i) / 8 - 0.5, ty - (i === 4 ? 7 : 3), 1, i === 4 ? 15 : 7);
    }
    if (r.lo !== null && r.hi !== null) {
      const c0 = r.kind === "peak" ? "#ffffff" : signColor(r.lo);
      const c1 = r.kind === "peak" ? r.color : signColor(r.hi);
      const gr = ctx.createLinearGradient(X(r.lo), 0, X(r.hi), 0);
      gr.addColorStop(0, c0);
      gr.addColorStop(1, c1);
      ctx.strokeStyle = gr;
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(X(r.lo), ty + 0.5);
      ctx.lineTo(X(r.hi), ty + 0.5);
      ctx.stroke();
      for (const [v, color] of [[r.lo, c0], [r.hi, c1]]) {
        ctx.fillStyle = COL.bg;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(X(v), ty + 0.5, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      if (r.mid !== null && r.mid !== undefined) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.moveTo(X(r.mid), ty - 6);
        ctx.lineTo(X(r.mid) + 4, ty - 13);
        ctx.lineTo(X(r.mid) - 4, ty - 13);
        ctx.fill();
      }
    }
    ctx.restore();
    if (r.lo !== null && r.hi !== null) {
      txt(ctx, pct(r.lo, 1), x0 - 4, ty + 34, { size: 13.5, weight: 500, color: r.kind === "peak" ? ink(0.9) : signColor(r.lo), alpha: g.a });
      txt(ctx, pct(r.hi, 1), x0 + w + 4, ty + 34, { size: 13.5, weight: 500, color: r.kind === "peak" ? r.color : signColor(r.hi), align: "right", alpha: g.a });
      const midText = r.kind === "peak" ? "AVG EXIT → AVG PEAK" : r.mid !== null && r.mid !== undefined ? `AVG ${pct(r.mid, 2)}` : "";
      cap(midText, x0 + w / 2, ty + 33, { alpha: g.a, size: 9, align: "center", color: ink(0.36), spacing: 1.6 });
    } else cap("NO TRADES YET", x0, ty + 32, { alpha: g.a, size: 9.5, color: ink(0.28) });
  });
}

function modTop(g, st, p) {
  glass(g);
  head(g, "11", "MOST TRADED", "SHARE");
  const counts = new Map();
  for (let i = 0; i < st.m; i++) {
    const e = ALL[i];
    const k = `${e.B.key}|${e.t.label}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a2, b2) => b2[1] - a2[1]).slice(0, 5);
  const total = Math.max(1, st.m);
  const max = top.length ? top[0][1] : 1;
  top.forEach(([k, n], i) => {
    const [bot, label] = k.split("|");
    const color = (LOOK[bot] || LOOK.pump).color;
    const y = g.y + 70 + i * 42;
    txt(ctx, pad2(i + 1), g.x + 20, y, { size: 10.5, weight: 500, spacing: 1.2, color: ink(0.28), alpha: g.a });
    txt(ctx, label.replace(/USDT$/, "").slice(0, 10), g.x + 48, y, { size: 14.5, weight: 500, color: ink(0.94), alpha: g.a });
    txt(ctx, pctPlain((n / total) * 100, 1), g.x + g.w - 20, y, { size: 13.5, weight: 500, color: ink(0.8), align: "right", alpha: g.a });
    meter(g.x + 48, y + 13, g.w - 68, n / max, color, g.a);
  });
  if (!top.length) cap("NO TRADES YET", g.x + 20, g.y + 76, { alpha: g.a, color: ink(0.28) });
  // the last trades, under a hairline
  ctx.save();
  ctx.globalAlpha = g.a;
  ctx.fillStyle = "rgba(255,255,255,0.09)";
  ctx.fillRect(g.x + 20, g.y + 270, g.w - 40, 1);
  ctx.restore();
  head({ ...g, y: g.y + 262 }, "12", "LIVE FEED");
  feedRows(g, g.y + 326, 4, st, p);
}

// ------------------------------------------------------------------ cards over the scene

function cardHighlight(c, sec) {
  const { h, g, anchor, left } = c;
  const color = h.kind === "best" || h.kind === "streak" ? COL.green : h.kind === "worst" ? COL.red : h.kind === "stop" ? ink(0.7) : h.B.look.color;
  const solid = color.startsWith("#") ? color : "#c8d4e4";
  // leader line and a ring on the thread itself
  ctx.save();
  ctx.globalAlpha = g.a;
  const sx = left ? g.x + g.w : g.x;
  const sy = g.y + g.h / 2;
  const k = easeOut(c.t / 0.4);
  const ex = anchor.x + (left ? -1 : 1) * 16;
  ctx.strokeStyle = rgba(solid, 0.8);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + (ex - sx) * k, sy + (anchor.y - sy) * k);
  ctx.stroke();
  ctx.shadowColor = solid;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(anchor.x, anchor.y, 14 + 2 * Math.sin(sec * 7), 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(anchor.x, anchor.y, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  glass(g, solid);
  cap(h.kind === "start" ? `LINK ${pad2(h.chapter)}` : h.kind === "stop" ? "END OF RUN" : "HIGHLIGHT", g.x + 22, g.y + 32, { alpha: g.a, color: ink(0.4) });
  txt(ctx, h.title, g.x + 22, g.y + 58, { size: 14, weight: 600, spacing: 2.4, color: solid, alpha: g.a });
  // the figure: light and large; a trailing percent sign is set smaller
  const m = FIGURE.exec(h.value);
  if (m) {
    const fw = figure(m[1], m[2], g.x + 20, g.y + 106, { size: 46, weight: 250, alpha: g.a });
    if (m[3]) cap("PER TRADE", g.x + 20 + fw + 12, g.y + 104, { alpha: g.a, color: ink(0.4) });
  } else {
    const size = Math.min(30, (30 * (g.w - 46)) / widthOf(h.value, 30, 300, 0.5)); // a long name shrinks to fit
    txt(ctx, h.value, g.x + 21, g.y + 102, { size, weight: 300, spacing: 0.5, color: ink(0.96), alpha: g.a });
  }
  cap(h.sub.toUpperCase(), g.x + 22, g.y + 126, { alpha: g.a, size: 9.5, color: ink(0.5), spacing: 1.8 });
}

// a trade that has the whole frame: its figure, large, over the picture
function cardInsert(c, sec) {
  const { h, a, t, anchor } = c;
  if (a <= 0.004) return;
  const color = h.kind === "best" ? COL.green : COL.red;
  // the lower part of the picture darkens under the type
  ctx.save();
  ctx.globalAlpha = a;
  const scrim = ctx.createLinearGradient(0, 1060, 0, 1920);
  scrim.addColorStop(0, "rgba(3,5,10,0)");
  scrim.addColorStop(0.5, "rgba(3,5,10,0.74)");
  scrim.addColorStop(1, "rgba(3,5,10,0.6)");
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 1060, W, H - 1060);
  // the thread it is about
  ctx.strokeStyle = rgba(color, 0.9);
  ctx.lineWidth = 1.2;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.arc(anchor.x, anchor.y, 22 + 3 * Math.sin(sec * 6), 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = rgba(color, 0.5);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + sec * 0.6;
    ctx.moveTo(anchor.x + Math.cos(ang) * 30, anchor.y + Math.sin(ang) * 30);
    ctx.lineTo(anchor.x + Math.cos(ang) * 40, anchor.y + Math.sin(ang) * 40);
  }
  ctx.stroke();
  ctx.restore();
  const label = h.sub.split(" · ")[0].toUpperCase();
  cap(label, anchor.x + 52, anchor.y + 4, { alpha: a, size: 12, color: ink(0.92), spacing: 3 });
  // the type
  // (kept clear of the bottom of the frame, where apps put their own captions)
  const x = 64 - (1 - easeOut(t / 0.5)) * 36;
  const y = 1290;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = color;
  ctx.fillRect(x + 2, y - 30, 64 * easeOut(t / 0.6), 2);
  ctx.restore();
  cap(`${dateText(h.t)}  ·  ${timeText(h.t)}`, x + 2, y, { alpha: a, size: 12.5, color: ink(0.6), spacing: 3.4 });
  txt(ctx, h.title, x + 1, y + 46, { size: 25, weight: 600, spacing: 5.5, color, alpha: a });
  const m = FIGURE.exec(h.value);
  if (m) {
    // the figure counts up to its value
    const target = parseFloat(m[1].replace(/[+−-]/g, "").replace(/,/g, ""));
    const sign = /^[−-]/.test(m[1]) ? "−" : "+";
    figure(`${sign}${num(target * easeOut(t / 0.75), 1)}`, "%", x - 9, y + 252, { size: 212, weight: 200, alpha: a, unitColor: rgba(color, 0.9) });
  } else txt(ctx, h.value, x, y + 200, { size: 88, weight: 200, color: ink(0.97), alpha: a });
  cap(h.sub.toUpperCase(), x + 2, y + 304, { alpha: a, size: 13, color: ink(0.7), spacing: 3.2 });
  // how unusual it is: how many spreads from this bot's average trade
  if (h.sigmas !== null && h.sigmas !== undefined) {
    const k = easeOut((t - 0.35) / 0.6);
    const w = math([`${num(Math.abs(h.sigmas) * k, 1)}`, ["i", "σ"]], x + 2, y + 340, 22, { alpha: a, color });
    cap(`${h.sigmas >= 0 ? "ABOVE" : "BELOW"} THIS BOT'S AVERAGE TRADE`, x + 2 + w + 12, y + 338, { alpha: a, size: 11, color: ink(0.5), spacing: 2.6 });
  }
}

// a small tag on the trade that closed last: the chain is being woven from real trades, here is one
function hudLiveTag(a, sec) {
  if (a <= 0.004 || sec < T0 + 0.6 || sec > T1 - 0.2) return;
  const slot = 0.5;
  const q = Math.floor(sec / slot) * slot;
  const m = upperBound(ALL.p, progressAt(q)) - 1;
  if (m < 0) return;
  const e = ALL[m];
  const ph = (sec - q) / slot;
  const al = a * smooth(ph / 0.14) * (1 - smooth((ph - 0.78) / 0.22));
  const at = toScreen(SCENE.tradeAnchor(e.B.index, e.i));
  if (at.x < RING.x + 60 || at.x > RING.x + RING.w - 60 || at.y < RING.y + 120 || at.y > RING.y + RING.h - 90) return;
  const color = e.B.look.color;
  const text = `${e.t.label.replace(/USDT$/, "")}${e.B.key === "bybit" ? " " + e.t.side : ""}`;
  const value = pct(e.t.pct, 1);
  const tw = widthOf(text, 10.5, 600, 2.2);
  const vw = widthOf(value, 10.5, 600, 1);
  const left = at.x > RING_CX;
  const bw = tw + vw + 40;
  const bx = left ? at.x - 46 - bw : at.x + 46;
  const by = at.y - 44;
  ctx.save();
  ctx.globalAlpha = al;
  ctx.strokeStyle = rgba(color, 0.9);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(at.x + (left ? -5 : 5), at.y - 5);
  ctx.lineTo(left ? bx + bw : bx, by + 22);
  ctx.stroke();
  ctx.fillStyle = "rgba(3,5,10,0.72)";
  ctx.fillRect(bx, by, bw, 22);
  ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 21);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(at.x, at.y, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  cap(text, bx + 12, by + 15, { alpha: al, color: ink(0.92), spacing: 2.2 });
  txt(ctx, value, bx + bw - 12, by + 15, { size: 10.5, weight: 600, spacing: 1, color: signColor(e.t.pct || e.t.pnl), align: "right", alpha: al });
}

// how the link ended -> the pause -> the next link
function cardPause(c) {
  const { h, g, f } = c;
  glass(g, COL.gold);
  const chs = D.story.chapters;
  const before = chs.findIndex((x) => Math.abs(x.to - h.gap.from) < 2);
  const after = chs.findIndex((x) => Math.abs(x.from - h.gap.to) < 2);
  const beat = (from, to) => g.a * smooth((f - from) / 0.06) * (1 - smooth((f - to) / 0.06));
  const cx = g.x + g.w / 2;
  const b1 = before >= 0 ? beat(-1, 0.3) : 0;
  if (b1 > 0.004) {
    const ch = chs[before];
    cap(`LINK ${pad2(before + 1)} · FORGED`, cx, g.y + 46, { alpha: b1, align: "center", spacing: 3.4 });
    txt(ctx, chapterName(ch), cx, g.y + 100, { size: 40, weight: 300, spacing: 5, color: chapterColor(ch), align: "center", alpha: b1 });
    const stop = D.story.highlights.find((x) => x.kind === "stop" && Math.abs(x.t - h.gap.from) < 1000);
    if (stop) cap(`STOPPED · ${stop.value} · ${stop.sub}`.toUpperCase(), cx, g.y + 138, { alpha: b1, align: "center", color: ink(0.55), spacing: 2 });
  }
  const b2 = beat(0.3, 0.68);
  if (b2 > 0.004) {
    cap("PAUSE", cx, g.y + 46, { alpha: b2, align: "center", spacing: 3.4 });
    const w1 = figure(String(h.gap.days), "", 0, -999, { size: 54 });
    const x0 = cx - (w1 + 16 + 250) / 2;
    figure(String(h.gap.days), "", x0, g.y + 108, { size: 54, weight: 200, alpha: b2, color: COL.gold });
    txt(ctx, "DAYS WITHOUT TRADING", x0 + w1 + 16, g.y + 100, { size: 15, weight: 500, spacing: 3.6, color: ink(0.85), alpha: b2 });
    cap(`${dateText(h.gap.from)}  →  ${dateText(h.gap.to)}`, cx, g.y + 142, { alpha: b2, align: "center", color: ink(0.45), spacing: 2.4 });
  }
  const b3 = after >= 0 ? beat(0.68, 2) : 0;
  if (b3 > 0.004) {
    const ch = chs[after];
    cap(`LINK ${pad2(after + 1)}`, cx, g.y + 46, { alpha: b3, align: "center", spacing: 3.4 });
    txt(ctx, chapterName(ch), cx, g.y + 100, { size: 40, weight: 300, spacing: 5, color: chapterColor(ch), align: "center", alpha: b3 });
    cap(`FROM ${dateText(ch.from)}`, cx, g.y + 138, { alpha: b3, align: "center", color: ink(0.55), spacing: 2.4 });
  }
}

function cardFinal(c, st) {
  const { g, t, both } = c;
  glass(g, COL.gold);
  const tr = [...D.story.totals].sort((x2, y2) => (x2.first || 0) - (y2.first || 0));
  cap("FINAL RESULT", g.x + 34, g.y + 46, { alpha: g.a, color: COL.gold, spacing: 4, size: 12 });
  cap(`${dateText(CLOCK.start)}  →  ${dateText(CLOCK.end)}`, g.x + g.w - 34, g.y + 46, { alpha: g.a, align: "right", color: ink(0.4), size: 11 });
  const cols = [g.x + g.w - 380, g.x + g.w - 196, g.x + g.w - 34];
  ["RETURN / TRADE", "WON", "TRADES"].forEach((label, i) => cap(label, cols[i], g.y + 90, { alpha: g.a, align: "right", color: ink(0.34) }));
  let y = g.y + 152;
  const line = (name, color, ret, wins, n, ra) => {
    txt(ctx, name, g.x + 34, y - 3, { size: 20, weight: 500, spacing: 3.4, color, alpha: ra });
    const s = ret === null ? null : `${ret > 0 ? "+" : ret < 0 ? "−" : ""}${num(ret, 2)}`;
    figure(s === null ? "—" : s, s === null ? "" : "%", cols[0], y, { size: 46, weight: 250, alpha: ra, align: "right", color: ret === null ? ink(0.4) : signColor(ret), unitColor: ret === null ? ink(0.4) : rgba(signColor(ret), 0.6) });
    figure(n ? num((wins / n) * 100, 0) : "—", n ? "%" : "", cols[1], y, { size: 46, weight: 250, alpha: ra, align: "right" });
    figure(num(n), "", cols[2], y, { size: 46, weight: 250, alpha: ra, align: "right", color: ink(0.6) });
  };
  tr.forEach((b, i) => {
    const look = LOOK[b.key] || LOOK.pump;
    line(look.name, look.color, b.ret, b.wins, b.trades, g.a * smooth((t - 1.3 - i * 0.18) / 0.45));
    y += 86;
  });
  if (both) {
    const ra = g.a * smooth((t - 1.3 - tr.length * 0.18) / 0.45);
    ctx.save();
    ctx.globalAlpha = ra;
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(g.x + 34, y - 54, g.w - 68, 1);
    ctx.restore();
    y += 16;
    line("BOTH BOTS", COL.gold, D.story.overallRet, tr.reduce((s, b) => s + b.wins, 0), tr.reduce((s, b) => s + b.trades, 0), ra);
  }
  // the verdict of the mathematics, in one line
  if (st && st.z !== null) {
    const fa = g.a * smooth((t - 1.9) / 0.5);
    const fy = g.y + g.h - 30;
    ctx.save();
    ctx.globalAlpha = fa;
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(g.x + 34, fy - 30, g.w - 68, 1);
    ctx.restore();
    const sgn = (v, d) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${num(v, d)}`;
    let fx = g.x + 34;
    const say = (pieces) => {
      fx += math(pieces, fx, fy, 17.5, { alpha: fa, color: ink(0.86) }) + 26;
    };
    if (st.profitFactor !== null) say([["i", "PF"], ` = ${num(st.profitFactor, 2)}`]);
    say([["i", "E"], ` = ${sgn(st.expectancy, 2)}%`]);
    say([["i", "z"], ` = ${sgn(st.z, 2)}`]);
    say([["i", "P"], ` = ${num(st.pValue, 2)}`]);
    const verdict = Math.abs(st.z) < 1.96 ? "WIN RATE: NO DIFFERENT FROM A COIN FLIP" : st.z > 0 ? "WIN RATE: ABOVE A COIN FLIP" : "WIN RATE: BELOW A COIN FLIP";
    cap(verdict, g.x + g.w - 34, fy - 1, { alpha: fa, align: "right", size: 9.5, color: Math.abs(st.z) < 1.96 ? ink(0.5) : signColor(st.z), spacing: 2 });
  }
}

// ------------------------------------------------------------------ the name

// The name is on screen from the first frame to the last, top left, so whoever sees the
// film anywhere can find who made it. A trailing X is set in gold.
function brandParts() {
  const name = String(D.brand || "BUBAVERSEX").toUpperCase();
  const split = name.length > 1 && name.endsWith("X");
  return { base: split ? name.slice(0, -1) : name, x: split };
}
function hudBrand(tagline) {
  const y = 60;
  // a soft shade at the very top, so the name reads over a bright picture too
  const shade = ctx.createLinearGradient(0, 0, 0, 130);
  shade.addColorStop(0, "rgba(3,5,10,0.62)");
  shade.addColorStop(1, "rgba(3,5,10,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, 130);
  emblem(53, y - 8, 14, 1, 2.1);
  const { base, x } = brandParts();
  const o = { size: 24, weight: 700, spacing: 7 };
  let w = txt(ctx, base, 86, y + 1, { ...o, color: ink(0.98) });
  if (x) w += o.spacing + txt(ctx, "X", 86 + w + o.spacing, y + 1, { ...o, color: COL.gold, glow: 14 });
  cap("TRADE ARCHITECTURE", 86 + w + 20, y - 2, { alpha: tagline, color: ink(0.34), spacing: 3 });
}

// the closing card: the name large, and where to find it
function hudOutro(a) {
  if (a <= 0.004) return;
  const cx = W / 2;
  const rise = (1 - easeOut(a)) * 26;
  const y = FINAL_TOP + 178 + rise;
  ctx.save();
  ctx.globalAlpha = a;
  const shade = ctx.createLinearGradient(0, y - 230, 0, y + 250);
  shade.addColorStop(0, "rgba(3,5,10,0)");
  shade.addColorStop(0.35, "rgba(3,5,10,0.72)");
  shade.addColorStop(0.8, "rgba(3,5,10,0.72)");
  shade.addColorStop(1, "rgba(3,5,10,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, y - 230, W, 480);
  ctx.restore();
  emblem(cx, y - 122, 34, a, 2.6);
  const { base, x } = brandParts();
  const o = { size: 78, weight: 700, spacing: 13 };
  const wb = widthOf(base, o.size, o.weight, o.spacing);
  const wx = x ? o.spacing + widthOf("X", o.size, o.weight) : 0;
  const x0 = cx - (wb + wx) / 2;
  txt(ctx, base, x0, y, { ...o, color: ink(0.98), alpha: a });
  if (x) txt(ctx, "X", x0 + wb + o.spacing, y, { ...o, color: COL.gold, alpha: a, glow: 22 });
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = "rgba(255,255,255,0.24)";
  ctx.fillRect(cx - 44, y + 36, 88, 1);
  ctx.restore();
  cap("FIND ME", cx, y + 78, { alpha: a, align: "center", size: 12.5, color: ink(0.6), spacing: 8 });
  txt(ctx, String(D.handle || "@BubaVerseX"), cx, y + 128, { size: 40, weight: 500, color: COL.gold, align: "center", alpha: a, spacing: 0.6 });
}

// ------------------------------------------------------------------ draw

function hudFooter(a) {
  const src = D.demo ? "PREVIEW · SAMPLE DATA" : `REAL RECORD · PUMP.FUN TRADE LOGS + BYBIT CLOSED P&L · ${dateText(D.generatedAt)}`;
  cap(src, W / 2, 1896, { alpha: a, align: "center", size: 9.5, color: ink(0.26), spacing: 2.6 });
}

function hudDraw(sec, p, st, cam, L) {
  const d = L.d;
  L.st = st;
  ctx.save();
  ctx.translate(0, -(1 - L.dh) * 40);
  hudHeader(L.dh, sec, p);
  ctx.restore();
  hudViewfinder(d, sec, p, cam, L);
  const [g1, g2, g3, g4, g5, g6, g7] = L.side;
  modPerformance(g1, st);
  modEquity(g2, st);
  modDistribution(g3, st, p);
  modMath(g4, st);
  modRolling(g5, st);
  modMatrix(g6, st, p);
  modDays(g7, p);
  modTape(L.stream, st, p);
  modResults(L.bottom[0], st);
  modRange(L.bottom[1], st);
  modTop(L.bottom[2], st, p);
  ctx.save();
  ctx.translate(0, (1 - d) * 640);
  hudFooter(d);
  ctx.restore();
  for (const c of L.cards) {
    if (c.kind === "highlight") cardHighlight(c, sec);
    else if (c.kind === "insert") cardInsert(c, sec);
    else if (c.kind === "pause") cardPause(c);
    else cardFinal(c, st);
  }
  // the final shot: the day count, then the result makes room for the name
  const t = sec - T1;
  let tag = L.dh;
  if (t > 0.5) {
    const la = smooth((t - 0.9) / 0.7);
    tag = Math.max(tag, la);
    const days = Math.max(1, Math.ceil(CLOCK.span / 86400000));
    cap(`FINAL  ·  ${days} DAYS`, W - 40, 58, { alpha: la, align: "right", color: COL.gold, spacing: 3.4, size: 11.5 });
    hudFooter(la);
    hudOutro(L.outro);
  }
  hudBrand(tag);
}
