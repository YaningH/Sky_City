const REFRESH_MINUTES = 15;
const SUN_TICK_SECONDS = 60;

const $ = id => document.getElementById(id);
const root = document.documentElement;
const skyEl = $("sky");

async function geocode(name) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en`;
  const r = await fetch(url).then(r => r.json());
  if (!r.results || !r.results.length) throw new Error(`Couldn't find “${name}”.`);
  const p = r.results[0];
  return { lat: p.latitude, lon: p.longitude, name: p.name, country: p.country || "" };
}

async function getWeather(lat, lon) {
  const vars = "temperature_2m,relative_humidity_2m,weather_code,cloud_cover,wind_speed_10m,precipitation";
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${vars}&timezone=auto`;
  const r = await fetch(url).then(r => r.json());
  if (!r.current) throw new Error("Weather unavailable.");
  return r;
}

let shown = ["#04060d", "#0a0f22", "#121a33"].map(hex2rgb);
let anim = null;

function paint(target, glowAmt, morning) {
  const from = shown.map(c => c.slice());
  const t0 = performance.now(), dur = 3000;
  cancelAnimationFrame(anim);
  const step = now => {
    const t = Math.min(1, (now - t0) / dur);
    const e = t * t * (3 - 2 * t);
    shown = from.map((c, i) => mix(c, target[i], e));
    shown.forEach((c, i) => skyEl.style.setProperty(`--c${i}`, rgb2hex(c)));
    if (t < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);

  const light = lum(target[1]) > 105;
  root.style.setProperty("--ink", light ? "#111" : "#f2efe8");
  root.style.setProperty("--dim", light ? "rgba(17,17,17,.75)" : "rgba(242,239,232,.75)");
  root.style.setProperty("--field", light ? "rgba(255,255,255,.18)" : "rgba(255,255,255,.08)");
  root.style.setProperty("--glow", `rgba(255, 170, 90, ${(0.55 * glowAmt).toFixed(2)})`);
  root.style.setProperty("--gx", morning ? "25%" : "75%");
}

let flashTimer = null;
function lightning(on) {
  clearTimeout(flashTimer);
  if (!on) return;
  const flash = $("flash");
  const strike = () => {
    flash.classList.remove("go");
    void flash.offsetWidth;
    flash.classList.add("go");
    flashTimer = setTimeout(strike, 4000 + Math.random() * 9000);
  };
  flashTimer = setTimeout(strike, 1500);
}

let place = null, weather = null;
let fetchTimer = null;
const status = m => { $("status").textContent = m || ""; };

const override = Object.fromEntries(new URLSearchParams(location.search));
const pick = (key, live) => override[key] !== undefined ? +override[key] : live;

function render() {
  if (!place || !weather) return;
  const cur = weather.current;
  const sun = sunPosition(new Date(), place.lat, place.lon);
  const input = {
    alt:   pick("sun", sun.alt),
    cloud: pick("cloud", cur.cloud_cover),
    cond:  condition(pick("code", cur.weather_code)),
    temp:  pick("temp", cur.temperature_2m),
  };
  const sky = skyColours(input);
  let phase = sky.name;
  if (phase === "sunset" && sun.morning && override.sun === undefined) phase = "sunrise";

  paint(sky.cols, sky.glowAmt, sun.morning);
  lightning(input.cond === "thunderstorm");

  $("time").textContent = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: weather.timezone });
  $("coords").textContent = `${place.lat.toFixed(6)}, ${place.lon.toFixed(6)}`;
  $("place").textContent = place.name + (place.country ? ", " + place.country : "");
  $("weather").textContent = [
    `${Math.round(input.temp)}°C`,
    `${titleCase(input.cond)}, ${titleCase(phase)}`,
    `cloud ${input.cloud}%`,
    `wind ${Math.round(cur.wind_speed_10m)} km/h`,
    `${cur.precipitation} mm`,
    `${cur.relative_humidity_2m}% humidity`,
  ].join(" / ");
  $("weather").title = sky.notes.join("  ·  ");
  $("allskies").href = "skies.html?" + new URLSearchParams({ lat: place.lat, lon: place.lon, name: place.name });
}

async function refresh() {
  if (!place) return;
  try {
    weather = await getWeather(place.lat, place.lon);
    render();
    status("");
  } catch (e) {
    console.error(e);
    status(e.message || "Something went wrong.");
  }
  clearTimeout(fetchTimer);
  fetchTimer = setTimeout(refresh, REFRESH_MINUTES * 60 * 1000);
}

async function goTo(name) {
  try {
    status("Finding place…");
    place = await geocode(name);
    await refresh();
  } catch (e) { status(e.message); }
}

$("search").addEventListener("submit", e => {
  e.preventDefault();
  const v = $("city").value.trim();
  if (v) { goTo(v); $("city").blur(); }
});

setInterval(render, SUN_TICK_SECONDS * 1000);

if (override.lat && override.lon) {
  place = { lat: +override.lat, lon: +override.lon, name: override.name || "Somewhere", country: override.country || "" };
  refresh();
} else {
  goTo(override.city || "New York");
}
