const CONFIG = {
    lat: 0.0,
    lon: 0.0,
    apiKey: 'YOUR_API_KEY',
    units: 'metric',
    lang: 'ru',
    locationName: 'Мой город',
    updateInterval: 600000,
    mockUpdateInterval: 60000,
    frameInterval: 100,
    width: 100,
    height: 30,
    charSize: { width: 8, height: 16 },
    starDensity: 0.03,
    groundLayerCount: 10,
    houseProbability: 0.7,
    lightningMaxAge: 10,
    lightningSpawnChance: 0.005,
    constellationChance: 0.3,
    bushProbability: 0.7,
    snowmanProbability: 0.8,
};

// Цвет снега на крыше (не чисто белый — лавандовый из палитры снега)
const ROOF_SNOW_COLOR = 'rgb(230,230,250)';

const SNOW_PALETTE = [
    'rgb(255,255,255)',
    'rgb(240,248,255)',
    'rgb(230,230,250)',
    'rgb(211,211,211)',
    'rgb(220,220,220)',
    'rgb(255,250,250)',
];

let weatherData = null;
let isTestMode = false;
let animationState = {
    phase: 0,
    particles: [],
    clouds: [],
    birds: [],
    airplanes: [],
    leaves: [],
    fireflies: [],
    stars: [],
    fogOffset: 0,
    fogEnabled: false,
    moonPhase: 0,
    smoke: [],
    splashes: [],
    meteors: [],
    lightningStrikes: [],
    flashAlpha: 0,
    constellation: [],
};
let groundMap = [];
let housePos = null;
let trees = [];
let bushes = [];
let snowman = null;

let animationTimer = null;
let weatherTimer = null;
let clockTimer = null;
let resizeTimer = null;

const canvasEl = document.getElementById('asciiCanvas');
const hudElements = {
    location: document.getElementById('location'),
    lat: document.getElementById('lat'),
    lon: document.getElementById('lon'),
    time: document.getElementById('time'),
    temp: document.getElementById('temp'),
    feels: document.getElementById('feels'),
    wind: document.getElementById('wind'),
    windDir: document.getElementById('windDir'),
    humidity: document.getElementById('humidity'),
    precip: document.getElementById('precip'),
    description: document.getElementById('description'),
    pressure: document.getElementById('pressure'),
    testModeIndicator: document.getElementById('testModeIndicator'),
    testTime: document.getElementById('testTime'),
};

// ============================================================
// Утилиты
// ============================================================
function debounce(func, wait) {
    return function(...args) {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => func.apply(this, args), wait);
    };
}

function getTreeArt(type) { return TREE_ARTS[type] || TREE_ASCII; }
function getHouseAscii(type) { return type === 0 ? HOUSE_TYPE0 : HOUSE_TYPE1; }

function getHouseWidth(type) {
    const ascii = getHouseAscii(type);
    let max = 0;
    for (let row of ascii) if (row.length > max) max = row.length;
    return max;
}
function getHouseHeight(type) { return getHouseAscii(type).length; }

function getTreeDimensions(type) {
    const art = getTreeArt(type);
    const width = Math.max(...art.map(row => row.length));
    return { width, height: art.length };
}

function isSolidAt(x, y) {
    if (housePos) {
        const houseAscii = getHouseAscii(housePos.type);
        if (x >= housePos.x && x < housePos.x + housePos.width &&
            y >= housePos.y && y < housePos.y + housePos.height) {
            const lx = x - housePos.x, ly = y - housePos.y;
            if (ly < houseAscii.length && lx < houseAscii[ly].length) {
                if (houseAscii[ly][lx] !== ' ') return true;
            }
        }
    }
    for (let tree of trees) {
        const art = getTreeArt(tree.type);
        if (x >= tree.x && x < tree.x + tree.width &&
            y >= tree.y && y < tree.y + tree.height) {
            const lx = x - tree.x, ly = y - tree.y;
            if (ly < art.length && lx < art[ly].length) {
                if (art[ly][lx] !== ' ') return true;
            }
        }
    }
    return false;
}

function isPointInAnyObject(x, y) {
    if (housePos) {
        if (x >= housePos.x && x < housePos.x + housePos.width &&
            y >= housePos.y && y < housePos.y + housePos.height) return true;
    }
    for (let tree of trees) {
        if (x >= tree.x && x < tree.x + tree.width &&
            y >= tree.y && y < tree.y + tree.height) return true;
    }
    for (let b of bushes) {
        if (x >= b.x && x < b.x + b.width &&
            y >= b.y && y < b.y + b.height) return true;
    }
    if (snowman) {
        if (x >= snowman.x && x < snowman.x + snowman.width &&
            y >= snowman.y && y < snowman.y + snowman.height) return true;
    }
    return false;
}

// ============================================================
// Размеры и регенерация
// ============================================================
function measureCharSize() {
    const canvasStyle = window.getComputedStyle(canvasEl);
    const testSpan = document.createElement('span');
    testSpan.style.fontFamily = canvasStyle.fontFamily;
    testSpan.style.fontSize = canvasStyle.fontSize;
    testSpan.style.lineHeight = canvasStyle.lineHeight;
    testSpan.style.position = 'absolute';
    testSpan.style.left = '-1000px';
    testSpan.style.top = '-1000px';
    testSpan.textContent = 'W';
    document.body.appendChild(testSpan);
    const width = testSpan.offsetWidth;
    const height = testSpan.offsetHeight;
    document.body.removeChild(testSpan);
    return { width, height };
}

function updateCanvasDimensions() {
    if (!canvasEl) return;
    const containerWidth = canvasEl.clientWidth;
    const containerHeight = canvasEl.clientHeight;
    CONFIG.charSize = measureCharSize();
    const newWidth = Math.floor((containerWidth - 20) / CONFIG.charSize.width);
    const newHeight = Math.floor((containerHeight - 20) / CONFIG.charSize.height);
    CONFIG.width = Math.max(newWidth, 40);
    CONFIG.height = Math.max(newHeight, 20);
    regenerateScene();
}

function regenerateScene() {
    const groundY = CONFIG.height - CONFIG.groundLayerCount;
    groundMap = generateGround(CONFIG.width, CONFIG.height, groundY);
    housePos = generateHouse(CONFIG.width, CONFIG.height, groundY);
    trees = generateTrees(CONFIG.width, CONFIG.height, groundY, housePos);
    bushes = generateBushes(CONFIG.width, CONFIG.height, groundY, housePos, trees);
    snowman = generateSnowman(CONFIG.width, CONFIG.height, groundY, housePos, trees);
}

// ============================================================
// Земля
// ============================================================
function generateGround(width, height, groundY) {
    const rows = [];
    let topRow = '';
    for (let x = 0; x < width; x++) topRow += '^';
    rows.push(topRow);

    const chars = [' ', '~', '`', ','];
    const probs = [0.7, 0.15, 0.075, 0.075];
    for (let y = groundY + 1; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
            const r = Math.random();
            let cum = 0, chosen = ' ';
            for (let i = 0; i < chars.length; i++) {
                cum += probs[i];
                if (r < cum) { chosen = chars[i]; break; }
            }
            row += chosen;
        }
        rows.push(row);
    }
    return rows;
}

// ============================================================
// Дом
// ============================================================
function generateHouse(width, height, groundY) {
    if (Math.random() > CONFIG.houseProbability) return null;
    const houseType = Math.random() < 0.5 ? 0 : 1;
    const houseWidth = getHouseWidth(houseType);
    const houseHeight = getHouseHeight(houseType);
    const minX = 5;
    const maxX = width - houseWidth - 5;
    if (maxX < minX) return null;
    const x = Math.floor(minX + Math.random() * (maxX - minX + 1));
    const y = groundY - houseHeight;
    if (y < 1) return null;
    return { x, y, type: houseType, width: houseWidth, height: houseHeight };
}

// ============================================================
// Деревья
// ============================================================
function pickTreeType() {
    const season = weatherData?.season || 'лето';
    if (season === 'зима') return Math.random() < 0.7 ? 'pine' : 'oak';
    const pool = season === 'осень'
        ? ['tree', 'oak', 'birch', 'oak', 'tree', 'pine']
        : ['tree', 'pine', 'oak', 'birch', 'pine', 'tree'];
    return pool[Math.floor(Math.random() * pool.length)];
}

function generateTrees(width, height, groundY, housePos) {
    const trees = [];
    const minX = 2;
    const maxX = width - 15;
    let fL = -Infinity, fR = -Infinity;
    if (housePos) { fL = housePos.x - 5; fR = housePos.x + housePos.width + 5; }

    let treeCount = Math.floor(2 + Math.random() * 5);
    if (!housePos) treeCount = Math.floor(treeCount * 1.2);
    treeCount = Math.floor(treeCount * (width / 120));

    for (let i = 0; i < treeCount; i++) {
        let x, valid = false, attempts = 0;
        while (!valid && attempts < 100) {
            x = minX + Math.random() * (maxX - minX);
            if (x > fL && x < fR) { attempts++; continue; }
            let tooClose = false;
            for (let t of trees) if (Math.abs(t.x - x) < 8) { tooClose = true; break; }
            if (!tooClose) valid = true; else attempts++;
        }
        if (valid) {
            const type = pickTreeType();
            const art = getTreeArt(type);
            const treeTopY = groundY - art.length;
            if (treeTopY >= 1) {
                const dim = getTreeDimensions(type);
                trees.push({ x: Math.floor(x), y: treeTopY, type, width: dim.width, height: dim.height });
            }
        }
    }
    return trees;
}

// ============================================================
// Кусты (несколько видов)
// ============================================================
function generateBushes(width, height, groundY, housePos, trees) {
    const result = [];
    if (Math.random() > CONFIG.bushProbability) return result;

    const count = 1 + Math.floor(Math.random() * 4);

    for (let i = 0; i < count; i++) {
        const art = BUSH_ARTS[Math.floor(Math.random() * BUSH_ARTS.length)];
        const w = Math.max(...art.map(r => r.length));
        const h = art.length;

        let placed = false;
        for (let attempt = 0; attempt < 15 && !placed; attempt++) {
            const x = 2 + Math.floor(Math.random() * (width - w - 4));

            // не пересекаемся с домом
            if (housePos && x + w > housePos.x - 1 && x < housePos.x + housePos.width + 1) continue;

            // не слишком близко к деревьям
            let tooClose = false;
            for (let t of trees) if (Math.abs(t.x - x) < 3) { tooClose = true; break; }
            if (tooClose) continue;

            // не пересекаемся с другими кустами
            for (let b of result) if (Math.abs(b.x - x) < w) { tooClose = true; break; }
            if (tooClose) continue;

            result.push({ x, y: groundY - h, art, width: w, height: h });
            placed = true;
        }
    }
    return result;
}

// ============================================================
// Снеговик
// ============================================================
function generateSnowman(width, height, groundY, housePos, trees) {
    if (!weatherData) return null;
    const snowy = weatherData.season === 'зима' ||
                  (weatherData.weatherId >= 600 && weatherData.weatherId < 700);
    if (!snowy) return null;
    if (Math.random() > CONFIG.snowmanProbability) return null;

    const art = SNOWMAN_ASCII;
    const w = Math.max(...art.map(r => r.length));
    const h = art.length;

    for (let attempt = 0; attempt < 30; attempt++) {
        let x;
        if (housePos && Math.random() < 0.6) {
            const side = Math.random() < 0.5 ? -1 : 1;
            x = side < 0
                ? housePos.x - w - 2
                : housePos.x + housePos.width + 2;
        } else {
            x = 2 + Math.floor(Math.random() * (width - w - 4));
        }

        if (x < 2 || x + w >= width - 2) continue;

        // не пересекаемся с домом
        if (housePos && x + w > housePos.x - 1 && x < housePos.x + housePos.width + 1) continue;

        // не пересекаемся с деревьями
        let bad = false;
        for (const t of trees) {
            if (x + w > t.x && x < t.x + t.width) { bad = true; break; }
        }
        if (bad) continue;

        return { x, y: groundY - h, art, width: w, height: h };
    }
    return null;
}

// ============================================================
// Ветер / Давление / Труба
// ============================================================
function degToCompass(deg) {
    const dirs = ['С','ССВ','СВ','ВСВ','В','ВЮВ','ЮВ','ЮЮВ','Ю','ЮЮЗ','ЮЗ','ЗЮЗ','З','ЗСЗ','СЗ','ССЗ'];
    return dirs[Math.round(deg / 22.5) % 16];
}

function hPaToMmHg(hPa) { return Math.round(hPa * 0.750062); }

function getChimneyPosition() {
    if (!housePos) return { x: -100, y: -100 };
    if (housePos.type === 0) return { x: housePos.x + 16, y: housePos.y + 4 };
    return { x: housePos.x + 18, y: housePos.y + 5 };
}

// ============================================================
// Цвета
// ============================================================
function applyFogToColor(color, fogEnabled) {
    if (!fogEnabled) return color;
    const m = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
    if (!m) return color;
    const r = +m[1], g = +m[2], b = +m[3], f = 0.5;
    return `rgb(${Math.floor(r*(1-f)+128*f)},${Math.floor(g*(1-f)+128*f)},${Math.floor(b*(1-f)+128*f)})`;
}

function getColorForTime(dayColor, nightColor, isDay) { return isDay ? dayColor : nightColor; }
function rgb(r, g, b) { return `rgb(${r},${g},${b})`; }

function isSnowyNow() {
    if (!weatherData) return false;
    return weatherData.season === 'зима' ||
           (weatherData.weatherId >= 600 && weatherData.weatherId < 700);
}

function getHouseColor(char, isDay) {
    let color;
    if (char === '(' || char === ')' || char === '_' || char === '~' || char === '^' || char === '=') {
        color = getColorForTime(rgb(180, 60, 60), rgb(100, 30, 30), isDay);
    } else if (char === '[' || char === ']' || char === '|') {
        color = getColorForTime(rgb(100, 150, 255), rgb(50, 80, 150), isDay);
    } else if (char === '.' || char === '-' || char === '+') {
        color = getColorForTime(rgb(210, 180, 140), rgb(100, 70, 40), isDay);
    } else if (char === 'L') {
        color = getColorForTime(rgb(140, 90, 60), rgb(70, 40, 25), isDay);
    } else {
        color = getColorForTime(rgb(160, 120, 80), rgb(80, 50, 30), isDay);
    }
    return applyFogToColor(color, animationState.fogEnabled);
}

function getCloudColor(isDay) {
    const color = getColorForTime(rgb(255, 255, 255), rgb(120, 120, 120), isDay);
    return applyFogToColor(color, animationState.fogEnabled);
}

function getStarColorWithType(brightness, type) {
    let r, g, b;
    switch (type) {
        case 'white':  r = 255; g = 255; b = 255; break;
        case 'yellow': r = 255; g = 255; b = 100; break;
        case 'red':    r = 255; g = 100; b = 100; break;
        case 'blue':   r = 100; g = 200; b = 255; break;
        case 'purple': r = 200; g = 100; b = 255; break;
        default:       r = 255; g = 255; b = 255;
    }
    const f = 0.2 + 0.8 * Math.max(0, Math.min(1, brightness));
    return applyFogToColor(rgb(Math.floor(r*f), Math.floor(g*f), Math.floor(b*f)), animationState.fogEnabled);
}

function getMoonColor()  { return applyFogToColor(rgb(240, 240, 220), animationState.fogEnabled); }
function getSunColor()   { return applyFogToColor(rgb(255, 255, 100), animationState.fogEnabled); }
function getBirdColor(isDay) { return applyFogToColor(getColorForTime(rgb(50,50,50), rgb(30,30,30), isDay), animationState.fogEnabled); }
function getAirplaneColor() { return applyFogToColor(rgb(200, 200, 200), animationState.fogEnabled); }

function getRainColor() {
    const hues = [rgb(100,150,255), rgb(70,130,255), rgb(135,206,250), rgb(173,216,230), rgb(176,224,230), rgb(65,105,225)];
    return hues[Math.floor(Math.random() * hues.length)];
}
function getSnowColor() {
    return SNOW_PALETTE[Math.floor(Math.random() * SNOW_PALETTE.length)];
}
function getLightningColor(age, maxAge) {
    if (maxAge <= 0) return rgb(255, 255, 255);
    const intensity = 1 - (age / maxAge);
    const val = Math.floor(255 * Math.max(0, Math.min(1, intensity)));
    return rgb(val, val, val);
}
function getLeafColor() {
    const colors = [rgb(255,140,0), rgb(218,165,32), rgb(184,134,11), rgb(205,92,92), rgb(160,82,45)];
    return applyFogToColor(colors[Math.floor(Math.random() * colors.length)], animationState.fogEnabled);
}
function getFireflyColor(brightness) {
    let color;
    if (brightness > 0.8) color = rgb(255,255,150);
    else if (brightness > 0.5) color = rgb(200,255,100);
    else color = rgb(150,200,80);
    return applyFogToColor(color, animationState.fogEnabled);
}
function getSnowmanColor(isDay) {
    return applyFogToColor(getColorForTime(rgb(245, 248, 255), rgb(180, 190, 210), isDay), animationState.fogEnabled);
}
function getSnowmanAccentColor(isDay) {
    return applyFogToColor(getColorForTime(rgb(255, 140, 0), rgb(180, 80, 0), isDay), animationState.fogEnabled);
}
function getRoofSnowColor() {
    return applyFogToColor(ROOF_SNOW_COLOR, animationState.fogEnabled);
}

// ============================================================
// Луна
// ============================================================
function julianDate(year, month, day) {
    let Y = year, M = month;
    if (M <= 2) { Y -= 1; M += 12; }
    const A = Math.floor(Y / 100);
    const B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (Y + 4716)) + Math.floor(30.6001 * (M + 1)) + day + B - 1524.5;
}
function fract(x) { return x - Math.floor(x); }
function computeMoonPhaseInfo(date) {
    const JD = julianDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    const IP = fract((JD - 2451550.1) / 29.530588853);
    const age = IP * 29.530588853;

    let idx;
    if (age < 1.84566) idx = 0;
    else if (age < 5.53699) idx = 1;
    else if (age < 9.22831) idx = 2;
    else if (age < 12.91963) idx = 3;
    else if (age < 16.61096) idx = 4;
    else if (age < 20.30228) idx = 5;
    else if (age < 23.99361) idx = 6;
    else if (age < 27.68493) idx = 7;
    else idx = 0;

    const names = ["Новолуние","Молодая Луна","Первая четверть","Прибывающая Луна","Полнолуние","Убывающая Луна","Последняя четверть","Старая Луна"];
    return { index: idx, name: names[idx], ageDays: age };
}
function getMoonPhase(date = new Date()) { return computeMoonPhaseInfo(date).index; }

// ============================================================
// Погода (mock + real)
// ============================================================
function generateMockWeather() {
    const seasons = ['зима', 'весна', 'лето', 'осень'];
    const season = seasons[Math.floor(Math.random() * 4)];
    const start = new Date(2020, 0, 1).getTime();
    const end = new Date(2025, 11, 31).getTime();
    const mockDate = new Date(start + Math.random() * (end - start));
    const hour = Math.floor(Math.random() * 24);
    mockDate.setHours(hour, Math.floor(Math.random()*60), Math.floor(Math.random()*60));

    let baseTemp;
    switch (season) {
        case 'зима':  baseTemp = -30 + Math.random() * 20; break;
        case 'весна': baseTemp = -5 + Math.random() * 20;  break;
        case 'лето':  baseTemp = 15 + Math.random() * 20;  break;
        case 'осень': baseTemp = 0 + Math.random() * 20;   break;
    }
    const temp = Math.round(baseTemp);
    const feelsLike = Math.round(temp - 2 + Math.random() * 4);

    const types = [
        { id: 800, main: 'Clear', description: 'ясно' },
        { id: 801, main: 'Clouds', description: 'облачно' },
        { id: 802, main: 'Clouds', description: 'пасмурно' },
        { id: 500, main: 'Rain', description: 'дождь' },
        { id: 600, main: 'Snow', description: 'снег' },
        { id: 700, main: 'Mist', description: 'туман' },
        { id: 200, main: 'Thunderstorm', description: 'гроза' },
    ];
    const weather = types[Math.floor(Math.random() * types.length)];

    return {
        temp, feelsLike,
        windSpeed: parseFloat((Math.random() * 10).toFixed(1)),
        windDeg: Math.floor(Math.random() * 360),
        humidity: Math.floor(Math.random() * 100),
        precipitation: Math.random() * 5,
        weatherId: weather.id,
        weatherMain: weather.main,
        weatherDescription: weather.description,
        clouds: weather.id >= 800 ? (weather.id === 800 ? 0 : 40 + Math.random() * 60) : 0,
        isDay: hour >= 6 && hour < 20,
        pressure: Math.floor(980 + Math.random() * 50),
        mockDate,
        season,
    };
}

async function fetchWeather() {
    if (!CONFIG.apiKey || CONFIG.apiKey === 'YOUR_API_KEY') {
        console.log('Тестовый режим: генерация случайной погоды');
        isTestMode = true;
        hudElements.testModeIndicator.classList.remove('hidden');
        useMockWeather();
        return;
    }
    isTestMode = false;
    hudElements.testModeIndicator.classList.add('hidden');

    try {
        const url = `https://api.openweathermap.org/data/2.5/weather?lat=${CONFIG.lat}&lon=${CONFIG.lon}&appid=${CONFIG.apiKey}&units=${CONFIG.units}&lang=${CONFIG.lang}`;
        const r = await fetch(url);
        if (!r.ok) throw new Error('Ошибка получения погоды');
        const data = await r.json();

        let precipitation = 0;
        if (data.rain) precipitation = data.rain['1h'] || data.rain['3h'] || 0;
        else if (data.snow) precipitation = data.snow['1h'] || data.snow['3h'] || 0;

        weatherData = {
            temp: Math.round(data.main.temp),
            feelsLike: Math.round(data.main.feels_like),
            windSpeed: data.wind.speed,
            windDeg: data.wind.deg,
            humidity: data.main.humidity,
            precipitation,
            weatherId: data.weather[0].id,
            weatherMain: data.weather[0].main,
            weatherDescription: data.weather[0].description,
            clouds: data.clouds.all,
            isDay: isDayTime(data.sys.sunrise, data.sys.sunset),
            cityName: data.name || CONFIG.locationName,
            pressure: data.main.pressure,
            season: getSeasonFromDate(new Date(data.dt * 1000)),
        };

        animationState.moonPhase = getMoonPhase();
        updateHUD();
        resetAnimations();
        regenerateScene();
    } catch (error) {
        console.error('Weather fetch error:', error);
        hudElements.location.textContent = 'Ошибка загрузки';
    }
}

function useMockWeather() {
    const mock = generateMockWeather();
    weatherData = {
        temp: mock.temp,
        feelsLike: mock.feelsLike,
        windSpeed: mock.windSpeed,
        windDeg: mock.windDeg,
        humidity: mock.humidity,
        precipitation: mock.precipitation,
        weatherId: mock.weatherId,
        weatherMain: mock.weatherMain,
        weatherDescription: mock.weatherDescription,
        clouds: mock.clouds,
        isDay: mock.isDay,
        cityName: CONFIG.locationName,
        pressure: mock.pressure,
        mockDate: mock.mockDate,
        season: mock.season,
    };
    animationState.moonPhase = getMoonPhase(mock.mockDate);
    updateHUD();
    resetAnimations();
    regenerateScene();
    updateTestModeIndicator();
}

function isDayTime(sunrise, sunset) {
    const now = Math.floor(Date.now() / 1000);
    return now > sunrise && now < sunset;
}

function getSeasonFromDate(date) {
    const m = date.getMonth();
    if (m >= 2 && m <= 4) return 'весна';
    if (m >= 5 && m <= 7) return 'лето';
    if (m >= 8 && m <= 10) return 'осень';
    return 'зима';
}

// ============================================================
// HUD
// ============================================================
function updateHUD() {
    if (!weatherData) return;
    hudElements.location.textContent = weatherData.cityName;
    hudElements.lat.textContent = CONFIG.lat.toFixed(2);
    hudElements.lon.textContent = CONFIG.lon.toFixed(2);
    hudElements.temp.textContent = `${weatherData.temp}°C`;
    hudElements.feels.textContent = `${weatherData.feelsLike}°C`;
    hudElements.wind.textContent = weatherData.windSpeed.toFixed(1);
    hudElements.windDir.textContent = weatherData.windDeg !== undefined ? degToCompass(weatherData.windDeg) : '-';
    hudElements.humidity.textContent = weatherData.humidity;
    hudElements.precip.textContent = weatherData.precipitation.toFixed(1);
    hudElements.description.textContent = weatherData.weatherDescription || '—';
    hudElements.pressure.textContent = weatherData.pressure ? hPaToMmHg(weatherData.pressure) : '—';
}

function updateTestModeIndicator() {
    if (isTestMode && weatherData && weatherData.mockDate) {
        const d = weatherData.mockDate;
        const timeStr = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const dateStr = d.toLocaleDateString('ru-RU');
        const moonInfo = computeMoonPhaseInfo(d);
        hudElements.testTime.textContent = `${dateStr} ${timeStr}, ${weatherData.season}, ${weatherData.weatherDescription}, луна: ${moonInfo.name}`;
    }
}

function updateClock() {
    const now = new Date();
    hudElements.time.textContent = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (isTestMode) updateTestModeIndicator();
}

// ============================================================
// Созвездие
// ============================================================
function generateConstellation() {
    const pattern = [
        { x: 3, y: 0 }, { x: 8, y: 0 }, { x: 11, y: 1 }, { x: 16, y: 2 },
        { x: 23, y: 3 }, { x: 15, y: 4 }, { x: 21, y: 5 }
    ];
    const startX = 5, startY = 3;
    const out = [];
    for (const p of pattern) {
        const px = p.x + startX, py = p.y + startY;
        if (px >= 0 && px < CONFIG.width && py >= 0 && py < CONFIG.height) {
            const color = (p.x === 23 && p.y === 3) ? rgb(255,255,150) : rgb(220,240,255);
            out.push({ x: px, y: py, color });
        }
    }
    return out;
}

// ============================================================
// resetAnimations
// ============================================================
function resetAnimations() {
    if (!weatherData) return;

    animationState.particles = [];
    animationState.clouds = [];
    animationState.birds = [];
    animationState.airplanes = [];
    animationState.leaves = [];
    animationState.fireflies = [];
    animationState.stars = [];
    animationState.smoke = [];
    animationState.splashes = [];
    animationState.meteors = [];
    animationState.lightningStrikes = [];
    animationState.flashAlpha = 0;
    animationState.constellation = [];

    const weatherId = weatherData.weatherId;
    const isDay = weatherData.isDay;
    const cloudCover = weatherData.clouds;
    const groundY = CONFIG.height - CONFIG.groundLayerCount;
    const precipitation = weatherData.precipitation;

    let windVx = 0;
    if (weatherData.windDeg !== undefined) {
        const rad = weatherData.windDeg * Math.PI / 180;
        windVx = -weatherData.windSpeed * Math.sin(rad);
    }

    // Облака
    const cloudCount = Math.floor(cloudCover / 8 * (CONFIG.width / 120)) + 2;
    for (let i = 0; i < cloudCount; i++) {
        animationState.clouds.push({
            x: Math.random() * CONFIG.width,
            y: 2 + Math.random() * 8,
            speed: 0.1 + Math.random() * 0.3,
            shape: Math.floor(Math.random() * ALL_CLOUD_SHAPES.length)
        });
    }

    // Звёзды
    if (!isDay) {
        const skyHeight = CONFIG.height - 5;
        const starCount = Math.floor(skyHeight * CONFIG.width * CONFIG.starDensity);
        for (let i = 0; i < starCount; i++) {
            const x = Math.random() * CONFIG.width;
            const y = Math.random() * (CONFIG.height - 5);
            if (isPointInAnyObject(x, y)) continue;
            const rand = Math.random();
            let colorType;
            if (rand < 0.7) colorType = 'white';
            else if (rand < 0.8) colorType = 'yellow';
            else if (rand < 0.9) colorType = 'red';
            else if (rand < 0.97) colorType = 'blue';
            else colorType = 'purple';

            animationState.stars.push({
                x, y,
                brightnessBase: 0.3 + Math.random() * 0.7,
                flickerSpeed: 1 + Math.random() * 0.05,
                flickerPhase: Math.random() * 100,
                colorType,
            });
        }
        if (Math.random() < CONFIG.constellationChance) {
            animationState.constellation = generateConstellation();
        }
    }

    // Птицы
    if (isDay && weatherId >= 800 && weatherId < 900 && Math.random() > 0.5) {
        const birdCount = Math.floor((3 + Math.random() * 5) * (CONFIG.width / 100));
        for (let i = 0; i < birdCount; i++) {
            animationState.birds.push({
                x: -5 - Math.random() * 20,
                y: 4 + Math.random() * 8,
                speed: 0.5 + Math.random() * 0.8,
                frame: Math.floor(Math.random() * 2)
            });
        }
    }

    // Самолёт
    if (Math.random() > 0.9) {
        animationState.airplanes.push({
            x: -15,
            y: 3 + Math.random() * 5,
            speed: 0.8 + Math.random() * 1.0
        });
    }

    // Листья
    const isLeavesSeason = (weatherData.season === 'лето' || weatherData.season === 'осень') && isDay;
    if (isLeavesSeason && trees.length > 0) {
        const leavesPerTree = weatherData.season === 'лето' ? 0.5 : 1;
        const totalLeaves = Math.floor(leavesPerTree * trees.length * (CONFIG.width / 100));
        for (let i = 0; i < totalLeaves; i++) {
            const tree = trees[Math.floor(Math.random() * trees.length)];
            const art = getTreeArt(tree.type);
            const tW = Math.max(...art.map(row => row.length));
            const tH = art.length;
            const x = tree.x + Math.random() * tW;
            const y = tree.y + Math.random() * (tH * 0.6);
            let vy = 0.2 + Math.random() * 0.5;
            let vx = 0;
            if (Math.abs(windVx) > 0.5) vx = windVx > 0 ? vy : -vy;
            vx += (Math.random() - 0.5) * 0.2;
            let color;
            if (weatherData.season === 'лето') color = rgb(50, 100 + Math.floor(Math.random() * 100), 50);
            else color = getLeafColor();
            animationState.leaves.push({
                x, y, vx, vy,
                char: ['+', '*', '~', '.'][Math.floor(Math.random() * 4)],
                color
            });
        }
    }

    // Осадки
    const isRain = weatherId >= 500 && weatherId < 600;
    const isSnow = weatherId >= 600 && weatherId < 700;
    const isThunder = weatherId >= 200 && weatherId < 300;
    const isDrizzle = weatherId >= 300 && weatherId < 400;

    const MAX_R = 80, MAX_T = 100, MAX_S = 60, MIN_P = 5;
    let baseParticleCount = 0;
    if (isRain || isDrizzle || isThunder) {
        const intensity = Math.min(1, precipitation / 10);
        const maxT = isThunder ? MAX_T : MAX_R;
        baseParticleCount = Math.floor(MIN_P + (maxT - MIN_P) * intensity);
    } else if (isSnow) {
        const intensity = Math.min(1, precipitation / 5);
        baseParticleCount = Math.floor(MIN_P + (MAX_S - MIN_P) * intensity);
    }
    const count = Math.floor(baseParticleCount * (CONFIG.width / 100));

    if (isRain || isDrizzle || isThunder) {
        for (let i = 0; i < count; i++) {
            let vy = 4 + Math.random() * 3;
            let vx = 0, char = '|';
            if (Math.abs(windVx) > 0.5) {
                if (windVx > 0) { char = '\\'; vx = vy; }
                else { char = '/'; vx = -vy; }
            }
            const col = (isThunder && Math.random() > 0.95) ? getLightningColor(0, 1) : getRainColor();
            animationState.particles.push({
                x: Math.random() * CONFIG.width,
                y: Math.random() * CONFIG.height,
                vx, vy, char, type: 'rain', color: col
            });
        }
    } else if (isSnow) {
        for (let i = 0; i < count; i++) {
            let vy = 1 + Math.random() * 1.5;
            let vx = 0;
            if (Math.abs(windVx) > 0.5) vx = windVx > 0 ? vy : -vy;
            vx += (Math.random() - 0.5) * 0.2;
            animationState.particles.push({
                x: Math.random() * CONFIG.width,
                y: Math.random() * CONFIG.height,
                vx, vy, char: '*', type: 'snow', color: getSnowColor()
            });
        }
    }

    animationState.fogEnabled = (weatherId >= 700 && weatherId < 800);

    // Дым
    if (!isRain && !isThunder && !isSnow && housePos) {
        const ch = getChimneyPosition();
        if (ch.x >= 0 && ch.x < CONFIG.width && ch.y >= 0 && ch.y < CONFIG.height) {
            for (let i = 0; i < 15; i++) {
                animationState.smoke.push({
                    x: ch.x + (Math.random() - 0.5) * 2,
                    y: ch.y - 2 - Math.random() * 2,
                    speedY: 0.1 + Math.random() * 0.2,
                    drift: (weatherData.windSpeed * 0.01) * (Math.random() - 0.5) + (weatherData.windSpeed * 0.02) * (Math.random() > 0.5 ? 1 : -1),
                    age: 0,
                    maxAge: 50 + Math.floor(Math.random() * 50),
                    char: ['o', '.', '~', '·'][Math.floor(Math.random() * 4)]
                });
            }
        }
    }
}

// ============================================================
// ASCII-АРТ
// ============================================================
const TREE_ASCII = [
    "             # #### ####",
    "           ### \\/#\\### //####",
    "          ##\\/#/ \\///##/_/##/_#",
    "        ###  \\/###\/ \\/ # ###",
    "      ##_\\_#\\_\\## { #/###_/_####",
    "     ## #### # \\ #{ {  #### ##/##",
    "      __#_--###`  \{,###---###-~",
    "                \\ }{",
    "                 }}{",
    "                 }}{",
    "                 {{}",
    "           , -=-~{ .-^- _"
];

const PINE_TREE_ASCII = [
    "          &&& &&  & &&",
    "      && &\\/&\\\& ()\/ @, &&",
    "      &\\/(/&/&/\/& /_/)_&/_&",
    "   &() &\\/&/()//&\\/ '%\" & ()",
    "  &_\\_&&_\\ /& |&&/&__%_/_& &&",
    "&&   && & &\ &| /& & % ()& /&&",
    " ()&_---()&\\&\\|&&-&&--%---()~",
    "     &&     \\|||",
    "             |||",
    "             |||",
    "             |||",
    "       , -=-~  .-^- _"
];

// Дуб — в стиле TREE_ASCII, с диагональными ветками
const OAK_TREE_ASCII = [
    "          ### # ## ###",
    "        #### #\\##/ # ####",
    "       ### ##\\/##\\/## ###",
    "      #### #/## ##\\# ####",
    "     ### ##\\/## ##\\/## ###",
    "      #### #\\## ##/ # ####",
    "       ### ##/\\##/\\## ###",
    "          ### # ## ###",
    "              } {",
    "              } {",
    "              { }",
    "        , -=-~{ .-^- _"
];

// Берёза — плотная крона из точек и звёздочек, тонкий ствол
const BIRCH_TREE_ASCII = [
    "      . *. .",
    "    * .*. * . *",
    "   . *. * .*. * .",
    "    * .*. * . *",
    "   . *. * .*. * .",
    "    * .*. * . *",
    "      . *. .",
    "         \\|/",
    "          |",
    "          |",
    "          |",
    "   , -=-~  .-^- _"
];

// Кусты — 4 вида, по 3 строки
const BUSH_ARTS = [
    [
        "     ###",
        "   #######",
        " ## # ## ##"
    ],
    [
        "  ##  ##  ##",
        " ## ### ## ###",
        "##############"
    ],
    [
        "    ## #",
        "  ## ####",
        " ## ### ##"
    ],
    [
        " # # ## # #",
        "## # ## # ##"
    ]
];

// Снеговик — 4 строки
const SNOWMAN_ASCII = [
    "    ___",
    "   (o o)",
    "  /( . )\\",
    "   ( . )"
];

const TREE_ARTS = {
    tree:  TREE_ASCII,
    pine:  PINE_TREE_ASCII,
    oak:   OAK_TREE_ASCII,
    birch: BIRCH_TREE_ASCII,
};

const HOUSE_TYPE0 = [
    "               (",
    "                  ",
    "                 )",
    "               ( _",
    "        ________|_|________",
    "       /\\LLLLLLLLLLLLLLLLLL\\",
    "      //_\\LLLLLLL\\    /\\LLLL\\",
    "     //___\\LLLLLLL\\__/  \\LLLL\\",
    "    //_____\\LLLLLLL\\ |[]|LLLLL\\",
    "   //_______\\LLLLLLL\\|__|LLLLLL\\",
    "  /XXXXXXXXXX\\LLLLLLLLLLLLLLLLLL\\",
    " /_I_II  I__I_\\LLLLLLLLLLLLLLLLLL\\",
    "   I_I|  I__I_____[]_|_[]_____I",
    "   I_II  I__I_____[]_|_[]_____I",
    "   I II__I  I     XXXXXXX     I",
    " ~~~~~   ~~~~~~~~~~~~~~~~~~~~~~~"
];

const HOUSE_TYPE1 = [
    "                             /^\\",
    "                 (          //^\\\\",
    "                           //   \\\\",
    "                   )      //     \\\\",
    "                 ( _     //       \\\\",
    "                  |_|   //    _    \\\\",
    "               __ |_|__//    (+)    \\\\",
    "              /LLLLLLL//      ~      \\\\",
    "             /LLLLLLL//               \\\\",
    "            /LLLLLLL//                 \\\\",
    "           /LLLLLLL//  |~[|]~| |~[|]~|  \\\\",
    "           ^| [|] //   | [|] | | [|] |   \\\\",
    "            | [|] ^|   |_[|]_| |_[|]_|   |^",
    "         ___|______|                     |",
    "        /LLLLLLLLLL|_____________________|",
    "       /LLLLLLLLLLL/LLLLLLLLLLLLLLLLLLLLLL\\",
    "      /LLLLLLLLLLL/LLLLLLLLLLLLLLLLLLLLLLLL\\",
    "      ^||^^^^^^^^/LLLLLLLLLLLLLLLLLLLLLLLLLL\\",
    "       || |~[|]~|^^||^^^^^^^^^^||^|~[|]~|^||^^",
    "       || | [|] |  ||  |~~~~|  || | [|] | ||",
    "       || |_[|]_|  ||  | [] |  || |_[|]_| ||",
    "       ||__________||  |   o|  ||_________||",
    "       ||][][][][][||  | [] |  ||[][][][][||",
    "       ||[][][][][]||_-`----'-_||][][][][]||"
];

// Облака
const CLOUD_SHAPES = [
    [ "   .--.   ", " .-(    ). ", "(___.__)_)" ],
    [ "      _  _   ", "    ( `   )_ ", "   (    )    `)", "    \\_  (___  )" ],
    [ "     .--.    ", "  .-(    ).  ", " (___.__)__) " ],
    [ "   _  _   ", "  ( `   )_ ", " (    )   `)", "  `--'     " ]
];

// Дополнительные облака (без грозового). Перистое — широкое, 5 строк.
const CLOUD_SHAPES_EXTRA = [
    // Кучевое
    [ "    .--.    ", " .-(    )-. ", "(__________)" ],
    // Перистое — широкое, многослойное
    [
        "   ~~~~~      ~~~~~   ",
        "  ~~~~~~~~~~~~~~~~~~  ",
        " ~~~~~~~~~~~~~~~~~~~~~~ ",
        "   ~~~~~    ~~~    ~~~~  "
    ],
    // Плотное
    [ "     ___ ___   ", "   .'   Y   `.  ", "  (___________ )", "   `--.____.--' " ]
];

const ALL_CLOUD_SHAPES = [...CLOUD_SHAPES, ...CLOUD_SHAPES_EXTRA];

const MOON_PHASES = [
    [
        "       _..._     ",
        "     .:::::::.    ",
        "    ::O::::::::   ",
        "    ::::::O::::   ",
        "    `:::::::O:'   ",
        "      `':::''     "
    ],
    [
        "       _..._     ",
        "     .::::. `.    ",
        "    ::O::::.  :    ",
        "    ::::::O:  :    ",
        "    `::::::' .'    ",
        "      `'::'-'      "
    ],
    [
        "       _..._     ",
        "     .::::  `.    ",
        "    ::O:::    :    ",
        "    ::::::    :    ",
        "    `:::::   .'    ",
        "      `'::.-'      "
    ],
    [
        "       _..._     ",
        "     .::'   `.    ",
        "    ::O       :    ",
        "    :::       :    ",
        "    `::.     .'    ",
        "      `':..-'      "
    ],
    [
        "       _..._     ",
        "     .'     `.    ",
        "    :         :    ",
        "    :         :    ",
        "    `.       .'    ",
        "      `-...-'      "
    ],
    [
        "       _..._     ",
        "     .'   `::.    ",
        "    :       :::    ",
        "    :       :::    ",
        "    `.     .O:'    ",
        "      `-..:''      "
    ],
    [
        "       _..._     ",
        "     .'  ::::.    ",
        "    :    ::::::    ",
        "    :    :O::::    ",
        "    `.   :::O:'    ",
        "      `-.::''      "
    ],
    [
        "       _..._     ",
        "     .' .::::.    ",
        "    :  O:::::::    ",
        "    :  :::O::::    ",
        "    `. '::::O:'    ",
        "      `-.::''    "
    ]
];
const MOON_PHASE_MAP = [4, 5, 6, 7, 0, 1, 2, 3];

const AIRPLANE_ASCII = [
    "           _",
    "         -=\\`\\",
    "     |\\ ____\\_\\__",
    "   -=\\c`\"\"\"\"\"\"\" \"`)",
    "      `~~~~~/ /~~`",
    "        -==/ /",
    "          '-'"
];

const SUN_ASCII = [
    "      ;   :   ;",
    "   .   \\_,!,_/   ,",
    "    `.,'     `.,'",
    "     /         \\",
    "~ -- :         : -- ~",
    "     \\         /",
    "    ,'`._   _.'`.",
    "   '   / `!` \\   `",
    "      ;   :   ;"
];

// ============================================================
// Молнии
// ============================================================
function generateLightningBranch(startX, startY, steps, parentDx, parentDy, groundY) {
    const points = [];
    let x = startX, y = startY;
    for (let i = 0; i < steps; i++) {
        let dx = Math.round(parentDx + (Math.random() - 0.5) * 2);
        let dy = 1;
        if (dx < -1) dx = -1;
        if (dx > 1) dx = 1;
        x += dx; y += dy;
        if (x < 0 || x >= CONFIG.width || y >= CONFIG.height) break;
        let char = dx < 0 ? '/' : (dx > 0 ? '\\' : '|');
        points.push({ x, y, char });
        if (y >= groundY || isSolidAt(x, y)) { points[points.length - 1].char = '*'; break; }
    }
    return points;
}

function generateLightning(startX, startY) {
    const groundY = CONFIG.height - CONFIG.groundLayerCount;
    const sx = Math.round(startX), sy = Math.round(startY);
    const points = [{ x: sx, y: sy, char: '+' }];
    let x = sx, y = sy;
    const maxSteps = Math.ceil(CONFIG.height - sy) + 30;
    for (let i = 0; i < maxSteps; i++) {
        let dx = Math.round((Math.random() - 0.5) * 3);
        let dy = 1;
        if (Math.random() < 0.2) dx = Math.round((Math.random() - 0.5) * 5);
        if (dx < -2) dx = -2;
        if (dx > 2) dx = 2;
        x += dx; y += dy;
        if (x < 0) x = 0;
        if (x >= CONFIG.width) x = CONFIG.width - 1;
        if (y >= CONFIG.height) break;
        let char = dx < 0 ? '/' : (dx > 0 ? '\\' : '|');
        points.push({ x, y, char });
        if (y >= groundY || isSolidAt(x, y)) { points[points.length - 1].char = '*'; break; }
        if (Math.random() < 0.2) points.push(...generateLightningBranch(x, y, 5, dx, dy, groundY));
    }
    return points;
}

// ============================================================
// Рендер
// ============================================================
function renderColoredBuffer(charBuffer, colorBuffer) {
    let html = '';
    for (let y = 0; y < charBuffer.length; y++) {
        const row = charBuffer[y], colorRow = colorBuffer[y];
        let lastColor = null, segment = '';
        for (let x = 0; x < row.length; x++) {
            const ch = row[x], color = colorRow[x];
            if (color !== lastColor) {
                if (segment) html += `<span style="color:${lastColor}">${segment}</span>`;
                lastColor = color;
                segment = ch;
            } else {
                segment += ch;
            }
        }
        if (segment) html += `<span style="color:${lastColor}">${segment}</span>`;
        html += '\n';
    }
    return html;
}

function getFoliageColor(season, isDay) {
    let baseColor;
    switch (season) {
        case 'лето': baseColor = isDay ? rgb(34, 139, 34) : rgb(0, 60, 0); break;
        case 'осень': baseColor = isDay ? rgb(255, 140, 0) : rgb(139, 69, 19); break;
        case 'зима':  baseColor = isDay ? rgb(220, 220, 220) : rgb(128, 128, 128); break;
        default:      baseColor = isDay ? rgb(60, 179, 113) : rgb(34, 100, 34);
    }
    return applyFogToColor(baseColor, animationState.fogEnabled);
}
function getTrunkColor(isDay) {
    return applyFogToColor(isDay ? rgb(101, 67, 33) : rgb(60, 40, 20), animationState.fogEnabled);
}
function getGroundColor(season, isDay) {
    let baseColor;
    switch (season) {
        case 'лето': baseColor = isDay ? rgb(34, 139, 34) : rgb(0, 60, 0); break;
        case 'осень': baseColor = isDay ? rgb(139, 90, 43) : rgb(80, 50, 20); break;
        case 'зима':  baseColor = isDay ? rgb(220, 220, 220) : rgb(128, 128, 128); break;
        default:      baseColor = isDay ? rgb(60, 179, 113) : rgb(34, 100, 34);
    }
    return applyFogToColor(baseColor, animationState.fogEnabled);
}

function fillObjectBackground(art, x0, y0, color, charBuffer, colorBuffer) {
    for (let i = 0; i < art.length; i++) {
        const row = art[i];
        let first = -1, last = -1;
        for (let j = 0; j < row.length; j++) {
            if (row[j] !== ' ') { if (first === -1) first = j; last = j; }
        }
        if (first === -1) continue;
        const y = y0 + i;
        if (y < 0 || y >= CONFIG.height) continue;
        for (let x = x0 + first; x <= x0 + last; x++) {
            if (x >= 0 && x < CONFIG.width) {
                charBuffer[y][x] = ' ';
                colorBuffer[y][x] = color;
            }
        }
    }
}

// ============================================================
// Сцена
// ============================================================
function buildScene() {
    const charBuffer = Array(CONFIG.height).fill().map(() => Array(CONFIG.width).fill(' '));
    const colorBuffer = Array(CONFIG.height).fill().map(() => Array(CONFIG.width).fill('#000'));

    const groundY = CONFIG.height - CONFIG.groundLayerCount;
    const isDay = weatherData ? weatherData.isDay : true;

    // Земля
    for (let y = groundY; y < CONFIG.height; y++) {
        const rowGround = groundMap[y - groundY] || '';
        for (let x = 0; x < CONFIG.width; x++) {
            charBuffer[y][x] = rowGround[x] || ' ';
            const color = (y === groundY)
                ? getGroundColor(weatherData.season, isDay)
                : getColorForTime(rgb(101,67,33), rgb(60,40,20), isDay);
            colorBuffer[y][x] = applyFogToColor(color, animationState.fogEnabled);
        }
    }

    // Звёзды
    if (weatherData && !weatherData.isDay) {
        for (const star of animationState.stars) {
            const x = Math.floor(star.x), y = Math.floor(star.y);
            if (y < groundY && x >= 0 && x < CONFIG.width) {
                const b = star.brightnessBase * (0.7 + 0.3 * Math.sin(animationState.phase * star.flickerSpeed + star.flickerPhase));
                let char = '.';
                if (b > 0.8) char = '+';
                else if (b > 0.5) char = '*';
                else if (b > 0.2) char = '.';
                else continue;
                charBuffer[y][x] = char;
                colorBuffer[y][x] = getStarColorWithType(b, star.colorType);
            }
        }
        for (const star of animationState.constellation) {
            if (star.y < groundY && star.x >= 0 && star.x < CONFIG.width) {
                charBuffer[star.y][star.x] = '*';
                colorBuffer[star.y][star.x] = star.color;
            }
        }
    }

    // Метеоры
    for (const meteor of animationState.meteors) {
        for (let i = 0; i < meteor.trail.length; i++) {
            const t = meteor.trail[i];
            const tx = Math.floor(t.x), ty = Math.floor(t.y);
            if (ty < groundY && tx >= 0 && tx < CONFIG.width) {
                let trailChar;
                if (i === 0) trailChar = 'O';
                else { const r = Math.random(); trailChar = r < 0.33 ? '*' : (r < 0.66 ? '+' : '.'); }
                charBuffer[ty][tx] = trailChar;
                const b = 1.0 - i * 0.15;
                colorBuffer[ty][tx] = applyFogToColor(rgb(Math.floor(255*b), Math.floor(255*b), Math.floor(200*b)), animationState.fogEnabled);
            }
        }
    }

    // Солнце / Луна
    if (weatherData) {
        if (!weatherData.isDay) {
            const moonArt = MOON_PHASES[MOON_PHASE_MAP[animationState.moonPhase]];
            const sx = CONFIG.width - 20;
            fillObjectBackground(moonArt, sx, 1, '#000', charBuffer, colorBuffer);
            for (let i = 0; i < moonArt.length; i++)
                for (let j = 0; j < moonArt[i].length; j++) {
                    const x = sx + j, y = 1 + i;
                    if (x < CONFIG.width && y < groundY && moonArt[i][j] !== ' ') {
                        charBuffer[y][x] = moonArt[i][j];
                        colorBuffer[y][x] = getMoonColor();
                    }
                }
        } else {
            const sx = CONFIG.width - 25;
            fillObjectBackground(SUN_ASCII, sx, 1, '#000', charBuffer, colorBuffer);
            for (let i = 0; i < SUN_ASCII.length; i++)
                for (let j = 0; j < SUN_ASCII[i].length; j++) {
                    const x = sx + j, y = 1 + i;
                    if (x < CONFIG.width && y < groundY && SUN_ASCII[i][j] !== ' ') {
                        charBuffer[y][x] = SUN_ASCII[i][j];
                        colorBuffer[y][x] = getSunColor();
                    }
                }
        }
    }

    // Облака
    for (const cloud of animationState.clouds) {
        const shape = ALL_CLOUD_SHAPES[cloud.shape] || ALL_CLOUD_SHAPES[0];
        const cx = Math.floor(cloud.x), cy = Math.floor(cloud.y);
        fillObjectBackground(shape, cx, cy, '#000', charBuffer, colorBuffer);
        for (let i = 0; i < shape.length; i++)
            for (let j = 0; j < shape[i].length; j++) {
                const x = cx + j, y = cy + i;
                if (x >= 0 && x < CONFIG.width && y >= 0 && y < groundY && shape[i][j] !== ' ') {
                    charBuffer[y][x] = shape[i][j];
                    colorBuffer[y][x] = getCloudColor(isDay);
                }
            }
    }

    // Деревья
    for (const tree of trees) {
        const art = getTreeArt(tree.type);
        for (let i = 0; i < art.length; i++)
            for (let j = 0; j < art[i].length; j++) {
                const ch = art[i][j];
                if (ch === ' ') continue;
                const x = tree.x + j, y = tree.y + i;
                if (x < 0 || x >= CONFIG.width || y >= groundY) continue;
                if (charBuffer[y][x] !== ' ') continue;
                charBuffer[y][x] = ch;
                if ('|{}'.includes(ch)) colorBuffer[y][x] = getTrunkColor(isDay);
                else colorBuffer[y][x] = getFoliageColor(weatherData.season, isDay);
            }
    }

    // Кусты
    for (const bush of bushes) {
        const art = bush.art;
        for (let i = 0; i < art.length; i++)
            for (let j = 0; j < art[i].length; j++) {
                const ch = art[i][j];
                if (ch === ' ') continue;
                const x = bush.x + j, y = bush.y + i;
                if (x < 0 || x >= CONFIG.width || y >= groundY) continue;
                if (charBuffer[y][x] !== ' ') continue;
                charBuffer[y][x] = ch;
                colorBuffer[y][x] = getFoliageColor(weatherData.season, isDay);
            }
    }

    // Снеговик
    if (snowman) {
        const art = snowman.art;
        for (let i = 0; i < art.length; i++)
            for (let j = 0; j < art[i].length; j++) {
                const ch = art[i][j];
                if (ch === ' ') continue;
                const x = snowman.x + j, y = snowman.y + i;
                if (x < 0 || x >= CONFIG.width || y >= groundY) continue;
                charBuffer[y][x] = ch;
                if (ch === '>' || ch === 'o') colorBuffer[y][x] = getSnowmanAccentColor(isDay);
                else colorBuffer[y][x] = getSnowmanColor(isDay);
            }
    }

    // Дом (снег на крыше)
    if (housePos) {
        const houseAscii = getHouseAscii(housePos.type);
        const hx = housePos.x, hy = housePos.y;
        const snowy = isSnowyNow();

        // Маска снега: верхние 1-2 непробельных символа в каждой колонке
        let snowMask = null;
        if (snowy) {
            snowMask = houseAscii.map(row => row.split('').map(() => false));
            const maxJ = Math.max(...houseAscii.map(r => r.length));
            for (let j = 0; j < maxJ; j++) {
                let found = 0;
                for (let i = 0; i < houseAscii.length && found < 2; i++) {
                    if (j < houseAscii[i].length && houseAscii[i][j] !== ' ') {
                        snowMask[i][j] = true;
                        found++;
                    }
                }
            }
        }

        fillObjectBackground(houseAscii, hx, hy, '#000', charBuffer, colorBuffer);
        for (let i = 0; i < houseAscii.length; i++)
            for (let j = 0; j < houseAscii[i].length; j++) {
                const ch = houseAscii[i][j];
                if (ch === ' ') continue;
                const x = hx + j, y = hy + i;
                if (x < 0 || x >= CONFIG.width || y < 0 || y >= CONFIG.height) continue;
                charBuffer[y][x] = ch;

                const isSnowHere = snowy && (ch === 'L' || (snowMask && snowMask[i][j]));
                if (isSnowHere) {
                    // Не белым, а цветом снега из палитры
                    colorBuffer[y][x] = getRoofSnowColor();
                } else {
                    colorBuffer[y][x] = getHouseColor(ch, isDay);
                }
            }
    }

    // Птицы
    for (const bird of animationState.birds) {
        const x = Math.floor(bird.x), y = Math.floor(bird.y);
        if (y < groundY) {
            if (x >= 0 && x < CONFIG.width) {
                charBuffer[y][x] = bird.frame ? '>' : '-';
                colorBuffer[y][x] = getBirdColor(isDay);
            }
            if (x + 1 >= 0 && x + 1 < CONFIG.width) {
                charBuffer[y][x+1] = bird.frame ? '>' : '-';
                colorBuffer[y][x+1] = getBirdColor(isDay);
            }
        }
    }

    // Самолёт
    for (const plane of animationState.airplanes) {
        const x = Math.floor(plane.x), y = Math.floor(plane.y);
        if (y < groundY) {
            for (let i = 0; i < AIRPLANE_ASCII.length; i++)
                for (let j = 0; j < AIRPLANE_ASCII[i].length; j++) {
                    const px = x + j, py = y + i;
                    if (px >= 0 && px < CONFIG.width && py >= 0 && py < groundY && AIRPLANE_ASCII[i][j] !== ' ') {
                        charBuffer[py][px] = AIRPLANE_ASCII[i][j];
                        colorBuffer[py][px] = getAirplaneColor();
                    }
                }
        }
    }

    // Листья
    for (const leaf of animationState.leaves) {
        const x = Math.floor(leaf.x), y = Math.floor(leaf.y);
        if (y < groundY && x >= 0 && x < CONFIG.width) {
            charBuffer[y][x] = leaf.char;
            colorBuffer[y][x] = leaf.color;
        }
    }

    // Светлячки
    for (const ff of animationState.fireflies) {
        const x = Math.floor(ff.x), y = Math.floor(ff.y);
        if (y < groundY && x >= 0 && x < CONFIG.width) {
            if (Math.sin(animationState.phase * 0.5 + ff.phase) > 0.5) {
                charBuffer[y][x] = '*';
                colorBuffer[y][x] = getFireflyColor(ff.brightness);
            }
        }
    }

    // Частицы
    for (const p of animationState.particles) {
        const x = Math.floor(p.x), y = Math.floor(p.y);
        if (y < CONFIG.height && x >= 0 && x < CONFIG.width) {
            charBuffer[y][x] = p.char;
            colorBuffer[y][x] = p.color;
        }
    }

    // Дым
    for (const s of animationState.smoke) {
        const x = Math.floor(s.x), y = Math.floor(s.y);
        if (y < groundY && x >= 0 && x < CONFIG.width && s.age < s.maxAge) {
            charBuffer[y][x] = s.char;
            const ageFactor = s.age / s.maxAge;
            const gray = Math.floor(150 + 100 * (1 - ageFactor));
            colorBuffer[y][x] = applyFogToColor(rgb(gray, gray, gray), animationState.fogEnabled);
        }
    }

    // Брызги
    for (const sp of animationState.splashes) {
        if (sp.y < groundY && sp.x >= 0 && sp.x < CONFIG.width) {
            charBuffer[sp.y][sp.x] = sp.char;
            colorBuffer[sp.y][sp.x] = getRainColor();
        }
    }

    // Молнии
    for (const strike of animationState.lightningStrikes) {
        for (const seg of strike.segments) {
            if (seg.y >= 0 && seg.y < CONFIG.height && seg.x >= 0 && seg.x < CONFIG.width) {
                charBuffer[seg.y][seg.x] = seg.char;
                colorBuffer[seg.y][seg.x] = getLightningColor(strike.age, strike.maxAge);
            }
        }
    }

    // Вспышка
    if (animationState.flashAlpha > 0) {
        for (let y = 0; y < CONFIG.height; y++)
            for (let x = 0; x < CONFIG.width; x++)
                colorBuffer[y][x] = '#FFFFFF';
    }

    return renderColoredBuffer(charBuffer, colorBuffer);
}

// ============================================================
// Обновление анимаций
// ============================================================
function updateAnimations() {
    if (!weatherData) return;
    animationState.flashAlpha = 0;

    const groundY = CONFIG.height - CONFIG.groundLayerCount;
    animationState.phase += 0.1;

    for (const cloud of animationState.clouds) {
        cloud.x += cloud.speed * 0.5;
        if (cloud.x > CONFIG.width + 20) {
            cloud.x = -30;
            cloud.y = 2 + Math.random() * 8;
        }
    }
    for (const bird of animationState.birds) {
        bird.x += bird.speed;
        bird.frame = (bird.frame + 1) % 2;
        if (bird.x > CONFIG.width + 10) {
            bird.x = -10;
            bird.y = 4 + Math.random() * 8;
        }
    }
    for (const plane of animationState.airplanes) {
        plane.x += plane.speed;
        if (plane.x > CONFIG.width + 30) plane.x = -40;
    }
    for (const p of animationState.particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y > CONFIG.height) {
            p.y = 0;
            p.x = Math.random() * CONFIG.width;
        }
        if (p.x < 0 || p.x > CONFIG.width) p.x = Math.random() * CONFIG.width;
        if (p.type === 'rain' && p.y >= groundY - 1 && Math.random() < 0.2) {
            animationState.splashes.push({
                x: Math.floor(p.x),
                y: groundY - 1,
                char: ['o', 'O', '.'][Math.floor(Math.random() * 3)],
                age: 0, maxAge: 5
            });
        }
    }
    for (const leaf of animationState.leaves) {
        leaf.y += leaf.vy;
        leaf.x += leaf.vx;
        if (leaf.y > groundY) {
            if (trees.length > 0) {
                const tree = trees[Math.floor(Math.random() * trees.length)];
                const art = getTreeArt(tree.type);
                const tW = Math.max(...art.map(row => row.length));
                const tH = art.length;
                leaf.x = tree.x + Math.random() * tW;
                leaf.y = tree.y + Math.random() * (tH * 0.5);
                leaf.vy = 0.2 + Math.random() * 0.5;
                leaf.vx = (Math.random() - 0.5) * 0.2;
            } else {
                leaf.y = 10 + Math.random() * 10;
                leaf.x = 10 + Math.random() * (CONFIG.width - 20);
            }
        }
    }
    for (const ff of animationState.fireflies) {
        ff.x += ff.dir * 0.1;
        ff.y += (Math.random() - 0.5) * 0.2;
        if (ff.x < 20 || ff.x > CONFIG.width - 20) ff.dir *= -1;
        if (ff.y < 15 || ff.y > 25) ff.y = 18 + Math.random() * 8;
    }
    if (housePos) {
        for (const s of animationState.smoke) {
            s.y -= s.speedY;
            s.x += s.drift;
            s.age++;
            if (s.age > s.maxAge || s.y < 0) {
                const ch = getChimneyPosition();
                if (ch.x >= 0 && ch.x < CONFIG.width && ch.y >= 0 && ch.y < CONFIG.height) {
                    s.x = ch.x + (Math.random() - 0.5) * 2;
                    s.y = ch.y - 2 - Math.random() * 2;
                    s.age = 0;
                    s.maxAge = 50 + Math.floor(Math.random() * 50);
                    s.char = ['o', '.', '~', '·'][Math.floor(Math.random() * 4)];
                } else {
                    s.age = s.maxAge;
                }
            }
        }
    }
    animationState.splashes = animationState.splashes.filter(sp => { sp.age++; return sp.age < sp.maxAge; });

    if (!weatherData.isDay && Math.random() < 0.01) {
        const angle = 45 * Math.PI / 180, speed = 1.5;
        animationState.meteors.push({
            x: CONFIG.width + 5 + Math.random() * 10,
            y: 5 + Math.random() * 10,
            vx: -speed * Math.cos(angle),
            vy: speed * Math.sin(angle),
            trail: []
        });
    }
    for (let i = animationState.meteors.length - 1; i >= 0; i--) {
        const m = animationState.meteors[i];
        m.x += m.vx;
        m.y += m.vy;
        m.trail.unshift({ x: m.x, y: m.y });
        if (m.trail.length > 5) m.trail.pop();
        if (m.y > groundY || m.x < -10 || m.x > CONFIG.width + 10) {
            animationState.meteors.splice(i, 1);
        }
    }
    for (let i = animationState.lightningStrikes.length - 1; i >= 0; i--) {
        const strike = animationState.lightningStrikes[i];
        strike.age++;
        if (strike.age >= strike.maxAge) animationState.lightningStrikes.splice(i, 1);
    }
    if (weatherData.weatherId >= 200 && weatherData.weatherId < 300) {
        if (Math.random() < CONFIG.lightningSpawnChance) {
            let sx, sy;
            if (animationState.clouds.length > 0) {
                const cloud = animationState.clouds[Math.floor(Math.random() * animationState.clouds.length)];
                sx = cloud.x + 5;
                sy = cloud.y + 2;
            } else {
                sx = Math.random() * CONFIG.width;
                sy = 2 + Math.random() * 4;
            }
            const segs = generateLightning(sx, sy);
            if (segs.length > 1) {
                animationState.lightningStrikes.push({ segments: segs, age: 0, maxAge: CONFIG.lightningMaxAge });
                animationState.flashAlpha = 1;
            }
        }
    }

    animationState.fogOffset = (animationState.fogOffset + 0.2) % (Math.PI * 2);
    canvasEl.innerHTML = buildScene();
}

// ============================================================
// Запуск
// ============================================================
function startAnimations() {
    if (animationTimer) clearInterval(animationTimer);
    animationTimer = setInterval(updateAnimations, CONFIG.frameInterval);
}

async function init() {
    updateCanvasDimensions();
    await fetchWeather();
    startAnimations();

    const interval = isTestMode ? CONFIG.mockUpdateInterval : CONFIG.updateInterval;
    weatherTimer = setInterval(fetchWeather, interval);

    clockTimer = setInterval(updateClock, 1000);
    updateClock();

    window.addEventListener('resize', debounce(() => { updateCanvasDimensions(); }, 200));
    window.addEventListener('load', () => { updateCanvasDimensions(); resetAnimations(); });

    document.getElementById('regenBtn').addEventListener('click', () => {
        regenerateScene();
        resetAnimations();
    });
}

init();