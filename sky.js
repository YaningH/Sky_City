const TEMP_MID = 15;
const TEMP_RANGE = 20;
const HOT_IS_LIGHT = true;

const SKY_KEYS = [
  { alt: -18, name: "night",         c: ["#04060d", "#0a0f22", "#121a33"] },
  { alt: -10, name: "late twilight", c: ["#0a0f2e", "#1f1e48", "#3a2a55"] },
  { alt: -4,  name: "blue hour",     c: ["#16224f", "#4b3f78", "#b3687a"] },
  { alt: 0,   name: "sunset",        c: ["#283a78", "#c4566c", "#ff9a4d"] },
  { alt: 4,   name: "golden hour",   c: ["#4469ab", "#ec8a6a", "#ffcb73"] },
  { alt: 12,  name: "low sun",       c: ["#3d70c4", "#7fa6dc", "#c9d6e6"] },
  { alt: 25,  name: "daylight",      c: ["#3f6fc8", "#6f98d8", "#b4c8e0"] },
  { alt: 60,  name: "high sun",      c: ["#2f66cf", "#5f92e2", "#a9c8ec"] },
];

function condition(code) {
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "partly cloudy";
  if (code === 3) return "overcast";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "thunderstorm";
  return "overcast";
}

const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = c => "#" + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const grayOf = c => { const l = lum(c); return [l, l, l]; };
const scale = (c, k) => c.map(v => v * k);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const titleCase = s => s.replace(/\b\w/g, m => m.toUpperCase());

function basePalette(alt) {
  if (alt <= SKY_KEYS[0].alt) return { cols: SKY_KEYS[0].c.map(hex2rgb), name: SKY_KEYS[0].name };
  for (let i = 1; i < SKY_KEYS.length; i++) {
    const a = SKY_KEYS[i - 1], b = SKY_KEYS[i];
    if (alt <= b.alt) {
      const t = (alt - a.alt) / (b.alt - a.alt);
      return { cols: a.c.map((h, j) => mix(hex2rgb(h), hex2rgb(b.c[j]), t)), name: t < 0.5 ? a.name : b.name };
    }
  }
  const last = SKY_KEYS[SKY_KEYS.length - 1];
  return { cols: last.c.map(hex2rgb), name: last.name };
}

function skyColours({ alt, cloud, cond, temp }) {
  let { cols, name } = basePalette(alt);
  const notes = [`sun ${alt.toFixed(1)}° → ${name}`];
  const daylight = clamp((alt + 6) / 18, 0, 1);

  let t = clamp((temp - TEMP_MID) / TEMP_RANGE, -1, 1);
  if (!HOT_IS_LIGHT) t = -t;
  const weight = 0.35 + 0.65 * daylight;
  if (t > 0) {
    cols = cols.map(col => mix(col, [228, 238, 250], t * 0.45 * weight));
  } else if (t < 0) {
    cols = cols.map(col => mix(scale(col, 1 + t * 0.4 * weight), [20, 50, 150], -t * 0.18 * weight));
  }
  notes.push(`${Math.round(temp)}°C → ${t > 0 ? "lighter" : t < 0 ? "deeper" : "neutral"} (${Math.round(t * 100)}%)`);

  const c = cloud / 100;
  cols = cols.map(col => mix(col, grayOf(col), c * 0.85));
  if (c > 0.6) cols = cols.map(col => mix(col, scale([200, 204, 210], 0.35 + 0.65 * daylight), (c - 0.6) * 0.5));
  if (cloud > 5) notes.push(`${cloud}% cloud → greyer`);

  if (cond === "rain" || cond === "drizzle") {
    const k = cond === "rain" ? 0.7 : 0.82;
    cols = cols.map(col => mix(scale(col, k), [58, 70, 84], 0.25));
    notes.push(`${cond} → darker`);
  }
  if (cond === "snow") {
    cols = cols.map(col => mix(col, scale([232, 236, 242], 0.3 + 0.7 * daylight), 0.4));
    notes.push("snow → paler");
  }
  if (cond === "fog") {
    const avg = cols.reduce((s, col) => s.map((v, i) => v + col[i] / 3), [0, 0, 0]);
    cols = cols.map(col => mix(col, avg, 0.7));
    notes.push("fog → flattened");
  }
  if (cond === "thunderstorm") {
    cols = cols.map(col => mix(scale(col, 0.55), [40, 36, 60], 0.3));
    notes.push("storm → dark, lightning");
  }

  const glowAmt = clamp(1 - Math.abs(alt - 1) / 9, 0, 1) * (1 - c * 0.8) *
                  (cond === "clear" || cond === "partly cloudy" ? 1 : 0.4);
  return { cols, name, notes, glowAmt };
}

function sunPosition(date, lat, lon) {
  const rad = Math.PI / 180;
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  let H = (gmst * 15 + lon) * rad - ra;
  H = Math.atan2(Math.sin(H), Math.cos(H));
  const phi = lat * rad;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)) / rad;
  return { alt, morning: H < 0 };
}

const REGION = (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }); } catch { return null; } })();
const CITIES = [
  ["Nuku‘alofa", "TO", -21.1394, -175.2018],
  ["Apia", "WS", -13.8333, -171.7667],
  ["Honolulu", "US", 21.3069, -157.8583],
  ["Anchorage", "US", 61.2181, -149.9003],
  ["Papeete", "PF", -17.5373, -149.5665],
  ["Vancouver", "CA", 49.2497, -123.1193],
  ["Salem", "US", 44.9429, -123.0351],
  ["Seattle", "US", 47.6062, -122.3321],
  ["San Jose", "US", 37.3394, -121.895],
  ["Fresno", "US", 36.7477, -119.7724],
  ["Okanagan", "CA", 50.3639, -119.35],
  ["Los Angeles", "US", 34.0522, -118.2437],
  ["Mexicali", "MX", 32.6278, -115.4545],
  ["Calgary", "CA", 51.0501, -114.0853],
  ["Edmonton", "CA", 53.5501, -113.4687],
  ["Phoenix", "US", 33.4484, -112.074],
  ["Salt Lake City", "US", 40.7608, -111.8911],
  ["Hermosillo", "MX", 29.1026, -110.9773],
  ["Los Mochis", "MX", 25.793, -108.9981],
  ["Culiacán", "MX", 24.7903, -107.3878],
  ["Juárez", "MX", 31.7202, -106.4608],
  ["Puerto Vallarta", "MX", 20.617, -105.2302],
  ["Denver", "US", 39.7392, -104.9847],
  ["Torreón", "MX", 25.5439, -103.419],
  ["Guadalajara", "MX", 20.6668, -103.3918],
  ["Lubbock", "US", 33.5779, -101.8552],
  ["León de los Aldama", "MX", 21.1291, -101.6737],
  ["Monterrey", "MX", 25.6751, -100.3185],
  ["Mexico City", "MX", 19.4285, -99.1277],
  ["San Antonio", "US", 29.4241, -98.4936],
  ["Puebla", "MX", 19.0379, -98.2035],
  ["Dallas", "US", 32.7831, -96.8067],
  ["Houston", "US", 29.7633, -95.3633],
  ["Kansas City", "US", 39.0997, -94.5786],
  ["Tuxtla", "MX", 16.7597, -93.1131],
  ["Guatemala City", "GT", 14.6407, -90.5133],
  ["New Orleans", "US", 29.9547, -90.0751],
  ["Memphis", "US", 35.1495, -90.049],
  ["Mérida", "MX", 20.9754, -89.617],
  ["Chicago", "US", 41.85, -87.65],
  ["Tegucigalpa", "HN", 14.0818, -87.2068],
  ["Cancún", "MX", 21.1743, -86.8466],
  ["Managua", "NI", 12.1328, -86.2504],
  ["Indianapolis", "US", 39.7684, -86.158],
  ["Columbus", "US", 39.9612, -82.9988],
  ["Havana", "CU", 23.133, -82.383],
  ["Jacksonville", "US", 30.3322, -81.6556],
  ["Charlotte", "US", 35.2271, -80.8431],
  ["Guayaquil", "EC", -2.1962, -79.8862],
  ["Toronto", "CA", 43.7001, -79.4163],
  ["Lima", "PE", -12.0432, -77.0282],
  ["Cali", "CO", 3.4372, -76.5225],
  ["Cartagena", "CO", 10.3997, -75.5144],
  ["Philadelphia", "US", 39.9523, -75.1638],
  ["Barranquilla", "CO", 10.9685, -74.7813],
  ["Bogotá", "CO", 4.6097, -74.0817],
  ["New York City", "US", 40.7143, -74.006],
  ["Montréal", "CA", 45.5088, -73.5878],
  ["Maracaibo", "VE", 10.6666, -71.6124],
  ["Arequipa", "PE", -16.3989, -71.535],
  ["Santiago", "CL", -33.4569, -70.6483],
  ["Santo Domingo", "DO", 18.4719, -69.8923],
  ["Mendoza", "AR", -32.8908, -68.8272],
  ["Caracas", "VE", 10.488, -66.8792],
  ["Cochabamba", "BO", -17.3895, -66.1568],
  ["San Miguel de Tucumán", "AR", -26.8241, -65.2226],
  ["Córdoba", "AR", -31.4135, -64.181],
  ["Santa Cruz de la Sierra", "BO", -17.7863, -63.1812],
  ["Ciudad Guayana", "VE", 8.3512, -62.641],
  ["Rosario", "AR", -32.9468, -60.6393],
  ["Manaus", "BR", -3.1019, -60.025],
  ["Bridgetown", "BB", 13.1073, -59.6202],
  ["Buenos Aires", "AR", -34.6131, -58.3772],
  ["Georgetown", "GY", 6.8045, -58.1553],
  ["Asunción", "PY", -25.2865, -57.647],
  ["Montevideo", "UY", -34.9033, -56.1882],
  ["Cuiabá", "BR", -15.5961, -56.0967],
  ["Campo Grande", "BR", -20.4428, -54.6464],
  ["Porto Alegre", "BR", -30.0328, -51.2302],
  ["Londrina", "BR", -23.3103, -51.1628],
  ["Macapá", "BR", 0.0389, -51.0664],
  ["Curitiba", "BR", -25.4278, -49.2731],
  ["Goiânia", "BR", -16.6786, -49.2539],
  ["Belém", "BR", -1.4558, -48.5044],
  ["Brasília", "BR", -15.7797, -47.9297],
  ["Imperatriz", "BR", -5.5264, -47.4917],
  ["São Paulo", "BR", -23.5475, -46.6361],
  ["São Luís", "BR", -2.5297, -44.3028],
  ["Montes Claros", "BR", -16.735, -43.8617],
  ["Rio de Janeiro", "BR", -22.9064, -43.1822],
  ["Teresina", "BR", -5.0892, -42.8019],
  ["Vitória da Conquista", "BR", -14.8661, -40.8394],
  ["Vila Velha", "BR", -20.3297, -40.2925],
  ["Juazeiro do Norte", "BR", -7.2131, -39.3153],
  ["Fortaleza", "BR", -3.7172, -38.5431],
  ["Salvador", "BR", -12.9711, -38.5108],
  ["Arapiraca", "BR", -9.7525, -36.6611],
  ["Recife", "BR", -8.0539, -34.8811],
  ["Praia", "CV", 14.9315, -23.5125],
  ["Reykjavík", "IS", 64.1355, -21.8954],
  ["Dakar", "SN", 14.6937, -17.4441],
  ["Touba", "SN", 14.85, -15.8833],
  ["Las Palmas de Gran Canaria", "ES", 28.0997, -15.4134],
  ["Camayenne", "GN", 9.535, -13.6878],
  ["Laayoune", "EH", 27.1418, -13.188],
  ["Monrovia", "LR", 6.3005, -10.7969],
  ["Agadir", "MA", 30.4202, -9.5982],
  ["Lisbon", "PT", 38.7167, -9.1333],
  ["Bamako", "ML", 12.65, -8],
  ["Casablanca", "MA", 33.5883, -7.6114],
  ["Dublin", "IE", 53.3331, -6.2489],
  ["Fès", "MA", 34.0331, -5.0003],
  ["Abidjan", "CI", 5.3544, -4.0017],
  ["Madrid", "ES", 40.4165, -3.7026],
  ["Birmingham", "GB", 52.4814, -1.8998],
  ["Ouagadougou", "BF", 12.3657, -1.5339],
  ["Accra", "GH", 5.556, -0.1969],
  ["London", "GB", 51.5085, -0.1257],
  ["Barcelona", "ES", 41.3888, 2.159],
  ["Paris", "FR", 48.8534, 2.3488],
  ["Cotonou", "BJ", 6.3654, 2.4183],
  ["Algiers", "DZ", 36.7323, 3.0875],
  ["Lagos", "NG", 6.4541, 3.3947],
  ["Brussels", "BE", 50.8505, 4.3488],
  ["Benin City", "NG", 6.3381, 5.6258],
  ["Köln", "DE", 50.9333, 6.95],
  ["Port Harcourt", "NG", 4.7774, 7.0134],
  ["Kano", "NG", 12.0001, 8.5167],
  ["Douala", "CM", 4.0483, 9.7043],
  ["Hamburg", "DE", 53.5507, 9.993],
  ["Yaoundé", "CM", 3.8667, 11.5167],
  ["Rome", "IT", 41.8919, 12.5113],
  ["Luanda", "AO", -8.8368, 13.2343],
  ["Berlin", "DE", 52.5244, 13.4105],
  ["N'Djamena", "TD", 12.1067, 15.0444],
  ["Kinshasa", "CD", -4.3276, 15.3136],
  ["Vienna", "AT", 48.2085, 16.3721],
  ["Poznań", "PL", 52.4069, 16.9299],
  ["Stockholm", "SE", 59.3294, 18.0687],
  ["Cape Town", "ZA", -33.9258, 18.4232],
  ["Budapest", "HU", 47.4984, 19.0404],
  ["Warsaw", "PL", 52.2298, 21.0118],
  ["Sofia", "BG", 42.6975, 23.3241],
  ["Mbuji-Mayi", "CD", -6.136, 23.5898],
  ["Riga", "LV", 56.946, 24.1059],
  ["Port Elizabeth", "ZA", -33.9611, 25.6149],
  ["Bucharest", "RO", 44.4323, 26.1063],
  ["İzmir", "TR", 38.4127, 27.1384],
  ["Johannesburg", "ZA", -26.2023, 28.0436],
  ["Istanbul", "TR", 41.0138, 28.9497],
  ["Alexandria", "EG", 31.2018, 29.9158],
  ["Saint Petersburg", "RU", 59.9386, 30.3141],
  ["Durban", "ZA", -29.8579, 31.0292],
  ["Cairo", "EG", 30.0626, 31.2497],
  ["Ankara", "TR", 39.9199, 32.8543],
  ["Kryvyi Rih", "UA", 47.9097, 33.3804],
  ["Dnipro", "UA", 48.4593, 35.0386],
  ["Beirut", "LB", 33.8933, 35.5016],
  ["Nairobi", "KE", -1.2833, 36.8167],
  ["Aleppo", "SY", 36.2012, 37.1612],
  ["Moscow", "RU", 55.7522, 37.6156],
  ["Addis Ababa", "ET", 9.025, 38.7469],
  ["Jeddah", "SA", 21.4901, 39.1862],
  ["Dar es Salaam", "TZ", -6.8235, 39.2695],
  ["Rostov-na-Donu", "RU", 47.2313, 39.7233],
  ["Nizhniy Novgorod", "RU", 56.3287, 44.002],
  ["Sanaa", "YE", 15.3547, 44.2067],
  ["Baghdad", "IQ", 33.3406, 44.4009],
  ["Yerevan", "AM", 40.1811, 44.5136],
  ["Mogadishu", "SO", 2.0371, 45.3438],
  ["Riyadh", "SA", 24.6877, 46.7219],
  ["Basrah", "IQ", 30.5085, 47.7804],
  ["Baku", "AZ", 40.3777, 49.892],
  ["Samara", "RU", 53.2001, 50.15],
  ["Karaj", "IR", 35.8327, 50.9915],
  ["Tehran", "IR", 35.6944, 51.4215],
  ["Doha", "QA", 25.2855, 51.531],
  ["Shiraz", "IR", 29.6103, 52.5311],
  ["Izhevsk", "RU", 56.8498, 53.2045],
  ["Yazd", "IR", 31.8972, 54.3675],
  ["Dubai", "AE", 25.0772, 55.3093],
  ["Ufa", "RU", 54.7431, 55.9678],
  ["Kerman", "IR", 30.2832, 57.0788],
  ["Muscat", "OM", 23.5841, 58.4078],
  ["Mashhad", "IR", 36.3156, 59.568],
  ["Yekaterinburg", "RU", 56.8519, 60.6122],
  ["Zahedan", "IR", 29.4963, 60.8629],
  ["Herāt", "AF", 34.3482, 62.1997],
  ["Kyzylorda", "KZ", 44.8528, 65.5092],
  ["Tyumen", "RU", 57.1522, 65.5272],
  ["Kandahār", "AF", 31.6133, 65.7101],
  ["Quetta", "PK", 30.1841, 67.0014],
  ["Karachi", "PK", 24.8608, 67.0104],
  ["Dushanbe", "TJ", 38.5358, 68.779],
  ["Sukkur", "PK", 27.7032, 68.8589],
  ["Kabul", "AF", 34.5281, 69.1723],
  ["Tashkent", "UZ", 41.2647, 69.2163],
  ["Multan", "PK", 30.1968, 71.4782],
  ["Mumbai", "IN", 19.0728, 72.8826],
  ["Jodhpur", "IN", 26.2684, 73.0059],
  ["Omsk", "RU", 54.9924, 73.3686],
  ["Lahore", "PK", 31.558, 74.3507],
  ["Indore", "IN", 22.7179, 75.8333],
  ["Almaty", "KZ", 43.2567, 76.9286],
  ["Delhi", "IN", 28.6519, 77.2315],
  ["Bengaluru", "IN", 12.9719, 77.5937],
  ["Hyderabad", "IN", 17.384, 78.4564],
  ["Chennai", "IN", 13.0878, 80.2785],
  ["Kanpur", "IN", 26.4652, 80.3498],
  ["Nowrangapur", "IN", 19.2311, 82.5483],
  ["Novosibirsk", "RU", 55.0415, 82.9346],
  ["Varanasi", "IN", 25.3167, 83.0104],
  ["Patna", "IN", 25.5941, 85.1356],
  ["Bhubaneshwar", "IN", 20.2724, 85.8338],
  ["Shihezi", "CN", 44.3023, 86.0369],
  ["Novokuznetsk", "RU", 53.7557, 87.1099],
  ["Ürümqi", "CN", 43.801, 87.6005],
  ["Kolkata", "IN", 22.5626, 88.363],
  ["Siliguri", "IN", 26.71, 88.4285],
  ["Dhaka", "BD", 23.7104, 90.4074],
  ["Aizawl", "IN", 23.7289, 92.7179],
  ["Krasnoyarsk", "RU", 56.0184, 92.8672],
  ["Imphal", "IN", 24.8081, 93.9442],
  ["Pathein", "MM", 16.7792, 94.7321],
  ["Banda Aceh", "ID", 5.5417, 95.3333],
  ["Mandalay", "MM", 21.9747, 96.0836],
  ["Yangon", "MM", 16.8053, 96.1561],
  ["Medan", "ID", 3.5833, 98.6667],
  ["Lijiang", "CN", 26.8688, 100.2207],
  ["Padang", "ID", -0.9492, 100.3543],
  ["Bangkok", "TH", 13.754, 100.5014],
  ["Kuala Lumpur", "MY", 3.1412, 101.6865],
  ["Kunming", "CN", 25.0389, 102.7183],
  ["Lanzhou", "CN", 36.057, 103.8399],
  ["Singapore", "SG", 1.2897, 103.8501],
  ["Chengdu", "CN", 30.6667, 104.0667],
  ["Tianshui", "CN", 34.5795, 105.7424],
  ["Chongqing", "CN", 29.5628, 106.5528],
  ["Ho Chi Minh City", "VN", 10.823, 106.6296],
  ["Jakarta", "ID", -6.2146, 106.8451],
  ["Xi’an", "CN", 34.2583, 108.9286],
  ["Ordos", "CN", 39.6086, 109.7816],
  ["Zhongshan", "CN", 21.3199, 110.5723],
  ["Shiyan", "CN", 32.6475, 110.7781],
  ["Surabaya", "ID", -7.2492, 112.7508],
  ["Changsha", "CN", 28.1987, 112.9709],
  ["Guangzhou", "CN", 23.1167, 113.25],
  ["Zhengzhou", "CN", 34.7578, 113.6486],
  ["Shenzhen", "CN", 22.5455, 114.0683],
  ["Wuhan", "CN", 30.5833, 114.2667],
  ["Beijing", "CN", 39.9075, 116.3972],
  ["Shantou", "CN", 23.3681, 116.7148],
  ["Tianjin", "CN", 39.1422, 117.1767],
  ["Xiamen", "CN", 24.4798, 118.0819],
  ["Nanjing", "CN", 32.0617, 118.7778],
  ["Makassar", "ID", -5.1486, 119.4319],
  ["Quezon City", "PH", 14.6488, 121.0509],
  ["Shanghai", "CN", 31.2222, 121.4581],
  ["Taipei", "TW", 25.0478, 121.5319],
  ["Dalian", "CN", 38.9122, 121.6022],
  ["Shenyang", "CN", 41.7922, 123.4328],
  ["Budta", "PH", 7.2042, 124.4397],
  ["Changchun", "CN", 43.88, 125.3228],
  ["Pyongyang", "KP", 39.0339, 125.7543],
  ["Jeju City", "KR", 33.5097, 126.5219],
  ["Harbin", "CN", 45.75, 126.65],
  ["Seoul", "KR", 37.566, 126.9784],
  ["Daegu", "KR", 35.8703, 128.5911],
  ["Busan", "KR", 35.1017, 129.03],
  ["Hegang", "CN", 47.3512, 130.3001],
  ["Kitakyushu", "JP", 33.8518, 130.8503],
  ["Hiroshima", "JP", 34.4, 132.45],
  ["Himeji", "JP", 34.8167, 134.7],
  ["Khabarovsk", "RU", 48.4827, 135.0838],
  ["Osaka", "JP", 34.6937, 135.5022],
  ["Hamamatsu", "JP", 34.7, 137.7333],
  ["Nagano", "JP", 36.65, 138.1833],
  ["Adelaide", "AU", -34.9287, 138.5986],
  ["Tokyo", "JP", 35.6895, 139.6917],
  ["Akita", "JP", 39.7167, 140.1167],
  ["Sapporo", "JP", 43.0667, 141.35],
  ["Obihiro", "JP", 42.9172, 143.2044],
  ["Kushiro", "JP", 42.975, 144.3747],
  ["Melbourne", "AU", -37.814, 144.9633],
  ["Townsville", "AU", -19.2664, 146.8057],
  ["Port Moresby", "PG", -9.4772, 147.1509],
  ["Hobart", "AU", -42.8794, 147.3294],
  ["Canberra", "AU", -35.2835, 149.1281],
  ["Sydney", "AU", -33.8678, 151.2073],
  ["Brisbane", "AU", -27.4679, 153.0281],
  ["Petropavlovsk-Kamchatsky", "RU", 53.0444, 158.6508],
  ["Honiara", "SB", -9.4333, 159.95],
  ["Nouméa", "NC", -22.2741, 166.4488],
  ["Port-Vila", "VU", -17.7365, 168.3137],
  ["Majuro", "MH", 7.0897, 171.3803],
  ["Christchurch", "NZ", -43.5333, 172.6333],
  ["Tarawa", "KI", 1.3278, 172.977],
  ["Auckland", "NZ", -36.8485, 174.7635],
  ["Wellington", "NZ", -41.2866, 174.7756],
  ["Suva", "FJ", -18.1416, 178.4415]
].map(([name, code, lat, lon]) => ({ name, country: (REGION && REGION.of(code)) || code, lat, lon }));
