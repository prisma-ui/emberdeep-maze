// Emberdeep — Lantern of the Sunken Maze
// Carry a lantern through a drowned temple. The golden gate is marked from
// the first step, but it stays barred until every sun-seal is gathered.
// Shadow wardens hunt by shortest path; being caught costs ten seconds.
// Canvas shapes only: zero assets, zero network, synthesized sound.

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const params = new URLSearchParams(location.search);
const shotMode = params.get("shot") || "";
const baseSeed = (parseInt(params.get("seed") || "7", 10) || 7) >>> 0;

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener("resize", resize); resize();

// ---------- seeded rng ----------
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash2 = (x, y, s) => {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ---------- depths ----------
const DEPTHS = [
  { name: "I · The Flooded Steps", cols: 15, rows: 11, seals: 3, wardens: 1, wardenSpeed: 2.05, par: 55, loops: 6 },
  { name: "II · Hall of Echoes", cols: 19, rows: 13, seals: 4, wardens: 1, wardenSpeed: 2.35, par: 80, loops: 9 },
  { name: "III · The Drowned Choir", cols: 23, rows: 15, seals: 5, wardens: 2, wardenSpeed: 2.5, par: 110, loops: 12 },
  { name: "IV · Vault of Teeth", cols: 27, rows: 17, seals: 6, wardens: 2, wardenSpeed: 2.75, par: 140, loops: 15 },
  { name: "V · Heart of the Deep", cols: 31, rows: 19, seals: 7, wardens: 3, wardenSpeed: 2.95, par: 175, loops: 18 },
];
function depthCfg(d) {
  if (d <= DEPTHS.length) return DEPTHS[d - 1];
  const k = d - DEPTHS.length;
  return {
    name: "Endless · Depth " + d, cols: 31 + k * 2, rows: 19 + k,
    seals: 7 + k, wardens: Math.min(5, 3 + Math.floor(k / 2)),
    wardenSpeed: 2.95 + k * 0.08, par: 175 + k * 30, loops: 18 + k * 2,
  };
}

// ---------- maze ----------
const DIRS = [
  { dx: 0, dy: -1, bit: 1, opp: 4 }, { dx: 1, dy: 0, bit: 2, opp: 8 },
  { dx: 0, dy: 1, bit: 4, opp: 1 }, { dx: -1, dy: 0, bit: 8, opp: 2 },
];
function genMaze(cols, rows, rng, loops) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const seen = new Uint8Array(cols * rows);
  const stack = [[0, 0]]; seen[0] = 1;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const opts = [];
    for (const d of DIRS) {
      const nx = cx + d.dx, ny = cy + d.dy;
      if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny * cols + nx]) opts.push([d, nx, ny]);
    }
    if (!opts.length) { stack.pop(); continue; }
    const [d, nx, ny] = opts[Math.floor(rng() * opts.length)];
    walls[cy * cols + cx] &= ~d.bit;
    walls[ny * cols + nx] &= ~d.opp;
    seen[ny * cols + nx] = 1;
    stack.push([nx, ny]);
  }
  // knock out extra walls so chases have escape loops, not only dead ends
  for (let i = 0; i < loops; i++) {
    const x = 1 + Math.floor(rng() * (cols - 2));
    const y = 1 + Math.floor(rng() * (rows - 2));
    const d = DIRS[Math.floor(rng() * 4)];
    const nx = x + d.dx, ny = y + d.dy;
    if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) {
      walls[y * cols + x] &= ~d.bit;
      walls[ny * cols + nx] &= ~d.opp;
    }
  }
  return walls;
}
function bfs(walls, cols, rows, sx, sy) {
  const dist = new Int32Array(cols * rows).fill(-1);
  const prev = new Int32Array(cols * rows).fill(-1);
  const q = [sy * cols + sx]; dist[q[0]] = 0;
  for (let head = 0; head < q.length; head++) {
    const cur = q[head], cx = cur % cols, cy = (cur / cols) | 0;
    for (const d of DIRS) {
      if (walls[cur] & d.bit) continue;
      const nx = cx + d.dx, ny = cy + d.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const ni = ny * cols + nx;
      if (dist[ni] === -1) { dist[ni] = dist[cur] + 1; prev[ni] = cur; q.push(ni); }
    }
  }
  return { dist, prev };
}
function pathTo(prev, cols, sx, sy, tx, ty) {
  const path = []; let cur = ty * cols + tx;
  const start = sy * cols + sx;
  if (cur !== start && prev[cur] === -1) return path;
  while (cur !== start && cur !== -1) { path.push(cur); cur = prev[cur]; }
  path.reverse();
  return path.map((i) => ({ x: i % cols, y: (i / cols) | 0 }));
}

// ---------- audio (synthesized, no files) ----------
let audio = null, muted = false;
function ensureAudio() {
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; } }
  if (audio && audio.state === "suspended") audio.resume();
}
function tone(freq, dur, type, gain, slideTo, delay) {
  if (!audio || muted) return;
  const t0 = audio.currentTime + (delay || 0);
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type || "sine"; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(gain || 0.08, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
const sfx = {
  step() { tone(180 + Math.random() * 60, 0.05, "triangle", 0.012); },
  seal(n) { tone(523 * Math.pow(1.122, n), 0.35, "sine", 0.09); tone(784 * Math.pow(1.122, n), 0.5, "sine", 0.06, null, 0.07); },
  caught() { tone(220, 0.5, "sawtooth", 0.07, 55); tone(110, 0.6, "triangle", 0.09, 40, 0.05); },
  dash() { tone(300, 0.18, "sine", 0.04, 720); },
  gate() { [392, 523, 659, 784].forEach((f, i) => tone(f, 0.6, "sine", 0.08, null, i * 0.11)); },
  barred() { tone(140, 0.22, "square", 0.045, 90); },
  clear() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.7, "triangle", 0.085, null, i * 0.12)); },
  warn() { tone(880, 0.09, "sine", 0.03); },
};

// ---------- game state ----------
const TILE = 58;
let state = "title"; // title | play | pause | cleared
let depth = 1, cfg = null, walls = null, cols = 0, rows = 0, seed = baseSeed;
let player, wardens, seals, gate, shrine, explored, exploredCount;
let elapsed, penalty, moves, catches, stamina, dashing, shake, flash, banner, bannerT;
let particles = [], floaters = [], cam = { x: 0, y: 0 }, stars = 0, totalStars = 0, clearedAt = 0;
let keys = {}, mouse = { x: 0, y: 0, down: false }, lastWarn = 0, gateAnnounced = false;
let bestTimes = {};
try { bestTimes = JSON.parse(localStorage.getItem("emberdeep-best") || "{}"); } catch (e) { bestTimes = {}; }

function newRun(d) {
  depth = d; cfg = depthCfg(d);
  seed = (baseSeed + d * 7919) >>> 0;
  const rng = mulberry(seed);
  cols = cfg.cols; rows = cfg.rows;
  walls = genMaze(cols, rows, rng, cfg.loops);
  shrine = { x: 0, y: rows - 1 };
  gate = { x: cols - 1, y: 0 };
  const fromShrine = bfs(walls, cols, rows, shrine.x, shrine.y).dist;
  // seals: far from shrine, spread apart, prefer dead ends
  const cand = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x;
    if ((x === shrine.x && y === shrine.y) || (x === gate.x && y === gate.y)) continue;
    const deg = 4 - [1, 2, 4, 8].filter((b) => walls[i] & b).length;
    cand.push({ x, y, d: fromShrine[i], dead: deg === 1 ? 14 : 0, jitter: rng() * 18 });
  }
  cand.sort((a, b) => (b.d + b.dead + b.jitter) - (a.d + a.dead + a.jitter));
  seals = [];
  for (const c of cand) {
    if (seals.length >= cfg.seals) break;
    if (seals.every((s) => Math.abs(s.x - c.x) + Math.abs(s.y - c.y) >= 5)) seals.push({ x: c.x, y: c.y, got: false, phase: rng() * 6.28 });
  }
  while (seals.length < cfg.seals && cand.length) {
    const c = cand.shift();
    if (!seals.some((s) => s.x === c.x && s.y === c.y)) seals.push({ x: c.x, y: c.y, got: false, phase: rng() * 6.28 });
  }
  player = { x: shrine.x, y: shrine.y, px: shrine.x, py: shrine.y, tx: shrine.x, ty: shrine.y, moving: false, face: 1, invuln: 0, bob: 0 };
  wardens = [];
  const far = cand.filter((c) => c.d > (cols + rows) * 0.55);
  for (let i = 0; i < cfg.wardens; i++) {
    const spot = far[Math.floor((i + 0.5) * far.length / cfg.wardens)] || { x: cols - 1, y: rows - 1 };
    wardens.push({ x: spot.x, y: spot.y, px: spot.x, py: spot.y, tx: spot.x, ty: spot.y, path: [], repath: i * 0.2, phase: rng() * 6.28 });
  }
  explored = new Uint8Array(cols * rows); exploredCount = 0;
  elapsed = 0; penalty = 0; moves = 0; catches = 0;
  stamina = 1; dashing = false; shake = 0; flash = 0;
  particles = []; floaters = []; gateAnnounced = false;
  reveal(shrine.x, shrine.y);
  cam.x = player.px; cam.y = player.py;
  banner = cfg.name; bannerT = 2.4;
  announce(cfg.name + ". Gather " + cfg.seals + " sun-seals, then reach the golden gate.");
}
function reveal(cx, cy, radius) {
  const r = radius || 4;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
    if (Math.abs(x - cx) + Math.abs(y - cy) > r) continue;
    const i = y * cols + x;
    if (!explored[i]) { explored[i] = 1; exploredCount++; }
  }
}
function announce(msg) { statusEl.textContent = msg; }
function sealsGot() { return seals.filter((s) => s.got).length; }
function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ":" + (s < 10 ? "0" : "") + s.toFixed(1);
}

// ---------- input ----------
window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
  keys[k] = true; ensureAudio();
  if (k === "m") { muted = !muted; floater(player.px, player.py - 1, muted ? "muted" : "sound on", "#cfe8ff"); }
  if (state === "title" && (k === "enter" || k === " ")) startPlay();
  else if (state === "play" && (k === "p" || k === "escape")) state = "pause";
  else if (state === "pause" && (k === "p" || k === "escape" || k === "enter")) state = "play";
  else if (state === "cleared" && (k === "enter" || k === " ")) { newRun(depth + 1); state = "play"; }
  if ((state === "play" || state === "pause") && k === "r") { newRun(depth); state = "play"; }
});
window.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener("pointerdown", (e) => {
  ensureAudio(); mouse.x = e.clientX; mouse.y = e.clientY; mouse.down = true;
  if (state === "title") startPlay();
  else if (state === "pause") state = "play";
  else if (state === "cleared") { newRun(depth + 1); state = "play"; }
});
canvas.addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
window.addEventListener("pointerup", () => { mouse.down = false; });
function startPlay() { if (state === "title") { newRun(depth); state = "play"; } }

function wantedDir() {
  let dx = 0, dy = 0;
  if (keys["a"] || keys["arrowleft"]) dx -= 1;
  if (keys["d"] || keys["arrowright"]) dx += 1;
  if (keys["w"] || keys["arrowup"]) dy -= 1;
  if (keys["s"] || keys["arrowdown"]) dy += 1;
  if (dx && dy) { if (Math.abs(player.px - player.x) > Math.abs(player.py - player.y)) dy = 0; else dx = 0; }
  if (!dx && !dy && mouse.down) {
    const sx = W / 2 + (player.px - cam.x) * TILE;
    const sy = H / 2 + (player.py - cam.y) * TILE;
    const mx = mouse.x - sx, my = mouse.y - sy;
    if (Math.hypot(mx, my) > 26) {
      if (Math.abs(mx) > Math.abs(my)) dx = Math.sign(mx); else dy = Math.sign(my);
    }
  }
  return { dx, dy };
}

// ---------- fx ----------
function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = (0.4 + Math.random()) * (speed || 2.2);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.6, life: 0.7 + Math.random() * 0.7, t: 0, color, r: 2 + Math.random() * 3 });
  }
}
function floater(x, y, text, color) { floaters.push({ x, y, text, color: color || "#ffe9a8", t: 0 }); }

// ---------- update ----------
function tryStep(ent, dx, dy) {
  const i = ent.y * cols + ent.x;
  const d = DIRS.find((dd) => dd.dx === dx && dd.dy === dy);
  if (!d || (walls[i] & d.bit)) return false;
  ent.tx = ent.x + dx; ent.ty = ent.y + dy; ent.moving = true;
  return true;
}
function update(dt, now) {
  bannerT = Math.max(0, bannerT - dt);
  shake = Math.max(0, shake - dt * 2.4);
  flash = Math.max(0, flash - dt * 1.8);
  for (const p of particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 2.2 * dt; }
  particles = particles.filter((p) => p.t < p.life);
  for (const f of floaters) { f.t += dt; f.y -= dt * 0.55; }
  floaters = floaters.filter((f) => f.t < 1.6);
  if (state !== "play") return;
  if (shotMode) return; // staged screenshot: hold the composed moment still
  elapsed += dt;
  player.invuln = Math.max(0, player.invuln - dt);

  const wantDash = keys["shift"] || keys[" "];
  dashing = wantDash && stamina > 0.02 && player.moving;
  if (dashing) { stamina = Math.max(0, stamina - dt * 0.55); if (Math.random() < 0.5) burst(player.px, player.py, "#ffb347", 1, 0.7); }
  else stamina = Math.min(1, stamina + dt * 0.34);

  if (!player.moving) {
    const { dx, dy } = wantedDir();
    if ((dx || dy) && tryStep(player, dx, dy)) { player.face = dx || player.face; if (dashing) sfx.dash(); }
    else if (dx || dy) { // slide along wall: try the other axis toward mouse
      const alt = dx ? { dx: 0, dy: Math.sign(mouse.y - H / 2) } : { dx: Math.sign(mouse.x - W / 2), dy: 0 };
      if (mouse.down && (alt.dx || alt.dy)) tryStep(player, alt.dx, alt.dy);
    }
  }
  if (player.moving) {
    const speed = dashing ? 8.6 : 5.4;
    const dx = player.tx - player.px, dy = player.ty - player.py;
    const dist = Math.hypot(dx, dy), step = speed * dt;
    player.bob += dt * (dashing ? 16 : 11);
    if (step >= dist) {
      player.px = player.tx; player.py = player.ty;
      player.x = player.tx; player.y = player.ty; player.moving = false;
      moves++; sfx.step(); reveal(player.x, player.y);
      onEnterCell();
      // keep flowing if a direction is held
      const { dx: ndx, dy: ndy } = wantedDir();
      if ((ndx || ndy) && tryStep(player, ndx, ndy)) player.face = ndx || player.face;
    } else { player.px += (dx / dist) * step; player.py += (dy / dist) * step; }
  }

  for (const w of wardens) {
    w.repath -= dt;
    if (!w.moving || w.repath <= 0) {
      const { prev } = bfs(walls, cols, rows, w.x, w.y);
      w.path = pathTo(prev, cols, w.x, w.y, player.x, player.y);
      w.repath = 0.45;
    }
    if (!w.moving && w.path.length) {
      const nxt = w.path.shift();
      if (Math.abs(nxt.x - w.x) + Math.abs(nxt.y - w.y) === 1) { w.tx = nxt.x; w.ty = nxt.y; w.moving = true; }
    }
    if (w.moving) {
      const dx = w.tx - w.px, dy = w.ty - w.py, dist = Math.hypot(dx, dy);
      const step = cfg.wardenSpeed * dt;
      if (step >= dist) { w.px = w.tx; w.py = w.ty; w.x = w.tx; w.y = w.ty; w.moving = false; }
      else { w.px += (dx / dist) * step; w.py += (dy / dist) * step; }
    }
    const pd = Math.hypot(w.px - player.px, w.py - player.py);
    if (pd < 2.6 && now - lastWarn > 1.1 && player.invuln <= 0) { sfx.warn(); lastWarn = now; }
    if (pd < 0.42 && player.invuln <= 0) caught();
  }
  cam.x += (player.px - cam.x) * Math.min(1, dt * 7);
  cam.y += (player.py - cam.y) * Math.min(1, dt * 7);
  clampCam();
}
function onEnterCell() {
  for (const s of seals) {
    if (!s.got && s.x === player.x && s.y === player.y) {
      s.got = true; const n = sealsGot();
      burst(s.x, s.y, "#ffd34d", 26, 2.6); burst(s.x, s.y, "#fff3c4", 12, 1.6);
      floater(s.x, s.y - 0.7, "Sun-seal " + n + " / " + seals.length, "#ffd34d");
      sfx.seal(n); shake = Math.max(shake, 0.18);
      announce("Sun-seal " + n + " of " + seals.length + " gathered.");
      if (n === seals.length) {
        banner = "The golden gate is open!"; bannerT = 2.6; gateAnnounced = true;
        sfx.gate(); announce("All sun-seals gathered. The golden gate is open.");
      }
    }
  }
  if (player.x === gate.x && player.y === gate.y) {
    if (sealsGot() === seals.length) clearDepth();
    else {
      sfx.barred(); shake = Math.max(shake, 0.3);
      floater(gate.x, gate.y - 0.8, "Barred — " + (seals.length - sealsGot()) + " seal(s) remain", "#ffb0a0");
      announce("The gate is barred. " + (seals.length - sealsGot()) + " sun-seals remain.");
    }
  }
}
function caught() {
  catches++; penalty += 10; shake = 0.85; flash = 0.8; sfx.caught();
  burst(player.px, player.py, "#8fd8ff", 30, 3);
  floater(shrine.x, shrine.y - 0.9, "Caught! +10s", "#ff9d8a");
  announce("Caught by a shadow warden. Back to the shrine, plus ten seconds.");
  player.x = shrine.x; player.y = shrine.y; player.px = shrine.x; player.py = shrine.y;
  player.tx = shrine.x; player.ty = shrine.y; player.moving = false; player.invuln = 2.2;
  cam.x = player.px; cam.y = player.py;
  for (const w of wardens) { w.path = []; w.repath = 0.6; }
}
function clearDepth() {
  const total = elapsed + penalty;
  stars = total <= cfg.par ? 3 : total <= cfg.par * 1.6 ? 2 : 1;
  totalStars += stars; state = "cleared"; clearedAt = performance.now() / 1000; sfx.clear();
  burst(gate.x, gate.y, "#ffd34d", 70, 3.6); burst(gate.x, gate.y, "#7ef0c9", 40, 2.6);
  const key = "d" + depth;
  if (!bestTimes[key] || total < bestTimes[key]) {
    bestTimes[key] = Math.round(total * 10) / 10;
    try { localStorage.setItem("emberdeep-best", JSON.stringify(bestTimes)); } catch (e) { /* private mode */ }
  }
  announce("Depth cleared in " + fmtTime(total) + " with " + stars + " stars.");
}

// ---------- drawing ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
// Keep the maze filling the screen: never let the camera drift so far
// past an edge that half the view is empty water.
function clampCam() {
  const hw = W / TILE / 2 - 1.2, hh = H / TILE / 2 - 1.2;
  cam.x = cols - 1 <= hw * 2 ? (cols - 1) / 2 : Math.max(hw, Math.min(cols - 1 - hw, cam.x));
  cam.y = rows - 1 <= hh * 2 ? (rows - 1) / 2 : Math.max(hh, Math.min(rows - 1 - hh, cam.y));
}
function cellXY(cx, cy) {
  return [W / 2 + (cx - cam.x) * TILE, H / 2 + (cy - cam.y) * TILE];
}
function draw(now) {
  clampCam();
  const shx = shake ? (Math.random() - 0.5) * shake * 14 : 0;
  const shy = shake ? (Math.random() - 0.5) * shake * 14 : 0;
  ctx.save(); ctx.translate(shx, shy);
  // deep water backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0a1a26"); bg.addColorStop(0.55, "#071420"); bg.addColorStop(1, "#040b12");
  ctx.fillStyle = bg; ctx.fillRect(-20, -20, W + 40, H + 40);

  const x0 = Math.max(0, Math.floor(cam.x - W / TILE / 2 - 1));
  const x1 = Math.min(cols - 1, Math.ceil(cam.x + W / TILE / 2 + 1));
  const y0 = Math.max(0, Math.floor(cam.y - H / TILE / 2 - 1));
  const y1 = Math.min(rows - 1, Math.ceil(cam.y + H / TILE / 2 + 1));

  // floor: drowned flagstones with puddle glints
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const [sx, sy] = cellXY(x, y);
    const h = hash2(x, y, seed);
    const seen = explored[y * cols + x];
    ctx.fillStyle = seen ? (h > 0.5 ? "#1f4254" : "#1a3a4b") : "#102635";
    ctx.fillRect(sx - TILE / 2, sy - TILE / 2, TILE, TILE);
    if (seen) {
      ctx.strokeStyle = "rgba(120,190,205,0.10)"; ctx.lineWidth = 1;
      ctx.strokeRect(sx - TILE / 2 + 3, sy - TILE / 2 + 3, TILE - 6, TILE - 6);
      if (h > 0.72) { // puddle
        ctx.fillStyle = "rgba(110,200,230," + (0.10 + 0.05 * Math.sin(now * 2 + h * 20)) + ")";
        ctx.beginPath(); ctx.ellipse(sx + (h - 0.8) * 40, sy + 8, 13, 5, 0, 0, 6.283); ctx.fill();
      }
      if (h < 0.16) { // moss flecks
        ctx.fillStyle = "rgba(74,160,110,0.35)";
        ctx.beginPath(); ctx.arc(sx - 14 + h * 90, sy - 12, 3.2, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.arc(sx + 10, sy + 14 - h * 60, 2.4, 0, 6.283); ctx.fill();
      }
    }
  }
  // shrine
  drawShrine(now);
  // seals
  for (const s of seals) if (!s.got && explored[s.y * cols + s.x]) drawSeal(s, now);
  // gate
  drawGate(now);
  // walls: chunky stone blocks with lit top edge
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const [sx, sy] = cellXY(x, y);
    const wbits = walls[y * cols + x], t = 11;
    ctx.fillStyle = "#3d5c74";
    if (wbits & 1) ctx.fillRect(sx - TILE / 2, sy - TILE / 2, TILE, t);
    if (wbits & 4) ctx.fillRect(sx - TILE / 2, sy + TILE / 2 - t, TILE, t);
    if (wbits & 8) ctx.fillRect(sx - TILE / 2, sy - TILE / 2, t, TILE);
    if (wbits & 2) ctx.fillRect(sx + TILE / 2 - t, sy - TILE / 2, t, TILE);
    ctx.fillStyle = "rgba(190,225,240,0.20)";
    if (wbits & 1) ctx.fillRect(sx - TILE / 2, sy - TILE / 2, TILE, 3);
    if (wbits & 8) ctx.fillRect(sx - TILE / 2, sy - TILE / 2, 3, TILE);
    // corner pillars where walls meet
    ctx.fillStyle = "#38536c";
    for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.fillRect(sx + cx * TILE / 2 - 6, sy + cy * TILE / 2 - 6, 12, 12);
    }
    ctx.fillStyle = "rgba(255,214,140,0.5)";
    if (hash2(x, y, seed + 9) > 0.86) ctx.fillRect(sx - 2, sy - TILE / 2 + 3, 4, 4); // old gold inlay
  }
  // wardens then player
  for (const w of wardens) drawWarden(w, now);
  drawPlayer(now);
  // particles + floaters
  for (const p of particles) {
    const [sx, sy] = cellXY(p.x, p.y);
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(sx, sy, p.r, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "center"; ctx.font = "700 17px Georgia, serif";
  for (const f of floaters) {
    const [sx, sy] = cellXY(f.x, f.y);
    ctx.globalAlpha = Math.max(0, 1 - f.t / 1.6);
    ctx.fillStyle = "#04101a"; ctx.fillText(f.text, sx + 1, sy + 1);
    ctx.fillStyle = f.color; ctx.fillText(f.text, sx, sy);
  }
  ctx.globalAlpha = 1;

  // lantern darkness: radial cut-out around the player
  const [px, py] = cellXY(player.px, player.py);
  const flick = 1 + Math.sin(now * 9) * 0.015 + Math.sin(now * 23) * 0.01;
  const dark = ctx.createRadialGradient(px, py, TILE * 1.1, px, py, TILE * 5.6 * flick);
  dark.addColorStop(0, "rgba(2,8,16,0)");
  dark.addColorStop(0.55, "rgba(2,8,16,0.26)");
  dark.addColorStop(1, "rgba(2,8,16,0.76)");
  ctx.fillStyle = dark; ctx.fillRect(-20, -20, W + 40, H + 40);
  const glow = ctx.createRadialGradient(px, py, 0, px, py, TILE * 2.6);
  glow.addColorStop(0, "rgba(255,190,90,0.20)"); glow.addColorStop(1, "rgba(255,190,90,0)");
  ctx.fillStyle = glow; ctx.fillRect(px - TILE * 3, py - TILE * 3, TILE * 6, TILE * 6);
  // gate beacon: a thread of gold light toward the marked exit
  const [gx, gy] = cellXY(gate.x, gate.y);
  const open = sealsGot() === seals.length;
  ctx.save();
  ctx.strokeStyle = open ? "rgba(255,211,77,0.5)" : "rgba(255,211,77,0.22)";
  ctx.lineWidth = 2; ctx.setLineDash([3, 9]); ctx.lineDashOffset = -now * 26;
  ctx.beginPath(); ctx.moveTo(px, py - 14); ctx.lineTo(gx, gy); ctx.stroke();
  ctx.restore();
  ctx.restore();

  if (flash > 0) { ctx.fillStyle = "rgba(140,220,255," + flash * 0.35 + ")"; ctx.fillRect(0, 0, W, H); }
  drawHUD(now);
  if (bannerT > 0 && state === "play") {
    ctx.globalAlpha = Math.min(1, bannerT);
    ctx.textAlign = "center"; ctx.font = "700 34px Georgia, serif";
    ctx.fillStyle = "#04101a"; ctx.fillText(banner, W / 2 + 2, 118);
    ctx.fillStyle = "#ffe9a8"; ctx.fillText(banner, W / 2, 116);
    ctx.globalAlpha = 1;
  }
  if (state === "title") drawTitle(now);
  if (state === "pause") drawOverlay("Paused", ["The lantern waits. The wardens do not — well, they do. Fair is fair.", "", "P / Esc / click — resume      R — restart depth      M — mute"]);
  if (state === "cleared") drawCleared(now);
}
function drawShrine(now) {
  const [sx, sy] = cellXY(shrine.x, shrine.y);
  ctx.save(); ctx.translate(sx, sy);
  ctx.strokeStyle = "rgba(126,240,201,0.75)"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, 17 + Math.sin(now * 2.4) * 1.6, 0, 6.283); ctx.stroke();
  ctx.fillStyle = "rgba(126,240,201,0.16)";
  ctx.beginPath(); ctx.arc(0, 0, 17, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#bff5df"; ctx.font = "700 15px Georgia, serif"; ctx.textAlign = "center";
  ctx.fillText("✦", 0, 5);
  ctx.restore();
}
function drawSeal(s, now) {
  const [sx, sy] = cellXY(s.x, s.y);
  const bobY = Math.sin(now * 2.6 + s.phase) * 3.5;
  ctx.save(); ctx.translate(sx, sy + bobY);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30);
  g.addColorStop(0, "rgba(255,211,77,0.5)"); g.addColorStop(1, "rgba(255,211,77,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 30, 0, 6.283); ctx.fill();
  ctx.rotate(now * 0.9 + s.phase);
  ctx.strokeStyle = "#ffd34d"; ctx.lineWidth = 3; ctx.lineCap = "round";
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
    ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16); ctx.stroke();
  }
  ctx.rotate(-(now * 0.9 + s.phase));
  ctx.fillStyle = "#ffe9a8"; ctx.beginPath(); ctx.arc(0, 0, 9, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#c47b12"; ctx.beginPath(); ctx.arc(0, 0, 4.6, 0, 6.283); ctx.fill();
  ctx.restore();
}
function drawGate(now) {
  const [sx, sy] = cellXY(gate.x, gate.y);
  const open = sealsGot() === seals.length;
  ctx.save(); ctx.translate(sx, sy);
  const pulse = 0.5 + 0.5 * Math.sin(now * 3);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 46);
  g.addColorStop(0, open ? "rgba(255,211,77," + (0.45 + pulse * 0.2) + ")" : "rgba(255,211,77,0.20)");
  g.addColorStop(1, "rgba(255,211,77,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 46, 0, 6.283); ctx.fill();
  // arch
  ctx.fillStyle = "#8a5a14"; ctx.fillRect(-19, -22, 7, 44); ctx.fillRect(12, -22, 7, 44);
  ctx.fillStyle = "#c47b12"; ctx.fillRect(-21, -27, 42, 8);
  ctx.fillStyle = open ? "#fff3c4" : "#3d2c10";
  ctx.fillRect(-12, -19, 24, 41);
  if (open) {
    ctx.fillStyle = "rgba(255,255,255," + (0.35 + pulse * 0.3) + ")";
    ctx.fillRect(-12, -19, 24, 41);
    for (let i = 0; i < 5; i++) {
      const yy = 18 - ((now * 26 + i * 11) % 40);
      ctx.fillStyle = "rgba(255,211,77,0.85)";
      ctx.beginPath(); ctx.arc(-8 + i * 4, yy, 1.8, 0, 6.283); ctx.fill();
    }
  } else {
    ctx.strokeStyle = "#ffd34d"; ctx.lineWidth = 3.4; ctx.lineCap = "round";
    for (const yy of [-12, -1, 10]) { ctx.beginPath(); ctx.moveTo(-13, yy); ctx.lineTo(13, yy); ctx.stroke(); }
    ctx.fillStyle = "#ffd34d"; ctx.beginPath(); ctx.arc(0, -1, 5, 0, 6.283); ctx.fill();
    ctx.fillStyle = "#3d2c10"; ctx.fillRect(-1.6, -3, 3.2, 6);
  }
  ctx.fillStyle = "#ffe9a8"; ctx.font = "700 13px Georgia, serif"; ctx.textAlign = "center";
  ctx.fillText(open ? "EXIT — OPEN" : "EXIT", 0, -34);
  ctx.restore();
}
function drawPlayer(now) {
  const [sx, sy] = cellXY(player.px, player.py);
  const bob = player.moving ? Math.abs(Math.sin(player.bob)) * 3 : Math.sin(now * 2.2) * 1.2;
  ctx.save(); ctx.translate(sx, sy);
  if (player.invuln > 0 && Math.floor(now * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath(); ctx.ellipse(0, 15, 13, 5, 0, 0, 6.283); ctx.fill();
  ctx.translate(0, -bob);
  // cloak
  ctx.fillStyle = "#b34724";
  ctx.beginPath(); ctx.moveTo(0, -16); ctx.quadraticCurveTo(13, -8, 11, 14);
  ctx.quadraticCurveTo(0, 19, -11, 14); ctx.quadraticCurveTo(-13, -8, 0, -16); ctx.fill();
  ctx.fillStyle = "#8f3719";
  ctx.beginPath(); ctx.moveTo(0, -16); ctx.quadraticCurveTo(13, -8, 11, 14);
  ctx.quadraticCurveTo(4, 16, 2, 0); ctx.quadraticCurveTo(2, -10, 0, -16); ctx.fill();
  // hood + face
  ctx.fillStyle = "#d95f2e"; ctx.beginPath(); ctx.arc(0, -13, 9.5, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#f2c79b"; ctx.beginPath(); ctx.arc(player.face * 2, -11.5, 6, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#2a1a10";
  ctx.beginPath(); ctx.arc(player.face * 2 - 2.4, -12, 1.15, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.arc(player.face * 2 + 2.4, -12, 1.15, 0, 6.283); ctx.fill();
  // lantern arm
  const lx = player.face * 15, ly = 2 + Math.sin(now * 5) * 1.6;
  ctx.strokeStyle = "#8f3719"; ctx.lineWidth = 4.6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(player.face * 6, -2); ctx.lineTo(lx, ly - 5); ctx.stroke();
  const lg = ctx.createRadialGradient(lx, ly + 3, 0, lx, ly + 3, 24);
  lg.addColorStop(0, "rgba(255,205,110,0.85)"); lg.addColorStop(1, "rgba(255,170,60,0)");
  ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(lx, ly + 3, 24, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#5a3a12"; ctx.fillRect(lx - 5, ly - 4, 10, 3);
  ctx.fillStyle = "#ffdf8e"; ctx.fillRect(lx - 4, ly - 1, 8, 9);
  ctx.fillStyle = "#fff7dd"; ctx.beginPath(); ctx.arc(lx, ly + 3.4, 2.6 + Math.sin(now * 11) * 0.5, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#5a3a12"; ctx.fillRect(lx - 5, ly + 8, 10, 3);
  ctx.restore();
}
function drawWarden(w, now) {
  const [sx, sy] = cellXY(w.px, w.py);
  const near = Math.hypot(w.px - player.px, w.py - player.py) < 3;
  ctx.save(); ctx.translate(sx, sy + Math.sin(now * 3 + w.phase) * 2.4);
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath(); ctx.ellipse(0, 17, 14, 5, 0, 0, 6.283); ctx.fill();
  // tattered shadow cloak
  ctx.fillStyle = "rgba(10,14,34,0.94)";
  ctx.beginPath(); ctx.moveTo(0, -21);
  ctx.quadraticCurveTo(15, -14, 13, 10);
  for (let i = 0; i < 5; i++) {
    const xx = 13 - i * 6.5;
    ctx.lineTo(xx - 3, 16 + Math.sin(now * 6 + w.phase + i) * 3);
    ctx.lineTo(xx - 6.5, 9);
  }
  ctx.quadraticCurveTo(-15, -14, 0, -21); ctx.fill();
  ctx.strokeStyle = near ? "rgba(255,90,90,0.8)" : "rgba(120,150,255,0.45)";
  ctx.lineWidth = 1.8; ctx.stroke();
  // hood void + eyes
  ctx.fillStyle = "#04060f"; ctx.beginPath(); ctx.arc(0, -13, 8.6, 0, 6.283); ctx.fill();
  const look = Math.sign(player.px - w.px) || 1;
  ctx.fillStyle = near ? "#ff5a5a" : "#9fd8ff";
  ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.arc(look * 1.6 - 3, -13, 1.7, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.arc(look * 1.6 + 3, -13, 1.7, 0, 6.283); ctx.fill();
  ctx.shadowBlur = 0;
  // claw wisps
  ctx.strokeStyle = "rgba(16,22,48,0.9)"; ctx.lineWidth = 4; ctx.lineCap = "round";
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * 10, -2);
    ctx.quadraticCurveTo(s * 19, 3 + Math.sin(now * 4 + w.phase) * 2, s * 16, 11); ctx.stroke();
  }
  ctx.restore();
  if (near && state === "play") {
    ctx.fillStyle = "#ff8a7a"; ctx.font = "900 19px Georgia, serif"; ctx.textAlign = "center";
    ctx.fillText("!", sx, sy - 34 + Math.sin(now * 8) * 2);
  }
}

// ---------- HUD ----------
function drawHUD(now) {
  const pad = 16;
  ctx.textAlign = "left";
  // top-left panel: depth, timer, moves
  ctx.fillStyle = "rgba(4,16,26,0.72)"; rr(pad, pad, 252, 96, 12); ctx.fill();
  ctx.strokeStyle = "rgba(255,211,77,0.35)"; ctx.lineWidth = 1.4; rr(pad, pad, 252, 96, 12); ctx.stroke();
  ctx.fillStyle = "#ffe9a8"; ctx.font = "700 19px Georgia, serif";
  ctx.fillText("EMBERDEEP", pad + 14, pad + 27);
  ctx.fillStyle = "#9fd8e8"; ctx.font = "600 13.5px Georgia, serif";
  ctx.fillText(cfg.name, pad + 14, pad + 47);
  ctx.fillStyle = "#ffffff"; ctx.font = "700 24px 'Courier New', monospace";
  ctx.fillText(fmtTime(elapsed + penalty), pad + 14, pad + 79);
  ctx.fillStyle = "#cfe8ff"; ctx.font = "600 13px Georgia, serif";
  ctx.fillText("moves " + moves + (penalty ? "   +" + penalty + "s caught ×" + catches : ""), pad + 118, pad + 79);
  // seals row
  ctx.fillStyle = "rgba(4,16,26,0.72)"; rr(pad, pad + 106, 252, 46, 12); ctx.fill();
  ctx.strokeStyle = "rgba(255,211,77,0.35)"; rr(pad, pad + 106, 252, 46, 12); ctx.stroke();
  ctx.fillStyle = "#ffe9a8"; ctx.font = "700 14px Georgia, serif";
  ctx.fillText("SUN-SEALS", pad + 14, pad + 134);
  for (let i = 0; i < seals.length; i++) {
    const cx = pad + 108 + i * 24, cy = pad + 129;
    ctx.beginPath(); ctx.arc(cx, cy, 8.5, 0, 6.283);
    if (seals[i].got) { ctx.fillStyle = "#ffd34d"; ctx.fill(); ctx.fillStyle = "#7a4d08"; ctx.font = "900 11px Georgia, serif"; ctx.textAlign = "center"; ctx.fillText("✓", cx, cy + 4); ctx.textAlign = "left"; }
    else { ctx.strokeStyle = "rgba(255,211,77,0.55)"; ctx.lineWidth = 2; ctx.stroke(); }
  }
  // stamina
  ctx.fillStyle = "rgba(4,16,26,0.72)"; rr(pad, pad + 162, 252, 34, 10); ctx.fill();
  ctx.fillStyle = "#9fd8e8"; ctx.font = "700 12px Georgia, serif";
  ctx.fillText("DASH", pad + 14, pad + 184);
  ctx.fillStyle = "rgba(255,255,255,0.14)"; rr(pad + 58, pad + 172, 178, 11, 5); ctx.fill();
  ctx.fillStyle = dashing ? "#ffb347" : "#7ef0c9";
  if (stamina > 0.01) { rr(pad + 58, pad + 172, 178 * stamina, 11, 5); ctx.fill(); }
  // objective line
  const open = sealsGot() === seals.length;
  ctx.fillStyle = "rgba(4,16,26,0.66)"; rr(W / 2 - 250, pad, 500, 40, 20); ctx.fill();
  ctx.textAlign = "center"; ctx.font = "700 16.5px Georgia, serif";
  ctx.fillStyle = open ? "#ffd34d" : "#eaf6ff";
  ctx.fillText(open ? "☀  Gate open — run for the gold!" : "Gather every sun-seal (" + sealsGot() + "/" + seals.length + ") to unbar the gate", W / 2, pad + 26);
  // par / best
  ctx.font = "600 13px Georgia, serif"; ctx.fillStyle = "rgba(207,232,255,0.9)";
  const best = bestTimes["d" + depth];
  ctx.fillText("par " + fmtTime(cfg.par) + " for ★★★" + (best ? "   ·   best " + fmtTime(best) : ""), W / 2, pad + 62);
  drawMinimap(now);
  drawGateCompass(now);
  // controls footer
  ctx.font = "600 13px Georgia, serif"; ctx.fillStyle = "rgba(207,232,255,0.75)";
  ctx.fillText("WASD / arrows / hold mouse — move      Shift / Space — dash      P — pause      R — restart      M — mute" + (muted ? "  (muted)" : ""), W / 2, H - 16);
}
function drawMinimap(now) {
  const mw = 218, mh = Math.round(mw * rows / cols);
  const mx = W - mw - 16, my = 16;
  ctx.fillStyle = "rgba(4,16,26,0.78)"; rr(mx - 8, my - 8, mw + 16, mh + 42, 12); ctx.fill();
  ctx.strokeStyle = "rgba(159,216,232,0.4)"; ctx.lineWidth = 1.4; rr(mx - 8, my - 8, mw + 16, mh + 42, 12); ctx.stroke();
  const cw = mw / cols, ch = mh / rows;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!explored[y * cols + x]) continue;
    ctx.fillStyle = "rgba(46,90,110,0.85)";
    ctx.fillRect(mx + x * cw, my + y * ch, cw - 0.6, ch - 0.6);
  }
  // explored walls hint
  ctx.fillStyle = "rgba(160,210,230,0.5)";
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!explored[y * cols + x]) continue;
    const wb = walls[y * cols + x];
    if (wb & 1) ctx.fillRect(mx + x * cw, my + y * ch, cw, 1.4);
    if (wb & 8) ctx.fillRect(mx + x * cw, my + y * ch, 1.4, ch);
  }
  for (const s of seals) {
    if (s.got || !explored[s.y * cols + s.x]) continue;
    ctx.fillStyle = "#ffd34d";
    ctx.beginPath(); ctx.arc(mx + (s.x + 0.5) * cw, my + (s.y + 0.5) * ch, 3.4, 0, 6.283); ctx.fill();
  }
  // gate always marked
  ctx.fillStyle = sealsGot() === seals.length ? "#ffd34d" : "#c47b12";
  ctx.save(); ctx.translate(mx + (gate.x + 0.5) * cw, my + (gate.y + 0.5) * ch);
  ctx.rotate(Math.PI / 4); ctx.fillRect(-4.4, -4.4, 8.8, 8.8); ctx.restore();
  ctx.fillStyle = "#ffe9a8"; ctx.font = "700 10.5px Georgia, serif"; ctx.textAlign = "center";
  ctx.fillText("EXIT", mx + (gate.x + 0.5) * cw, my + gate.y * ch - 3);
  // wardens only when close (tension, not radar)
  for (const w of wardens) {
    if (Math.hypot(w.px - player.px, w.py - player.py) > 4.5) continue;
    ctx.fillStyle = "#ff5a5a";
    ctx.beginPath(); ctx.arc(mx + (w.px + 0.5) * cw, my + (w.py + 0.5) * ch, 3.6, 0, 6.283); ctx.fill();
  }
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(mx + (player.px + 0.5) * cw, my + (player.py + 0.5) * ch, 4 + Math.sin(now * 5) * 0.7, 0, 6.283); ctx.fill();
  ctx.strokeStyle = "#ffb347"; ctx.lineWidth = 2; ctx.stroke();
  const pct = Math.round(100 * exploredCount / (cols * rows));
  ctx.fillStyle = "#cfe8ff"; ctx.font = "700 13px Georgia, serif"; ctx.textAlign = "left";
  ctx.fillText("Map " + pct + "% explored", mx, my + mh + 24);
  ctx.fillStyle = "#8fb8c8"; ctx.font = "600 11.5px Georgia, serif";
  ctx.fillText("◆ exit · ● seal", mx + 118, my + mh + 24);
}

// Golden compass arrow pinned to the screen edge when the gate is off-view,
// so "exit marked from the start" holds even in the biggest depths.
function drawGateCompass(now) {
  if (state !== "play") return;
  const [gx, gy] = cellXY(gate.x, gate.y);
  if (gx > 40 && gx < W - 40 && gy > 40 && gy < H - 40) return;
  const cx = Math.max(46, Math.min(W - 46, gx));
  let cy = Math.max(86, Math.min(H - 56, gy));
  if (cx > W - 290 && cy < 260) cy = 262; // never hide under the minimap
  const ang = Math.atan2(gy - H / 2, gx - W / 2);
  const open = sealsGot() === seals.length;
  ctx.save(); ctx.translate(cx, cy);
  ctx.fillStyle = "rgba(4,16,26,0.8)";
  ctx.beginPath(); ctx.arc(0, 0, 24 + Math.sin(now * 4) * 1.6, 0, 6.283); ctx.fill();
  ctx.strokeStyle = open ? "#ffd34d" : "rgba(255,211,77,0.55)"; ctx.lineWidth = 2.2; ctx.stroke();
  ctx.rotate(ang);
  ctx.fillStyle = "#ffd34d";
  ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-7, -8); ctx.lineTo(-3, 0); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill();
  ctx.rotate(-ang);
  ctx.fillStyle = "#ffe9a8"; ctx.font = "700 10px Georgia, serif"; ctx.textAlign = "center";
  ctx.fillText("EXIT", 0, 36);
  ctx.restore();
}

// ---------- screens ----------
function drawOverlay(title, lines) {
  ctx.fillStyle = "rgba(3,10,18,0.68)"; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.font = "700 52px Georgia, serif"; ctx.fillStyle = "#ffe9a8";
  ctx.fillText(title, W / 2, H / 2 - 60);
  ctx.font = "600 18px Georgia, serif"; ctx.fillStyle = "#eaf6ff";
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 - 8 + i * 30));
}
function drawTitle(now) {
  ctx.fillStyle = "rgba(3,10,18,0.55)"; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  // little sun-seal emblem
  ctx.save(); ctx.translate(W / 2, H / 2 - 218);
  ctx.rotate(now * 0.5); ctx.strokeStyle = "#ffd34d"; ctx.lineWidth = 4; ctx.lineCap = "round";
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 20, Math.sin(a) * 20);
    ctx.lineTo(Math.cos(a) * 31, Math.sin(a) * 31); ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = "#ffe9a8"; ctx.beginPath(); ctx.arc(W / 2, H / 2 - 218, 16, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#c47b12"; ctx.beginPath(); ctx.arc(W / 2, H / 2 - 218, 8, 0, 6.283); ctx.fill();
  ctx.font = "700 76px Georgia, serif"; ctx.fillStyle = "#04101a";
  ctx.fillText("EMBERDEEP", W / 2 + 3, H / 2 - 128);
  ctx.fillStyle = "#ffe9a8"; ctx.fillText("EMBERDEEP", W / 2, H / 2 - 131);
  ctx.font = "italic 600 23px Georgia, serif"; ctx.fillStyle = "#9fd8e8";
  ctx.fillText("Lantern of the Sunken Maze", W / 2, H / 2 - 92);
  ctx.font = "600 18.5px Georgia, serif"; ctx.fillStyle = "#eaf6ff";
  const lines = [
    "The golden gate is marked from your first step — but barred.",
    "Gather every sun-seal ☀ hidden in the drowned temple,",
    "outrun the shadow wardens that hunt by the shortest path,",
    "and escape. Caught? Back to the shrine, +10 seconds.",
  ];
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 - 44 + i * 29));
  const pulse = 0.72 + 0.28 * Math.sin(now * 4);
  ctx.globalAlpha = pulse;
  ctx.font = "700 25px Georgia, serif"; ctx.fillStyle = "#ffd34d";
  ctx.fillText("▶  Click or press Enter to descend", W / 2, H / 2 + 112);
  ctx.globalAlpha = 1;
  ctx.font = "600 15.5px Georgia, serif"; ctx.fillStyle = "rgba(207,232,255,0.85)";
  ctx.fillText("WASD / arrows / hold mouse to move · Shift or Space to dash · 5 depths, then endless", W / 2, H / 2 + 150);
  ctx.fillText("Your map fills as you explore — the exit is always marked ◆", W / 2, H / 2 + 176);
}
function drawCleared(now) {
  ctx.fillStyle = "rgba(3,10,18,0.62)"; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.font = "700 54px Georgia, serif"; ctx.fillStyle = "#ffe9a8";
  ctx.fillText(depth >= 5 && depth === 5 ? "The Deep is Lit!" : "Depth Cleared!", W / 2, H / 2 - 132);
  ctx.font = "700 30px Georgia, serif";
  for (let i = 0; i < 3; i++) {
    const pop = Math.min(1, Math.max(0, (now - clearedAt) * 2.2 - i * 0.35));
    ctx.fillStyle = i < stars ? "#ffd34d" : "rgba(255,255,255,0.22)";
    ctx.font = "700 " + Math.round(30 + pop * 16) + "px Georgia, serif";
    ctx.fillText("★", W / 2 + (i - 1) * 58, H / 2 - 74);
  }
  ctx.font = "600 20px Georgia, serif"; ctx.fillStyle = "#eaf6ff";
  const total = elapsed + penalty;
  const rowsTxt = [
    cfg.name,
    "Time  " + fmtTime(total) + (penalty ? "  (incl. +" + penalty + "s caught ×" + catches + ")" : "") + "      Par  " + fmtTime(cfg.par),
    "Moves  " + moves + "      Map explored  " + Math.round(100 * exploredCount / (cols * rows)) + "%      Total ★ " + totalStars,
  ];
  rowsTxt.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 - 22 + i * 33));
  const pulse = 0.72 + 0.28 * Math.sin(now * 4);
  ctx.globalAlpha = pulse;
  ctx.font = "700 24px Georgia, serif"; ctx.fillStyle = "#ffd34d";
  ctx.fillText(depth === 5 ? "▶  Enter — endless depths await" : "▶  Enter — descend to Depth " + (depth + 1), W / 2, H / 2 + 104);
  ctx.globalAlpha = 1;
}

// ---------- screenshot staging (deterministic, harmless in play) ----------
function stageShot() {
  if (shotMode === "start") {
    newRun(1); state = "title";
    // reveal a lantern-lit trail behind the title so the maze reads at once
    const { prev } = bfs(walls, cols, rows, shrine.x, shrine.y);
    const trail = pathTo(prev, cols, shrine.x, shrine.y, seals[0].x, seals[0].y);
    for (const step of trail) reveal(step.x, step.y, 2);
    const mid = trail[Math.floor(trail.length / 2)] || shrine;
    player.x = mid.x; player.y = mid.y; player.px = mid.x; player.py = mid.y;
    cam.x = mid.x; cam.y = mid.y;
  }
  else if (shotMode === "play") {
    newRun(2); state = "play";
    // walk a real shortest path partway: reveal honestly, gather 2 seals
    const order = [...seals].sort((a, b) => a.x - b.x);
    let cx = shrine.x, cy = shrine.y;
    const walk = (tx, ty) => {
      const { prev } = bfs(walls, cols, rows, cx, cy);
      for (const step of pathTo(prev, cols, cx, cy, tx, ty)) {
        cx = step.x; cy = step.y; reveal(cx, cy); moves++;
      }
    };
    walk(order[0].x, order[0].y); order[0].got = true;
    walk(order[1].x, order[1].y); order[1].got = true;
    // head toward the gate a few steps, warden closing in behind
    const { prev } = bfs(walls, cols, rows, cx, cy);
    const toward = pathTo(prev, cols, cx, cy, gate.x, gate.y);
    for (let i = 0; i < Math.min(5, toward.length); i++) {
      cx = toward[i].x; cy = toward[i].y; reveal(cx, cy); moves++;
    }
    player.x = cx; player.y = cy; player.px = cx; player.py = cy; player.tx = cx; player.ty = cy;
    cam.x = cx; cam.y = cy; elapsed = 41.7; stamina = 0.72; bannerT = 0;
    const wp = bfs(walls, cols, rows, cx, cy).dist;
    let best = null;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const d = wp[y * cols + x];
      if (d >= 3 && d <= 4 && (!best || d < best.d)) best = { x, y, d };
    }
    if (best && wardens[0]) {
      wardens[0].x = best.x; wardens[0].y = best.y;
      wardens[0].px = best.x; wardens[0].py = best.y;
      wardens[0].tx = best.x; wardens[0].ty = best.y;
    }
    burst(cx, cy, "#ffd34d", 14, 1.8);
  } else if (shotMode === "deep") {
    newRun(4); state = "play";
    const order = [...seals].sort((a, b) => a.x + a.y - (b.x + b.y));
    let cx = shrine.x, cy = shrine.y;
    const walk = (tx, ty) => {
      const { prev } = bfs(walls, cols, rows, cx, cy);
      for (const step of pathTo(prev, cols, cx, cy, tx, ty)) {
        cx = step.x; cy = step.y; reveal(cx, cy); moves++;
      }
    };
    for (let i = 0; i < 3; i++) { walk(order[i].x, order[i].y); order[i].got = true; }
    const { prev } = bfs(walls, cols, rows, cx, cy);
    const toward = pathTo(prev, cols, cx, cy, order[3].x, order[3].y);
    for (let i = 0; i < Math.min(4, toward.length); i++) {
      cx = toward[i].x; cy = toward[i].y; reveal(cx, cy); moves++;
    }
    player.x = cx; player.y = cy; player.px = cx; player.py = cy; player.tx = cx; player.ty = cy;
    cam.x = cx; cam.y = cy; elapsed = 96.4; stamina = 0.55; bannerT = 0;
    const dists = bfs(walls, cols, rows, cx, cy).dist;
    const spots = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const d = dists[y * cols + x];
      if (d >= 3 && d <= 5) spots.push({ x, y, d });
    }
    spots.sort((a, b) => a.d - b.d);
    wardens.forEach((w, i) => {
      const s = spots[i * 7] || spots[0];
      if (s) { w.x = s.x; w.y = s.y; w.px = s.x; w.py = s.y; w.tx = s.x; w.ty = s.y; }
    });
    burst(cx, cy, "#7ef0c9", 12, 1.6);
  } else if (shotMode === "end") {
    newRun(1); state = "play";
    for (const s of seals) { s.got = true; reveal(s.x, s.y); }
    const { prev } = bfs(walls, cols, rows, shrine.x, shrine.y);
    for (const step of pathTo(prev, cols, shrine.x, shrine.y, gate.x, gate.y)) { reveal(step.x, step.y); moves++; }
    player.x = gate.x; player.y = gate.y; player.px = gate.x; player.py = gate.y;
    cam.x = gate.x; cam.y = gate.y; elapsed = 47.3; bannerT = 0;
    clearDepth();
    burst(gate.x, gate.y, "#ffd34d", 40, 3);
  } else {
    newRun(1); state = "title";
  }
}
stageShot();

// expose a tiny test hook (used by headless checks; inert in play)
window.__emberdeep = {
  get state() { return state; },
  get seals() { return seals.length; },
  get cols() { return cols; },
  solve() {
    const { dist } = bfs(walls, cols, rows, shrine.x, shrine.y);
    return { gateDist: dist[gate.y * cols + gate.x], allSealsReachable: seals.every((s) => dist[s.y * cols + s.x] > 0) };
  },
};

let last = performance.now();
function frame(tms) {
  const now = tms / 1000;
  const dt = Math.min(0.05, (tms - last) / 1000); last = tms;
  update(dt, now);
  draw(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
