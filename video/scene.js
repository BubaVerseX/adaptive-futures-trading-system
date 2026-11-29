"use strict";
/*
 * The 3D scene of the bot film: THE CHAIN.
 *
 * Every chapter of the story (a stretch of trading with no long pause) forges one
 * link of a chain. A link is a ring woven from that chapter's real records, placed
 * around the ring by time: the forge point travels once around while the chapter
 * plays. One faint thread = one thing the bot looked at and passed (a coin, a market
 * check). One trade = a strand of hair-thin fibres, more of them the bigger the trade;
 * gold while the position is open, a flash when it closes, then its result colour.
 * How far a trade sits from the ring's core is its result in percent: winners flare
 * outward, losers sink inward. An order that was refused leaves a spike on the rim.
 *
 * Drawn like a film camera sees it (WebGL2):
 *  - every thread is a soft ribbon whose width follows perspective, so near threads
 *    are bolder than far ones;
 *  - a real depth of field: what is off the focus distance spreads out and dims
 *    (threads soften, sparks and stars turn into bokeh discs);
 *  - light adds up in a half-float buffer, so dense areas keep their colour;
 *  - bloom, an anamorphic streak, light shafts from the forge, a drifting nebula,
 *    a touch of chromatic aberration, and a filmic tone map with a colour grade.
 * Falls back to 8-bit buffers when the browser has no float render targets.
 */
// eslint-disable-next-line no-unused-vars
const BotScene = (() => {
  const TAU = Math.PI * 2;
  const RM = 0.3; // tube radius of a link (its ring radius is 1)
  const LINK_GAP = 1.32; // distance between the centres of two linked rings
  const NPT = 41; // points per thread
  const SWEEP = 0.985; // share of the circle one chapter fills
  const FOV = (64 * Math.PI) / 180; // wide, because the picture is the whole tall frame

  const hash = (seed, k) => {
    const x = Math.sin(seed * 9301.17 * (k + 1) + k * 49.297) * 43758.5453;
    return x - Math.floor(x);
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // how many entries of a rising list are <= v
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

  // ---------------------------------------------------------------- geometry

  // point on link k: u around the ring, v around the tube, rho = distance from the tube's core
  function linkPoint(k, u, rho, v, out, o = 0) {
    const R = 1 + rho * Math.cos(v);
    const cy = -k * LINK_GAP;
    if (k % 2 === 0) {
      out[o] = R * Math.cos(u);
      out[o + 1] = cy + R * Math.sin(u);
      out[o + 2] = rho * Math.sin(v);
    } else {
      out[o] = rho * Math.sin(v);
      out[o + 1] = cy + R * Math.sin(u);
      out[o + 2] = R * Math.cos(u);
    }
    return out;
  }
  // where on the ring a moment sits: starts at the top, runs once around
  const angleOf = (f) => Math.PI / 2 - TAU * SWEEP * f;

  // ---------------------------------------------------------------- matrices (column-major)

  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2);
    const nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }
  function lookAt(e, t, roll) {
    let zx = e[0] - t[0];
    let zy = e[1] - t[1];
    let zz = e[2] - t[2];
    let l = Math.hypot(zx, zy, zz);
    zx /= l;
    zy /= l;
    zz /= l;
    let xx = zz; // up(0,1,0) x z
    let xy = 0;
    let xz = -zx;
    l = Math.hypot(xx, xy, xz);
    xx /= l;
    xz /= l;
    let yx = zy * xz - zz * xy;
    let yy = zz * xx - zx * xz;
    let yz = zx * xy - zy * xx;
    if (roll) {
      // tilt the horizon: rotate the camera's x and y axes about its view axis
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      const ax = xx * c + yx * s;
      const ay = xy * c + yy * s;
      const az = xz * c + yz * s;
      yx = yx * c - xx * s;
      yy = yy * c - xy * s;
      yz = yz * c - xz * s;
      xx = ax;
      xy = ay;
      xz = az;
    }
    return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
  }
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  // ---------------------------------------------------------------- shaders

  // A segment drawn as a quad facing the camera. Every segment has four vertices; each
  // knows its own end and the other end, and its number says which corner it is.
  // (Not instanced on purpose: software renderers pay heavily per instance.)
  const RIBBON = `
uniform vec2 uHalfRes;
vec4 ribbonCorner(vec4 cThis, vec4 cOther, float wide, out float side) {
  float end = float(gl_VertexID & 1);
  side = float((gl_VertexID >> 1) & 1) * 2.0 - 1.0;
  vec2 a = cThis.xy / max(cThis.w, 1e-4) * uHalfRes;
  vec2 b = cOther.xy / max(cOther.w, 1e-4) * uHalfRes;
  vec2 d = (b - a) * (1.0 - 2.0 * end);
  float len = length(d);
  vec2 n = len > 1e-4 ? vec2(-d.y, d.x) / len : vec2(0.0, 1.0);
  cThis.xy += n * side * 0.5 * wide / uHalfRes * cThis.w;
  return cThis;
}`;
  // depth of field: how far out of focus a depth is (0 sharp .. 1 fully soft)
  const DOF = `
uniform float uFocus, uAperture, uBlurPx;
float cocOf(float w) { return clamp(abs(w - uFocus) * uAperture, 0.0, 1.0); }`;

  const THREAD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aOther; // the other end of this segment
layout(location=2) in float aS;    // position along the thread
layout(location=3) in vec3 aA;  // birth, close, kind (0 watched, 1 win, 2 loss, 3 refused order)
layout(location=4) in vec3 aB;  // seed, weight, link
uniform mat4 uVP;
uniform float uP, uR, uTime, uBase, uTrade, uFogNear, uFogK, uPx;
uniform float uFlashW, uFlashT, uHotClose, uHotGain, uMinPx, uSpike;
uniform float uLinkBoost[8];
uniform vec2 uThick; // world thickness of a watched thread, of a trade thread
uniform vec3 uColBase, uColTint1, uColTint2, uColWin, uColLoss;
${RIBBON}
${DOF}
out vec3 vCol;
out float vSide;
void main() {
  float s = aS;
  float birth = aA.x, close = aA.y, kind = aA.z;
  float age = (uP - birth) * uR;
  if (age < 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vCol = vec3(0.0);
    vSide = 0.0;
    return;
  }
  float grow = clamp(age / 0.55, 0.0, 1.0);
  float shown = step(s, grow + 0.002);
  vec3 col;
  float I;
  float thick = kind < 0.5 ? uThick.x : uThick.y;
  if (kind < 0.5) {
    col = aB.x < 0.80 ? uColBase : (aB.x < 0.92 ? uColTint1 : uColTint2);
    // a few threads carry most of the light and burn towards white; the rest are a faint haze
    float tw = pow(fract(aB.x * 13.37 + 0.11), 6.0);
    col = mix(col, vec3(1.0), 0.6 * tw);
    I = uBase * (0.16 + 4.6 * tw + 1.0 * aB.y) + uFlashW * exp(-max(age, 0.0) / 0.5);
  } else if (kind > 2.5) {
    // a refused order: a fine needle on the rim, brightest at its root
    col = mix(uColBase, vec3(1.0), 0.65);
    I = uSpike * (1.0 - 0.9 * s) * (1.0 + 6.0 * exp(-age / 0.35));
  } else {
    float cAge = (uP - close) * uR;
    if (cAge < 0.0) {
      col = vec3(1.0, 0.80, 0.38);
      I = uTrade * (1.7 + 0.9 * sin(uTime * 9.0 + aB.x * 30.0));
    } else {
      vec3 res = kind < 1.5 ? uColWin : uColLoss;
      float fl = exp(-cAge / 0.45);
      col = mix(res, vec3(1.0), 0.7 * fl);
      I = (uTrade * (kind < 1.5 ? 1.0 : 0.85) + uFlashT * fl) * aB.y;
      // the trade a highlight is about burns brighter and bolder than everything around it
      float hot = step(abs(close - uHotClose), 1e-6) * uHotGain * (0.3 + 0.7 * aB.y);
      I += 3.2 * hot;
      thick *= 1.0 + 0.7 * hot;
      col = mix(col, vec3(1.0), 0.28 * hot);
    }
  }
  // a bead of light running along every thread
  float pulse = 0.5 + 0.5 * sin(s * 20.0 - uTime * 2.2 + aB.x * 50.0);
  I *= 0.7 + 1.0 * pow(pulse, 8.0);
  I *= 1.0 + uLinkBoost[int(clamp(aB.z, 0.0, 7.0))];
  // width follows perspective; out of focus it spreads and dims by the same factor
  vec4 cThis = uVP * vec4(aPos, 1.0);
  vec4 cOther = uVP * vec4(aOther, 1.0);
  float tpx = thick * uPx / max(cThis.w, 0.2);
  float wide = max(tpx, uMinPx) + cocOf(cThis.w) * uBlurPx;
  float side;
  vec4 clip = ribbonCorner(cThis, cOther, wide, side);
  I *= clamp(tpx, 0.6, 8.0) / wide;
  float fog = clamp(1.0 - (clip.w - uFogNear) * uFogK, 0.35, 1.25);
  vCol = col * I * fog * shown;
  vSide = side;
  gl_Position = clip;
}`;
  const RIBBON_FS = `#version 300 es
precision highp float;
in vec3 vCol;
in float vSide;
out vec4 o;
void main() {
  float a = 1.0 - vSide * vSide; // soft across the width
  o = vec4(vCol * a * 1.5, 1.0);
}`;

  const FLAT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aOther;
layout(location=2) in vec4 aCol; // rgb, and the place around the ring: f for a day tick, -1-f for the bare ring, -9 none
uniform mat4 uVP;
uniform float uGain, uWidth, uSweep, uHead, uFogNear, uFogK;
${RIBBON}
${DOF}
out vec3 vCol;
out float vSide;
void main() {
  vec4 cThis = uVP * vec4(aPos, 1.0);
  float wide = uWidth + cocOf(cThis.w) * uBlurPx;
  float side;
  vec4 clip = ribbonCorner(cThis, uVP * vec4(aOther, 1.0), wide, side);
  float g = uGain;
  if (aCol.a > -5.0) {
    // the ring and its day ticks draw themselves on in a sweep with a bright front,
    // and the tick the forge is passing lights up
    bool tick = aCol.a >= 0.0;
    float f = tick ? aCol.a : -aCol.a - 1.0;
    g *= smoothstep(0.0, 0.03, uSweep - f);
    g *= 1.0 + (tick ? 5.0 : 45.0) * exp(-abs(f - uSweep) * 24.0) * step(uSweep, 1.02);
    if (tick) g *= 1.0 + 5.0 * exp(-abs(f - uHead) * 70.0);
  }
  float fog = clamp(1.0 - (clip.w - uFogNear) * uFogK, 0.35, 1.25);
  vCol = aCol.rgb * g * fog * uWidth / wide;
  vSide = side;
  gl_Position = clip;
}`;

  const POINT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aDir;
layout(location=2) in vec4 aC; // birth, seed, kind (0 star, 1 spark, 3 burst), size
layout(location=3) in vec3 aCol;
uniform mat4 uVP;
uniform float uP, uR, uTime, uPx, uGain;
${DOF}
out vec3 vCol;
out float vCoc;
void main() {
  float birth = aC.x, seed = aC.y, kind = aC.z, size = aC.w;
  vec3 pos = aPos;
  float I = 1.0;
  if (kind < 0.5) {
    I = 0.3 + 0.7 * abs(sin(uTime * (0.5 + seed * 1.6) + seed * 40.0));
  } else {
    // sparks follow the replay (so slow motion slows them), a link's burst follows the clock
    float age = kind < 1.5 ? (uP - birth) * uR : uTime - birth;
    float life = kind < 1.5 ? 0.9 + seed * 0.7 : 1.6 + seed * 1.4;
    if (age < 0.0 || age > life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      vCol = vec3(0.0);
      vCoc = 0.0;
      return;
    }
    float k = age / life;
    pos += aDir * (1.0 - exp(-(kind < 1.5 ? 3.2 : 1.6) * age));
    I = 2.8 * (1.0 - k) * (1.0 - k);
    size *= 1.0 - 0.5 * k;
  }
  vec4 clip = uVP * vec4(pos, 1.0);
  float coc = cocOf(clip.w);
  float base = max(1.5, size * uPx / max(clip.w, 0.2));
  float px = min(base + coc * uBlurPx * 1.5, 48.0);
  gl_Position = clip;
  gl_PointSize = px;
  vCol = aCol * I * uGain * (base * base) / (px * px) * (1.0 + 1.2 * coc);
  vCoc = coc;
}`;
  const POINT_FS = `#version 300 es
precision highp float;
in vec3 vCol;
in float vCoc;
out vec4 o;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);
  float soft = (1.0 - r2) * (1.0 - r2);
  // out of focus a point becomes a flat disc with a slightly brighter rim: bokeh
  float disc = smoothstep(1.0, 0.8, r) * (0.75 + 0.25 * smoothstep(0.4, 0.95, r));
  o = vec4(vCol * mix(soft, disc, smoothstep(0.15, 0.6, vCoc)), 1.0);
}`;

  const POST_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
  const DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 4.0;
  c += texture(uTex, vUv - uTexel).rgb;
  c += texture(uTex, vUv + uTexel).rgb;
  c += texture(uTex, vUv + vec2(uTexel.x, -uTexel.y)).rgb;
  c += texture(uTex, vUv - vec2(uTexel.x, -uTexel.y)).rgb;
  o = vec4(c / 8.0, 1.0);
}`;
  const UP_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 o;
void main() {
  vec2 h = uTexel * 0.5;
  vec3 c = texture(uTex, vUv + vec2(-h.x, -h.y)).rgb;
  c += texture(uTex, vUv + vec2(h.x, -h.y)).rgb;
  c += texture(uTex, vUv + vec2(-h.x, h.y)).rgb;
  c += texture(uTex, vUv + vec2(h.x, h.y)).rgb;
  o = vec4(c * 0.25, 1.0);
}`;
  const STREAK_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThresh;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 c = vec3(0.0);
  float ws = 0.0;
  for (int i = -10; i <= 10; i++) {
    float w = exp(-float(i * i) / 28.0);
    vec3 t = texture(uTex, vUv + vec2(float(i) * uTexel.x * 2.0, 0.0)).rgb;
    c += max(t - uThresh, 0.0) * w;
    ws += w;
  }
  o = vec4(c / ws, 1.0);
}`;
  // light shafts: smear the bright parts away from the forge
  const RAYS_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uCenter;
uniform float uThresh;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 c = vec3(0.0);
  float w = 1.0, ws = 0.0;
  for (int i = 0; i < 24; i++) {
    vec2 uv = mix(vUv, uCenter, float(i) / 24.0 * 0.9);
    c += max(texture(uTex, uv).rgb - uThresh, 0.0) * w;
    ws += w;
    w *= 0.94;
  }
  o = vec4(c / ws, 1.0);
}`;
  const GLOW_FS = `#version 300 es
precision highp float;
uniform sampler2D uStreak, uRays;
uniform float uTime, uYaw, uNebula, uStreakK, uRaysK;
uniform vec2 uAnchor;
uniform vec3 uNebA, uNebB;
in vec2 vUv;
out vec4 o;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s;
}
void main() {
  // a faint nebula far behind, drifting with the camera
  vec2 q = vUv * vec2(0.5625, 1.0) * 2.2 + vec2(uYaw * 0.5, uTime * 0.006);
  float n = pow(fbm(q), 2.6);
  float fall = exp(-dot(vUv - uAnchor, vUv - uAnchor) * 2.2);
  vec3 c = mix(uNebA, uNebB, smoothstep(0.3, 0.7, fbm(q * 0.6 + 7.3))) * n * uNebula * (0.35 + 0.65 * fall);
  c += texture(uStreak, vUv).rgb * uStreakK * vec3(0.55, 0.8, 1.0);
  c += texture(uRays, vUv).rgb * uRaysK;
  o = vec4(c, 1.0);
}`;
  const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene, uBloom, uGlow, uBlur;
uniform float uExposure, uBloomK;
uniform vec2 uMask; // how far the picture steps back under the header, under the bottom panels
uniform vec2 uRes;
uniform vec4 uPanel[14];   // x, y, w, h in pixels from the top left
uniform float uPanelA[14]; // how present each one is
uniform int uPanelN;
in vec2 vUv;
out vec4 o;
void main() {
  // glass: how much this pixel lies inside a panel (rounded corners)
  float glass = 0.0;
  vec2 fp = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  for (int i = 0; i < 14; i++) {
    if (i >= uPanelN) break;
    vec4 r = uPanel[i];
    vec2 d = abs(fp - (r.xy + r.zw * 0.5)) - r.zw * 0.5 + 18.0;
    float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 18.0;
    glass = max(glass, (1.0 - smoothstep(-0.75, 0.75, sd)) * uPanelA[i]);
  }
  // a touch of chromatic aberration towards the corners (whole pixels: no filtering needed)
  vec2 dir = vUv - 0.5;
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 off = ivec2(round(dir * dot(dir, dir) * 0.010 * uRes));
  ivec2 hi = ivec2(uRes) - 1;
  vec3 c = vec3(texelFetch(uScene, clamp(px + off, ivec2(0), hi), 0).r, texelFetch(uScene, px, 0).g, texelFetch(uScene, clamp(px - off, ivec2(0), hi), 0).b);
  c += texture(uBloom, vUv).rgb * uBloomK;
  vec3 glow = texture(uGlow, vUv).rgb;
  c += glow;
  // behind glass the picture is frosted: only its blurred light comes through
  if (glass > 0.001) c = mix(c, texture(uBlur, vUv).rgb * 0.13 + glow * 0.7, glass);
  c = 1.0 - exp(-c * uExposure);            // filmic shoulder: bright stays coloured
  // grade: cool shadows, warm highlights, a little more contrast and colour
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(vec3(0.94, 1.0, 1.07), vec3(1.05, 1.0, 0.95), smoothstep(0.0, 0.8, l));
  c = mix(vec3(l), c, 1.12);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
  c = pow(max(c, 0.0), vec3(0.94));
  // under the header and the bottom panels the picture steps back
  float top = 1.0 - smoothstep(0.790, 0.850, vUv.y);
  float bottom = smoothstep(0.285, 0.335, vUv.y);
  c *= mix(1.0, 0.06 + 0.94 * top, uMask.x) * mix(1.0, 0.06 + 0.94 * bottom, uMask.y);
  // the glass itself: a little darker, with a cool veil
  c = mix(c, c * 0.56 + vec3(0.010, 0.014, 0.022), glass);
  o = vec4(c, 1.0);
}`;

  // ---------------------------------------------------------------- scene

  function create({ width, height }) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("this browser can't draw the 3D scene (no WebGL2) — open the same link in Google Chrome");
    const hdr = !!gl.getExtension("EXT_color_buffer_float");
    const IFMT = hdr ? gl.RGBA16F : gl.RGBA8;
    const TYPE = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

    function shader(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(s)}`);
      return s;
    }
    function program(vs, fs) {
      const p = gl.createProgram();
      gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(p)}`);
      const u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i).name;
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    }
    const P_THREAD = program(THREAD_VS, RIBBON_FS);
    const P_FLAT = program(FLAT_VS, RIBBON_FS);
    const P_POINT = program(POINT_VS, POINT_FS);
    const P_DOWN = program(POST_VS, DOWN_FS);
    const P_UP = program(POST_VS, UP_FS);
    const P_STREAK = program(POST_VS, STREAK_FS);
    const P_RAYS = program(POST_VS, RAYS_FS);
    const P_GLOW = program(POST_VS, GLOW_FS);
    const P_FINAL = program(POST_VS, FINAL_FS);

    function target(w, h) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, IFMT, w, h, 0, gl.RGBA, TYPE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo, w, h };
    }
    const sceneT = target(width, height);
    const levels = [];
    for (let i = 1; i <= 5; i++) levels.push(target(Math.max(2, width >> i), Math.max(2, height >> i)));
    const streakT = target(levels[2].w, levels[2].h);
    const raysT = target(levels[2].w, levels[2].h);
    const glowT = target(levels[1].w, levels[1].h);
    const postVao = gl.createVertexArray();

    // ribbons: four vertices per segment, two triangles; one index buffer serves them all
    let indexBuf = null;
    let indexSegs = 0;
    function ensureIndices(segs) {
      if (segs <= indexSegs) return;
      const idx = new Uint32Array(segs * 6);
      for (let i = 0; i < segs; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
      if (!indexBuf) indexBuf = gl.createBuffer();
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      indexSegs = segs;
    }
    const ribbons = []; // every ribbon buffer, so the index buffer can be (re)attached
    function ribbon(data, sizes, usage = gl.STATIC_DRAW) {
      const stride = sizes.reduce((a, b) => a + b, 0);
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      let off = 0;
      sizes.forEach((n, loc) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride * 4, off * 4);
        off += n;
      });
      const r = { vao, buf, segs: data.length / stride / 4 };
      ribbons.push(r);
      return r;
    }
    function attachIndices() {
      ensureIndices(Math.max(1, ...ribbons.map((r) => r.segs)));
      for (const r of ribbons) {
        gl.bindVertexArray(r.vao);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
      }
      gl.bindVertexArray(null);
    }
    const drawRibbon = (r, segs = r.segs) => {
      gl.bindVertexArray(r.vao);
      gl.drawElements(gl.TRIANGLES, segs * 6, gl.UNSIGNED_INT, 0);
    };
    function pointVao(data) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      [3, 3, 4, 3].reduce((off, n, loc) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 52, off * 4);
        return off + n;
      }, 0);
      return { vao, buf, count: data.length / 13 };
    }
    const THREAD = [3, 3, 1, 3, 3]; // this end, other end, s, (birth, close, kind), (seed, weight, link)
    const FLAT = [3, 3, 4]; // this end, other end, (rgb, tick place)
    // one flat segment a->b as its four vertices
    const flatSeg = (out, a, b, r, g, bl, meta) => {
      out.push(a[0], a[1], a[2], b[0], b[1], b[2], r, g, bl, meta, b[0], b[1], b[2], a[0], a[1], a[2], r, g, bl, meta);
      out.push(a[0], a[1], a[2], b[0], b[1], b[2], r, g, bl, meta, b[0], b[1], b[2], a[0], a[1], a[2], r, g, bl, meta);
    };

    let M = null; // built model
    let VP = new Float32Array(16);
    const hoopData = new Float32Array(2 * 2 * 56 * 40);
    const hoop = ribbon(hoopData, FLAT, gl.DYNAMIC_DRAW);

    const SEG = (NPT - 1) * 4 * 13;
    function writeThread(arr, off, k, uEnd, span, turns, v0, rho, birth, close, kind, seed, w, anchor, ao) {
      const pt = [0, 0, 0];
      let px = 0;
      let py = 0;
      let pz = 0;
      let ps = 0;
      const aj = Math.round((NPT - 1) * 0.8);
      for (let j = 0; j < NPT; j++) {
        const s = j / (NPT - 1);
        linkPoint(k, uEnd + span * (1 - s), rho, v0 + turns * TAU * s, pt);
        if (j === aj && anchor) {
          anchor[ao] = pt[0];
          anchor[ao + 1] = pt[1];
          anchor[ao + 2] = pt[2];
        }
        if (j > 0) {
          // four corners: start, end, start, end (the vertex number tells the shader which is which)
          for (let c = 0; c < 4; c++) {
            const atEnd = c & 1;
            arr[off++] = atEnd ? pt[0] : px; arr[off++] = atEnd ? pt[1] : py; arr[off++] = atEnd ? pt[2] : pz;
            arr[off++] = atEnd ? px : pt[0]; arr[off++] = atEnd ? py : pt[1]; arr[off++] = atEnd ? pz : pt[2];
            arr[off++] = atEnd ? s : ps;
            arr[off++] = birth; arr[off++] = close; arr[off++] = kind;
            arr[off++] = seed; arr[off++] = w; arr[off++] = k;
          }
        }
        px = pt[0];
        py = pt[1];
        pz = pt[2];
        ps = s;
      }
      return off;
    }

    /**
     * model: {
     *   chapters: [{ p0, p1, ignite, s1 (seconds: forge lights up, link is finished), color, ticks:[f...] }],
     *   bots: [{ colors:{base,tint1,tint2,win,loss}, lines:[{seed,w}], pAppear, tradeOfLine,
     *            trades:[{line,pnl,pct}], pOpen, pClose }]
     * }
     */
    function build(model) {
      const CH = model.chapters;
      const chapterOf = (p) => {
        for (let k = 0; k < CH.length; k++) if (p <= CH[k].p1 + 1e-9) return k;
        return CH.length - 1;
      };
      const fracIn = (k, p) => clamp((p - CH[k].p0) / Math.max(1e-9, CH[k].p1 - CH[k].p0), 0, 1);
      const sparks = [];
      const bots = model.bots.map((B, bi) => {
        // watched coins
        const watched = [];
        for (let i = 0; i < B.lines.length; i++) if (B.tradeOfLine[i] < 0) watched.push(i);
        const wData = new Float32Array(watched.length * SEG);
        const lineAnchor = new Float32Array(B.lines.length * 3);
        let off = 0;
        const perChapter = new Array(CH.length).fill(0);
        for (const i of watched) {
          const s = B.lines[i].seed;
          const p = B.pAppear[i];
          const k = chapterOf(p);
          perChapter[k]++;
          // half of them run a long way along the ring, winding slowly: the weave; the rest coil tightly
          const f = fracIn(k, p);
          const runner = hash(s, 8) < 0.55;
          const span = Math.min(runner ? 1.0 + 1.5 * hash(s, 2) : 0.35 + 0.6 * hash(s, 2), TAU * SWEEP * f + 0.45);
          const turns = (hash(s, 3) < 0.5 ? -1 : 1) * (runner ? 0.3 + 1.1 * hash(s, 6) : 1.2 + 2.0 * hash(s, 6));
          const rho = RM * (0.3 + 0.7 * hash(s, 5));
          off = writeThread(wData, off, k, angleOf(f), span, turns, hash(s, 4) * TAU, rho, p, 9, 0, hash(s, 7), B.lines[i].w || 0, lineAnchor, i * 3);
        }
        const wBirth = Float64Array.from(watched.map((i) => B.pAppear[i])); // rising: lines are in time order
        // trades: distance from the core = result in percent, relative to this bot's usual size
        const abs = B.trades.map((t) => (t.pct === null ? null : Math.abs(t.pct))).filter((v) => v !== null).sort((a, b) => a - b);
        const scale = abs.length ? Math.max(1e-6, abs[Math.floor(abs.length * 0.9)]) : 1;
        // a trade is a strand of fibres: more of them the more was put in (against this bot's usual size)
        const stakes = B.trades.map((t) => t.stake || 0).filter((v) => v > 0).sort((a, b) => a - b);
        const usual = stakes.length ? stakes[stakes.length >> 1] : 0;
        const fibres = B.trades.map((t) => (usual > 0 && t.stake > 0 ? clamp(Math.round(5 * Math.sqrt(t.stake / usual)), 3, 9) : 5));
        const order = B.trades.map((_, i) => i).sort((a, b) => B.pOpen[a] - B.pOpen[b]); // in the order they open
        const tData = new Float32Array(fibres.reduce((a, b) => a + b, 0) * SEG);
        const tradeAnchor = new Float32Array(B.trades.length * 3);
        const tBirth = new Float64Array(B.trades.length);
        const tCum = new Uint32Array(B.trades.length + 1); // fibres of the first n trades
        off = 0;
        const tPerChapter = new Array(CH.length).fill(0);
        order.forEach((ti, n) => {
          const t = B.trades[ti];
          const base = t.line >= 0 && t.line < B.lines.length ? B.lines[t.line].seed : 0.5;
          const s = (base + ti * 0.6180339) % 1;
          const p = B.pOpen[ti];
          const k = chapterOf(p);
          const F = fibres[ti];
          tBirth[n] = p;
          tCum[n + 1] = tCum[n] + F;
          tPerChapter[k] += 1 + 0.5 * (F - 1);
          const z = t.pct === null ? (t.pnl > 0 ? 0.3 : -0.3) : clamp(t.pct / scale, -1, 1);
          const f = fracIn(k, p);
          const runner = hash(s, 8) < 0.5;
          const span = Math.min(runner ? 1.0 + 0.9 * hash(s, 2) : 0.5 + 0.5 * hash(s, 2), TAU * SWEEP * f + 0.45);
          const turns = (hash(s, 3) < 0.5 ? -1 : 1) * (runner ? 0.35 + 0.8 * hash(s, 6) : 1.0 + 1.4 * hash(s, 6));
          const rho = RM * (1.0 + 0.6 * z);
          const v0 = hash(s, 4) * TAU;
          const kind = t.pnl > 0 ? 1 : 2;
          // the core fibre carries the strand; the others run beside it and drift a little apart
          off = writeThread(tData, off, k, angleOf(f), span, turns, v0, rho, p, B.pClose[ti], kind, hash(s, 7), 1.0, tradeAnchor, ti * 3);
          for (let q = 1; q < F; q++) {
            const j = (a, amount) => (hash(s, 100 + q * 7 + a) - 0.5) * amount;
            off = writeThread(tData, off, k, angleOf(f) + j(1, 0.06), span * (1 + j(2, 0.26)), turns * (1 + j(3, 0.16)), v0 + j(4, 0.8), rho + RM * j(5, 0.2), p, B.pClose[ti], kind, hash(s, 7 + q), 0.18 + 0.5 * hash(s, 60 + q), null, 0);
          }
          // sparks thrown off when the trade closes
          const nSparks = t.pnl > 0 ? 9 : 5;
          const col = t.pnl > 0 ? B.colors.win : B.colors.loss;
          const ax = tradeAnchor[ti * 3];
          const ay = tradeAnchor[ti * 3 + 1];
          const az = tradeAnchor[ti * 3 + 2];
          for (let q = 0; q < nSparks; q++) {
            const h1 = hash(s, 20 + q);
            const h2 = hash(s, 40 + q);
            const h3 = hash(s, 60 + q);
            const th = h1 * TAU;
            const ph = Math.acos(2 * h2 - 1);
            const sp = 0.16 + 0.42 * h3;
            sparks.push(ax, ay, az, Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp, B.pClose[ti], h3, 1, 0.022 + 0.03 * h1, col[0], col[1], col[2]);
          }
        });
        // threads overlapping at any one place on the ring -> how bright one thread may be
        const density = (counts, meanSpan) => (Math.max(1, ...counts) * meanSpan) / (TAU * SWEEP);
        // threads born per unit of replay, in the busiest chapter -> how hard new ones may flash
        const rate = (counts) => Math.max(1e-9, ...counts.map((n, k) => n / Math.max(1e-6, CH[k].p1 - CH[k].p0)));
        // orders that were refused (a failed buy, a fee gate): a spike on the rim where it happened
        const rej = B.rejects || [];
        const sData = new Float32Array(rej.length * 4 * 13);
        const pa = [0, 0, 0];
        const pb = [0, 0, 0];
        off = 0;
        rej.forEach((p, n) => {
          const k = chapterOf(p);
          const u = angleOf(fracIn(k, p));
          const sd = hash(n + 1.5 + bi * 7919, 1);
          const v = (hash(sd, 2) - 0.5) * 2.0;
          linkPoint(k, u, RM * 1.3, v, pa);
          linkPoint(k, u, RM * (1.75 + 1.1 * hash(sd, 3) * hash(sd, 4)), v, pb);
          for (let c = 0; c < 4; c++) {
            const atEnd = c & 1;
            const a = atEnd ? pb : pa;
            const b = atEnd ? pa : pb;
            sData.set([a[0], a[1], a[2], b[0], b[1], b[2], atEnd, p, 9, 3, sd, 1, k], off);
            off += 13;
          }
        });
        return {
          bi,
          colors: B.colors,
          watched: ribbon(wData, THREAD),
          trades: ribbon(tData, THREAD),
          spikes: ribbon(sData, THREAD),
          wBirth,
          tBirth,
          tCum,
          sBirth: Float64Array.from(rej),
          base: clamp(40 / density(perChapter, 1.0), 0.02, 0.6),
          trade: clamp(26 / density(tPerChapter, 0.95), 0.12, 1.4),
          rateW: rate(perChapter),
          rateT: rate(tPerChapter),
          lineAnchor,
          tradeAnchor,
        };
      });

      // the bare ring before it is woven, plus a tick for every day of the chapter
      const pt = [0, 0, 0];
      const pt2 = [0, 0, 0];
      const scaffolds = CH.map((c, k) => {
        const sc = [];
        const col = c.color;
        for (let ring = 0; ring < 6; ring++) {
          const v = (ring / 6) * TAU;
          for (let j = 0; j < 120; j++) {
            linkPoint(k, (j / 120) * TAU, RM * 1.02, v, pt);
            linkPoint(k, ((j + 1) / 120) * TAU, RM * 1.02, v, pt2);
            // where this piece of the ring sits in the chapter's sweep (0 at the top, clockwise)
            const turn = (((Math.PI / 2 - ((j + 0.5) / 120) * TAU) % TAU) + TAU) % TAU;
            flatSeg(sc, pt, pt2, col[0] * 0.07, col[1] * 0.07, col[2] * 0.07, -1 - turn / (TAU * SWEEP));
          }
        }
        (c.ticks || []).forEach((f, ti) => {
          const u = angleOf(f);
          const long = ti % 7 === 0;
          linkPoint(k, u, RM * 1.75, 0, pt);
          linkPoint(k, u, RM * (long ? 2.2 : 1.95), 0, pt2);
          const g = long ? 0.55 : 0.3;
          flatSeg(sc, pt, pt2, col[0] * g, col[1] * g, col[2] * g, f);
        });
        return ribbon(new Float32Array(sc), FLAT);
      });

      // stars far behind the chain
      const pts = [];
      const midY = (-(CH.length - 1) * LINK_GAP) / 2;
      for (let i = 0; i < 460; i++) {
        const th = hash(i + 1, 1) * TAU;
        const ph = Math.acos(2 * hash(i + 1, 2) - 1);
        const r = 9 + 16 * hash(i + 1, 3);
        const h = hash(i + 1, 4);
        const tint = h < 0.6 ? [0.45, 0.7, 1.0] : h < 0.82 ? [1.0, 0.72, 0.4] : [0.75, 0.55, 1.0];
        pts.push(Math.sin(ph) * Math.cos(th) * r, midY + Math.cos(ph) * r, Math.sin(ph) * Math.sin(th) * r, 0, 0, 0, 0, hash(i + 1, 5), 0, 0.03 + 0.07 * hash(i + 1, 6), tint[0], tint[1], tint[2]);
      }
      // fine dust around the chain itself: it drifts past the lens when the camera moves
      const chainLen = (CH.length - 1) * LINK_GAP + 2.8;
      for (let i = 0; i < 1100; i++) {
        const sd = i + 7000.5;
        const th = hash(sd, 1) * TAU;
        const r = 0.5 + 3.4 * Math.sqrt(hash(sd, 2));
        const h = hash(sd, 4);
        const tint = h < 0.5 ? [0.55, 0.75, 1.0] : h < 0.8 ? [1.0, 0.8, 0.55] : [1.0, 1.0, 1.0];
        const lum = 0.1 + 0.3 * hash(sd, 6) * hash(sd, 7);
        pts.push(Math.cos(th) * r, midY + (hash(sd, 3) - 0.5) * (chainLen + 2.5), Math.sin(th) * r, 0, 0, 0, 0, hash(sd, 5), 0, 0.006 + 0.012 * hash(sd, 8), tint[0] * lum, tint[1] * lum, tint[2] * lum);
      }
      const stars = pointVao(new Float32Array(pts));
      // a burst where the forge ignites, and one all around a link at the second it is finished
      CH.forEach((c, k) => {
        const fp = linkPoint(k, angleOf(0), 0, 0, [0, 0, 0]);
        for (let i = 0; i < 90; i++) {
          const sd = k * 1000 + i + 300.5;
          const th = hash(sd, 1) * TAU;
          const ph = Math.acos(2 * hash(sd, 2) - 1);
          const sp = 0.15 + 0.7 * hash(sd, 3);
          const heat = hash(sd, 6); // a few burn white, most glow in the link's colour
          const lum = 0.16 + 0.55 * heat * heat;
          const wh = heat * heat * heat * 0.55;
          const size = 0.008 + 0.024 * hash(sd, 5) * hash(sd, 7);
          sparks.push(fp[0] + RM * 1.5 * Math.sin(ph) * Math.cos(th), fp[1] + RM * 0.3 * Math.cos(ph), fp[2] + RM * 1.5 * Math.sin(ph) * Math.sin(th), Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp, c.ignite, hash(sd, 4), 3, size, (c.color[0] + (1 - c.color[0]) * wh) * lum, (c.color[1] + (0.95 - c.color[1]) * wh) * lum, (c.color[2] + (0.85 - c.color[2]) * wh) * lum);
        }
      });
      CH.forEach((c, k) => {
        for (let i = 0; i < 260; i++) {
          const sd = k * 1000 + i + 0.5;
          const u = hash(sd, 1) * TAU;
          const v = hash(sd, 2) * TAU;
          linkPoint(k, u, RM * 1.1, v, pt);
          linkPoint(k, u, 0, 0, pt2);
          const sp = 0.25 + 0.9 * hash(sd, 3);
          const dx = pt[0] - pt2[0];
          const dy = pt[1] - pt2[1];
          const dz = pt[2] - pt2[2];
          const l = Math.hypot(dx, dy, dz) || 1;
          sparks.push(pt[0], pt[1], pt[2], (dx / l) * sp, (dy / l) * sp, (dz / l) * sp, c.s1, hash(sd, 4), 3, 0.02 + 0.035 * hash(sd, 5), c.color[0], c.color[1], c.color[2]);
        }
      });
      const sparkVao = pointVao(new Float32Array(sparks));
      attachIndices();
      M = { CH, bots, scaffolds, stars, sparks: sparkVao };
      return M;
    }

    function bindTarget(t) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
      gl.viewport(0, 0, t ? t.w : width, t ? t.h : height);
    }
    const depthOf = (p) => VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15];

    /**
     * st: {
     *   p, sec, R,
     *   cam: { target, yaw, pitch, roll, dist } or { eye, target, roll, dist },
     *   ox, oy: where the target sits in the picture (NDC),
     *   focus: world point that is sharp, aperture: how fast things soften away from it,
     *   linkGain: [..] bare-ring brightness per link, sweep: [..] day ticks switched on (0..1),
     *   hoops: [{k,f,gain,color}], hot: {bi,close,gain} | null,
     *   gain: thread brightness, linkBoost: [..] flare per link,
     *   mask: [top, bottom] 0..1 dim the picture under the header / under the bottom panels,
     *   rays: { point, gain } light shafts from this world point, exposure,
     *   panels: [{x,y,w,h,a}] glass panels (pixels): the picture is frosted behind them
     * }
     */
    // fix this frame's camera (after this, project() answers for this frame)
    function prepare(st) {
      const c = st.cam;
      const cp = Math.cos(c.pitch);
      const eye = c.eye || [c.target[0] + c.dist * Math.sin(c.yaw) * cp, c.target[1] + c.dist * Math.sin(c.pitch), c.target[2] + c.dist * Math.cos(c.yaw) * cp];
      VP = mul(perspective(FOV, width / height, 0.1, 120), lookAt(eye, c.target, c.roll || 0));
      for (let col = 0; col < 4; col++) {
        VP[col * 4] += st.ox * VP[col * 4 + 3];
        VP[col * 4 + 1] += st.oy * VP[col * 4 + 3];
      }
    }
    function render(st) {
      const c = st.cam;
      prepare(st);
      const fogNear = c.dist - 1.5;
      const fogK = 0.13;
      const uPx = height / 2 / Math.tan(FOV / 2);
      const focus = depthOf(st.focus);
      const blurPx = 9;
      const dof = (P) => {
        gl.uniform1f(P.u.uFocus, focus);
        gl.uniform1f(P.u.uAperture, st.aperture);
        gl.uniform1f(P.u.uBlurPx, blurPx);
      };

      bindTarget(sceneT);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);

      // stars and sparks
      gl.useProgram(P_POINT.p);
      gl.uniformMatrix4fv(P_POINT.u.uVP, false, VP);
      gl.uniform1f(P_POINT.u.uP, st.p);
      gl.uniform1f(P_POINT.u.uR, st.R);
      gl.uniform1f(P_POINT.u.uTime, st.sec);
      gl.uniform1f(P_POINT.u.uPx, uPx);
      dof(P_POINT);
      gl.uniform1f(P_POINT.u.uGain, 1.0);
      gl.bindVertexArray(M.stars.vao);
      gl.drawArrays(gl.POINTS, 0, M.stars.count);
      gl.uniform1f(P_POINT.u.uGain, 1.0);
      gl.bindVertexArray(M.sparks.vao);
      gl.drawArrays(gl.POINTS, 0, M.sparks.count);

      // bare rings + day ticks
      gl.useProgram(P_FLAT.p);
      gl.uniformMatrix4fv(P_FLAT.u.uVP, false, VP);
      gl.uniform2f(P_FLAT.u.uHalfRes, width / 2, height / 2);
      gl.uniform1f(P_FLAT.u.uFogNear, fogNear);
      gl.uniform1f(P_FLAT.u.uFogK, fogK);
      gl.uniform1f(P_FLAT.u.uWidth, 2.0);
      dof(P_FLAT);
      M.scaffolds.forEach((sc, k) => {
        const g = st.linkGain[k] || 0;
        if (g <= 0.002 || !sc.segs) return;
        const h = st.hoops.find((x) => x.k === k);
        gl.uniform1f(P_FLAT.u.uGain, g);
        gl.uniform1f(P_FLAT.u.uSweep, st.sweep ? st.sweep[k] : 2);
        gl.uniform1f(P_FLAT.u.uHead, h && h.gain > 0.01 ? h.f : -9);
        drawRibbon(sc);
      });

      // the forge: hoops around the tube where the story is right now
      const hs = [];
      const pt = [0, 0, 0];
      const pt2 = [0, 0, 0];
      for (const h of st.hoops) {
        if (h.gain <= 0.002) continue;
        const u = angleOf(h.f);
        for (let ring = 0; ring < 2; ring++) {
          const rr = RM * (ring ? 1.78 : 1.55);
          const g = h.gain * (ring ? 0.5 : 2.2);
          const col = ring ? h.color : [1, 1, 1];
          for (let j = 0; j < 56; j++) {
            linkPoint(h.k, u, rr, (j / 56) * TAU, pt);
            linkPoint(h.k, u, rr, ((j + 1) / 56) * TAU, pt2);
            flatSeg(hs, pt, pt2, col[0] * g, col[1] * g, col[2] * g, -9);
          }
        }
      }
      if (hs.length && hs.length <= hoopData.length) {
        hoopData.set(hs);
        gl.bindVertexArray(hoop.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, hoop.buf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, hoopData.subarray(0, hs.length));
        gl.uniform1f(P_FLAT.u.uGain, 1);
        gl.uniform1f(P_FLAT.u.uSweep, 2);
        gl.uniform1f(P_FLAT.u.uHead, -9);
        gl.uniform1f(P_FLAT.u.uWidth, 2.6);
        drawRibbon(hoop, hs.length / 40);
      }

      // the threads
      gl.useProgram(P_THREAD.p);
      const U = P_THREAD.u;
      gl.uniformMatrix4fv(U.uVP, false, VP);
      gl.uniform2f(U.uHalfRes, width / 2, height / 2);
      gl.uniform1f(U.uP, st.p);
      gl.uniform1f(U.uR, st.R);
      gl.uniform1f(U.uTime, st.sec);
      gl.uniform1f(U.uPx, uPx);
      gl.uniform1f(U.uFogNear, fogNear);
      gl.uniform1f(U.uFogK, fogK);
      gl.uniform2f(U.uThick, st.thick ? st.thick[0] : 0.0034, st.thick ? st.thick[1] : 0.0044);
      gl.uniform1f(U.uMinPx, st.minPx || 1.35);
      dof(P_THREAD);
      const boost = new Float32Array(8);
      (st.linkBoost || []).forEach((v, k) => {
        if (k < 8) boost[k] = v;
      });
      gl.uniform1fv(U["uLinkBoost[0]"], boost);
      for (const B of M.bots) {
        gl.uniform3fv(U.uColBase, B.colors.base);
        gl.uniform3fv(U.uColTint1, B.colors.tint1);
        gl.uniform3fv(U.uColTint2, B.colors.tint2);
        gl.uniform3fv(U.uColWin, B.colors.win);
        gl.uniform3fv(U.uColLoss, B.colors.loss);
        gl.uniform1f(U.uBase, B.base * st.gain);
        gl.uniform1f(U.uTrade, B.trade * st.gain);
        // keep the light at the forge point about the same however busy the bot was
        gl.uniform1f(U.uFlashW, clamp(14 / Math.max(1, (B.rateW * 0.5) / st.R), 0.02, 0.9));
        gl.uniform1f(U.uFlashT, clamp(14 / Math.max(1, (B.rateT * 0.45) / st.R), 0.4, 5.0));
        const hot = st.hot && st.hot.bi === B.bi ? st.hot : null;
        gl.uniform1f(U.uHotClose, hot ? Math.fround(hot.close) : -9);
        gl.uniform1f(U.uHotGain, hot ? hot.gain : 0);
        gl.uniform1f(U.uSpike, 0.22 * st.gain);
        // threads are stored in the order they are born: draw only those that exist by now
        const nW = upperBound(B.wBirth, st.p);
        if (nW) drawRibbon(B.watched, nW * (NPT - 1));
        const nT = upperBound(B.tBirth, st.p);
        if (nT) drawRibbon(B.trades, B.tCum[nT] * (NPT - 1));
        const nS = upperBound(B.sBirth, st.p);
        if (nS) drawRibbon(B.spikes, nS);
      }

      // ---- post
      gl.disable(gl.BLEND);
      gl.bindVertexArray(postVao);
      gl.activeTexture(gl.TEXTURE0);
      // bloom: down the chain...
      gl.useProgram(P_DOWN.p);
      gl.uniform1i(P_DOWN.u.uTex, 0);
      let src = sceneT;
      for (const lv of levels) {
        bindTarget(lv);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform2f(P_DOWN.u.uTexel, 1 / src.w, 1 / src.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        src = lv;
      }
      // ...the streak and the light shafts from a small level, before the levels are mixed...
      gl.useProgram(P_STREAK.p);
      gl.uniform1i(P_STREAK.u.uTex, 0);
      bindTarget(streakT);
      gl.bindTexture(gl.TEXTURE_2D, levels[2].tex);
      gl.uniform2f(P_STREAK.u.uTexel, 1 / levels[2].w, 1 / levels[2].h);
      gl.uniform1f(P_STREAK.u.uThresh, hdr ? 1.1 : 0.55);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const rays = st.rays || { point: [0, 0, 0], gain: 0 };
      const rc = project(rays.point[0], rays.point[1], rays.point[2]);
      gl.useProgram(P_RAYS.p);
      gl.uniform1i(P_RAYS.u.uTex, 0);
      bindTarget(raysT);
      gl.uniform2f(P_RAYS.u.uCenter, rc.x / width, 1 - rc.y / height);
      gl.uniform1f(P_RAYS.u.uThresh, hdr ? 0.6 : 0.3);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // nebula + streak + shafts, mixed into one small glow texture
      gl.useProgram(P_GLOW.p);
      bindTarget(glowT);
      gl.bindTexture(gl.TEXTURE_2D, streakT.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, raysT.tex);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(P_GLOW.u.uStreak, 0);
      gl.uniform1i(P_GLOW.u.uRays, 1);
      gl.uniform1f(P_GLOW.u.uStreakK, 0.45);
      gl.uniform1f(P_GLOW.u.uRaysK, 0.3 * rays.gain);
      gl.uniform1f(P_GLOW.u.uTime, st.sec);
      gl.uniform1f(P_GLOW.u.uYaw, c.yaw);
      gl.uniform1f(P_GLOW.u.uNebula, 0.07);
      gl.uniform2f(P_GLOW.u.uAnchor, st.ox * 0.5 + 0.5, st.oy * 0.5 + 0.5);
      gl.uniform3f(P_GLOW.u.uNebA, 0.4, 0.22, 0.5);
      gl.uniform3f(P_GLOW.u.uNebB, 0.08, 0.3, 0.6);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // ...and back up, adding each wider glow onto the next sharper one
      gl.useProgram(P_UP.p);
      gl.uniform1i(P_UP.u.uTex, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = levels.length - 1; i > 0; i--) {
        bindTarget(levels[i - 1]);
        gl.bindTexture(gl.TEXTURE_2D, levels[i].tex);
        gl.uniform2f(P_UP.u.uTexel, 1 / levels[i].w, 1 / levels[i].h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);
      // final: scene + glow + streak + shafts + nebula, tone mapped and graded, to the canvas
      bindTarget(null);
      gl.useProgram(P_FINAL.p);
      const F = P_FINAL.u;
      [sceneT.tex, levels[0].tex, glowT.tex, levels[1].tex].forEach((tex, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, tex);
      });
      gl.uniform1i(F.uScene, 0);
      gl.uniform1i(F.uBloom, 1);
      gl.uniform1i(F.uGlow, 2);
      gl.uniform1i(F.uBlur, 3);
      const panels = (st.panels || []).slice(0, 14);
      const rect = new Float32Array(56);
      const pa = new Float32Array(14);
      panels.forEach((g, i) => {
        rect.set([g.x, g.y, g.w, g.h], i * 4);
        pa[i] = g.a;
      });
      gl.uniform4fv(F["uPanel[0]"], rect);
      gl.uniform1fv(F["uPanelA[0]"], pa);
      gl.uniform1i(F.uPanelN, panels.length);
      gl.uniform2f(F.uRes, width, height);
      gl.uniform1f(F.uExposure, (hdr ? 1.0 : 1.6) * (st.exposure || 1));
      gl.uniform1f(F.uBloomK, 0.13);
      const mask = Array.isArray(st.mask) ? st.mask : [st.mask || 0, st.mask || 0];
      gl.uniform2f(F.uMask, mask[0], mask[1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(null);
    }

    // world point -> pixel in this canvas (after the last render)
    function project(x, y, z) {
      const w = VP[3] * x + VP[7] * y + VP[11] * z + VP[15];
      const nx = (VP[0] * x + VP[4] * y + VP[8] * z + VP[12]) / w;
      const ny = (VP[1] * x + VP[5] * y + VP[9] * z + VP[13]) / w;
      return { x: (nx * 0.5 + 0.5) * width, y: (1 - (ny * 0.5 + 0.5)) * height, w };
    }

    return {
      canvas,
      hdr,
      build,
      prepare,
      render,
      project,
      // world position of a trade's thread / a watched coin's thread / the forge point
      tradeAnchor: (bi, ti) => M.bots[bi].tradeAnchor.subarray(ti * 3, ti * 3 + 3),
      lineAnchor: (bi, li) => M.bots[bi].lineAnchor.subarray(li * 3, li * 3 + 3),
      forgePoint: (k, f) => linkPoint(k, angleOf(f), 0, 0, [0, 0, 0]),
      // a point beside the ring at moment f of link k: r tube radii out from the core, v around the tube (0 = outward)
      rimPoint: (k, f, r, v = 0) => linkPoint(k, angleOf(f), RM * r, v, [0, 0, 0]),
      pxPerUnit: (dist) => height / 2 / Math.tan(FOV / 2) / dist,
    };
  }

  return { create, RM, LINK_GAP, FOV };
})();
