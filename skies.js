const REFRESH_MINUTES = 30;
const SUN_TICK_SECONDS = 60;
const CHUNK = 100;
const CACHE_KEY = "allskies-weather-v1";
const BLEND_DEGREES = 5;
const SHARP_DEGREES = 1.2;
const TABLE_SIZE = 1440;
const LENS_ZOOM = 6;
const LENS_WIDTH = 120;
const STEP = 2;
const TICKS = 420;
const LAT_TOP = 70, LAT_BOTTOM = -50;
const FALLBACK = { lat: 40.730610, lon: -73.935242, name: "New York" };

const $ = id => document.getElementById(id);
const canvas = $("c"), ctx = canvas.getContext("2d");
const qs = Object.fromEntries(new URLSearchParams(location.search));

let me = qs.lat && qs.lon ? { lat: +qs.lat, lon: +qs.lon, name: qs.name || "", real: false }
                          : { ...FALLBACK, real: false };
let weather = [];
let skies = [];
let columns = [];
let SOFT = [], SHARP = [];

const wrap = d => ((d + 540) % 360) - 180;
const xOfLon = lon => 0.5 + wrap(lon - me.lon) / 360;
const lonOfX = x => me.lon + (x - 0.5) * 360;
const latOfY = y => LAT_TOP - y * (LAT_TOP - LAT_BOTTOM);

async function fetchChunk(list) {
  const lat = list.map(c => c.lat).join(","), lon = list.map(c => c.lon).join(",");
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
              `&current=temperature_2m,weather_code,cloud_cover&timezone=auto`;
  const r = await fetch(url).then(r => r.json());
  if (r.error) throw new Error(r.reason || "Weather service error");
  return Array.isArray(r) ? r : [r];
}

async function getAllWeather() {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (cached && Date.now() - cached.t < REFRESH_MINUTES * 60000 && cached.data.length === CITIES.length) return cached.data;
  } catch {}
  const chunks = [];
  for (let i = 0; i < CITIES.length; i += CHUNK) chunks.push(CITIES.slice(i, i + CHUNK));
  const data = (await Promise.all(chunks.map(fetchChunk))).flat();
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), data })); } catch {}
  return data;
}

function compute() {
  const now = new Date();
  skies = CITIES.map((city, i) => {
    const w = weather[i];
    if (!w || !w.current) return null;
    const sun = sunPosition(now, city.lat, city.lon);
    const sky = skyColours({
      alt: sun.alt,
      cloud: w.current.cloud_cover,
      cond: condition(w.current.weather_code),
      temp: w.current.temperature_2m,
    });
    return { city, w, cols: sky.cols, x: xOfLon(city.lon) };
  }).filter(Boolean);
}

function blendAt(lon, sigma) {
  const s2 = 2 * sigma * sigma;
  const sum = [[0,0,0],[0,0,0],[0,0,0]];
  let wsum = 0, nearest = null, nd = 1e9;
  for (const s of skies) {
    const d = wrap(s.city.lon - lon);
    if (Math.abs(d) < nd) { nd = Math.abs(d); nearest = s; }
    const w = Math.exp(-(d * d) / s2);
    if (w < 1e-6) continue;
    wsum += w;
    for (let j = 0; j < 3; j++) for (let q = 0; q < 3; q++) sum[j][q] += s.cols[j][q] * w;
  }
  if (wsum < 1e-4) return Object.assign(nearest.cols.map(c => c.slice()), { weight: 0 });
  return Object.assign(sum.map(c => c.map(v => v / wsum)), { weight: wsum });
}

function buildTables() {
  SOFT = []; SHARP = [];
  if (!skies.length) return;
  for (let i = 0; i < TABLE_SIZE; i++) {
    const lon = lonOfX(i / (TABLE_SIZE - 1));
    const soft = blendAt(lon, BLEND_DEGREES);
    const sharp = blendAt(lon, SHARP_DEGREES);
    const k = clamp(sharp.weight, 0, 1);
    SOFT.push(soft);
    SHARP.push(sharp.map((c, j) => mix(soft[j], c, k)));
  }
}

function sample(table, f) {
  const p = clamp(f, 0, 1) * (TABLE_SIZE - 1);
  const i = Math.min(TABLE_SIZE - 2, Math.floor(p)), t = p - i;
  return table[i].map((c, j) => mix(c, table[i + 1][j], t));
}

function update() { compute(); buildTables(); draw(); }

const lens = { x: innerWidth / 2, goal: innerWidth / 2, amt: 0, target: 0 };
let worldOf = [];
let lensOf = [];

function buildMapping(W) {
  const n = Math.ceil(W / STEP) + 1;
  const cum = new Float64Array(n);
  lensOf = new Array(n);
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const x = k * STEP;
    const g = Math.exp(-((x - lens.x) ** 2) / (2 * LENS_WIDTH * LENS_WIDTH)) * lens.amt;
    lensOf[k] = g;
    cum[k] = acc;
    acc += 1 / (1 + (LENS_ZOOM - 1) * g);
  }
  const total = cum[n - 1] || 1;
  const p = (W / 2) / STEP, i = Math.min(n - 2, Math.floor(p));
  const mid = cum[i] + (cum[i + 1] - cum[i]) * (p - i);
  worldOf = Array.from(cum, v => v <= mid
    ? 0.5 * v / (mid || 1)
    : 0.5 + 0.5 * (v - mid) / ((total - mid) || 1));
}

function worldAt(px) {
  const p = clamp(px / STEP, 0, worldOf.length - 1);
  const i = Math.min(worldOf.length - 2, Math.floor(p));
  return worldOf[i] + (worldOf[i + 1] - worldOf[i]) * (p - i);
}

function screenOf(f) {
  let lo = 0, hi = worldOf.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (worldOf[mid] < f) lo = mid; else hi = mid; }
  const span = worldOf[hi] - worldOf[lo] || 1;
  return (lo + (f - worldOf[lo]) / span) * STEP;
}

let raf = null;
function animate() {
  lens.x += (lens.goal - lens.x) * 0.3;
  lens.amt += (lens.target - lens.amt) * 0.12;
  const busy = Math.abs(lens.goal - lens.x) > 0.3 || Math.abs(lens.target - lens.amt) > 0.003;
  if (!busy) lens.amt = lens.target;
  draw();
  raf = busy ? requestAnimationFrame(animate) : null;
}
const kick = () => { if (!raf) raf = requestAnimationFrame(animate); };

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function draw() {
  const W = innerWidth, H = innerHeight;
  ctx.fillStyle = "#070707"; ctx.fillRect(0, 0, W, H);
  if (!SOFT.length) return;

  buildMapping(W);
  columns = [];
  for (let k = 0; k < worldOf.length; k++) {
    const f = worldOf[k];
    let cols = sample(SOFT, f);
    if (lensOf[k] > 0.01) {
      const sharp = sample(SHARP, f);
      cols = cols.map((c, j) => mix(c, sharp[j], lensOf[k]));
    }
    columns.push(cols);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgb2hex(cols[0]));
    g.addColorStop(0.55, rgb2hex(cols[1]));
    g.addColorStop(1, rgb2hex(cols[2]));
    ctx.fillStyle = g;
    ctx.fillRect(k * STEP, 0, STEP + 0.5, H);
  }

  drawLabels();
  drawTicks();
}

function drawTicks() {
  const l = $("tLeft").getBoundingClientRect(), r = $("tRight").getBoundingClientRect();
  const x0 = l.right + 22, x1 = r.left - 22;
  const y = Math.round(l.top + l.height / 2);
  for (let k = 0; k <= TICKS; k++) {
    const f = k / TICKS, x = screenOf(f);
    if (x < x0 || x > x1) continue;
    const light = clamp(lum(sample(SOFT, f)[1]) / 190, 0, 1);
    ctx.fillStyle = `rgba(255,255,255,${(0.12 + 0.78 * light).toFixed(2)})`;
    ctx.fillRect(Math.round(x), y - 1.5, 1, 3);
  }
}

const inkFor = c => lum(c) > 140 ? "#111" : "#f2efe8";
function inkAt(xFrac, stop = 1) {
  const i = clamp(Math.round(xFrac * (columns.length - 1)), 0, columns.length - 1);
  return inkFor(columns[i][stop]);
}

function hhmm(date, tz) {
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });
}

function drawLabels() {
  const local = Date.now() + me.lon / 15 * 3600000;
  const myDay = new Date(local).getUTCDate();
  const left = local - 12 * 3600000, right = local + 12 * 3600000;
  const fmt = ms => { const d = new Date(ms); return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0"); };
  const tag = ms => new Date(ms).getUTCDate() === myDay ? "" : (ms > local ? "<small>+1</small>" : "<small>−1</small>");
  $("tLeft").innerHTML = fmt(left) + tag(left);
  $("tRight").innerHTML = fmt(right) + tag(right);

  $("tLeft").style.setProperty("--ink", inkAt(0.02, 2));
  $("tRight").style.setProperty("--ink", inkAt(0.98, 2));
  $("back").style.setProperty("--ink", inkAt(0.02, 0));
  $("you").style.setProperty("--ink", inkAt(0.5, 1));
}

function cityAt(px, py) {
  const lon = lonOfX(worldAt(px)), lat = latOfY(py / innerHeight);
  let best = null, bd = 1e9;
  for (const s of skies) {
    const dl = wrap(s.city.lon - lon), dlat = (s.city.lat - lat) / 3;
    const d = dl * dl + dlat * dlat;
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

canvas.addEventListener("mousemove", e => {
  const dot = $("dot");
  dot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  if (columns.length) dot.style.setProperty("--ink", inkAt(e.clientX / innerWidth, e.clientY / innerHeight < 0.5 ? 0 : 2));
  dot.style.opacity = 1;

  lens.goal = e.clientX;
  if (lens.target === 0) lens.x = e.clientX;
  lens.target = 1;
  kick();

  const s = cityAt(e.clientX, e.clientY);
  if (!s) return;
  const tip = $("tip");
  tip.textContent = `${hhmm(new Date(), s.w.timezone)} · ${Math.round(s.w.current.temperature_2m)}°C`;
  tip.style.setProperty("--ink", inkAt(e.clientX / innerWidth, 1));
  tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 12) + "px";
  tip.style.top = (e.clientY + 14) + "px";
  tip.style.opacity = 1;
});

canvas.addEventListener("mouseleave", () => {
  $("tip").style.opacity = 0;
  $("dot").style.opacity = 0;
  lens.target = 0;
  kick();
});

canvas.addEventListener("click", e => {
  const s = cityAt(e.clientX, e.clientY);
  if (!s) return;
  const c = s.city;
  location.href = "index.html?" + new URLSearchParams({ lat: c.lat, lon: c.lon, name: c.name, country: c.country });
});

addEventListener("resize", resize);

function showMe() {
  $("youLabel").textContent = `${me.real ? "User Location" : me.name || "Location"}: ${me.lat.toFixed(6)}, ${me.lon.toFixed(6)}`;
}

function locate() {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(pos => {
    me = { lat: pos.coords.latitude, lon: pos.coords.longitude, real: true };
    showMe();
    if (weather.length) update();
  }, () => {}, { timeout: 8000, maximumAge: 10 * 60000 });
}

async function refresh() {
  try {
    if (!skies.length) $("status").textContent = `reading ${CITIES.length} skies…`;
    weather = await getAllWeather();
    update();
    $("status").textContent = "";
  } catch (e) {
    console.error(e);
    $("status").textContent = "couldn't reach the weather service";
  }
  setTimeout(refresh, REFRESH_MINUTES * 60 * 1000);
}

resize();
showMe();
locate();
setInterval(update, SUN_TICK_SECONDS * 1000);
refresh();
