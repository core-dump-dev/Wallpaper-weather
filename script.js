const CONFIG = {
    lat: 0.0,               // широта
    lon: 0.0,                // долгота
    apiKey: 'YOUR_API_KEY', //<-- ВСТАВЬТЕ СВОЙ КЛЮЧ OPENWEATHERMAP, иначе тестовый режим
    units: 'metric',
    lang: 'ru',
    updateInterval: 600000, //10 минут для реального API
    mockUpdateInterval: 60000, //1 минута для тестового режима
    frameInterval: 100, //~10 fps для анимации
    width: 100,
    height: 30,
    charSize: { width: 8, height: 16 },
    starDensity: 0.03,
    groundLayerCount: 10,                 //количество строк, занимаемых землёй
    houseProbability: 0.7,                //вероятность появления дома
    lightningMaxAge: 10,                   //сколько кадров живёт молния (1 секунда при 10 fps)
    lightningSpawnChance: 0.005,           //шанс появления молнии за кадр при грозе
    constellationChance: 0.3,              //шанс появления созвездия Большой Медведицы ночью
};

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
    moonPhase: 0, //астрономический индекс фазы (0-7)
    smoke: [],
    splashes: [],
    meteors: [],
    lightningStrikes: [],   //массив активных молний
    flashAlpha: 0,           //интенсивность вспышки (0-1), 1 = полностью белый экран
    constellation: [],       //звёзды созвездия Большой Медведицы (не мерцают)
};
let groundMap = [];
let housePos = null;
let trees = [];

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

// Вспомогательные функции для размеров дома
function getHouseWidth(type) {
    const ascii = type === 0 ? HOUSE_TYPE0 : HOUSE_TYPE1;
    let max = 0;
    for (let row of ascii) {
        if (row.length > max) max = row.length;
    }
    return max;
}
function getHouseHeight(type) {
    return (type === 0 ? HOUSE_TYPE0 : HOUSE_TYPE1).length;
}
// ===================================================

function debounce(func, wait) {
    return function(...args) {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => func.apply(this, args), wait);
    };
}

function isSolidAt(x, y) {
    // Проверка дома
    if (housePos) {
        const houseAscii = housePos.type === 0 ? HOUSE_TYPE0 : HOUSE_TYPE1;
        const houseWidth = getHouseWidth(housePos.type);
        const houseHeight = houseAscii.length;
        if (x >= housePos.x && x < housePos.x + houseWidth && y >= housePos.y && y < housePos.y + houseHeight) {
            const localX = x - housePos.x;
            const localY = y - housePos.y;
            if (localY < houseAscii.length && localX < houseAscii[localY].length) {
                const ch = houseAscii[localY][localX];
                if (ch !== ' ') return true;
            }
        }
    }

    // Проверка деревьев
    for (let tree of trees) {
        const art = tree.type === 'tree' ? TREE_ASCII : PINE_TREE_ASCII;
        const treeWidth = Math.max(...art.map(row => row.length));
        const treeHeight = art.length;
        if (x >= tree.x && x < tree.x + treeWidth && y >= tree.y && y < tree.y + treeHeight) {
            const localX = x - tree.x;
            const localY = y - tree.y;
            if (localY < art.length && localX < art[localY].length) {
                const ch = art[localY][localX];
                if (ch !== ' ') return true;
            }
        }
    }
    return false;
}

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

    const newCharSize = measureCharSize();
    CONFIG.charSize = newCharSize;

    const availableWidth = containerWidth - 20;
    const availableHeight = containerHeight - 20;

    const newWidth = Math.floor(availableWidth / newCharSize.width);
    const newHeight = Math.floor(availableHeight / newCharSize.height);

    CONFIG.width = Math.max(newWidth, 100);
    CONFIG.height = Math.max(newHeight, 30);

    regenerateScene();
}

function regenerateScene() {
    const groundY = CONFIG.height - CONFIG.groundLayerCount;

    groundMap = generateGround(CONFIG.width, CONFIG.height, groundY);

    housePos = generateHouse(CONFIG.width, CONFIG.height, groundY);

    trees = generateTrees(CONFIG.width, CONFIG.height, groundY, housePos);
}

function generateGround(width, height, groundY) {
    const rows = [];
    let topRow = '';
    for (let x = 0; x < width; x++) {
        topRow += '^';
    }
    rows.push(topRow);

    const chars = [' ', '~', '`', ','];
    const probs = [0.7, 0.15, 0.075, 0.075];

    for (let y = groundY + 1; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
            const r = Math.random();
            let cum = 0;
            let chosen = ' ';
            for (let i = 0; i < chars.length; i++) {
                cum += probs[i];
                if (r < cum) {
                    chosen = chars[i];
                    break;
                }
            }
            row += chosen;
        }
        rows.push(row);
    }
    return rows;
}

function generateHouse(width, height, groundY) {
    if (Math.random() > CONFIG.houseProbability) return null;

    // Случайный выбор типа дома
    const houseType = Math.random() < 0.5 ? 0 : 1;
    const houseWidth = getHouseWidth(houseType);
    const houseHeight = getHouseHeight(houseType);

    const minX = 5;
    const maxX = width - houseWidth - 5;
    if (maxX < minX) return null;

    const x = Math.floor(minX + Math.random() * (maxX - minX + 1));
    const y = groundY - houseHeight;
    if (y < 1) return null;

    return { x, y, type: houseType };
}

function generateTrees(width, height, groundY, housePos) {
    const trees = [];
    const minX = 2;
    const maxX = width - 15;

    let forbiddenLeft = -Infinity, forbiddenRight = -Infinity;
    if (housePos) {
        const houseWidth = getHouseWidth(housePos.type);
        forbiddenLeft = housePos.x - 5;
        forbiddenRight = housePos.x + houseWidth + 5;
    }

    let treeCount = Math.floor(2 + Math.random() * 5);
    if (!housePos) treeCount = Math.floor(treeCount * 1.2);
    treeCount = Math.floor(treeCount * (width / 120));

    for (let i = 0; i < treeCount; i++) {
        let x, y;
        let validPosition = false;
        let attempts = 0;
        const maxAttempts = 100;

        while (!validPosition && attempts < maxAttempts) {
            x = minX + Math.random() * (maxX - minX);
            if (x > forbiddenLeft && x < forbiddenRight) {
                attempts++;
                continue;
            }
            let tooClose = false;
            for (let t of trees) {
                if (Math.abs(t.x - x) < 8) {
                    tooClose = true;
                    break;
                }
            }
            if (!tooClose) {
                validPosition = true;
            } else {
                attempts++;
            }
        }

        if (validPosition) {
            const type = Math.random() > 0.5 ? 'tree' : 'pine';
            const art = type === 'tree' ? TREE_ASCII : PINE_TREE_ASCII;
            const treeTopY = groundY - art.length;
            if (treeTopY >= 1) {
                trees.push({ x: Math.floor(x), y: treeTopY, type });
            }
        }
    }
    return trees;
}

function degToCompass(deg) {
    const directions = ['С', 'ССВ', 'СВ', 'ВСВ', 'В', 'ВЮВ', 'ЮВ', 'ЮЮВ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
    const index = Math.round(deg / 22.5) % 16;
    return directions[index];
}

function hPaToMmHg(hPa) {
    return Math.round(hPa * 0.750062);
}

function getChimneyPosition() {
    if (!housePos) return { x: -100, y: -100 };
    const houseType = housePos.type;
    if (houseType === 0) {
        // Для первого дома труба на 4-й строке, позиция '|' в строке "________|_|________"
        const chimneyRow = 4;
        const chimneyCol = 16; // отсчёт от начала строки
        return {
            x: housePos.x + chimneyCol,
            y: housePos.y + chimneyRow
        };
    } else { // houseType === 1
        // Для второго дома труба на 5-й строке (индекс 5), позиция первого '|' в строке "                  |_|..."
        const chimneyRow = 5;
        const chimneyCol = 18; // количество пробелов до '|' в строке HOUSE_TYPE1[5]
        return {
            x: housePos.x + chimneyCol,
            y: housePos.y + chimneyRow
        };
    }
}

function applyFogToColor(color, fogEnabled) {
    if (!fogEnabled) return color;
    const match = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
    if (!match) return color;
    const r = parseInt(match[1]);
    const g = parseInt(match[2]);
    const b = parseInt(match[3]);
    const fogIntensity = 0.5;
    const newR = Math.floor(r * (1 - fogIntensity) + 128 * fogIntensity);
    const newG = Math.floor(g * (1 - fogIntensity) + 128 * fogIntensity);
    const newB = Math.floor(b * (1 - fogIntensity) + 128 * fogIntensity);
    return `rgb(${newR},${newG},${newB})`;
}

function getColorForTime(dayColor, nightColor, isDay) {
    return isDay ? dayColor : nightColor;
}

function rgb(r, g, b) {
    return `rgb(${r},${g},${b})`;
}

function getHouseColor(char, isDay) {
    let color;
    if (char === '(' || char === ')' || char === '_' || char === '~' || char === '^' || char === '=') {
        color = getColorForTime(rgb(180, 60, 60), rgb(100, 30, 30), isDay);
    } else if (char === '[' || char === ']' || char === '|') {
        color = getColorForTime(rgb(100, 150, 255), rgb(50, 80, 150), isDay);
    } else if (char === '.' || char === '_' || char === '-' || char === '+') {
        color = getColorForTime(rgb(210, 180, 140), rgb(100, 70, 40), isDay);
    } else {
        color = getColorForTime(rgb(160, 120, 80), rgb(80, 50, 30), isDay);
    }
    return applyFogToColor(color, animationState.fogEnabled);
}

function getTreeColor(isDay) {
    const color = getColorForTime(rgb(34, 139, 34), rgb(0, 60, 0), isDay);
    return applyFogToColor(color, animationState.fogEnabled);
}

function getCloudColor(isDay) {
    const color = getColorForTime(rgb(255, 255, 255), rgb(120, 120, 120), isDay);
    return applyFogToColor(color, animationState.fogEnabled);
}

function getStarColorWithType(brightness, type) {
    let r, g, b;
    switch (type) {
        case 'white': r = 255; g = 255; b = 255; break;
        case 'yellow': r = 255; g = 255; b = 100; break;
        case 'red': r = 255; g = 100; b = 100; break;
        case 'blue': r = 100; g = 200; b = 255; break;
        case 'purple': r = 200; g = 100; b = 255; break;
        default: r = 255; g = 255; b = 255;
    }
    const factor = 0.2 + 0.8 * Math.max(0, Math.min(1, brightness));
    const color = rgb(Math.floor(r * factor), Math.floor(g * factor), Math.floor(b * factor));
    return applyFogToColor(color, animationState.fogEnabled);
}

function getMoonColor() {
    return applyFogToColor(rgb(240, 240, 220), animationState.fogEnabled);
}
function getSunColor() {
    return applyFogToColor(rgb(255, 255, 100), animationState.fogEnabled);
}
function getBirdColor(isDay) {
    const color = getColorForTime(rgb(50, 50, 50), rgb(30, 30, 30), isDay);
    return applyFogToColor(color, animationState.fogEnabled);
}
function getAirplaneColor() {
    return applyFogToColor(rgb(200, 200, 200), animationState.fogEnabled);
}
function getRainColor() {
    const hues = [
        rgb(100, 150, 255),
        rgb(70, 130, 255),
        rgb(135, 206, 250),
        rgb(173, 216, 230),
        rgb(176, 224, 230),
        rgb(65, 105, 225)
    ];
    return hues[Math.floor(Math.random() * hues.length)];
}
function getSnowColor() {
    const hues = [
        rgb(255, 255, 255),
        rgb(240, 248, 255),
        rgb(230, 230, 250),
        rgb(211, 211, 211),
        rgb(220, 220, 220),
        rgb(255, 250, 250)
    ];
    return hues[Math.floor(Math.random() * hues.length)];
}
function getLightningColor(age, maxAge) {
    const intensity = 1 - (age / maxAge);
    const val = Math.floor(255 * intensity);
    return rgb(val, val, val);
}
function getLeafColor() {
    const colors = [rgb(255,140,0), rgb(218,165,32), rgb(184,134,11), rgb(205,92,92), rgb(160,82,45)];
    const color = colors[Math.floor(Math.random() * colors.length)];
    return applyFogToColor(color, animationState.fogEnabled);
}
function getFireflyColor(brightness) {
    let color;
    if (brightness > 0.8) color = rgb(255,255,150);
    else if (brightness > 0.5) color = rgb(200,255,100);
    else color = rgb(150,200,80);
    return applyFogToColor(color, animationState.fogEnabled);
}

function julianDate(year, month, day) {
    let Y = year;
    let M = month;
    if (M <= 2) {
        Y -= 1;
        M += 12;
    }
    const A = Math.floor(Y / 100);
    const B = 2 - A + Math.floor(A / 4);
    const JD0 = Math.floor(365.25 * (Y + 4716)) + Math.floor(30.6001 * (M + 1)) + day + B - 1524.5;
    return JD0 + 0.5;
}

function fract(x) {
    return x - Math.floor(x);
}

function computeMoonPhaseInfo(date) {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();

    const JD = julianDate(year, month, day);
    const synodicMonth = 29.530588853;
    let IP = (JD - 2451550.1) / synodicMonth;
    IP = fract(IP);
    const ageDays = IP * synodicMonth;

    let phaseIndex;
    if (ageDays < 1.84566) {
        phaseIndex = 0;
    } else if (ageDays < 5.53699) {
        phaseIndex = 1;
    } else if (ageDays < 9.22831) {
        phaseIndex = 2;
    } else if (ageDays < 12.91963) {
        phaseIndex = 3;
    } else if (ageDays < 16.61096) {
        phaseIndex = 4;
    } else if (ageDays < 20.30228) {
        phaseIndex = 5;
    } else if (ageDays < 23.99361) {
        phaseIndex = 6;
    } else if (ageDays < 27.68493) {
        phaseIndex = 7;
    } else {
        phaseIndex = 0;
    }

    const phaseNames = [
        "Новолуние",
        "Молодая Луна",
        "Первая четверть",
        "Прибывающая Луна",
        "Полнолуние",
        "Убывающая Луна",
        "Последняя четверть",
        "Старая Луна"
    ];

    return {
        index: phaseIndex,
        name: phaseNames[phaseIndex],
        ageDays: ageDays
    };
}

function getMoonPhase(date = new Date()) {
    return computeMoonPhaseInfo(date).index;
}

function generateMockWeather() {
    const seasons = ['зима', 'весна', 'лето', 'осень'];
    const season = seasons[Math.floor(Math.random() * 4)];

    const start = new Date(2020, 0, 1).getTime();
    const end = new Date(2025, 11, 31).getTime();
    const randomTimestamp = start + Math.random() * (end - start);
    const mockDate = new Date(randomTimestamp);

    const hour = Math.floor(Math.random() * 24);
    const minute = Math.floor(Math.random() * 60);
    const second = Math.floor(Math.random() * 60);
    mockDate.setHours(hour, minute, second);

    let baseTemp;
    switch (season) {
        case 'зима': baseTemp = -30 + Math.random() * 20; break;
        case 'весна': baseTemp = -5 + Math.random() * 20; break;
        case 'лето': baseTemp = 15 + Math.random() * 20; break;
        case 'осень': baseTemp = 0 + Math.random() * 20; break;
    }
    const temp = Math.round(baseTemp);
    const feelsLike = Math.round(temp - 2 + Math.random() * 4);

    const weatherTypes = [
        { id: 800, main: 'Clear', description: 'ясно' },
        { id: 801, main: 'Clouds', description: 'облачно' },
        { id: 802, main: 'Clouds', description: 'пасмурно' },
        { id: 500, main: 'Rain', description: 'дождь' },
        { id: 600, main: 'Snow', description: 'снег' },
        { id: 700, main: 'Mist', description: 'туман' },
        { id: 200, main: 'Thunderstorm', description: 'гроза' },
    ];
    const weather = weatherTypes[Math.floor(Math.random() * weatherTypes.length)];

    const windSpeed = (Math.random() * 10).toFixed(1);
    const windDeg = Math.floor(Math.random() * 360);
    const humidity = Math.floor(Math.random() * 100);
    const pressure = Math.floor(980 + Math.random() * 50);
    const precipitation = Math.random() * 5;
    const cloudCover = weather.id >= 800 ? (weather.id === 800 ? 0 : 40 + Math.random() * 60) : 0;

    const isDay = hour >= 6 && hour < 20;

    return {
        temp: temp,
        feelsLike: feelsLike,
        windSpeed: parseFloat(windSpeed),
        windDeg: windDeg,
        humidity: humidity,
        precipitation: precipitation,
        weatherId: weather.id,
        weatherMain: weather.main,
        weatherDescription: weather.description,
        clouds: cloudCover,
        isDay: isDay,
        pressure: pressure,
        mockDate: mockDate,
        season: season,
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
        const response = await fetch(url);
        if (!response.ok) throw new Error('Ошибка получения погоды');
        const data = await response.json();

        let precipitation = 0;
        if (data.rain) {
            precipitation = data.rain['1h'] || data.rain['3h'] || 0;
        } else if (data.snow) {
            precipitation = data.snow['1h'] || data.snow['3h'] || 0;
        }

        // Определяем сезон на основе даты из ответа (поле dt)
        const date = new Date(data.dt * 1000);
        const season = getSeasonFromDate(date);

        weatherData = {
            temp: Math.round(data.main.temp),
            feelsLike: Math.round(data.main.feels_like),
            windSpeed: data.wind.speed,
            windDeg: data.wind.deg,
            humidity: data.main.humidity,
            precipitation: precipitation,
            weatherId: data.weather[0].id,
            weatherMain: data.weather[0].main,
            weatherDescription: data.weather[0].description,
            clouds: data.clouds.all,
            isDay: isDayTime(data.sys.sunrise, data.sys.sunset),
            cityName: data.name || CONFIG.locationName, // используем запасное название из конфига
            pressure: data.main.pressure,
            season: season,
        };

        animationState.moonPhase = getMoonPhase();
        updateHUD();
        resetAnimations();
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
        cityName: CONFIG.locationName, // используем имя из конфига
        pressure: mock.pressure,
        mockDate: mock.mockDate,
        season: mock.season,
    };
    animationState.moonPhase = getMoonPhase(mock.mockDate);
    updateHUD();
    resetAnimations();
    
    updateTestModeIndicator();
}

function isDayTime(sunrise, sunset) {
    const now = Math.floor(Date.now() / 1000);
    return now > sunrise && now < sunset;
}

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

function generateConstellation() {
    // Паттерн Большой Медведицы (ковш)
    // Координаты (x, y) относительно левого верхнего угла (0,0) внутри своего блока
    const pattern = [
        { x: 3, y: 0 },   // 1-я звезда (левая верхняя)
        { x: 8, y: 0 },   // 2-я звезда
        { x: 11, y: 1 },  // 3-я звезда
        { x: 16, y: 2 },  // 4-я звезда
        { x: 23, y: 3 },  // 5-я звезда (самая правая в ковше)
        { x: 15, y: 4 },  // 6-я звезда
        { x: 21, y: 5 }   // 7-я звезда
    ];

    // Смещение в левый верхний угол (чтобы не наезжать на луну/солнце)
    const startX = 5;
    const startY = 3;

    const constellation = [];
    for (let i = 0; i < pattern.length; i++) {
        const px = pattern[i].x + startX;
        const py = pattern[i].y + startY;

        // Проверяем, входит ли в границы canvas
        if (px >= 0 && px < CONFIG.width && py >= 0 && py < CONFIG.height) {
            // Определяем цвет: самая правая (индекс 4, x=23) — светло-жёлтая, остальные — голубовато-белые
            let color;
            if (pattern[i].x === 23 && pattern[i].y === 3) {
                color = rgb(255, 255, 150); // светло-жёлтый
            } else {
                color = rgb(220, 240, 255); // белый с голубым оттенком
            }
            constellation.push({
                x: px,
                y: py,
                color: color
            });
        }
    }
    return constellation;
}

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
    animationState.constellation = []; // очищаем созвездие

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

    const cloudCount = Math.floor(cloudCover / 8 * (CONFIG.width / 120)) + 2;
    for (let i = 0; i < cloudCount; i++) {
        animationState.clouds.push({
            x: Math.random() * CONFIG.width,
            y: 2 + Math.random() * 8,
            speed: 0.1 + Math.random() * 0.3,
            shape: Math.floor(Math.random() * 4)
        });
    }

    if (!isDay) {
        const skyHeight = CONFIG.height - 5;
        const starCount = Math.floor(skyHeight * CONFIG.width * CONFIG.starDensity);
        
        for (let i = 0; i < starCount; i++) {
            const x = Math.random() * CONFIG.width;
            const y = Math.random() * (CONFIG.height - 5);
            const brightnessBase = 0.3 + Math.random() * 0.7;
            const flickerSpeed = 1 + Math.random() * 0.05;
            const flickerPhase = Math.random() * 100;
            
            const rand = Math.random();
            let colorType;
            if (rand < 0.7) colorType = 'white';
            else if (rand < 0.8) colorType = 'yellow';
            else if (rand < 0.9) colorType = 'red';
            else if (rand < 0.97) colorType = 'blue';
            else colorType = 'purple';
            
            animationState.stars.push({
                x: x, y: y, brightnessBase: brightnessBase,
                flickerSpeed: flickerSpeed, flickerPhase: flickerPhase,
                colorType: colorType,
            });
        }

        // Генерация созвездия с заданной вероятностью
        if (Math.random() < CONFIG.constellationChance) {
            animationState.constellation = generateConstellation();
        }
    }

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

    if (Math.random() > 0.9) {
        animationState.airplanes.push({
            x: -15,
            y: 3 + Math.random() * 5,
            speed: 0.8 + Math.random() * 1.0
        });
    }

    const isRain = weatherId >= 500 && weatherId < 600;
    const isSnow = weatherId >= 600 && weatherId < 700;
    const isThunder = weatherId >= 200 && weatherId < 300;
    const isDrizzle = weatherId >= 300 && weatherId < 400;
    
    // --- Новая логика листопада ---
    const season = weatherData.season;
    const isLeavesSeason = (season === 'лето' || season === 'осень') && isDay;
    if (isLeavesSeason && trees.length > 0) {
        let leavesPerTree = season === 'лето' ? 0.5 : 1; // летом мало, осенью много
        const scale = CONFIG.width / 100;
        const totalLeaves = Math.floor(leavesPerTree * trees.length * scale);
        
        for (let i = 0; i < totalLeaves; i++) {
            const tree = trees[Math.floor(Math.random() * trees.length)];
            const art = tree.type === 'tree' ? TREE_ASCII : PINE_TREE_ASCII;
            const treeWidth = Math.max(...art.map(row => row.length));
            const treeHeight = art.length;
            
            const x = tree.x + Math.random() * treeWidth;
            const y = tree.y + Math.random() * (treeHeight * 0.6); // верхняя часть кроны
            
            let vy = 0.2 + Math.random() * 0.5;
            let vx = 0;
            const windThreshold = 0.5;
            if (Math.abs(windVx) > windThreshold) {
                if (windVx > 0) vx = vy; else vx = -vy;
            }
            vx += (Math.random() - 0.5) * 0.2;
            
            let color;
            if (season === 'лето') {
                const green = 100 + Math.floor(Math.random() * 100);
                color = rgb(50, green, 50);
            } else {
                color = getLeafColor(); // осенняя палитра
            }
            
            animationState.leaves.push({
                x, y, vx, vy,
                char: ['+', '*', '~', '.'][Math.floor(Math.random() * 4)],
                color
            });
        }
    }

    // --- Интенсивность осадков ---
    const MAX_PARTICLES_RAIN = 80;
    const MAX_PARTICLES_THUNDER = 100;
    const MAX_PARTICLES_SNOW = 60;
    const MIN_PARTICLES = 5;
    const PRECIP_MAX_RAIN = 10;
    const PRECIP_MAX_SNOW = 5;

    let baseParticleCount = 0;

    if (isRain || isDrizzle || isThunder) {
        let intensity = Math.min(1, precipitation / PRECIP_MAX_RAIN);
        const maxForType = isThunder ? MAX_PARTICLES_THUNDER : MAX_PARTICLES_RAIN;
        baseParticleCount = Math.floor(MIN_PARTICLES + (maxForType - MIN_PARTICLES) * intensity);
    } else if (isSnow) {
        let intensity = Math.min(1, precipitation / PRECIP_MAX_SNOW);
        baseParticleCount = Math.floor(MIN_PARTICLES + (MAX_PARTICLES_SNOW - MIN_PARTICLES) * intensity);
    }

    const count = Math.floor(baseParticleCount * (CONFIG.width / 100));

    if (isRain || isDrizzle || isThunder) {
        for (let i = 0; i < count; i++) {
            let vy = 4 + Math.random() * 3;
            let vx = 0;
            let char = '|';
            const windThreshold = 0.5;
            if (Math.abs(windVx) > windThreshold) {
                if (windVx > 0) {
                    char = '\\';
                    vx = vy;
                } else {
                    char = '/';
                    vx = -vy;
                }
            }

            animationState.particles.push({
                x: Math.random() * CONFIG.width,
                y: Math.random() * CONFIG.height,
                vx: vx,
                vy: vy,
                char: char,
                type: 'rain',
                color: isThunder && Math.random() > 0.95 ? getLightningColor() : getRainColor()
            });
        }
    } else if (isSnow) {
        for (let i = 0; i < count; i++) {
            let vy = 1 + Math.random() * 1.5;
            let vx = 0;
            const windThreshold = 0.5;
            if (Math.abs(windVx) > windThreshold) {
                if (windVx > 0) {
                    vx = vy;
                } else {
                    vx = -vy;
                }
            }
            vx += (Math.random() - 0.5) * 0.2;

            animationState.particles.push({
                x: Math.random() * CONFIG.width,
                y: Math.random() * CONFIG.height,
                vx: vx,
                vy: vy,
                char: '*',
                type: 'snow',
                color: getSnowColor()
            });
        }
    }

    animationState.fogEnabled = (weatherId >= 700 && weatherId < 800);

    // Дым для любого дома, у которого есть труба
    if (!isRain && !isThunder && !isSnow && housePos) {
        const chimney = getChimneyPosition();
        if (chimney.x >= 0 && chimney.x < CONFIG.width && chimney.y >= 0 && chimney.y < CONFIG.height) {
            const smokeCount = 15;
            for (let i = 0; i < smokeCount; i++) {
                animationState.smoke.push({
                    x: chimney.x + (Math.random() - 0.5) * 2,
                    y: chimney.y - 2 - Math.random() * 2,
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

const TREE_ASCII = [
    "             # #### ####",
    "           ### \\/#\### //####",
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

const HOUSE_TYPE0 = [ // первый новый дом (с трубой |_|)
    "               (",
    "                  ",
    "                 )",
    "               ( _",
    "        ________|_|________",
    "       /\\        ______    \\",
    "      //_\\       \\    /\\    \\",
    "     //___\\       \\__/  \\    \\",
    "    //_____\\       \\ |[]|     \\",
    "   //_______\\       \\|__|      \\",
    "  /XXXXXXXXXX\\                  \\",
    " /_I_II  I__I_\\__________________\\",
    "   I_I|  I__I_____[]_|_[]_____I",
    "   I_II  I__I_____[]_|_[]_____I",
    "   I II__I  I     XXXXXXX     I",
    " ~~~~~   ~~~~~~~~~~~~~~~~~~~~~~~"
];

const HOUSE_TYPE1 = [ // второй новый дом (тоже с трубой |_|)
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

const CLOUD_SHAPES = [
    [ "   .--.   ", " .-(    ). ", "(___.__)_)" ],
    [ "      _  _   ", "    ( `   )_ ", "   (    )    `)", "    \\_  (___  )" ],
    [ "     .--.    ", "  .-(    ).  ", " (___.__)__) " ],
    [ "   _  _   ", "  ( `   )_ ", " (    )   `)", "  `--'     " ]
];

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


function checkHitObject(x, y, boxes) {
    for (let b of boxes) {
        if (x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height) {
            return true;
        }
    }
    return false;
}

function generateLightningBranch(startX, startY, steps, parentDx, parentDy, groundY) {
    const points = [];
    let x = startX;
    let y = startY;
    for (let i = 0; i < steps; i++) {
        let dx = parentDx + (Math.random() - 0.5) * 2;
        let dy = 1;
        dx = Math.round(dx);
        if (dx < -1) dx = -1;
        if (dx > 1) dx = 1;
        x += dx;
        y += dy;
        if (x < 0 || x >= CONFIG.width || y >= CONFIG.height) break;

        let char;
        if (dx < 0) char = '/';
        else if (dx > 0) char = '\\';
        else char = '|';
        points.push({ x, y, char });

        if (y >= groundY || isSolidAt(x, y)) {
            points[points.length - 1].char = '*';
            break;
        }
    }
    return points;
}

function generateLightning(startX, startY) {
    const groundY = CONFIG.height - CONFIG.groundLayerCount;
    const startXr = Math.round(startX);
    const startYr = Math.round(startY);
    const points = [{ x: startXr, y: startYr, char: '+' }];
    let x = startXr;
    let y = startYr;

    // Динамическое количество шагов: расстояние до земли + запас 30
    const maxSteps = Math.ceil(CONFIG.height - startYr) + 30;

    for (let i = 0; i < maxSteps; i++) {
        let dx = Math.round((Math.random() - 0.5) * 3);
        let dy = 1;
        if (Math.random() < 0.2) dx = Math.round((Math.random() - 0.5) * 5);
        if (dx < -2) dx = -2;
        if (dx > 2) dx = 2;
        x += dx;
        y += dy;
        if (x < 0) x = 0;
        if (x >= CONFIG.width) x = CONFIG.width - 1;
        if (y >= CONFIG.height) break;

        let char;
        if (dx < 0) char = '/';
        else if (dx > 0) char = '\\';
        else char = '|';
        points.push({ x, y, char });

        // Останавливаемся при достижении земли или твёрдого объекта
        if (y >= groundY || isSolidAt(x, y)) {
            points[points.length - 1].char = '*';
            break;
        }

        // Ветвление
        if (Math.random() < 0.2) {
            const branch = generateLightningBranch(x, y, 5, dx, dy, groundY);
            points.push(...branch);
        }
    }
    return points;
}

function renderColoredBuffer(charBuffer, colorBuffer) {
    let html = '';
    for (let y = 0; y < charBuffer.length; y++) {
        let row = charBuffer[y];
        let colorRow = colorBuffer[y];
        let lastColor = null;
        let segment = '';
        for (let x = 0; x < row.length; x++) {
            const ch = row[x];
            const color = colorRow[x];
            if (color !== lastColor) {
                if (segment) {
                    html += `<span style="color:${lastColor}">${segment}</span>`;
                }
                lastColor = color;
                segment = ch;
            } else {
                segment += ch;
            }
        }
        if (segment) {
            html += `<span style="color:${lastColor}">${segment}</span>`;
        }
        html += '\n';
    }
    return html;
}

function getSeasonFromDate(date) {
    const month = date.getMonth(); // 0-11
    if (month >= 2 && month <= 4) return 'весна';   // март-май
    if (month >= 5 && month <= 7) return 'лето';    // июнь-август
    if (month >= 8 && month <= 10) return 'осень';  // сентябрь-ноябрь
    return 'зима';                                   // декабрь-февраль
}

function getFoliageColor(season, isDay) {
    let baseColor;
    switch (season) {
        case 'лето':
            baseColor = isDay ? rgb(34, 139, 34) : rgb(0, 60, 0); // ярко-зелёный
            break;
        case 'осень':
            baseColor = isDay ? rgb(255, 140, 0) : rgb(139, 69, 19); // оранжевый/коричневый
            break;
        case 'зима':
            baseColor = isDay ? rgb(220, 220, 220) : rgb(128, 128, 128); // бело-серый
            break;
        case 'весна':
        default:
            baseColor = isDay ? rgb(60, 179, 113) : rgb(34, 100, 34); // неяркий зелёный
    }
    return applyFogToColor(baseColor, animationState.fogEnabled);
}

function getTrunkColor(isDay) {
    const color = isDay ? rgb(101, 67, 33) : rgb(60, 40, 20); // коричневый
    return applyFogToColor(color, animationState.fogEnabled);
}

function getGroundColor(season, isDay) {
    let baseColor;
    switch (season) {
        case 'лето':
            baseColor = isDay ? rgb(34, 139, 34) : rgb(0, 60, 0);
            break;
        case 'осень':
            baseColor = isDay ? rgb(139, 90, 43) : rgb(80, 50, 20); // коричневато-жёлтый
            break;
        case 'зима':
            baseColor = isDay ? rgb(220, 220, 220) : rgb(128, 128, 128); // серый/белый
            break;
        case 'весна':
        default:
            baseColor = isDay ? rgb(60, 179, 113) : rgb(34, 100, 34); // светло-зелёный
    }
    return applyFogToColor(baseColor, animationState.fogEnabled);
}

// Функция для заливки фона внутри контура объекта (чтобы скрыть звёзды и другие объекты)
function fillObjectBackground(art, x0, y0, color, charBuffer, colorBuffer) {
    for (let i = 0; i < art.length; i++) {
        const row = art[i];
        let first = -1;
        let last = -1;
        for (let j = 0; j < row.length; j++) {
            if (row[j] !== ' ') {
                if (first === -1) first = j;
                last = j;
            }
        }
        if (first === -1) continue; // строка полностью пустая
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

function buildScene() {
    let charBuffer = Array(CONFIG.height).fill().map(() => Array(CONFIG.width).fill(' '));
    let colorBuffer = Array(CONFIG.height).fill().map(() => Array(CONFIG.width).fill('#000'));

    const groundY = CONFIG.height - CONFIG.groundLayerCount;
    const isDay = weatherData ? weatherData.isDay : true;

    // Земля
    for (let y = groundY; y < CONFIG.height; y++) {
        const rowGround = groundMap[y - groundY] || '';
        for (let x = 0; x < CONFIG.width; x++) {
            charBuffer[y][x] = rowGround[x] || ' ';
            let color;
            if (y === groundY) {
                color = getGroundColor(weatherData.season, isDay);
            } else {
                color = getColorForTime(rgb(101,67,33), rgb(60,40,20), isDay);
            }
            colorBuffer[y][x] = applyFogToColor(color, animationState.fogEnabled);
        }
    }

    // Звёзды (обычные, мерцающие)
    if (weatherData && !weatherData.isDay) {
        for (let star of animationState.stars) {
            const x = Math.floor(star.x);
            const y = Math.floor(star.y);
            if (y < groundY && x >= 0 && x < CONFIG.width) {
                const brightness = star.brightnessBase * (0.7 + 0.3 * Math.sin(animationState.phase * star.flickerSpeed + star.flickerPhase));
                let char = '.';
                if (brightness > 0.8) char = '+';
                else if (brightness > 0.5) char = '*';
                else if (brightness > 0.2) char = '.';
                else continue;
                charBuffer[y][x] = char;
                colorBuffer[y][x] = getStarColorWithType(brightness, star.colorType);
            }
        }

        // Созвездие Большой Медведицы (не мерцает)
        for (let star of animationState.constellation) {
            const x = star.x;
            const y = star.y;
            if (y < groundY && x >= 0 && x < CONFIG.width) {
                charBuffer[y][x] = '*'; // все звёзды изображаем '*'
                colorBuffer[y][x] = star.color;
            }
        }
    }

    // Метеоры
    for (let meteor of animationState.meteors) {
        for (let i = 0; i < meteor.trail.length; i++) {
            const t = meteor.trail[i];
            const tx = Math.floor(t.x);
            const ty = Math.floor(t.y);
            if (ty < groundY && tx >= 0 && tx < CONFIG.width) {
                let trailChar;
                if (i === 0) trailChar = 'O';
                else {
                    const r = Math.random();
                    trailChar = r < 0.33 ? '*' : (r < 0.66 ? '+' : '.');
                }
                charBuffer[ty][tx] = trailChar;
                const brightness = 1.0 - i * 0.15;
                const r = Math.floor(255 * brightness);
                const g = Math.floor(255 * brightness);
                const b = Math.floor(200 * brightness);
                colorBuffer[ty][tx] = applyFogToColor(rgb(r, g, b), animationState.fogEnabled);
            }
        }
    }

    // Солнце или Луна (с заливкой фона)
    if (weatherData) {
        if (!weatherData.isDay) {
            const moonArt = MOON_PHASES[MOON_PHASE_MAP[animationState.moonPhase]];
            const startX = CONFIG.width - 20;
            // Заливка фона под луну
            fillObjectBackground(moonArt, startX, 1, '#000', charBuffer, colorBuffer);
            for (let i = 0; i < moonArt.length; i++) {
                const row = moonArt[i];
                for (let j = 0; j < row.length; j++) {
                    const x = startX + j;
                    const y = 1 + i;
                    if (x < CONFIG.width && y < groundY && row[j] !== ' ') {
                        charBuffer[y][x] = row[j];
                        colorBuffer[y][x] = getMoonColor();
                    }
                }
            }
        } else {
            const startX = CONFIG.width - 25;
            // Заливка фона под солнце
            fillObjectBackground(SUN_ASCII, startX, 1, '#000', charBuffer, colorBuffer);
            for (let i = 0; i < SUN_ASCII.length; i++) {
                const row = SUN_ASCII[i];
                for (let j = 0; j < row.length; j++) {
                    const x = startX + j;
                    const y = 1 + i;
                    if (x < CONFIG.width && y < groundY && row[j] !== ' ') {
                        charBuffer[y][x] = row[j];
                        colorBuffer[y][x] = getSunColor();
                    }
                }
            }
        }
    }

    // Облака (с заливкой фона)
    for (let cloud of animationState.clouds) {
        const shape = CLOUD_SHAPES[cloud.shape] || CLOUD_SHAPES[0];
        fillObjectBackground(shape, Math.floor(cloud.x), Math.floor(cloud.y), '#000', charBuffer, colorBuffer);
        for (let i = 0; i < shape.length; i++) {
            const row = shape[i];
            for (let j = 0; j < row.length; j++) {
                const x = Math.floor(cloud.x) + j;
                const y = Math.floor(cloud.y) + i;
                if (x >= 0 && x < CONFIG.width && y >= 0 && y < groundY && row[j] !== ' ') {
                    charBuffer[y][x] = row[j];
                    colorBuffer[y][x] = getCloudColor(isDay);
                }
            }
        }
    }

    // Деревья (без заливки, чтобы оставались просветы)
    for (let tree of trees) {
        const art = tree.type === 'tree' ? TREE_ASCII : PINE_TREE_ASCII;
        for (let i = 0; i < art.length; i++) {
            const row = art[i];
            for (let j = 0; j < row.length; j++) {
                const ch = row[j];
                if (ch === ' ') continue;
                const x = tree.x + j;
                const y = tree.y + i;
                if (x < 0 || x >= CONFIG.width || y >= groundY) continue;
                // Если позиция уже занята (домом или другим объектом), не рисуем дерево
                if (charBuffer[y][x] !== ' ') continue;
                charBuffer[y][x] = ch;
                // Если символ ствола
                if ('|{}'.includes(ch)) {
                    colorBuffer[y][x] = getTrunkColor(weatherData.isDay);
                } else {
                    colorBuffer[y][x] = getFoliageColor(weatherData.season, weatherData.isDay);
                }
            }
        }
    }

    // Дом (с заливкой фона)
    if (housePos) {
        const houseAscii = housePos.type === 0 ? HOUSE_TYPE0 : HOUSE_TYPE1;
        const houseX = housePos.x;
        const houseY = housePos.y;
        fillObjectBackground(houseAscii, houseX, houseY, '#000', charBuffer, colorBuffer);
        for (let i = 0; i < houseAscii.length; i++) {
            const row = houseAscii[i];
            for (let j = 0; j < row.length; j++) {
                const x = houseX + j;
                const y = houseY + i;
                if (x < CONFIG.width && y < CONFIG.height && row[j] !== ' ') {
                    charBuffer[y][x] = row[j];
                    colorBuffer[y][x] = getHouseColor(row[j], isDay);
                }
            }
        }
    }

    // Птицы
    for (let bird of animationState.birds) {
        const x = Math.floor(bird.x);
        const y = Math.floor(bird.y);
        if (y < groundY && x >= 0 && x < CONFIG.width - 2) {
            charBuffer[y][x] = bird.frame ? '>' : '-';
            charBuffer[y][x+1] = bird.frame ? '>' : '-';
            colorBuffer[y][x] = getBirdColor(isDay);
            colorBuffer[y][x+1] = getBirdColor(isDay);
        }
    }

    // Самолёт
    for (let plane of animationState.airplanes) {
        const x = Math.floor(plane.x);
        const y = Math.floor(plane.y);
        if (y < groundY && x >= 0 && x < CONFIG.width - 20) {
            for (let i = 0; i < AIRPLANE_ASCII.length; i++) {
                const row = AIRPLANE_ASCII[i];
                for (let j = 0; j < row.length; j++) {
                    const px = x + j;
                    const py = y + i;
                    if (px < CONFIG.width && py < groundY && row[j] !== ' ') {
                        charBuffer[py][px] = row[j];
                        colorBuffer[py][px] = getAirplaneColor();
                    }
                }
            }
        }
    }

    // Листья
    for (let leaf of animationState.leaves) {
        const x = Math.floor(leaf.x);
        const y = Math.floor(leaf.y);
        if (y < groundY && x >= 0 && x < CONFIG.width) {
            charBuffer[y][x] = leaf.char;
            colorBuffer[y][x] = leaf.color;
        }
    }

    // Светлячки
    for (let ff of animationState.fireflies) {
        const x = Math.floor(ff.x);
        const y = Math.floor(ff.y);
        if (y < groundY && x >= 0 && x < CONFIG.width) {
            if (Math.sin(animationState.phase * 0.5 + ff.phase) > 0.5) {
                charBuffer[y][x] = '*';
                colorBuffer[y][x] = getFireflyColor(ff.brightness);
            }
        }
    }

    // Частицы (дождь, снег)
    for (let p of animationState.particles) {
        const x = Math.floor(p.x);
        const y = Math.floor(p.y);
        if (y < CONFIG.height && x >= 0 && x < CONFIG.width) {
            charBuffer[y][x] = p.char;
            colorBuffer[y][x] = p.color;
        }
    }

    // Дым
    for (let s of animationState.smoke) {
        const x = Math.floor(s.x);
        const y = Math.floor(s.y);
        if (y < groundY && x >= 0 && x < CONFIG.width && s.age < s.maxAge) {
            charBuffer[y][x] = s.char;
            const ageFactor = s.age / s.maxAge;
            const gray = Math.floor(150 + 100 * (1 - ageFactor));
            colorBuffer[y][x] = applyFogToColor(rgb(gray, gray, gray), animationState.fogEnabled);
        }
    }

    // Брызги
    for (let sp of animationState.splashes) {
        const x = sp.x;
        const y = sp.y;
        if (y < groundY && x >= 0 && x < CONFIG.width) {
            charBuffer[y][x] = sp.char;
            colorBuffer[y][x] = getRainColor();
        }
    }

    // Молнии
    for (let strike of animationState.lightningStrikes) {
        const age = strike.age;
        const maxAge = strike.maxAge;
        for (let seg of strike.segments) {
            const x = seg.x;
            const y = seg.y;
            if (y >= 0 && y < CONFIG.height && x >= 0 && x < CONFIG.width) {
                charBuffer[y][x] = seg.char;
                colorBuffer[y][x] = getLightningColor(age, maxAge);
            }
        }
    }

    // Вспышка
    if (animationState.flashAlpha > 0) {
        for (let y = 0; y < CONFIG.height; y++) {
            for (let x = 0; x < CONFIG.width; x++) {
                colorBuffer[y][x] = '#FFFFFF';
            }
        }
    }

    return renderColoredBuffer(charBuffer, colorBuffer);
}

function updateAnimations() {
    if (!weatherData) return;

    animationState.flashAlpha = 0;

    const groundY = CONFIG.height - CONFIG.groundLayerCount;
    animationState.phase += 0.1;

    for (let cloud of animationState.clouds) {
        cloud.x += cloud.speed * 0.5;
        if (cloud.x > CONFIG.width + 20) {
            cloud.x = -30;
            cloud.y = 2 + Math.random() * 8;
        }
    }

    for (let bird of animationState.birds) {
        bird.x += bird.speed;
        bird.frame = (bird.frame + 1) % 2;
        if (bird.x > CONFIG.width + 10) {
            bird.x = -10;
            bird.y = 4 + Math.random() * 8;
        }
    }

    for (let plane of animationState.airplanes) {
        plane.x += plane.speed;
        if (plane.x > CONFIG.width + 30) {
            plane.x = -40;
        }
    }

    for (let p of animationState.particles) {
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
                age: 0,
                maxAge: 5
            });
        }
    }

    for (let leaf of animationState.leaves) {
        leaf.y += leaf.vy;
        leaf.x += leaf.vx;
        if (leaf.y > groundY) {
            // Лист упал – перемещаем обратно на дерево
            if (trees.length > 0) {
                const tree = trees[Math.floor(Math.random() * trees.length)];
                const art = tree.type === 'tree' ? TREE_ASCII : PINE_TREE_ASCII;
                const treeWidth = Math.max(...art.map(row => row.length));
                const treeHeight = art.length;
                leaf.x = tree.x + Math.random() * treeWidth;
                leaf.y = tree.y + Math.random() * (treeHeight * 0.5);
                leaf.vy = 0.2 + Math.random() * 0.5;
                leaf.vx = (Math.random() - 0.5) * 0.2;
            } else {
                leaf.y = 10 + Math.random() * 10;
                leaf.x = 10 + Math.random() * (CONFIG.width - 20);
            }
        }
    }

    for (let ff of animationState.fireflies) {
        ff.x += ff.dir * 0.1;
        ff.y += (Math.random() - 0.5) * 0.2;
        if (ff.x < 20 || ff.x > CONFIG.width - 20) ff.dir *= -1;
        if (ff.y < 15 || ff.y > 25) ff.y = 18 + Math.random() * 8;
    }

    // Обновление дыма для любого дома с трубой
    if (housePos) {
        for (let s of animationState.smoke) {
            s.y -= s.speedY;
            s.x += s.drift;
            s.age++;
            if (s.age > s.maxAge || s.y < 0) {
                const chimney = getChimneyPosition();
                if (chimney.x >= 0 && chimney.x < CONFIG.width && chimney.y >= 0 && chimney.y < CONFIG.height) {
                    s.x = chimney.x + (Math.random() - 0.5) * 2;
                    s.y = chimney.y - 2 - Math.random() * 2;
                    s.age = 0;
                    s.maxAge = 50 + Math.floor(Math.random() * 50);
                    s.char = ['o', '.', '~', '·'][Math.floor(Math.random() * 4)];
                } else {
                    s.age = s.maxAge;
                }
            }
        }
    }

    animationState.splashes = animationState.splashes.filter(sp => {
        sp.age++;
        return sp.age < sp.maxAge;
    });

    if (!weatherData.isDay && Math.random() < 0.01) {
        const angle = 45 * Math.PI / 180;
        const speed = 1.5;
        const vx = -speed * Math.cos(angle);
        const vy = speed * Math.sin(angle);
        animationState.meteors.push({
            x: CONFIG.width + 5 + Math.random() * 10,
            y: 5 + Math.random() * 10,
            vx: vx,
            vy: vy,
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
        if (strike.age >= strike.maxAge) {
            animationState.lightningStrikes.splice(i, 1);
        }
    }

    const weatherId = weatherData.weatherId;
    if (weatherId >= 200 && weatherId < 300) {
        if (Math.random() < CONFIG.lightningSpawnChance) {
            let startX, startY;
            if (animationState.clouds.length > 0) {
                const cloud = animationState.clouds[Math.floor(Math.random() * animationState.clouds.length)];
                startX = cloud.x + 5;
                startY = cloud.y + 2;
            } else {
                startX = Math.random() * CONFIG.width;
                startY = 2 + Math.random() * 4;
            }
            const segments = generateLightning(startX, startY);
            if (segments.length > 1) {
                animationState.lightningStrikes.push({
                    segments: segments,
                    age: 0,
                    maxAge: CONFIG.lightningMaxAge
                });
                animationState.flashAlpha = 1;
            }
        }
    }

    animationState.fogOffset = (animationState.fogOffset + 0.2) % (Math.PI * 2);

    canvasEl.innerHTML = buildScene();
}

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
    
    window.addEventListener('resize', debounce(() => {
        updateCanvasDimensions();
    }, 200));

    window.addEventListener('load', () => {
        updateCanvasDimensions();
        resetAnimations();
    });

    document.getElementById('regenBtn').addEventListener('click', () => {
        regenerateScene();
        resetAnimations();
    });
}

init();