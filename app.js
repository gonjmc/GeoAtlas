/* =========================================================
   GeoAtlas — Lógica del juego (Mapa interactivo + Quiz)
   100% Vanilla JS, funciona abriendo index.html directamente
   ========================================================= */

(function () {
  'use strict';

  const STORAGE_KEY = 'geoatlas_stats_v1';
  const SRS_KEY = 'geoatlas_srs_v1';
  const THEME_KEY = 'geoatlas_theme_v1';
  const SOUND_KEY = 'geoatlas_sound_v1';
  const MAX_TRIES = 3;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const SRS_MAX_DUE = 40;
  const SRS_NEW_WHEN_EMPTY = 15;
  const SRS_AHEAD_SIZE = 15;

  const COUNTRIES = window.COUNTRIES;
  const MAP_DATA = window.WORLD_MAP;
  const COUNTRY_BY_CODE = Object.fromEntries(COUNTRIES.map(c => [c.code, c]));
  // Los 197 países tienen ahora su polígono real (Natural Earth 50m).
  // Estos 39 microestados e islas muy pequeñas reciben además el aro grabado estilo lupa
  // y un área de clic ampliada alrededor de su territorio real (sin tapar las islas).
  const TINY_POLYGON_CODES = new Set([
    // Europa (8)
    'AD', 'LI', 'LU', 'MC', 'MT', 'SM', 'VA', 'XK',
    // América / Caribe (8)
    'AG', 'BB', 'DM', 'GD', 'KN', 'LC', 'TT', 'VC',
    // África (8)
    'CV', 'DJ', 'GM', 'KM', 'MU', 'SC', 'ST', 'SZ',
    // Asia (7)
    'BH', 'BN', 'LB', 'MV', 'PS', 'QA', 'SG',
    // Oceanía (8)
    'FM', 'KI', 'MH', 'NR', 'PW', 'TO', 'TV', 'WS'
  ]);

  // Paleta política de 10 tonos cartográficos asignados de forma determinista y balanceada
  // para evitar que países vecinos repitan el mismo tono al pintarse el atlas.
  const ATLAS_PALETTE_SIZE = 10;

  function buildAtlasColorMap() {
    const majorPairs = [
      ['US', 'CA'], ['US', 'MX'], ['MX', 'GT'], ['BR', 'AR'], ['BR', 'CO'], ['BR', 'PE'],
      ['BR', 'BO'], ['BR', 'VE'], ['BR', 'PY'], ['BR', 'UY'], ['AR', 'CL'], ['AR', 'BO'],
      ['AR', 'PY'], ['AR', 'UY'], ['PE', 'EC'], ['PE', 'CL'], ['PE', 'BO'], ['CO', 'VE'],
      ['RU', 'CN'], ['RU', 'KZ'], ['RU', 'MN'], ['RU', 'UA'], ['RU', 'BY'], ['RU', 'FI'],
      ['RU', 'NO'], ['RU', 'PL'], ['RU', 'GE'], ['RU', 'AZ'], ['CN', 'IN'], ['CN', 'KZ'],
      ['CN', 'MN'], ['CN', 'PK'], ['CN', 'MM'], ['CN', 'VN'], ['CN', 'KP'], ['CN', 'LA'],
      ['IN', 'PK'], ['IN', 'BD'], ['IN', 'NP'], ['IN', 'MM'], ['IR', 'IQ'], ['IR', 'AF'],
      ['IR', 'PK'], ['IR', 'TR'], ['SA', 'YE'], ['SA', 'OM'], ['SA', 'IQ'], ['SA', 'JO'],
      ['FR', 'ES'], ['FR', 'DE'], ['FR', 'IT'], ['FR', 'BE'], ['FR', 'CH'], ['ES', 'PT'],
      ['DE', 'PL'], ['DE', 'CZ'], ['DE', 'AT'], ['DE', 'NL'], ['DE', 'DK'], ['PL', 'UA'],
      ['PL', 'BY'], ['PL', 'CZ'], ['SE', 'NO'], ['SE', 'FI'], ['GB', 'IE'], ['TR', 'SY'],
      ['TR', 'GR'], ['EG', 'LY'], ['EG', 'SD'], ['DZ', 'MA'], ['DZ', 'LY'], ['DZ', 'ML'],
      ['DZ', 'NE'], ['DZ', 'MR'], ['LY', 'TD'], ['LY', 'NE'], ['SD', 'TD'], ['SD', 'ET'],
      ['SD', 'SS'], ['ET', 'KE'], ['ET', 'SO'], ['CD', 'AO'], ['CD', 'ZM'], ['CD', 'TZ'],
      ['CD', 'UG'], ['CD', 'CF'], ['CD', 'CG'], ['CD', 'SS'], ['ZA', 'NA'], ['ZA', 'BW'],
      ['ZA', 'ZW'], ['ZA', 'MZ'], ['NG', 'CM'], ['NG', 'NE'], ['NG', 'BJ'], ['ID', 'MY'],
      ['ID', 'PG'], ['AU', 'PG'], ['AU', 'NZ']
    ];
    const explicitNeighbors = {};
    majorPairs.forEach(([a, b]) => {
      (explicitNeighbors[a] || (explicitNeighbors[a] = [])).push(b);
      (explicitNeighbors[b] || (explicitNeighbors[b] = [])).push(a);
    });

    const colorByCode = {};
    const assigned = [];
    const sorted = COUNTRIES.slice().sort((a, b) => a.code.localeCompare(b.code));

    sorted.forEach(c => {
      const code = c.code;
      const pt = MAP_DATA.points[code];
      const forbidden = new Set();

      // 1. Evitar colisiones con vecinos grandes explícitos
      (explicitNeighbors[code] || []).forEach(nb => {
        if (colorByCode[nb] !== undefined) forbidden.add(colorByCode[nb]);
      });

      // 2. Evitar colisiones con los 6 países ya coloreados más cercanos
      if (pt && assigned.length > 0) {
        const nearest = assigned
          .map(other => {
            const dx = pt.x - other.x;
            const dy = pt.y - other.y;
            return { color: other.color, distSq: dx * dx + dy * dy };
          })
          .sort((a, b) => a.distSq - b.distSq)
          .slice(0, 6);
        nearest.forEach(n => forbidden.add(n.color));
      }

      // Hash determinista del código ISO para variedad orgánica global
      const seed = (code.charCodeAt(0) * 13 + code.charCodeAt(1) * 7) % ATLAS_PALETTE_SIZE;
      let chosen = seed;
      for (let offset = 0; offset < ATLAS_PALETTE_SIZE; offset++) {
        const candidate = (seed + offset) % ATLAS_PALETTE_SIZE;
        if (!forbidden.has(candidate)) {
          chosen = candidate;
          break;
        }
      }

      colorByCode[code] = chosen;
      if (pt) assigned.push({ code, x: pt.x, y: pt.y, color: chosen });
    });

    return colorByCode;
  }

  const ATLAS_COLOR_BY_CODE = buildAtlasColorMap();

  function getAtlasColorIdx(code) {
    return ATLAS_COLOR_BY_CODE[code] ?? 0;
  }

  // ==================== ESTADO GLOBAL ====================
  const state = {
    mode: 'flag-map',          // 'flag-map' | 'capital-map' | 'capital-quiz'
    continent: 'Todos',        // 'Todos' | 'Europa' | 'América' | 'África' | 'Asia' | 'Oceanía'
    roundSize: 'all',          // '15' | '30' | 'all'
    quizDir: 'country-to-capital', // 'country-to-capital' | 'capital-to-country'

    queue: [],                 // Array de países de la ronda actual
    initialQueueSize: 0,       // Países únicos al iniciar la ronda (sin contar re-encolados SRS)
    index: 0,                  // Índice actual en queue
    tries: 0,                  // Intentos fallidos en el país actual
    hintLevel: 0,              // 0, 1, 2
    revealed: false,           // Si el país actual está revelado esperando clic
    quizAnswered: false,       // En modo quiz, si ya se respondió la pregunta actual

    firstTryHits: 0,
    totalCompleted: 0,
    streak: 0,
    bestStreakRound: 0,
    missedCodes: [],           // Países fallados o >1 intento en esta ronda
    seenCodes: new Set(),      // Códigos ya evaluados una primera vez en esta ronda
    requeuedCodes: [],         // En modo SRS, países re-encolados una vez en la sesión
    countryResults: {},        // code -> 'first' | 'second' | 'miss'

    startTime: 0,
    timerId: null,
    toastTimer: null,

    // Vista Canvas2D (pan/zoom)
    vb: { x: 0, y: 0, w: MAP_DATA.width, h: MAP_DATA.height },
    animFrame: null,
    isDragging: false,
    dragMoved: false,
    dragStart: { x: 0, y: 0, vbX: 0, vbY: 0, pxPerUnit: 1 }
  };

  // ==================== REFERENCIAS DOM ====================
  const el = {
    modeTabs: document.querySelectorAll('.mode-tab'),
    continentPills: document.querySelectorAll('.pill'),
    roundSize: document.getElementById('round-size'),
    btnRestart: document.getElementById('btn-restart'),
    btnStats: document.getElementById('btn-stats'),
    btnSound: document.getElementById('btn-sound'),
    btnTheme: document.getElementById('btn-theme'),
    themeIcon: document.getElementById('theme-icon'),

    mapView: document.getElementById('map-view'),
    quizView: document.getElementById('quiz-view'),

    // Mapa HUD
    mapPromptCard: document.getElementById('map-prompt-card'),
    bottomDock: document.querySelector('.hud-bottom-dock'),
    promptFlagBox: document.getElementById('prompt-flag-box'),
    promptFlagImg: document.getElementById('prompt-flag-img'),
    promptFlagEmoji: document.getElementById('prompt-flag-emoji'),
    promptKicker: document.getElementById('prompt-kicker'),
    promptTitle: document.getElementById('prompt-title'),
    promptHint: document.getElementById('prompt-hint'),
    hudProgress: document.getElementById('hud-progress'),
    hudProgressFill: document.getElementById('hud-progress-fill'),
    hudTries: document.getElementById('hud-tries'),
    hudStreak: document.getElementById('hud-streak'),
    hudAccuracy: document.getElementById('hud-accuracy'),
    hudTimer: document.getElementById('hud-timer'),
    btnHint: document.getElementById('btn-hint'),
    btnSkip: document.getElementById('btn-skip'),
    mapToast: document.getElementById('map-toast'),

    // Mapa Canvas2D
    mapContainer: document.getElementById('map-container'),
    canvas: document.getElementById('world-canvas'),
    zoomIn: document.getElementById('zoom-in'),
    zoomOut: document.getElementById('zoom-out'),
    zoomReset: document.getElementById('zoom-reset'),

    // Quiz
    quizToast: document.getElementById('quiz-toast'),
    dirBtns: document.querySelectorAll('.dir-btn'),
    quizProgress: document.getElementById('quiz-progress'),
    quizProgressFill: document.getElementById('quiz-progress-fill'),
    quizStreak: document.getElementById('quiz-streak'),
    quizAccuracy: document.getElementById('quiz-accuracy'),
    quizTimer: document.getElementById('quiz-timer'),
    quizFlagWrap: document.getElementById('quiz-flag-wrap'),
    quizFlagImg: document.getElementById('quiz-flag-img'),
    quizFlagEmoji: document.getElementById('quiz-flag-emoji'),
    quizKicker: document.getElementById('quiz-kicker'),
    quizQuestion: document.getElementById('quiz-question'),
    quizContinentBadge: document.getElementById('quiz-continent-badge'),
    quizOptions: document.getElementById('quiz-options'),
    quizFeedback: document.getElementById('quiz-feedback'),
    quizFeedbackText: document.getElementById('quiz-feedback-text'),
    quizNextBtn: document.getElementById('quiz-next-btn'),

    // Modales
    summaryModal: document.getElementById('summary-modal'),
    sumAccuracy: document.getElementById('sum-accuracy'),
    sumScore: document.getElementById('sum-score'),
    sumStreak: document.getElementById('sum-streak'),
    sumTime: document.getElementById('sum-time'),
    sumMissedSection: document.getElementById('sum-missed-section'),
    sumMissedCount: document.getElementById('sum-missed-count'),
    sumMissedList: document.getElementById('sum-missed-list'),
    btnPracticeMissed: document.getElementById('btn-practice-missed'),
    btnPlayAgain: document.getElementById('btn-play-again'),

    statsModal: document.getElementById('stats-modal'),
    stGames: document.getElementById('st-games'),
    stBestStreak: document.getElementById('st-best-streak'),
    stTotalCorrect: document.getElementById('st-total-correct'),
    stMastered: document.getElementById('st-mastered'),
    stRecordsTable: document.getElementById('st-records-table'),
    stHardestList: document.getElementById('st-hardest-list'),
    stSrsMode: document.getElementById('st-srs-mode'),
    stSrsDue: document.getElementById('st-srs-due'),
    stSrsLearning: document.getElementById('st-srs-learning'),
    stSrsMastered: document.getElementById('st-srs-mastered'),
    stSrsNew: document.getElementById('st-srs-new'),
    srsSegMastered: document.getElementById('srs-seg-mastered'),
    srsSegLearning: document.getElementById('srs-seg-learning'),
    srsSegDue: document.getElementById('srs-seg-due'),
    btnStartSrs: document.getElementById('btn-start-srs'),
    btnPracticeHardest: document.getElementById('btn-practice-hardest'),
    btnResetStats: document.getElementById('btn-reset-stats')
  };

  // ==================== MOTOR GRÁFICO CANVAS2D (Path2D + OFFSCREEN CACHE) ====================
  const MIN_VIEW_W = 16; // Zoom profundo hasta ~62.5×
  const TAU = Math.PI * 2;
  const INK_BLOT_DURATION_MS = 950;
  const PING_CYCLE_MS = 1350;
  const CACHE_OVERSCAN = 0.175; // 1.35× total (17.5% extra en cada borde para pan 100% drawImage)
  const DRAG_CLICK_GUARD_MS = 260;

  let mapCtx = null;
  let baseCacheCanvas = null;
  let baseCacheCtx = null;
  let baseCacheDirty = true;
  let baseCacheSnap = null;
  let cacheMarginPxX = 0;
  let cacheMarginPxY = 0;

  let canvasCssW = 1000;
  let canvasCssH = 600;
  let canvasRectLeft = 0;
  let canvasRectTop = 0;
  let canvasDpr = 1;
  let renderRafId = null;
  let pendingRenderOnVisible = false;
  let hoverRafId = null;
  let pendingHoverX = 0;
  let pendingHoverY = 0;
  let hasPendingHover = false;
  let pendingResizeRaf = null;
  let lastPointerWasTouch = false;
  let lastDragEndAt = -1000;
  let lastOceanTapAt = 0;
  let lastOceanTapX = 0;
  let lastOceanTapY = 0;
  let isCoarsePointer = false;

  // Geometría precompilada (creada una sola vez al arrancar)
  let compiledCountries = [];
  let countriesByAreaAsc = [];
  let compiledCountryByCode = {};
  let compiledDecor = [];
  let compiledLakes = [];
  let compiledBorders = [];
  let compiledMicros = [];
  let compiledMicroByCode = {};
  let compiledInkBlots = [];
  let combinedLandPath = null;
  let combinedDecorPath = null;
  let combinedCountriesPath = null;
  let combinedLakesPath = null;
  let combinedBordersPath = null;

  // Estado visual del mapa (0 mutaciones DOM)
  let activeContinentSet = null; // null = todos activos; Set<code> = filtro activo
  let countryVisualState = {};   // code -> 'state-first' | 'state-second' | 'state-miss' | 'state-reveal'
  let flashingCodes = new Set(); // códigos con destello temporal al fallar
  let flashTimers = {};          // code -> timeoutId
  let hoveredCode = null;
  let revealedCode = null;
  let activePing = null;         // { x, y, startedAt } | null
  let activeInkBlots = [];       // [{ x, y, rot, baseScale, shapeIdx, color, startedAt }]

  // Caché de paleta del tema activo y patrones Canvas2D (refrescados solo al arrancar y al cambiar de tema)
  let themePalette = null;
  let missHatchPattern = null;
  let paperGrainPattern = null;
  const patternMatrix = typeof DOMMatrix !== 'undefined' ? new DOMMatrix() : null;
  let lastPatternSvgPerPx = -1;

  // Arrays reutilizables para evitar presión de GC en el bucle de renderizado
  const visCountriesBuf = [];
  const visDecorBuf = [];
  const tileOffsetsBuf = [];

  // ==================== UTILIDADES ====================
  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function setFlagVisual(imgEl, emojiEl, code) {
    emojiEl.textContent = window.getFlagEmoji(code);
    emojiEl.classList.add('hidden');
    imgEl.classList.remove('hidden');
    imgEl.onerror = function () {
      imgEl.classList.add('hidden');
      emojiEl.classList.remove('hidden');
    };
    imgEl.src = window.getFlagUrl(code);
  }

  // ==================== PERSISTENCIA (localStorage) ====================
  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      gamesPlayed: 0,
      bestStreak: 0,
      totalFirstHits: 0,
      mastered: [],
      misses: {},   // code -> count
      records: {}   // "mode|continent" -> { bestAccuracy, bestStreak, bestTime }
    };
  }

  function saveStats(stats) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
    } catch (_) {}
  }

  // ==================== REPETICIÓN ESPACIADA (SRS · SM-2 ADAPTATIVO) ====================
  function loadSrs() {
    try {
      const raw = localStorage.getItem(SRS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  function saveSrs(srs) {
    try {
      localStorage.setItem(SRS_KEY, JSON.stringify(srs));
    } catch (_) {}
  }

  // grade: 3 = acierto a la 1.ª, 2 = acierto en 2.º-3.er intento, 0 = fallo/rendirse
  function updateSrsCard(mode, code, grade, options = {}) {
    const { isRequeue = false } = options;
    const srs = loadSrs();
    if (!srs[mode]) srs[mode] = {};
    const now = Date.now();
    const card = srs[mode][code] || { reps: 0, intervalDays: 0, ease: 2.5, dueAt: 0, lapses: 0, lastReviewedAt: 0 };

    if (isRequeue) {
      // Paso de re-aprendizaje intra-sesión: graduar a 1 día sin inflar racha ni ease,
      // y sin doble penalización si vuelve a fallar en el mismo turno de refuerzo.
      if (grade >= 2) {
        card.reps = 1;
        card.intervalDays = 1;
        card.dueAt = now + DAY_MS;
      } else {
        card.reps = 0;
        card.intervalDays = 0;
        card.dueAt = now;
      }
      card.lastReviewedAt = now;
      srs[mode][code] = card;
      saveSrs(srs);
      return;
    }

    const isEarlyReview = Boolean(card.dueAt && now < card.dueAt && (card.intervalDays || 0) >= 1);
    const elapsedDays = card.lastReviewedAt ? (now - card.lastReviewedAt) / DAY_MS : Infinity;

    if (grade === 3) {
      if (isEarlyReview && elapsedDays < (card.intervalDays || 1) * 0.5) {
        // Repaso adelantado muy pronto: conservar estabilidad sin inflar el intervalo
        card.dueAt = Math.max(card.dueAt, now + (card.intervalDays || 1) * DAY_MS);
      } else {
        card.reps = (card.reps || 0) + 1;
        if (card.reps === 1) {
          card.intervalDays = 1;
        } else if (card.reps === 2) {
          card.intervalDays = 3;
        } else {
          card.intervalDays = Math.min(180, Math.round((card.intervalDays || 3) * (card.ease || 2.5)));
        }
        card.ease = Math.min(2.8, +((card.ease || 2.5) + 0.08).toFixed(2));
        card.dueAt = now + card.intervalDays * DAY_MS;
      }
    } else if (grade === 2) {
      card.reps = Math.max(1, card.reps || 1);
      card.intervalDays = 1;
      card.ease = Math.max(1.4, +((card.ease || 2.5) - 0.15).toFixed(2));
      card.dueAt = now + DAY_MS;
    } else {
      card.reps = 0;
      card.intervalDays = 0;
      card.lapses = (card.lapses || 0) + 1;
      card.ease = Math.max(1.3, +((card.ease || 2.5) - 0.25).toFixed(2));
      card.dueAt = now;
    }

    card.lastReviewedAt = now;
    srs[mode][code] = card;
    saveSrs(srs);
  }

  function getSrsNewQuota(dueCount) {
    if (dueCount === 0) return SRS_NEW_WHEN_EMPTY;
    if (dueCount <= 10) return 10;
    if (dueCount <= 20) return 6;
    if (dueCount <= 30) return 3;
    return 0;
  }

  function buildSrsQueue(pool, mode) {
    const srs = loadSrs();
    const modeMap = srs[mode] || {};
    const now = Date.now();

    const due = [];
    const unseen = [];
    const upcoming = [];

    pool.forEach(c => {
      const card = modeMap[c.code];
      if (!card) {
        unseen.push(c);
      } else if (card.dueAt <= now) {
        due.push({
          country: c,
          intervalDays: card.intervalDays || 0,
          overdue: now - card.dueAt,
          lapses: card.lapses || 0
        });
      } else {
        upcoming.push({ country: c, dueAt: card.dueAt });
      }
    });

    // Priorizar tarjetas más frágiles: primero re-aprendizaje (intervalo 0), luego mayor atraso relativo + fallos e intervalos cortos
    due.sort((a, b) => {
      const aZero = a.intervalDays === 0 ? 1 : 0;
      const bZero = b.intervalDays === 0 ? 1 : 0;
      if (aZero !== bZero) return bZero - aZero;

      const aUrgency = (a.overdue / (Math.max(1, a.intervalDays) * DAY_MS)) + a.lapses * 0.25;
      const bUrgency = (b.overdue / (Math.max(1, b.intervalDays) * DAY_MS)) + b.lapses * 0.25;
      if (Math.abs(bUrgency - aUrgency) > 0.01) return bUrgency - aUrgency;

      if (a.intervalDays !== b.intervalDays) return a.intervalDays - b.intervalDays;
      return b.overdue - a.overdue;
    });

    const totalDueAvailable = due.length;
    const dueSelected = due.slice(0, SRS_MAX_DUE).map(d => d.country);
    const newQuota = getSrsNewQuota(totalDueAvailable);
    const newSelected = newQuota > 0 && unseen.length > 0
      ? shuffle(unseen).slice(0, newQuota)
      : [];

    let queue = [...dueSelected, ...newSelected];
    let aheadCount = 0;

    // Si todo está 100% al día y no quedan nuevos en el filtro, adelantar un lote breve de próximos
    if (queue.length === 0 && upcoming.length > 0) {
      upcoming.sort((a, b) => a.dueAt - b.dueAt);
      queue = upcoming.slice(0, SRS_AHEAD_SIZE).map(u => u.country);
      aheadCount = queue.length;
    }

    return {
      queue,
      meta: {
        dueCount: dueSelected.length,
        totalDueAvailable,
        newCount: newSelected.length,
        aheadCount
      }
    };
  }

  function formatSrsSessionToast(meta) {
    if (!meta) return '';
    if (meta.aheadCount > 0) {
      return `¡Al día! Repasando ${meta.aheadCount} próximos`;
    }
    if (meta.dueCount > 0 && meta.newCount > 0) {
      const dueTxt = `${meta.dueCount} ${meta.dueCount === 1 ? 'pendiente' : 'pendientes'}`;
      const newTxt = `${meta.newCount} ${meta.newCount === 1 ? 'nuevo' : 'nuevos'}`;
      return `Repaso SRS · ${dueTxt} + ${newTxt}`;
    }
    if (meta.dueCount > 0) {
      const extra = meta.totalDueAvailable > meta.dueCount ? ` (de ${meta.totalDueAvailable})` : '';
      const dueTxt = `${meta.dueCount} ${meta.dueCount === 1 ? 'pendiente' : 'pendientes'}${extra}`;
      return `Repaso SRS · ${dueTxt}`;
    }
    if (meta.newCount > 0) {
      return `Repaso SRS · ${meta.newCount} ${meta.newCount === 1 ? 'nuevo' : 'nuevos'} para empezar`;
    }
    return 'Repaso SRS';
  }

  function getSrsBreakdown(pool, mode) {
    const srs = loadSrs();
    const modeMap = srs[mode] || {};
    const now = Date.now();
    let due = 0, learning = 0, mastered = 0, unseen = 0;

    pool.forEach(c => {
      const card = modeMap[c.code];
      if (!card) {
        unseen++;
      } else if (card.dueAt <= now) {
        due++;
      } else if ((card.reps || 0) >= 3) {
        mastered++;
      } else {
        learning++;
      }
    });
    return { due, learning, mastered, unseen, total: pool.length };
  }

  function recordCountryOutcome(code, firstTry) {
    const stats = loadStats();
    if (firstTry) {
      stats.totalFirstHits = (stats.totalFirstHits || 0) + 1;
      if (!stats.mastered.includes(code)) {
        stats.mastered.push(code);
      }
    } else {
      stats.misses[code] = (stats.misses[code] || 0) + 1;
    }
    if (state.streak > (stats.bestStreak || 0)) {
      stats.bestStreak = state.streak;
    }
    saveStats(stats);
  }

  function recordRoundSummary(accuracy, elapsedSec) {
    const stats = loadStats();
    stats.gamesPlayed = (stats.gamesPlayed || 0) + 1;
    if (state.bestStreakRound > (stats.bestStreak || 0)) {
      stats.bestStreak = state.bestStreakRound;
    }
    const key = state.mode + '|' + state.continent;
    const prev = stats.records[key] || { bestAccuracy: 0, bestStreak: 0, bestTime: null };
    if (accuracy > prev.bestAccuracy) prev.bestAccuracy = accuracy;
    if (state.bestStreakRound > prev.bestStreak) prev.bestStreak = state.bestStreakRound;
    if (prev.bestTime === null || (accuracy >= 80 && elapsedSec < prev.bestTime)) {
      prev.bestTime = elapsedSec;
    }
    stats.records[key] = prev;
    saveStats(stats);
  }

  // ==================== TEMA CLARO / OSCURO Y SONIDO ====================
  let audioCtx = null;
  let soundMuted = false;

  function initSound() {
    try {
      soundMuted = localStorage.getItem(SOUND_KEY) === 'muted';
    } catch (_) {
      soundMuted = false;
    }
    if (el.btnSound) {
      el.btnSound.setAttribute('data-muted', String(soundMuted));
      el.btnSound.title = soundMuted ? 'Activar sonido' : 'Silenciar sonido';
    }
  }

  function toggleSound() {
    soundMuted = !soundMuted;
    if (el.btnSound) {
      el.btnSound.setAttribute('data-muted', String(soundMuted));
      el.btnSound.title = soundMuted ? 'Activar sonido' : 'Silenciar sonido';
    }
    try { localStorage.setItem(SOUND_KEY, soundMuted ? 'muted' : 'on'); } catch (_) {}
    if (!soundMuted) playSound('soft');
  }

  function getAudioCtx() {
    if (soundMuted) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(ctx, freq, startOffset, duration, type = 'sine', peakGain = 0.12, endFreq = null) {
    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playSound(kind) {
    const ctx = getAudioCtx();
    if (!ctx) return;

    if (kind === 'correct') {
      // Dos notas cálidas tipo marimba/campanilla ascendente con ligera subida en racha
      const semitones = Math.min(4, Math.floor((state.streak || 0) / 3));
      const mult = Math.pow(2, semitones / 12);
      playTone(ctx, 523.25 * mult, 0, 0.16, 'sine', 0.11);
      playTone(ctx, 783.99 * mult, 0.065, 0.24, 'triangle', 0.09);
    } else if (kind === 'soft') {
      // Acierto en 2.º–3.er intento: nota cálida discreta
      playTone(ctx, 659.25, 0, 0.18, 'sine', 0.09);
    } else if (kind === 'wrong') {
      // Error: golpe suave y grave amortiguado (nunca estridente)
      playTone(ctx, 215, 0, 0.14, 'triangle', 0.11, 155);
      playTone(ctx, 160, 0.04, 0.13, 'sine', 0.07, 130);
    } else if (kind === 'complete') {
      // Arpegio breve editorial al completar la ronda
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        playTone(ctx, f, idx * 0.08, 0.30, 'triangle', 0.085);
      });
    }
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || 'light';
    applyTheme(saved);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#1B1A18' : '#FBF8F1');
    }
    try { localStorage.setItem(THEME_KEY, theme); } catch (_) {}
    if (mapCtx) {
      refreshThemePalette();
      invalidateBaseCache();
      scheduleMapRender();
    }
  }

  // ==================== MOTOR DE RENDERIZADO CANVAS2D ====================
  // Variantes orgánicas de mancha de tinta (path asimétrico + microgotas alrededor del origen 0,0)
  const INK_BLOT_SHAPES = [
    {
      core: 'M0 -5.6C2.3 -5.8 4.4 -4.1 5.3 -1.8C6.2 0.6 5.2 3.3 3.1 4.8C1.2 6.1 -1.7 5.9 -3.8 4.6C-5.7 3.4 -6.3 0.7 -5.4 -1.6C-4.5 -4 -2.4 -5.4 0 -5.6Z',
      drops: [
        { cx: 6.9, cy: -3.2, r: 1.15 },
        { cx: -6.4, cy: 3.9, r: 0.95 },
        { cx: 2.8, cy: 7.1, r: 0.72 }
      ]
    },
    {
      core: 'M0.4 -5.9C2.9 -5.2 5.4 -3.6 5.8 -1.1C6.2 1.3 4.5 3.9 2.2 5.2C-0.2 6.5 -3.1 5.6 -4.7 3.7C-6.2 1.9 -6.1 -1 -4.6 -3.1C-3.2 -5.1 -1.7 -6.4 0.4 -5.9Z',
      drops: [
        { cx: -6.8, cy: -2.6, r: 1.05 },
        { cx: 6.3, cy: 4.1, r: 0.88 },
        { cx: -1.9, cy: -7.4, r: 0.68 }
      ]
    },
    {
      core: 'M-0.5 -5.4C1.8 -6.1 4.6 -4.7 5.7 -2.3C6.6 -0.2 5.6 2.8 3.6 4.5C1.5 6.3 -1.6 6.2 -3.7 4.8C-5.9 3.3 -6.4 0.3 -5.3 -2.1C-4.3 -4.2 -2.6 -4.8 -0.5 -5.4Z',
      drops: [
        { cx: 7.1, cy: 1.2, r: 1.1 },
        { cx: -4.8, cy: -5.8, r: 0.85 },
        { cx: -5.6, cy: 5.4, r: 0.65 }
      ]
    }
  ];

  // Cálculo ultrarrápido de bounding-box [minX, minY, maxX, maxY] para paths M/L/Z absolutos
  function computePathBbox(d) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const len = d.length;
    let i = 0;
    let isX = true;

    while (i < len) {
      let c = d.charCodeAt(i);
      // Saltar separadores y comandos (M, L, Z, coma, espacio)
      while (i < len && !((c >= 48 && c <= 57) || c === 45 || c === 46)) {
        i++;
        if (i < len) c = d.charCodeAt(i);
      }
      if (i >= len) break;

      const start = i;
      if (c === 45) i++;
      while (i < len) {
        c = d.charCodeAt(i);
        if ((c >= 48 && c <= 57) || c === 46) {
          i++;
        } else {
          break;
        }
      }
      const val = parseFloat(d.slice(start, i));
      if (!Number.isNaN(val)) {
        if (isX) {
          if (val < minX) minX = val;
          if (val > maxX) maxX = val;
        } else {
          if (val < minY) minY = val;
          if (val > maxY) maxY = val;
        }
        isX = !isX;
      }
    }

    if (minX === Infinity) return [0, 0, 0, 0];
    return [minX, minY, maxX, maxY];
  }

  function bboxIntersects(b, minX, minY, maxX, maxY) {
    return b[2] >= minX && b[0] <= maxX && b[3] >= minY && b[1] <= maxY;
  }

  function compileMapGeometry() {
    compiledCountries = [];
    compiledCountryByCode = {};
    Object.entries(MAP_DATA.paths).forEach(([code, d]) => {
      const cInfo = COUNTRY_BY_CODE[code];
      const bbox = computePathBbox(d);
      const pt = MAP_DATA.points[code];
      const areaProxy = Math.max(0.001, (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]));
      const item = {
        code,
        path: new Path2D(d),
        bbox,
        continent: cInfo ? cInfo.continent : '',
        atlasIdx: getAtlasColorIdx(code),
        isTiny: TINY_POLYGON_CODES.has(code),
        cx: pt ? pt.x : (bbox[0] + bbox[2]) * 0.5,
        cy: pt ? pt.y : (bbox[1] + bbox[3]) * 0.5,
        areaProxy
      };
      compiledCountries.push(item);
      compiledCountryByCode[code] = item;
    });

    // Ordenar de menor a mayor área para que en hit-testing los enclaves (LS, SM, VA, GM, SZ, BN...)
    // siempre tengan prioridad sobre el país más grande que los rodea.
    countriesByAreaAsc = compiledCountries.slice().sort((a, b) => a.areaProxy - b.areaProxy);

    compiledDecor = (MAP_DATA.decor || []).map(d => ({
      path: new Path2D(d),
      bbox: computePathBbox(d)
    }));

    compiledLakes = (MAP_DATA.lakes || []).map(d => ({
      path: new Path2D(d),
      bbox: computePathBbox(d)
    }));

    compiledBorders = (MAP_DATA.borders || []).map(d => ({
      path: new Path2D(d),
      bbox: computePathBbox(d)
    }));

    compiledMicros = [];
    compiledMicroByCode = {};
    COUNTRIES.forEach(c => {
      const pt = MAP_DATA.points[c.code];
      if (!pt) return;
      const hasPoly = Boolean(MAP_DATA.paths[c.code]);
      if (hasPoly && !TINY_POLYGON_CODES.has(c.code)) return;
      const m = {
        code: c.code,
        x: pt.x,
        y: pt.y,
        hasPoly,
        continent: c.continent,
        atlasIdx: getAtlasColorIdx(c.code)
      };
      compiledMicros.push(m);
      compiledMicroByCode[c.code] = m;
    });

    compiledInkBlots = INK_BLOT_SHAPES.map(shape => ({
      corePath: new Path2D(shape.core),
      drops: shape.drops
    }));

    // Batching completo de Path2D para reducir draw calls en vista global/continental a lo mínimo
    combinedLandPath = null;
    combinedDecorPath = null;
    combinedCountriesPath = null;
    combinedLakesPath = null;
    combinedBordersPath = null;
    if (typeof Path2D !== 'undefined' && typeof Path2D.prototype.addPath === 'function') {
      const mergedLand = new Path2D();
      const mergedDecor = new Path2D();
      const mergedCountries = new Path2D();
      const mergedLakes = new Path2D();
      const mergedBorders = new Path2D();

      for (let i = 0; i < compiledDecor.length; i++) {
        mergedDecor.addPath(compiledDecor[i].path);
        mergedLand.addPath(compiledDecor[i].path);
      }
      for (let i = 0; i < compiledCountries.length; i++) {
        mergedCountries.addPath(compiledCountries[i].path);
        mergedLand.addPath(compiledCountries[i].path);
      }
      for (let i = 0; i < compiledLakes.length; i++) {
        mergedLakes.addPath(compiledLakes[i].path);
      }
      for (let i = 0; i < compiledBorders.length; i++) {
        mergedBorders.addPath(compiledBorders[i].path);
      }

      combinedLandPath = mergedLand;
      combinedDecorPath = mergedDecor;
      combinedCountriesPath = mergedCountries;
      combinedLakesPath = mergedLakes;
      combinedBordersPath = mergedBorders;
    }
  }

  function createMissHatchPattern(ctx, bg, lineColor) {
    const size = 14; // 2× densidad para trazo diagonal nítido (equivale a 7px CSS)
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const octx = off.getContext('2d');
    if (!octx) return null;

    octx.fillStyle = bg;
    octx.fillRect(0, 0, size, size);

    octx.strokeStyle = lineColor;
    octx.lineWidth = 2.6;
    octx.beginPath();
    // Diagonales a 45° continuas en mosaico 14×14
    octx.moveTo(-2, 2);
    octx.lineTo(2, -2);
    octx.moveTo(0, size);
    octx.lineTo(size, 0);
    octx.moveTo(size - 2, size + 2);
    octx.lineTo(size + 2, size - 2);
    octx.stroke();

    return ctx.createPattern(off, 'repeat');
  }

  function createPaperGrainPattern(ctx, isDark) {
    const size = 96;
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const octx = off.getContext('2d');
    if (!octx) return null;

    // Ruido editorial sutil y determinista (sin Math.random para consistencia visual)
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const darkTone = isDark ? 'rgba(0, 0, 0, 0.065)' : 'rgba(58, 49, 38, 0.038)';
    const lightTone = isDark ? 'rgba(239, 236, 228, 0.032)' : 'rgba(255, 252, 244, 0.048)';

    for (let i = 0; i < 420; i++) {
      const x = Math.floor(nextRand() * size);
      const y = Math.floor(nextRand() * size);
      const w = nextRand() > 0.72 ? 2 : 1;
      octx.fillStyle = (i & 1) === 0 ? darkTone : lightTone;
      octx.fillRect(x, y, w, 1);
    }

    return ctx.createPattern(off, 'repeat');
  }

  function refreshThemePalette() {
    const cs = getComputedStyle(document.documentElement);
    const read = (prop, fallback) => {
      const val = cs.getPropertyValue(prop);
      return val ? val.trim() : fallback;
    };
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    const atlasFill = [];
    const atlasStroke = [];
    for (let i = 0; i < ATLAS_PALETTE_SIZE; i++) {
      atlasFill.push(read(`--atlas-${i}`, '#8AB19A'));
      atlasStroke.push(read(`--atlas-${i}-stroke`, '#4D725C'));
    }

    themePalette = {
      isDark,
      coastalHaloOuter: read('--coastal-halo-outer', '#C9DCE5'),
      coastalHalo: read('--coastal-halo', '#DCE9EF'),
      coastalHaloOpacity: parseFloat(read('--coastal-halo-opacity', '0.84')) || 0.84,
      landFill: read('--land-fill', '#F0E2C4'),
      landDecor: read('--land-decor', '#E4D7BA'),
      coastStroke: read('--coast-stroke', '#3A3126'),
      coastShadow: isDark ? 'rgba(0, 0, 0, 0.34)' : 'rgba(34, 28, 20, 0.14)',
      borderStroke: read('--border-stroke', 'rgba(56, 47, 36, 0.74)'),
      lakeFill: read('--lake-fill', '#B7CAD4'),
      lakeStroke: read('--lake-stroke', 'rgba(68, 58, 46, 0.54)'),
      landStroke: read('--land-stroke', '#4F473C'),
      landHover: read('--land-hover', '#E6C36B'),
      landHoverStroke: read('--land-hover-stroke', '#262019'),
      microRingStroke: read('--micro-ring-stroke', 'rgba(58, 49, 38, 0.78)'),
      microRingSheen: read('--micro-ring-sheen', 'rgba(255, 250, 238, 0.62)'),
      microHoverFill: read('--micro-hover-fill', 'rgba(230, 195, 107, 0.24)'),
      stateFirst: read('--state-first', '#2D7A5E'),
      stateFirstStroke: read('--state-first-stroke', '#1A4E3B'),
      stateSecond: read('--state-second', '#C88A2B'),
      stateSecondStroke: read('--state-second-stroke', '#865812'),
      stateMiss: read('--state-miss', '#B84239'),
      stateMissStroke: read('--state-miss-stroke', '#7A241E'),
      stateReveal: read('--state-reveal', '#2B5B9E'),
      stateFlash: read('--state-flash', '#D9655A'),
      paperRaised: read('--paper-raised', '#FFFFFF'),
      missHatchBg: read('--miss-hatch-bg', '#E7B7B0'),
      missHatchLine: read('--miss-hatch-line', 'rgba(142, 39, 32, 0.56)'),
      inkBlotNeutral: read('--ink-blot-neutral', '#2E261E'),
      atlasFill,
      atlasStroke
    };

    if (mapCtx) {
      missHatchPattern = createMissHatchPattern(mapCtx, themePalette.missHatchBg, themePalette.missHatchLine);
      paperGrainPattern = createPaperGrainPattern(mapCtx, isDark);
      lastPatternSvgPerPx = -1;
    }
  }

  function invalidateBaseCache() {
    baseCacheDirty = true;
  }

  function updateCanvasRect() {
    if (!el.canvas) return;
    const rect = el.canvas.getBoundingClientRect();
    canvasRectLeft = rect.left || 0;
    canvasRectTop = rect.top || 0;
  }

  function resizeCanvas() {
    if (!el.canvas || !el.mapContainer) return;
    const rect = el.mapContainer.getBoundingClientRect();
    canvasRectLeft = rect.left || 0;
    canvasRectTop = rect.top || 0;
    const w = Math.max(1, Math.round(rect.width || window.innerWidth || 1000));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight || 600));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const physW = Math.round(w * dpr);
    const physH = Math.round(h * dpr);

    if (w !== canvasCssW || h !== canvasCssH || dpr !== canvasDpr || el.canvas.width !== physW || el.canvas.height !== physH) {
      canvasCssW = w;
      canvasCssH = h;
      canvasDpr = dpr;
      el.canvas.width = physW;
      el.canvas.height = physH;

      if (!baseCacheCanvas) {
        baseCacheCanvas = document.createElement('canvas');
        baseCacheCtx = baseCacheCanvas.getContext('2d', { alpha: true });
      }
      const cacheW = Math.round(physW * (1 + CACHE_OVERSCAN * 2));
      const cacheH = Math.round(physH * (1 + CACHE_OVERSCAN * 2));
      baseCacheCanvas.width = cacheW;
      baseCacheCanvas.height = cacheH;
      cacheMarginPxX = Math.round((cacheW - physW) * 0.5);
      cacheMarginPxY = Math.round((cacheH - physH) * 0.5);
      baseCacheDirty = true;
      baseCacheSnap = null;
    }
    scheduleMapRender();
  }

  function getMicroRingScreenPx(zoomFactor) {
    return Math.max(5.2, Math.min(10.5, (isCoarsePointer ? 5.6 : 4.8) + Math.log2(Math.max(1, zoomFactor)) * 1.05));
  }

  function getViewportTransform() {
    const rectW = canvasCssW || 1000;
    const rectH = canvasCssH || 600;
    const pxPerUnit = Math.min(rectW / state.vb.w, rectH / state.vb.h) || 1;
    const offsetX = (rectW - state.vb.w * pxPerUnit) * 0.5 - state.vb.x * pxPerUnit;
    const offsetY = (rectH - state.vb.h * pxPerUnit) * 0.5 - state.vb.y * pxPerUnit;
    return {
      rectW,
      rectH,
      pxPerUnit,
      svgPerPx: 1 / pxPerUnit,
      offsetX,
      offsetY,
      visMinX: -offsetX / pxPerUnit,
      visMaxX: (rectW - offsetX) / pxPerUnit,
      visMinY: -offsetY / pxPerUnit,
      visMaxY: (rectH - offsetY) / pxPerUnit
    };
  }

  function clientToWorldCoords(clientX, clientY) {
    const { pxPerUnit, offsetX, offsetY } = getViewportTransform();
    return {
      x: (clientX - canvasRectLeft - offsetX) / pxPerUnit,
      y: (clientY - canvasRectTop - offsetY) / pxPerUnit
    };
  }

  function syncPatternTransforms(svgPerPx) {
    if (!patternMatrix || Math.abs(svgPerPx - lastPatternSvgPerPx) <= 1e-6) return;
    lastPatternSvgPerPx = svgPerPx;
    if (missHatchPattern && missHatchPattern.setTransform) {
      patternMatrix.a = svgPerPx * 0.5;
      patternMatrix.d = svgPerPx * 0.5;
      missHatchPattern.setTransform(patternMatrix);
    }
    if (paperGrainPattern && paperGrainPattern.setTransform) {
      patternMatrix.a = svgPerPx;
      patternMatrix.d = svgPerPx;
      paperGrainPattern.setTransform(patternMatrix);
    }
  }

  function fillTileOffsets(visMinX, visMaxX, pad) {
    const W = MAP_DATA.width;
    tileOffsetsBuf.length = 0;
    if (0 >= visMinX - pad && -W <= visMaxX + pad) tileOffsetsBuf.push(-W);
    if (W >= visMinX - pad && 0 <= visMaxX + pad) tileOffsetsBuf.push(0);
    if (2 * W >= visMinX - pad && W <= visMaxX + pad) tileOffsetsBuf.push(W);
    return tileOffsetsBuf;
  }

  function scheduleMapRender() {
    if (typeof document !== 'undefined' && document.hidden) {
      pendingRenderOnVisible = true;
      return;
    }
    if (renderRafId !== null) return;
    renderRafId = requestAnimationFrame(now => {
      renderRafId = null;
      if (typeof document !== 'undefined' && document.hidden) {
        pendingRenderOnVisible = true;
        return;
      }
      pendingRenderOnVisible = false;
      renderMap(now);
      if (activePing !== null || activeInkBlots.length > 0 || revealedCode !== null) {
        scheduleMapRender();
      }
    });
  }

  function renderBaseCache(vt) {
    if (!baseCacheCtx || !themePalette) return;
    const ctx = baseCacheCtx;
    const pal = themePalette;
    const { pxPerUnit, svgPerPx, offsetX, offsetY } = vt;
    const W = MAP_DATA.width;
    const zoomFactor = W / state.vb.w;
    const marginCssX = cacheMarginPxX / canvasDpr;
    const marginCssY = cacheMarginPxY / canvasDpr;

    const cVisMinX = (-marginCssX - offsetX) / pxPerUnit;
    const cVisMaxX = (canvasCssW + marginCssX - offsetX) / pxPerUnit;
    const cVisMinY = (-marginCssY - offsetY) / pxPerUnit;
    const cVisMaxY = (canvasCssH + marginCssY - offsetY) / pxPerUnit;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, baseCacheCanvas.width, baseCacheCanvas.height);

    syncPatternTransforms(svgPerPx);

    const scale = pxPerUnit * canvasDpr;
    const baseTx = offsetX * canvasDpr + cacheMarginPxX;
    const baseTy = offsetY * canvasDpr + cacheMarginPxY;
    ctx.setTransform(scale, 0, 0, scale, baseTx, baseTy);

    const pad = 12 * svgPerPx;
    const tileOffsets = fillTileOffsets(cVisMinX, cVisMaxX, pad);
    const ringScreenPx = getMicroRingScreenPx(zoomFactor);
    const ringR = ringScreenPx * svgPerPx;
    const coreR = Math.max(1.8, Math.min(3.2, ringScreenPx * 0.34)) * svgPerPx;

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (let t = 0; t < tileOffsets.length; t++) {
      const tx = tileOffsets[t];
      const lMinX = cVisMinX - tx - pad;
      const lMaxX = cVisMaxX - tx + pad;
      const lMinY = cVisMinY - pad;
      const lMaxY = cVisMaxY + pad;

      visCountriesBuf.length = 0;
      for (let i = 0; i < compiledCountries.length; i++) {
        const c = compiledCountries[i];
        if (bboxIntersects(c.bbox, lMinX, lMinY, lMaxX, lMaxY)) {
          visCountriesBuf.push(c);
        }
      }
      visDecorBuf.length = 0;
      for (let i = 0; i < compiledDecor.length; i++) {
        const d = compiledDecor[i];
        if (bboxIntersects(d.bbox, lMinX, lMinY, lMaxX, lMaxY)) {
          visDecorBuf.push(d);
        }
      }

      const useMerged = combinedLandPath !== null && visCountriesBuf.length > 80;

      ctx.save();
      if (tx !== 0) ctx.translate(tx, 0);

      // ---- CAPA 1: Batimetría costera doble + sombra + contorno sólido oscuro ----
      if (useMerged) {
        ctx.strokeStyle = pal.coastalHaloOuter;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 9 * svgPerPx;
        ctx.stroke(combinedLandPath);

        ctx.strokeStyle = pal.coastalHalo;
        ctx.globalAlpha = pal.coastalHaloOpacity;
        ctx.lineWidth = 4.2 * svgPerPx;
        ctx.stroke(combinedLandPath);

        ctx.strokeStyle = pal.coastShadow;
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2.8 * svgPerPx;
        ctx.stroke(combinedLandPath);

        ctx.strokeStyle = pal.coastStroke;
        ctx.lineWidth = 1.85 * svgPerPx;
        ctx.stroke(combinedLandPath);
      } else {
        ctx.strokeStyle = pal.coastalHaloOuter;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 9 * svgPerPx;
        for (let i = 0; i < visDecorBuf.length; i++) ctx.stroke(visDecorBuf[i].path);
        for (let i = 0; i < visCountriesBuf.length; i++) ctx.stroke(visCountriesBuf[i].path);

        ctx.strokeStyle = pal.coastalHalo;
        ctx.globalAlpha = pal.coastalHaloOpacity;
        ctx.lineWidth = 4.2 * svgPerPx;
        for (let i = 0; i < visDecorBuf.length; i++) ctx.stroke(visDecorBuf[i].path);
        for (let i = 0; i < visCountriesBuf.length; i++) ctx.stroke(visCountriesBuf[i].path);

        ctx.strokeStyle = pal.coastShadow;
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2.8 * svgPerPx;
        for (let i = 0; i < visDecorBuf.length; i++) ctx.stroke(visDecorBuf[i].path);
        for (let i = 0; i < visCountriesBuf.length; i++) ctx.stroke(visCountriesBuf[i].path);

        ctx.strokeStyle = pal.coastStroke;
        ctx.lineWidth = 1.85 * svgPerPx;
        for (let i = 0; i < visDecorBuf.length; i++) ctx.stroke(visDecorBuf[i].path);
        for (let i = 0; i < visCountriesBuf.length; i++) ctx.stroke(visCountriesBuf[i].path);
      }

      // ---- CAPA 2: Tierras decorativas (Groenlandia y territorios no soberanos) ----
      ctx.fillStyle = pal.landDecor;
      ctx.strokeStyle = pal.landDecor;
      ctx.lineWidth = 0.3 * svgPerPx;
      if (useMerged && combinedDecorPath) {
        ctx.fill(combinedDecorPath);
        ctx.stroke(combinedDecorPath);
      } else {
        for (let i = 0; i < visDecorBuf.length; i++) {
          const p = visDecorBuf[i].path;
          ctx.fill(p);
          ctx.stroke(p);
        }
      }

      // ---- CAPA 3: Polígonos de los 197 países (batch neutro + solo países con estado en vista global) ----
      if (useMerged && combinedCountriesPath && activeContinentSet === null) {
        ctx.fillStyle = pal.landFill;
        ctx.strokeStyle = pal.landFill;
        ctx.lineWidth = 0.3 * svgPerPx;
        ctx.fill(combinedCountriesPath);
        ctx.stroke(combinedCountriesPath);

        for (const code in countryVisualState) {
          const vState = countryVisualState[code];
          if (!vState || vState === 'state-reveal') continue;
          const c = compiledCountryByCode[code];
          if (!c || !bboxIntersects(c.bbox, lMinX, lMinY, lMaxX, lMaxY)) continue;
          if (vState === 'state-miss') {
            ctx.fillStyle = missHatchPattern || pal.missHatchBg;
            ctx.strokeStyle = pal.stateMissStroke;
            ctx.lineWidth = 0.45 * svgPerPx;
            ctx.fill(c.path);
            ctx.stroke(c.path);
          } else if (vState === 'state-first' || vState === 'state-second') {
            const fillCol = pal.atlasFill[c.atlasIdx] || pal.stateFirst;
            ctx.fillStyle = fillCol;
            ctx.strokeStyle = fillCol;
            ctx.lineWidth = 0.35 * svgPerPx;
            ctx.fill(c.path);
            ctx.stroke(c.path);
          }
        }
        if (flashingCodes.size > 0) {
          ctx.fillStyle = pal.stateFlash;
          ctx.strokeStyle = pal.stateMissStroke;
          ctx.lineWidth = 1.2 * svgPerPx;
          flashingCodes.forEach(code => {
            const c = compiledCountryByCode[code];
            if (!c || !bboxIntersects(c.bbox, lMinX, lMinY, lMaxX, lMaxY)) return;
            ctx.fill(c.path);
            ctx.stroke(c.path);
          });
        }
      } else {
        for (let i = 0; i < visCountriesBuf.length; i++) {
          const c = visCountriesBuf[i];
          const code = c.code;
          const dimmed = activeContinentSet !== null && !activeContinentSet.has(code);
          const vState = countryVisualState[code] || null;
          const isFlashing = flashingCodes.has(code);

          if (dimmed) {
            ctx.globalAlpha = 0.34;
            ctx.fillStyle = pal.landFill;
            ctx.strokeStyle = pal.landFill;
            ctx.lineWidth = 0.3 * svgPerPx;
            ctx.fill(c.path);
            ctx.stroke(c.path);
            ctx.globalAlpha = 1;
            continue;
          }

          if (isFlashing) {
            ctx.fillStyle = pal.stateFlash;
            ctx.strokeStyle = pal.stateMissStroke;
            ctx.lineWidth = 1.2 * svgPerPx;
            ctx.fill(c.path);
            ctx.stroke(c.path);
          } else if (vState === 'state-miss') {
            ctx.fillStyle = missHatchPattern || pal.missHatchBg;
            ctx.strokeStyle = pal.stateMissStroke;
            ctx.lineWidth = 0.45 * svgPerPx;
            ctx.fill(c.path);
            ctx.stroke(c.path);
          } else if (vState === 'state-first' || vState === 'state-second') {
            const fillCol = pal.atlasFill[c.atlasIdx] || pal.stateFirst;
            ctx.fillStyle = fillCol;
            ctx.strokeStyle = fillCol;
            ctx.lineWidth = 0.35 * svgPerPx;
            ctx.fill(c.path);
            ctx.stroke(c.path);
          } else {
            ctx.fillStyle = pal.landFill;
            ctx.strokeStyle = pal.landFill;
            ctx.lineWidth = 0.3 * svgPerPx;
            ctx.fill(c.path);
            ctx.stroke(c.path);
          }
        }
      }

      // ---- CAPA 3b: Grano de papel editorial sutil sobre las masas de tierra ----
      if (paperGrainPattern) {
        ctx.fillStyle = paperGrainPattern;
        if (useMerged) {
          ctx.fill(combinedLandPath);
        } else {
          for (let i = 0; i < visDecorBuf.length; i++) ctx.fill(visDecorBuf[i].path);
          for (let i = 0; i < visCountriesBuf.length; i++) {
            const c = visCountriesBuf[i];
            if (countryVisualState[c.code] !== 'state-miss') {
              ctx.fill(c.path);
            }
          }
        }
      }

      // ---- CAPA 4: Todos los 398 lagos reales (batch en vista global, culling por bbox en zoom) ----
      ctx.fillStyle = pal.lakeFill;
      ctx.strokeStyle = pal.lakeStroke;
      ctx.lineWidth = 0.5 * svgPerPx;
      if (useMerged && combinedLakesPath) {
        ctx.fill(combinedLakesPath, 'evenodd');
        ctx.stroke(combinedLakesPath);
      } else {
        for (let i = 0; i < compiledLakes.length; i++) {
          const lk = compiledLakes[i];
          if (!bboxIntersects(lk.bbox, lMinX, lMinY, lMaxX, lMaxY)) continue;
          ctx.fill(lk.path, 'evenodd');
          ctx.stroke(lk.path);
        }
      }

      // ---- CAPA 5: Todas las 390 fronteras terrestres punto-raya (1 draw call en vista global) ----
      ctx.strokeStyle = pal.borderStroke;
      ctx.lineWidth = 0.88 * svgPerPx;
      ctx.setLineDash([4.5 * svgPerPx, 2.0 * svgPerPx, 1.1 * svgPerPx, 2.0 * svgPerPx]);
      if (useMerged && combinedBordersPath) {
        ctx.stroke(combinedBordersPath);
      } else {
        for (let i = 0; i < compiledBorders.length; i++) {
          const br = compiledBorders[i];
          if (!bboxIntersects(br.bbox, lMinX, lMinY, lMaxX, lMaxY)) continue;
          ctx.stroke(br.path);
        }
      }
      ctx.setLineDash([]);

      // ---- CAPA 6: Los 39 aros continuos estilo lupa grabada (estado base, 100% visibles en iOS/Android/PC) ----
      const microMargin = ringR + 4 * svgPerPx;
      for (let i = 0; i < compiledMicros.length; i++) {
        const m = compiledMicros[i];
        if (m.x < lMinX - microMargin || m.x > lMaxX + microMargin || m.y < lMinY - microMargin || m.y > lMaxY + microMargin) {
          continue;
        }
        const dimmed = activeContinentSet !== null && !activeContinentSet.has(m.code);
        const vState = countryVisualState[m.code] || null;
        const isFlashing = flashingCodes.has(m.code);

        ctx.globalAlpha = dimmed ? 0.14 : 1;

        ctx.beginPath();
        ctx.arc(m.x, m.y, ringR, 0, TAU);
        ctx.strokeStyle = pal.microRingSheen;
        ctx.lineWidth = 2.3 * svgPerPx;
        ctx.stroke();

        let ringFill = null;
        let ringFillAlpha = 0;
        let ringStroke = pal.microRingStroke;
        let ringStrokeW = 1.05 * svgPerPx;
        let ringAlpha = dimmed ? 0.14 : (m.hasPoly ? 0.92 : 1);

        if (isFlashing) {
          ringFill = pal.stateFlash;
          ringFillAlpha = 0.36;
          ringStroke = pal.stateMissStroke;
          ringStrokeW = 1.5 * svgPerPx;
          ringAlpha = 1;
        } else if (vState === 'state-miss') {
          ringFill = pal.stateMiss;
          ringFillAlpha = 0.22;
          ringStroke = pal.stateMissStroke;
          ringStrokeW = 1.25 * svgPerPx;
          ringAlpha = 1;
        } else if (vState === 'state-first' || vState === 'state-second') {
          ringFill = pal.atlasFill[m.atlasIdx] || pal.stateFirst;
          ringFillAlpha = 0.28;
          ringStroke = pal.atlasStroke[m.atlasIdx] || pal.stateFirstStroke;
          ringStrokeW = 1.3 * svgPerPx;
          ringAlpha = 1;
        }

        if (ringFill && !dimmed) {
          ctx.beginPath();
          ctx.arc(m.x, m.y, ringR, 0, TAU);
          ctx.fillStyle = ringFill;
          ctx.globalAlpha = ringFillAlpha;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(m.x, m.y, ringR, 0, TAU);
        ctx.globalAlpha = ringAlpha;
        ctx.strokeStyle = ringStroke;
        ctx.lineWidth = ringStrokeW;
        ctx.stroke();

        if (!m.hasPoly) {
          ctx.beginPath();
          ctx.arc(m.x, m.y, coreR, 0, TAU);
          ctx.fillStyle = isFlashing ? pal.stateFlash
            : vState === 'state-miss' ? pal.stateMiss
              : (vState === 'state-first' || vState === 'state-second') ? (pal.atlasFill[m.atlasIdx] || pal.stateFirst)
                : pal.landFill;
          ctx.strokeStyle = isFlashing || vState === 'state-miss' ? pal.stateMissStroke : pal.landStroke;
          ctx.lineWidth = 0.85 * svgPerPx;
          ctx.fill();
          ctx.stroke();
        }

        ctx.globalAlpha = 1;
      }

      ctx.restore();
    }

    baseCacheSnap = {
      x: state.vb.x,
      y: state.vb.y,
      w: state.vb.w,
      h: state.vb.h,
      pxPerUnit,
      cssW: canvasCssW,
      cssH: canvasCssH,
      dpr: canvasDpr
    };
    baseCacheDirty = false;
  }

  function renderMap(now) {
    if (!mapCtx || !themePalette || !baseCacheCanvas) return;
    const ctx = mapCtx;
    const pal = themePalette;
    const vt = getViewportTransform();
    const { pxPerUnit, svgPerPx, offsetX, offsetY, visMinX, visMaxX, visMinY, visMaxY } = vt;
    const W = MAP_DATA.width;

    // 1. Comprobar hit de caché en baseCacheCanvas (pan 100% drawImage sin re-rasterizar geometría)
    let drawOffX = -cacheMarginPxX;
    let drawOffY = -cacheMarginPxY;
    let cacheHit = false;

    if (
      !baseCacheDirty &&
      baseCacheSnap !== null &&
      Math.abs(state.vb.w - baseCacheSnap.w) < 1e-4 &&
      baseCacheSnap.cssW === canvasCssW &&
      baseCacheSnap.cssH === canvasCssH &&
      baseCacheSnap.dpr === canvasDpr
    ) {
      let dxWorld = state.vb.x - baseCacheSnap.x;
      if (dxWorld > W * 0.5) dxWorld -= W;
      if (dxWorld < -W * 0.5) dxWorld += W;
      const dyWorld = state.vb.y - baseCacheSnap.y;
      const shiftPhysX = dxWorld * baseCacheSnap.pxPerUnit * canvasDpr;
      const shiftPhysY = dyWorld * baseCacheSnap.pxPerUnit * canvasDpr;

      if (Math.abs(shiftPhysX) <= cacheMarginPxX && Math.abs(shiftPhysY) <= cacheMarginPxY) {
        drawOffX = -cacheMarginPxX - shiftPhysX;
        drawOffY = -cacheMarginPxY - shiftPhysY;
        cacheHit = true;
      }
    }

    if (!cacheHit) {
      renderBaseCache(vt);
      drawOffX = -cacheMarginPxX;
      drawOffY = -cacheMarginPxY;
    }

    // 2. Copiar la capa base cacheada con 1 solo drawImage
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
    ctx.drawImage(baseCacheCanvas, drawOffX, drawOffY);

    // 3. Capa dinámica ligera encima (< 0.3ms): hover, país revelado pulsante, ping radar y manchas de tinta
    const hasHover = !state.isDragging && hoveredCode !== null && (activeContinentSet === null || activeContinentSet.has(hoveredCode));
    const hasDynamic = hasHover || revealedCode !== null || activePing !== null || activeInkBlots.length > 0;
    if (!hasDynamic) return;

    const scale = pxPerUnit * canvasDpr;
    ctx.setTransform(scale, 0, 0, scale, offsetX * canvasDpr, offsetY * canvasDpr);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const pad = 12 * svgPerPx;
    const tileOffsets = fillTileOffsets(visMinX, visMaxX, pad);
    const ringR = getMicroRingScreenPx(W / state.vb.w) * svgPerPx;
    const pulseAlpha = revealedCode !== null ? (0.86 + 0.14 * Math.sin(now * 0.0066)) : 1;

    for (let t = 0; t < tileOffsets.length; t++) {
      const tx = tileOffsets[t];
      ctx.save();
      if (tx !== 0) ctx.translate(tx, 0);

      // Hover del ratón (polígono + aro sincronizado)
      if (hasHover) {
        const hc = compiledCountryByCode[hoveredCode];
        const vState = countryVisualState[hoveredCode] || null;
        if (hc && !flashingCodes.has(hoveredCode) && vState !== 'state-reveal') {
          if (!vState) {
            ctx.fillStyle = pal.landHover;
            ctx.fill(hc.path);
          }
          ctx.strokeStyle = pal.landHoverStroke;
          ctx.lineWidth = 1.25 * svgPerPx;
          ctx.stroke(hc.path);
        }
        const hm = compiledMicroByCode[hoveredCode];
        if (hm && !flashingCodes.has(hoveredCode) && vState !== 'state-reveal') {
          ctx.beginPath();
          ctx.arc(hm.x, hm.y, ringR, 0, TAU);
          if (!vState) {
            ctx.fillStyle = pal.microHoverFill;
            ctx.fill();
          }
          ctx.strokeStyle = pal.landHoverStroke;
          ctx.lineWidth = 1.45 * svgPerPx;
          ctx.stroke();
        }
      }

      // País revelado pulsante (polígono + aro)
      if (revealedCode !== null) {
        const rc = compiledCountryByCode[revealedCode];
        if (rc) {
          ctx.globalAlpha = pulseAlpha;
          ctx.fillStyle = pal.stateReveal;
          ctx.fill(rc.path);
          ctx.strokeStyle = pal.paperRaised;
          ctx.lineWidth = 1.8 * svgPerPx;
          ctx.stroke(rc.path);
          ctx.globalAlpha = 1;
        }
        const rm = compiledMicroByCode[revealedCode];
        if (rm) {
          ctx.beginPath();
          ctx.arc(rm.x, rm.y, ringR, 0, TAU);
          ctx.fillStyle = pal.stateReveal;
          ctx.globalAlpha = 0.26 * pulseAlpha;
          ctx.fill();
          ctx.globalAlpha = pulseAlpha;
          ctx.strokeStyle = pal.stateReveal;
          ctx.lineWidth = 1.65 * svgPerPx;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      // Anillo radar de país revelado (ping-ring)
      if (activePing) {
        const p = ((now - activePing.startedAt) % PING_CYCLE_MS) / PING_CYCLE_MS;
        const ease = 1 - Math.pow(1 - p, 2);
        const pingR = (4 + 24 * ease) * svgPerPx;
        ctx.beginPath();
        ctx.arc(activePing.x, activePing.y, pingR, 0, TAU);
        ctx.strokeStyle = pal.stateReveal;
        ctx.globalAlpha = 0.95 * (1 - ease);
        ctx.lineWidth = (2.2 - 1.9 * ease) * svgPerPx;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.restore();
    }

    // Manchas orgánicas de tinta del cálamo
    if (activeInkBlots.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = pal.isDark ? 'source-over' : 'multiply';
      for (let i = activeInkBlots.length - 1; i >= 0; i--) {
        const b = activeInkBlots[i];
        const age = now - b.startedAt;
        if (age >= INK_BLOT_DURATION_MS) {
          activeInkBlots.splice(i, 1);
          continue;
        }
        const t = age / INK_BLOT_DURATION_MS;
        let animScale;
        let animAlpha;
        if (t < 0.18) {
          const u = t / 0.18;
          const ease = 1 - Math.pow(1 - u, 3);
          animScale = 0.18 + (1.04 - 0.18) * ease;
          animAlpha = 0.92 + (0.78 - 0.92) * ease;
        } else if (t < 0.48) {
          const u = (t - 0.18) / 0.30;
          animScale = 1.04 + (1.14 - 1.04) * u;
          animAlpha = 0.78 + (0.44 - 0.78) * u;
        } else {
          const u = (t - 0.48) / 0.52;
          animScale = 1.14 + (1.26 - 1.14) * u;
          animAlpha = 0.44 * (1 - u);
        }

        const shape = compiledInkBlots[b.shapeIdx];
        const totalScale = b.baseScale * animScale;

        for (let tIdx = 0; tIdx < tileOffsets.length; tIdx++) {
          const bx = b.x + tileOffsets[tIdx];
          if (bx < visMinX - pad * 2 || bx > visMaxX + pad * 2) continue;

          ctx.save();
          ctx.translate(bx, b.y);
          ctx.rotate(b.rot);
          ctx.scale(totalScale, totalScale);
          ctx.fillStyle = b.color;
          ctx.globalAlpha = animAlpha;
          ctx.fill(shape.corePath);

          ctx.globalAlpha = animAlpha * 0.82;
          for (let d = 0; d < shape.drops.length; d++) {
            const drop = shape.drops[d];
            ctx.beginPath();
            ctx.arc(drop.cx, drop.cy, drop.r, 0, TAU);
            ctx.fill();
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }
  }

  // ==================== HIT-TESTING INTELIGENTE (< 0.2ms, SIN SECUESTRO + WRAP ±W) ====================
  const TOUCH_ASSIST_ANGLES = [
    [1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071],
    [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]
  ];

  function findNearestMicroCode(wx, wy, maxPx, pxPerUnit) {
    const W = MAP_DATA.width;
    const maxWorldSq = Math.pow(maxPx / pxPerUnit, 2);
    let bestCode = null;
    let bestDistSq = maxWorldSq;

    for (let i = 0; i < compiledMicros.length; i++) {
      const m = compiledMicros[i];
      if (activeContinentSet !== null && !activeContinentSet.has(m.code)) continue;
      let dx = Math.abs(wx - m.x);
      if (dx > W * 0.5) dx = W - dx;
      const dy = wy - m.y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        bestCode = m.code;
      }
    }
    return bestCode;
  }

  function pointInCountryWithWrap(c, wx, wy, W) {
    const b = c.bbox;
    if (wy < b[1] || wy > b[3]) return false;
    if (wx >= b[0] && wx <= b[2] && mapCtx.isPointInPath(c.path, wx, wy)) return true;
    const wxLeft = wx - W;
    if (wxLeft >= b[0] && wxLeft <= b[2] && mapCtx.isPointInPath(c.path, wxLeft, wy)) return true;
    const wxRight = wx + W;
    if (wxRight >= b[0] && wxRight <= b[2] && mapCtx.isPointInPath(c.path, wxRight, wy)) return true;
    return false;
  }

  function bboxContainsWrappedX(b, wx, margin, W) {
    return (
      (wx >= b[0] - margin && wx <= b[2] + margin) ||
      (wx - W >= b[0] - margin && wx - W <= b[2] + margin) ||
      (wx + W >= b[0] - margin && wx + W <= b[2] + margin)
    );
  }

  function pickCountryAtClient(clientX, clientY, isTouch = false) {
    if (!mapCtx || !el.canvas) return null;
    const { x: wxRaw, y: wy } = clientToWorldCoords(clientX, clientY);
    const W = MAP_DATA.width;
    const wx = wrapWorldX(wxRaw);
    const { pxPerUnit } = getViewportTransform();

    // Paso 1: 39 aros de microestados SOLO dentro de su radio visual + margen mínimo
    // (evita secuestrar territorio de Italia, Francia, Suiza, Senegal, Malasia o Sudáfrica)
    const tightMicroPx = getMicroRingScreenPx(W / state.vb.w) + (isTouch ? 4 : 2);
    const directMicro = findNearestMicroCode(wx, wy, tightMicroPx, pxPerUnit);
    if (directMicro) return directMicro;

    // Paso 2: Polígonos exactos filtrados por bbox con wrap ±W (enclaves/países pequeños primero)
    mapCtx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < countriesByAreaAsc.length; i++) {
      const c = countriesByAreaAsc[i];
      if (activeContinentSet !== null && !activeContinentSet.has(c.code)) continue;
      if (pointInCountryWithWrap(c, wx, wy, W)) {
        return c.code;
      }
    }

    // Paso 3 (Solo si el toque cayó en agua): radio ampliado para microestados oceánicos (Caribe/Oceanía)
    const oceanMicroPx = isTouch ? 24 : 14;
    const oceanMicro = findNearestMicroCode(wx, wy, oceanMicroPx, pxPerUnit);
    if (oceanMicro) return oceanMicro;

    // Paso 3b (Asistencia táctil costera en móvil con wrap ±W en antimeridiano)
    if (isTouch) {
      const assistMargin = 16 / pxPerUnit;
      const candidates = [];
      for (let i = 0; i < countriesByAreaAsc.length; i++) {
        const c = countriesByAreaAsc[i];
        if (activeContinentSet !== null && !activeContinentSet.has(c.code)) continue;
        const b = c.bbox;
        if (wy >= b[1] - assistMargin && wy <= b[3] + assistMargin && bboxContainsWrappedX(b, wx, assistMargin, W)) {
          candidates.push(c);
        }
      }

      if (candidates.length > 0) {
        const radii = [8 / pxPerUnit, 15 / pxPerUnit];
        for (let rIdx = 0; rIdx < radii.length; rIdx++) {
          const r = radii[rIdx];
          for (let a = 0; a < TOUCH_ASSIST_ANGLES.length; a++) {
            const sx = wrapWorldX(wx + TOUCH_ASSIST_ANGLES[a][0] * r);
            const sy = wy + TOUCH_ASSIST_ANGLES[a][1] * r;
            for (let i = 0; i < candidates.length; i++) {
              if (pointInCountryWithWrap(candidates[i], sx, sy, W)) {
                return candidates[i].code;
              }
            }
          }
        }

        // Fallback por centroide toroidal para islas sub-píxel
        let nearestCode = null;
        let nearestDistSq = assistMargin * assistMargin;
        for (let i = 0; i < candidates.length; i++) {
          const c = candidates[i];
          let dx = Math.abs(wx - c.cx);
          if (dx > W * 0.5) dx = W - dx;
          const dy = wy - c.cy;
          const dSq = dx * dx + dy * dy;
          if (dSq <= nearestDistSq) {
            nearestDistSq = dSq;
            nearestCode = c.code;
          }
        }
        if (nearestCode) return nearestCode;
      }
    }

    return null;
  }

  function initPointerMediaCache() {
    if (!window.matchMedia) return;
    const mql = window.matchMedia('(pointer: coarse)');
    isCoarsePointer = Boolean(mql.matches);
    const onChange = ev => {
      isCoarsePointer = Boolean(ev.matches);
      invalidateBaseCache();
      scheduleMapRender();
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(onChange);
    }
  }

  function buildMap() {
    if (!el.canvas) return;
    mapCtx = el.canvas.getContext('2d', { alpha: true });
    initPointerMediaCache();
    compileMapGeometry();
    refreshThemePalette();
    resizeCanvas();
    setupMapInteractions();
  }

  function wrapWorldX(x) {
    const W = MAP_DATA.width;
    return ((x % W) + W) % W;
  }

  function clampViewBox(vb) {
    const minW = MIN_VIEW_W;
    const maxW = MAP_DATA.width;
    const aspect = MAP_DATA.height / MAP_DATA.width;
    const w = Math.max(minW, Math.min(maxW, vb.w));
    const h = w * aspect;
    const cx = wrapWorldX(vb.x + w * 0.5);
    const x = cx - w * 0.5;
    const y = Math.max(-30, Math.min(MAP_DATA.height - h + 30, vb.y));
    return { x, y, w, h };
  }

  function animateViewBox(targetVb, durationMs = 420) {
    if (state.animFrame) cancelAnimationFrame(state.animFrame);
    const startVb = { ...state.vb };
    const endVb = clampViewBox(targetVb);
    const W = MAP_DATA.width;
    const startCx = startVb.x + startVb.w * 0.5;
    const endCx = endVb.x + endVb.w * 0.5;
    let dcx = endCx - startCx;
    if (dcx > W / 2) dcx -= W;
    if (dcx < -W / 2) dcx += W;
    const t0 = performance.now();

    function step(now) {
      const t = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - Math.pow(1 - t, 3);
      const curW = startVb.w + (endVb.w - startVb.w) * ease;
      const curH = startVb.h + (endVb.h - startVb.h) * ease;
      const curCx = wrapWorldX(startCx + dcx * ease);
      state.vb.x = curCx - curW * 0.5;
      state.vb.y = startVb.y + (endVb.y - startVb.y) * ease;
      state.vb.w = curW;
      state.vb.h = curH;
      scheduleMapRender();
      if (t < 1) {
        state.animFrame = requestAnimationFrame(step);
      } else {
        state.animFrame = null;
      }
    }
    state.animFrame = requestAnimationFrame(step);
  }

  function getMobileSafeOffsetYWorld(targetW, targetH) {
    if (canvasCssW > 680) return 0;
    const promptBottom = el.mapPromptCard
      ? Math.max(0, el.mapPromptCard.getBoundingClientRect().bottom - canvasRectTop)
      : 0;
    const dockTop = el.bottomDock
      ? Math.min(canvasCssH, el.bottomDock.getBoundingClientRect().top - canvasRectTop)
      : canvasCssH;
    if (dockTop <= promptBottom + 40) return 0;
    const safeCenterY = (promptBottom + dockTop) * 0.5;
    const shiftPx = safeCenterY - canvasCssH * 0.5;
    if (Math.abs(shiftPx) < 4) return 0;
    const pxPerUnitTarget = Math.min(canvasCssW / targetW, canvasCssH / targetH) || 1;
    return shiftPx / pxPerUnitTarget;
  }

  function fitContinentView(continent, instant = false) {
    const view = MAP_DATA.views[continent] || MAP_DATA.views['Todos'];
    const aspect = MAP_DATA.height / MAP_DATA.width;
    let w = view.w;
    let h = view.h;
    if (h / w > aspect) {
      w = h / aspect;
    } else {
      h = w * aspect;
    }
    const cx = view.x + view.w / 2;
    const cy = view.y + view.h / 2;
    const hudOffsetY = getMobileSafeOffsetYWorld(w, h);
    const target = { x: cx - w / 2, y: cy - h / 2 - hudOffsetY, w, h };
    if (instant) {
      state.vb = clampViewBox(target);
      scheduleMapRender();
    } else {
      animateViewBox(target, 450);
    }
  }

  function focusCountryOnMap(code) {
    const pt = MAP_DATA.points[code];
    if (!pt) return;
    const desiredW = TINY_POLYGON_CODES.has(code) ? 180 : 340;
    const targetW = Math.min(state.vb.w, desiredW);
    const aspect = MAP_DATA.height / MAP_DATA.width;
    const targetH = targetW * aspect;
    const W = MAP_DATA.width;
    const curCenterX = state.vb.x + state.vb.w / 2;
    const candidates = [pt.x - W, pt.x, pt.x + W];
    let bestX = pt.x;
    let bestDist = Infinity;
    candidates.forEach(cx => {
      const dist = Math.abs(cx - curCenterX);
      if (dist < bestDist) {
        bestDist = dist;
        bestX = cx;
      }
    });
    const hudOffsetY = getMobileSafeOffsetYWorld(targetW, targetH);
    animateViewBox({
      x: bestX - targetW / 2,
      y: pt.y - targetH / 2 - hudOffsetY,
      w: targetW,
      h: targetH
    }, 500);
  }

  function zoomByFactor(factor, clientX, clientY) {
    if (state.animFrame) {
      cancelAnimationFrame(state.animFrame);
      state.animFrame = null;
    }

    const oldW = state.vb.w;
    const aspect = MAP_DATA.height / MAP_DATA.width;
    const clampedW = Math.max(MIN_VIEW_W, Math.min(MAP_DATA.width, oldW * factor));
    const clampedH = clampedW * aspect;
    const ratio = clampedW / oldW;

    let newX;
    let newY;
    if (clientX !== undefined && clientY !== undefined) {
      const anchor = clientToWorldCoords(clientX, clientY);
      newX = anchor.x - (anchor.x - state.vb.x) * ratio;
      newY = anchor.y - (anchor.y - state.vb.y) * ratio;
    } else {
      const cx = state.vb.x + oldW * 0.5;
      const cy = state.vb.y + state.vb.h * 0.5;
      newX = cx - clampedW * 0.5;
      newY = cy - clampedH * 0.5;
    }

    state.vb = clampViewBox({
      x: newX,
      y: newY,
      w: clampedW,
      h: clampedH
    });
    scheduleMapRender();
  }

  function setHoveredCountry(nextCode) {
    if (nextCode === hoveredCode) return;
    hoveredCode = nextCode;
    el.mapContainer.classList.toggle('is-aiming', Boolean(nextCode));
    scheduleMapRender();
  }

  function setupMapInteractions() {
    // Rueda de ratón para zoom profundo hacia el cursor
    el.mapContainer.addEventListener('wheel', e => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 0.82 : 1.22;
      zoomByFactor(factor, e.clientX, e.clientY);
    }, { passive: false });

    // Multitáctil directo a 60–120fps: 1 dedo = pan directo en Canvas2D; 2 dedos = pinch-to-zoom anclado
    const activePointers = new Map();
    let pinchState = null;

    function getPinchMetrics() {
      const pts = Array.from(activePointers.values());
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      return {
        dist: Math.hypot(dx, dy) || 1,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2
      };
    }

    function beginSingleDrag(clientX, clientY) {
      const { pxPerUnit } = getViewportTransform();
      state.isDragging = true;
      state.dragStart = {
        x: clientX,
        y: clientY,
        vbX: state.vb.x,
        vbY: state.vb.y,
        pxPerUnit
      };
    }

    el.mapContainer.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (
        e.target.closest('.hud-island') ||
        e.target.closest('.floating-prompt') ||
        e.target.closest('.map-controls') ||
        e.target.closest('.map-legend')
      ) return;
      if (state.animFrame) {
        cancelAnimationFrame(state.animFrame);
        state.animFrame = null;
      }

      lastPointerWasTouch = e.pointerType !== 'mouse';
      if (lastPointerWasTouch) {
        setHoveredCountry(null);
      }

      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 1) {
        state.dragMoved = false;
        pinchState = null;
        beginSingleDrag(e.clientX, e.clientY);
      } else if (activePointers.size === 2) {
        state.isDragging = false;
        state.dragMoved = true;
        el.mapContainer.classList.add('dragging');
        const m = getPinchMetrics();
        pinchState = {
          lastDist: m.dist,
          lastMidX: m.midX,
          lastMidY: m.midY
        };
      }
    });

    window.addEventListener('pointermove', e => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        // Pinch-to-zoom con 2 dedos (anclado al punto medio exacto entre los dedos)
        if (activePointers.size === 2 && pinchState) {
          const m = getPinchMetrics();
          const factor = pinchState.lastDist / m.dist;
          const panDx = m.midX - pinchState.lastMidX;
          const panDy = m.midY - pinchState.lastMidY;

          if (Math.abs(panDx) > 0.2 || Math.abs(panDy) > 0.2) {
            const { pxPerUnit } = getViewportTransform();
            state.vb = clampViewBox({
              x: state.vb.x - panDx / pxPerUnit,
              y: state.vb.y - panDy / pxPerUnit,
              w: state.vb.w,
              h: state.vb.h
            });
          }
          if (Math.abs(factor - 1) > 0.002) {
            zoomByFactor(factor, m.midX, m.midY);
          } else {
            scheduleMapRender();
          }

          pinchState.lastDist = m.dist;
          pinchState.lastMidX = m.midX;
          pinchState.lastMidY = m.midY;
          return;
        }

        if (!state.isDragging || activePointers.size !== 1) return;
        const dxPx = e.clientX - state.dragStart.x;
        const dyPx = e.clientY - state.dragStart.y;
        if (!state.dragMoved) {
          if (Math.abs(dxPx) <= 4 && Math.abs(dyPx) <= 4) return;
          state.dragMoved = true;
          el.mapContainer.classList.add('dragging');
          setHoveredCountry(null);
        }

        const pxPerUnit = state.dragStart.pxPerUnit;
        state.vb = clampViewBox({
          x: state.dragStart.vbX - dxPx / pxPerUnit,
          y: state.dragStart.vbY - dyPx / pxPerUnit,
          w: state.vb.w,
          h: state.vb.h
        });
        scheduleMapRender();
        return;
      }

      // Hover fluido solo con ratón (coalescido en rAF, cero asignaciones por evento)
      if (e.pointerType === 'mouse' && !state.isDragging && e.target === el.canvas) {
        pendingHoverX = e.clientX;
        pendingHoverY = e.clientY;
        hasPendingHover = true;
        if (hoverRafId === null) {
          hoverRafId = requestAnimationFrame(() => {
            hoverRafId = null;
            if (!hasPendingHover || state.isDragging) return;
            hasPendingHover = false;
            const picked = pickCountryAtClient(pendingHoverX, pendingHoverY, false);
            setHoveredCountry(picked);
          });
        }
      } else if (e.pointerType === 'mouse' && hoveredCode !== null && e.target !== el.canvas) {
        setHoveredCountry(null);
      }
    });

    el.canvas.addEventListener('pointerleave', () => {
      hasPendingHover = false;
      setHoveredCountry(null);
    });

    const resetPointerInteractions = () => {
      activePointers.clear();
      pinchState = null;
      state.isDragging = false;
      state.dragMoved = false;
      hasPendingHover = false;
      el.mapContainer.classList.remove('dragging');
      setHoveredCountry(null);
    };

    const finishDrag = e => {
      if (e && activePointers.has(e.pointerId)) {
        activePointers.delete(e.pointerId);
      } else if (!e) {
        activePointers.clear();
      }

      // Si soltamos 1 de los 2 dedos del pinch, continuar suavemente con el dedo restante sin disparar clic
      if (activePointers.size === 1 && pinchState) {
        pinchState = null;
        const remaining = Array.from(activePointers.values())[0];
        beginSingleDrag(remaining.x, remaining.y);
        state.dragMoved = true;
        return;
      }

      if (activePointers.size > 0) return;

      const wasDragged = state.dragMoved;
      pinchState = null;
      state.isDragging = false;
      state.dragMoved = false;
      el.mapContainer.classList.remove('dragging');
      if (wasDragged) {
        lastDragEndAt = performance.now();
      }
    };

    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    window.addEventListener('blur', resetPointerInteractions);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        resetPointerInteractions();
      } else if (pendingRenderOnVisible || activePing !== null || activeInkBlots.length > 0 || revealedCode !== null) {
        pendingRenderOnVisible = false;
        scheduleMapRender();
      }
    });

    // Mantener el canvas nítido y su rect cacheado al cambiar tamaño / orientación / scroll
    const scheduleResize = () => {
      if (pendingResizeRaf !== null) return;
      pendingResizeRaf = requestAnimationFrame(() => {
        pendingResizeRaf = null;
        resizeCanvas();
      });
    };
    window.addEventListener('resize', scheduleResize, { passive: true });
    window.addEventListener('orientationchange', scheduleResize, { passive: true });
    window.addEventListener('scroll', updateCanvasRect, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(scheduleResize);
      ro.observe(el.mapContainer);
    }

    // Clic / toque en país o microestado + doble toque en mar abierto para acercar con una mano
    el.canvas.addEventListener('click', e => {
      const now = performance.now();
      if (state.dragMoved || (now - lastDragEndAt) < DRAG_CLICK_GUARD_MS) return;
      const isTouch = lastPointerWasTouch || (e.pointerType !== undefined && e.pointerType !== 'mouse');
      const clickedCode = pickCountryAtClient(e.clientX, e.clientY, isTouch);
      if (!clickedCode) {
        // Doble toque rápido sobre mar abierto (< 280ms, < 24px) acerca 0.52× hacia el punto tocado
        if (now - lastOceanTapAt < 280 && Math.hypot(e.clientX - lastOceanTapX, e.clientY - lastOceanTapY) < 24) {
          lastOceanTapAt = 0;
          zoomByFactor(0.52, e.clientX, e.clientY);
        } else {
          lastOceanTapAt = now;
          lastOceanTapX = e.clientX;
          lastOceanTapY = e.clientY;
        }
        return;
      }
      lastOceanTapAt = 0;
      handleMapCountryClick(clickedCode, e);
    });

    // Botones de zoom
    el.zoomIn.addEventListener('click', () => zoomByFactor(0.72));
    el.zoomOut.addEventListener('click', () => zoomByFactor(1.38));
    el.zoomReset.addEventListener('click', () => fitContinentView(state.continent));
  }

  // ==================== GESTIÓN DE PARTIDAS ====================
  function getPoolForCurrentFilter() {
    if (state.continent === 'Todos') return COUNTRIES.slice();
    return COUNTRIES.filter(c => c.continent === state.continent);
  }

  function startRound(customCodes = null) {
    clearInterval(state.timerId);
    hideToast();
    clearPingEffects();

    let pool;
    let srsMeta = null;
    if (customCodes && customCodes.length > 0) {
      pool = shuffle(customCodes.map(code => COUNTRY_BY_CODE[code]).filter(Boolean));
    } else if (state.roundSize === 'srs') {
      const srsResult = buildSrsQueue(getPoolForCurrentFilter(), state.mode);
      pool = srsResult.queue;
      srsMeta = srsResult.meta;
    } else {
      pool = shuffle(getPoolForCurrentFilter());
      if (state.roundSize !== 'all') {
        const limit = parseInt(state.roundSize, 10);
        if (!Number.isNaN(limit) && limit < pool.length) {
          pool = pool.slice(0, limit);
        }
      }
    }

    state.queue = pool;
    state.initialQueueSize = pool.length;
    state.index = 0;
    state.tries = 0;
    state.hintLevel = 0;
    state.revealed = false;
    state.quizAnswered = false;
    state.firstTryHits = 0;
    state.totalCompleted = 0;
    state.streak = 0;
    state.bestStreakRound = 0;
    state.missedCodes = [];
    state.seenCodes = new Set();
    state.requeuedCodes = [];
    state.countryResults = {};
    state.startTime = Date.now();

    resetMapStyles();

    if (state.mode === 'capital-quiz') {
      el.mapView.classList.add('hidden');
      el.quizView.classList.remove('hidden');
      renderCurrentQuizQuestion();
    } else {
      el.quizView.classList.add('hidden');
      el.mapView.classList.remove('hidden');
      resizeCanvas();
      fitContinentView(customCodes ? 'Todos' : state.continent);
      renderCurrentMapPrompt();
    }

    if (srsMeta) {
      showToast(formatSrsSessionToast(srsMeta), 'info', 3400);
    }

    updateHud();
    state.timerId = setInterval(updateTimerDisplay, 1000);
    updateTimerDisplay();
  }

  function resetMapStyles() {
    activeContinentSet = state.continent === 'Todos'
      ? null
      : new Set(COUNTRIES.filter(c => c.continent === state.continent).map(c => c.code));

    countryVisualState = {};
    revealedCode = null;
    Object.values(flashTimers).forEach(id => clearTimeout(id));
    flashTimers = {};
    flashingCodes.clear();
    setHoveredCountry(null);
    invalidateBaseCache();
    scheduleMapRender();
  }

  function setCountryVisualState(code, stateClass) {
    if (stateClass) {
      countryVisualState[code] = stateClass;
      if (stateClass === 'state-reveal') {
        revealedCode = code;
      } else if (revealedCode === code) {
        revealedCode = null;
      }
    } else {
      delete countryVisualState[code];
      if (revealedCode === code) revealedCode = null;
    }
    invalidateBaseCache();
    scheduleMapRender();
  }

  function flashWrongCountry(code) {
    flashingCodes.add(code);
    if (flashTimers[code]) clearTimeout(flashTimers[code]);
    flashTimers[code] = setTimeout(() => {
      flashingCodes.delete(code);
      delete flashTimers[code];
      invalidateBaseCache();
      scheduleMapRender();
    }, 520);
    invalidateBaseCache();
    scheduleMapRender();
  }

  function showPingEffect(code) {
    clearPingEffects();
    const pt = MAP_DATA.points[code];
    if (!pt) return;
    activePing = { x: pt.x, y: pt.y, startedAt: performance.now() };
    scheduleMapRender();
  }

  function clearPingEffects() {
    if (activePing !== null) {
      activePing = null;
      scheduleMapRender();
    }
  }

  function spawnInkBlot(clickEvent, tone, atlasIdx = null) {
    if (!clickEvent || !themePalette) return;
    const { x, y } = clientToWorldCoords(clickEvent.clientX, clickEvent.clientY);
    const wx = wrapWorldX(x);
    const { svgPerPx } = getViewportTransform();
    const baseScale = svgPerPx * 1.15 * (0.92 + Math.random() * 0.22);
    const rot = Math.random() * TAU;
    const shapeIdx = Math.floor(Math.random() * compiledInkBlots.length);

    let color = themePalette.inkBlotNeutral;
    if (tone === 'atlas' && atlasIdx !== null && themePalette.atlasStroke[atlasIdx]) {
      color = themePalette.atlasStroke[atlasIdx];
    } else if (tone === 'first') {
      color = themePalette.stateFirst;
    } else if (tone === 'second') {
      color = themePalette.stateSecond;
    } else if (tone === 'miss') {
      color = themePalette.stateMiss;
    }

    activeInkBlots.push({
      x: wx,
      y,
      rot,
      baseScale,
      shapeIdx,
      color,
      startedAt: performance.now()
    });
    scheduleMapRender();
  }

  // ==================== LÓGICA DE MODOS EN MAPA ====================
  function getCurrentCountry() {
    return state.queue[state.index] || null;
  }

  function renderCurrentMapPrompt() {
    const country = getCurrentCountry();
    if (!country) {
      finishRound();
      return;
    }

    state.tries = 0;
    state.hintLevel = 0;
    state.revealed = false;
    clearPingEffects();
    el.promptHint.classList.add('hidden');
    el.promptHint.textContent = '';
    const skipLabel = el.btnSkip.querySelector('span');
    if (skipLabel) skipLabel.textContent = 'Ver país';

    const isRequeue = state.seenCodes.has(country.code);
    const kickerPrefix = isRequeue ? 'REFUERZO SRS · ' : '';

    if (state.mode === 'flag-map') {
      el.promptFlagBox.classList.remove('hidden');
      setFlagVisual(el.promptFlagImg, el.promptFlagEmoji, country.code);
      el.promptKicker.textContent = `${kickerPrefix}BANDERA · ENCUENTRA EL PAÍS`;
      el.promptTitle.textContent = '¿Dónde está este país?';
    } else if (state.mode === 'capital-map') {
      el.promptFlagBox.classList.add('hidden');
      el.promptKicker.textContent = `${kickerPrefix}CAPITAL · ENCUENTRA EL PAÍS`;
      el.promptTitle.textContent = country.capital;
    }

    updateTriesIndicator();
  }

  function updateTriesIndicator() {
    if (!el.hudTries) return;
    const dots = el.hudTries.querySelectorAll('.try-dot');
    const remaining = state.revealed ? 0 : Math.max(0, MAX_TRIES - state.tries);
    dots.forEach((dot, idx) => {
      const isSpent = idx >= remaining;
      dot.classList.toggle('spent', isSpent);
    });
    el.hudTries.setAttribute('aria-label', `${remaining} de ${MAX_TRIES} intentos restantes`);
  }

  function handleMapCountryClick(clickedCode, clickEvent) {
    const target = getCurrentCountry();
    if (!target) return;

    // Si estaba revelado tras fallar/rendirse, solo avanza al hacer clic en el país correcto
    if (state.revealed) {
      spawnInkBlot(clickEvent, 'neutral');
      if (clickedCode === target.code) {
        clearPingEffects();
        setCountryVisualState(target.code, 'state-miss');
        completeCurrentMapCountry(false, 'miss');
      } else {
        const wrong = COUNTRY_BY_CODE[clickedCode];
        showToast(`Haz clic en ${target.name} (resaltado en azul) · Eso es ${wrong ? wrong.name : clickedCode}`, 'info');
      }
      return;
    }

    // Comprobar acierto
    if (clickedCode === target.code) {
      const isFirstTry = state.tries === 0;
      const isRequeue = state.seenCodes.has(target.code);
      const resultType = isFirstTry ? 'first' : 'second';
      spawnInkBlot(clickEvent, 'atlas', getAtlasColorIdx(target.code));
      setCountryVisualState(target.code, isFirstTry ? 'state-first' : 'state-second');

      const msg = isRequeue
        ? `✓ Reforzado: ${target.name} — ${target.capital} · Volverá mañana`
        : isFirstTry
          ? `✓ ¡Correcto! ${target.name} — ${target.capital}`
          : `✓ ${target.name} (${target.capital})`;
      playSound(!isRequeue && isFirstTry ? 'correct' : 'soft');
      showToast(msg, isRequeue ? 'info' : isFirstTry ? 'success' : 'warn');

      completeCurrentMapCountry(isFirstTry, resultType);
      return;
    }

    // Fallo
    playSound('wrong');
    spawnInkBlot(clickEvent, 'miss');
    state.tries++;
    state.streak = 0;
    flashWrongCountry(clickedCode);

    const wrong = COUNTRY_BY_CODE[clickedCode];
    const wrongLabel = wrong ? `${wrong.name} (${wrong.capital})` : clickedCode;

    if (state.tries >= MAX_TRIES) {
      revealTargetCountry(`✕ Era ${target.name} (${target.capital}) · Haz clic en él para continuar`);
    } else {
      const left = MAX_TRIES - state.tries;
      showToast(`✕ Eso es ${wrongLabel} · Te ${left === 1 ? 'queda 1 intento' : 'quedan ' + left + ' intentos'}`, 'error');
      updateTriesIndicator();
      updateHud();
    }
  }

  function revealTargetCountry(toastMsg) {
    const target = getCurrentCountry();
    if (!target) return;
    state.revealed = true;
    state.streak = 0;
    setCountryVisualState(target.code, 'state-reveal');
    showPingEffect(target.code);
    focusCountryOnMap(target.code);

    el.promptTitle.textContent = `${target.name} — ${target.capital}`;
    el.promptFlagBox.classList.remove('hidden');
    setFlagVisual(el.promptFlagImg, el.promptFlagEmoji, target.code);
    const skipLabel = el.btnSkip.querySelector('span');
    if (skipLabel) skipLabel.textContent = 'Siguiente';

    showToast(toastMsg || `${target.name} (${target.capital}) — Haz clic en el país resaltado`, 'info', 4500);
    updateTriesIndicator();
    updateHud();
  }

  function completeCurrentMapCountry(firstTry, resultType) {
    const target = getCurrentCountry();
    const isRequeue = state.seenCodes.has(target.code);

    if (!isRequeue) {
      state.seenCodes.add(target.code);
      state.countryResults[target.code] = resultType;

      if (firstTry) {
        state.firstTryHits++;
        state.streak++;
        if (state.streak > state.bestStreakRound) state.bestStreakRound = state.streak;
      } else {
        state.streak = 0;
        if (!state.missedCodes.includes(target.code)) {
          state.missedCodes.push(target.code);
        }
      }

      recordCountryOutcome(target.code, firstTry);
    } else if (!firstTry) {
      state.streak = 0;
    }

    const srsGrade = resultType === 'first' ? 3 : resultType === 'second' ? 2 : 0;
    updateSrsCard(state.mode, target.code, srsGrade, { isRequeue });

    // En modo Repaso SRS, re-encolar brevemente los fallados una vez dentro de la misma sesión para reforzar
    const shouldRequeue = state.roundSize === 'srs'
      && !isRequeue
      && resultType === 'miss'
      && !state.requeuedCodes.includes(target.code);

    if (shouldRequeue) {
      state.requeuedCodes.push(target.code);
      const insertAt = Math.min(state.queue.length, state.index + 4);
      state.queue.splice(insertAt, 0, target);
      showToast(`↻ ${target.name} volverá en unos turnos para reforzar`, 'info', 2200);
    } else {
      state.totalCompleted++;
    }

    state.index++;
    updateHud();

    if (state.index >= state.queue.length) {
      setTimeout(finishRound, 650);
    } else {
      renderCurrentMapPrompt();
    }
  }

  function handleHintClick() {
    const target = getCurrentCountry();
    if (!target || state.revealed) return;
    state.hintLevel++;

    if (state.mode === 'flag-map') {
      if (state.hintLevel === 1) {
        el.promptHint.textContent = `Pista · Continente: ${target.continent} · Capital: ${target.capital}`;
      } else {
        el.promptHint.textContent = `Pista · Continente: ${target.continent} · Empieza por "${target.name[0]}" (${target.capital})`;
      }
    } else if (state.mode === 'capital-map') {
      if (state.hintLevel === 1) {
        el.promptFlagBox.classList.remove('hidden');
        setFlagVisual(el.promptFlagImg, el.promptFlagEmoji, target.code);
        el.promptHint.textContent = `Pista · Continente: ${target.continent} (bandera revelada)`;
      } else {
        el.promptHint.textContent = `Pista · Continente: ${target.continent} · País empieza por "${target.name[0]}"`;
      }
    }
    el.promptHint.classList.remove('hidden');
  }

  function handleSkipClick() {
    const target = getCurrentCountry();
    if (!target) return;

    if (state.revealed) {
      // Avanzar directamente
      clearPingEffects();
      setCountryVisualState(target.code, 'state-miss');
      completeCurrentMapCountry(false, 'miss');
    } else {
      revealTargetCountry();
    }
  }

  // ==================== LÓGICA DEL MODO QUIZ (4 OPCIONES) ====================
  function renderCurrentQuizQuestion() {
    const target = getCurrentCountry();
    if (!target) {
      finishRound();
      return;
    }

    state.quizAnswered = false;
    el.quizFeedback.classList.add('hidden');
    el.quizFeedback.classList.remove('is-correct', 'is-wrong');
    el.quizOptions.replaceChildren();
    el.quizContinentBadge.textContent = target.continent;

    const isRequeue = state.seenCodes.has(target.code);
    const kickerPrefix = isRequeue ? 'REFUERZO SRS · ' : '';

    if (state.quizDir === 'country-to-capital') {
      el.quizFlagWrap.classList.remove('hidden');
      setFlagVisual(el.quizFlagImg, el.quizFlagEmoji, target.code);
      el.quizKicker.textContent = `${kickerPrefix}¿CUÁL ES LA CAPITAL DE...`;
      el.quizQuestion.textContent = target.name;
    } else {
      el.quizFlagWrap.classList.add('hidden');
      el.quizKicker.textContent = `${kickerPrefix}¿DE QUÉ PAÍS ES ESTA CAPITAL?`;
      el.quizQuestion.textContent = target.capital;
    }

    // Elegir 3 distractores inteligentes (priorizando el mismo continente)
    const sameCont = COUNTRIES.filter(c => c.code !== target.code && c.continent === target.continent);
    const otherCont = COUNTRIES.filter(c => c.code !== target.code && c.continent !== target.continent);
    const distractors = shuffle(sameCont).slice(0, 3);
    if (distractors.length < 3) {
      distractors.push(...shuffle(otherCont).slice(0, 3 - distractors.length));
    }

    const options = shuffle([target, ...distractors]);

    options.forEach((opt, i) => {
      const btn = document.createElement('button');
      btn.className = 'quiz-option';
      btn.dataset.code = opt.code;
      const label = state.quizDir === 'country-to-capital' ? opt.capital : opt.name;
      const keySpan = document.createElement('span');
      keySpan.className = 'opt-key';
      keySpan.textContent = String(i + 1);
      const labelSpan = document.createElement('span');
      labelSpan.textContent = label;
      btn.append(keySpan, labelSpan);
      btn.addEventListener('click', () => handleQuizAnswer(opt.code, btn));
      el.quizOptions.appendChild(btn);
    });
  }

  function handleQuizAnswer(chosenCode, clickedBtn) {
    if (state.quizAnswered) return;
    const target = getCurrentCountry();
    if (!target) return;

    state.quizAnswered = true;
    const isRequeue = state.seenCodes.has(target.code);
    const isCorrect = chosenCode === target.code;

    const allBtns = el.quizOptions.querySelectorAll('.quiz-option');
    allBtns.forEach(b => {
      b.disabled = true;
      if (b.dataset.code === target.code) {
        b.classList.add('correct');
      }
    });

    if (!isRequeue) {
      state.seenCodes.add(target.code);
      if (isCorrect) {
        state.firstTryHits++;
        state.streak++;
        if (state.streak > state.bestStreakRound) state.bestStreakRound = state.streak;
      } else {
        state.streak = 0;
        if (!state.missedCodes.includes(target.code)) {
          state.missedCodes.push(target.code);
        }
      }
      recordCountryOutcome(target.code, isCorrect);
    } else if (!isCorrect) {
      state.streak = 0;
    }

    updateSrsCard(state.mode, target.code, isCorrect ? 3 : 0, { isRequeue });

    // En modo Repaso SRS, re-encolar brevemente los fallados una vez dentro de la misma sesión para reforzar
    const shouldRequeue = state.roundSize === 'srs'
      && !isRequeue
      && !isCorrect
      && !state.requeuedCodes.includes(target.code);

    if (shouldRequeue) {
      state.requeuedCodes.push(target.code);
      const insertAt = Math.min(state.queue.length, state.index + 4);
      state.queue.splice(insertAt, 0, target);
    } else {
      state.totalCompleted++;
    }

    if (isCorrect) {
      playSound(isRequeue ? 'soft' : 'correct');
      el.quizFeedbackText.textContent = isRequeue
        ? `✓ Reforzado: la capital de ${target.name} es ${target.capital}. Volverá mañana.`
        : `✓ ¡Correcto! La capital de ${target.name} es ${target.capital}.`;
    } else {
      clickedBtn.classList.add('wrong');
      playSound('wrong');
      const requeueNote = shouldRequeue ? ' · Volverá en unos turnos para reforzar.' : '';
      el.quizFeedbackText.textContent = `✕ Incorrecto. La respuesta correcta es ${
        state.quizDir === 'country-to-capital' ? target.capital : target.name
      } (${target.name} — ${target.capital}).${requeueNote}`;
    }

    // Mostrar bandera si estábamos en capital -> país
    if (state.quizDir === 'capital-to-country') {
      el.quizFlagWrap.classList.remove('hidden');
      setFlagVisual(el.quizFlagImg, el.quizFlagEmoji, target.code);
    }

    el.quizFeedback.classList.toggle('is-correct', isCorrect);
    el.quizFeedback.classList.toggle('is-wrong', !isCorrect);
    el.quizFeedback.classList.remove('hidden');
    el.quizNextBtn.textContent = state.index + 1 >= state.queue.length ? 'Ver resumen →' : 'Siguiente →';
    updateHud();
  }

  function nextQuizQuestion() {
    if (!state.quizAnswered) return;
    state.index++;
    if (state.index >= state.queue.length) {
      finishRound();
    } else {
      renderCurrentQuizQuestion();
      updateHud();
    }
  }

  // ==================== HUD, TOASTS Y RESUMEN ====================
  function updateHud() {
    const total = state.initialQueueSize || state.queue.length;
    const done = state.totalCompleted;
    const evaluated = state.seenCodes.size;
    const acc = evaluated === 0 ? 100 : Math.round((state.firstTryHits / evaluated) * 100);
    const pct = total === 0 ? 0 : Math.min(100, Math.round((done / total) * 100));

    el.hudProgress.textContent = `${done} / ${total}`;
    el.hudStreak.textContent = String(state.streak);
    el.hudAccuracy.textContent = `${acc}%`;
    if (el.hudProgressFill) el.hudProgressFill.style.width = `${pct}%`;

    el.quizProgress.textContent = `${done} / ${total}`;
    el.quizStreak.textContent = String(state.streak);
    el.quizAccuracy.textContent = `${acc}%`;
    if (el.quizProgressFill) el.quizProgressFill.style.width = `${pct}%`;
  }

  function updateTimerDisplay() {
    const sec = Math.floor((Date.now() - state.startTime) / 1000);
    const formatted = formatTime(sec);
    el.hudTimer.textContent = formatted;
    el.quizTimer.textContent = formatted;
  }

  function showToast(msg, type = 'info', duration = 2200) {
    clearTimeout(state.toastTimer);
    const isQuiz = state.mode === 'capital-quiz' && el.quizToast;
    const activeToast = isQuiz ? el.quizToast : el.mapToast;
    const inactiveToast = isQuiz ? el.mapToast : el.quizToast;
    if (inactiveToast) inactiveToast.classList.add('hidden');
    if (!activeToast) return;

    const baseClass = isQuiz ? 'map-toast quiz-toast' : 'map-toast';
    activeToast.textContent = msg;
    activeToast.className = `${baseClass} hidden`;
    void activeToast.offsetWidth;
    activeToast.className = `${baseClass} toast-${type}`;
    state.toastTimer = setTimeout(hideToast, duration);
  }

  function hideToast() {
    clearTimeout(state.toastTimer);
    if (el.mapToast) el.mapToast.classList.add('hidden');
    if (el.quizToast) el.quizToast.classList.add('hidden');
  }

  function finishRound() {
    clearInterval(state.timerId);
    const total = state.initialQueueSize || state.queue.length;
    const elapsedSec = Math.floor((Date.now() - state.startTime) / 1000);
    const accuracy = total === 0 ? 0 : Math.round((state.firstTryHits / total) * 100);

    recordRoundSummary(accuracy, elapsedSec);
    playSound('complete');

    el.sumAccuracy.textContent = `${accuracy}%`;
    el.sumScore.textContent = `${state.firstTryHits} / ${total}`;
    el.sumStreak.textContent = String(state.bestStreakRound);
    el.sumTime.textContent = formatTime(elapsedSec);

    el.sumMissedList.replaceChildren();
    if (state.missedCodes.length > 0) {
      el.sumMissedSection.classList.remove('hidden');
      el.btnPracticeMissed.classList.remove('hidden');
      el.sumMissedCount.textContent = state.missedCodes.length;
      state.missedCodes.forEach(code => {
        const c = COUNTRY_BY_CODE[code];
        if (!c) return;
        const chip = document.createElement('span');
        chip.className = 'missed-chip';
        const img = document.createElement('img');
        img.src = window.getFlagUrl(c.code);
        img.alt = '';
        img.addEventListener('error', () => { img.style.display = 'none'; });
        chip.append(img, document.createTextNode(` ${c.name} (${c.capital})`));
        el.sumMissedList.appendChild(chip);
      });
    } else {
      el.sumMissedSection.classList.add('hidden');
      el.btnPracticeMissed.classList.add('hidden');
    }

    el.summaryModal.classList.remove('hidden');
  }

  // ==================== MODAL DE ESTADÍSTICAS ====================
  const MODE_LABELS = {
    'flag-map': 'Banderas en Mapa',
    'capital-map': 'Capitales en Mapa',
    'capital-quiz': 'Quiz Capitales'
  };

  function openStatsModal() {
    const stats = loadStats();
    el.stGames.textContent = stats.gamesPlayed || 0;
    el.stBestStreak.textContent = String(stats.bestStreak || 0);
    el.stTotalCorrect.textContent = stats.totalFirstHits || 0;
    el.stMastered.textContent = `${(stats.mastered || []).length} / ${COUNTRIES.length}`;

    // Desglose de Repetición Espaciada (SRS) para el modo y continente actuales
    if (el.stSrsMode) {
      const srsPool = getPoolForCurrentFilter();
      const srsInfo = getSrsBreakdown(srsPool, state.mode);
      const scopeLabel = state.continent === 'Todos' ? 'Mundo' : state.continent;
      el.stSrsMode.textContent = `${MODE_LABELS[state.mode] || state.mode} · ${scopeLabel}`;
      el.stSrsDue.textContent = String(srsInfo.due);
      el.stSrsLearning.textContent = String(srsInfo.learning);
      el.stSrsMastered.textContent = String(srsInfo.mastered);
      el.stSrsNew.textContent = String(srsInfo.unseen);
      const tot = srsInfo.total || 1;
      el.srsSegMastered.style.width = `${(srsInfo.mastered / tot) * 100}%`;
      el.srsSegLearning.style.width = `${(srsInfo.learning / tot) * 100}%`;
      el.srsSegDue.style.width = `${(srsInfo.due / tot) * 100}%`;
      if (el.btnStartSrs) {
        el.btnStartSrs.textContent = srsInfo.due > 0
          ? `Repasar hoy (${srsInfo.due})`
          : 'Iniciar repaso SRS';
      }
    }

    // Récords por modo/continente
    el.stRecordsTable.replaceChildren();
    const recordEntries = Object.entries(stats.records || {});
    if (recordEntries.length === 0) {
      const emptyMsg = document.createElement('p');
      emptyMsg.style.fontSize = '0.85rem';
      emptyMsg.style.color = 'var(--ink-muted)';
      emptyMsg.textContent = 'Aún no has completado ninguna partida. ¡Empieza a jugar para guardar récords!';
      el.stRecordsTable.appendChild(emptyMsg);
    } else {
      recordEntries.forEach(([key, rec]) => {
        const [m, cont] = key.split('|');
        const div = document.createElement('div');
        div.className = 'record-item';
        const titleEl = document.createElement('strong');
        titleEl.textContent = `${MODE_LABELS[m] || m} · ${cont || 'Todos'}`;
        const metaEl = document.createElement('span');
        const timePart = rec && rec.bestTime !== null && rec.bestTime !== undefined ? ` · ${formatTime(rec.bestTime)}` : '';
        metaEl.textContent = `Mejor precisión: ${Number(rec?.bestAccuracy) || 0}% · Racha: ${Number(rec?.bestStreak) || 0}${timePart}`;
        div.append(titleEl, metaEl);
        el.stRecordsTable.appendChild(div);
      });
    }

    // Países más fallados
    el.stHardestList.replaceChildren();
    const hardest = Object.entries(stats.misses || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15);

    if (hardest.length === 0) {
      const emptyMiss = document.createElement('p');
      emptyMiss.style.fontSize = '0.85rem';
      emptyMiss.style.color = 'var(--ink-muted)';
      emptyMiss.textContent = '¡Sin fallos registrados todavía!';
      el.stHardestList.appendChild(emptyMiss);
      el.btnPracticeHardest.classList.add('hidden');
    } else {
      el.btnPracticeHardest.classList.remove('hidden');
      hardest.forEach(([code, count]) => {
        const c = COUNTRY_BY_CODE[code];
        if (!c) return;
        const chip = document.createElement('span');
        chip.className = 'missed-chip';
        const img = document.createElement('img');
        img.src = window.getFlagUrl(c.code);
        img.alt = '';
        img.addEventListener('error', () => { img.style.display = 'none'; });
        const countEl = document.createElement('strong');
        countEl.textContent = `${Number(count) || 0}×`;
        chip.append(img, document.createTextNode(` ${c.name} (${c.capital}) · `), countEl);
        el.stHardestList.appendChild(chip);
      });
    }

    el.statsModal.classList.remove('hidden');
  }

  // ==================== EVENTOS UI ====================
  function bindEvents() {
    // Cambio de modo
    el.modeTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const newMode = tab.dataset.mode;
        if (newMode === state.mode) return;
        state.mode = newMode;
        el.modeTabs.forEach(t => {
          const active = t.dataset.mode === newMode;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        startRound();
      });
    });

    // Filtro de continente
    el.continentPills.forEach(pill => {
      pill.addEventListener('click', () => {
        const cont = pill.dataset.continent;
        if (cont === state.continent) return;
        state.continent = cont;
        el.continentPills.forEach(p => p.classList.toggle('active', p.dataset.continent === cont));
        startRound();
      });
    });

    // Longitud de ronda
    el.roundSize.addEventListener('change', () => {
      state.roundSize = el.roundSize.value;
      startRound();
    });

    el.btnRestart.addEventListener('click', () => startRound());

    // Dirección del quiz
    el.dirBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const dir = btn.dataset.dir;
        if (dir === state.quizDir) return;
        state.quizDir = dir;
        el.dirBtns.forEach(b => b.classList.toggle('active', b.dataset.dir === dir));
        startRound();
      });
    });

    // Botones de pista / saltar en mapa
    el.btnHint.addEventListener('click', handleHintClick);
    el.btnSkip.addEventListener('click', handleSkipClick);

    // Quiz siguiente
    el.quizNextBtn.addEventListener('click', nextQuizQuestion);

    // Atajos de teclado para el Quiz (1-4 y Enter)
    window.addEventListener('keydown', e => {
      if (state.mode !== 'capital-quiz') return;
      if (!el.summaryModal.classList.contains('hidden') || !el.statsModal.classList.contains('hidden')) return;

      if (!state.quizAnswered && ['1', '2', '3', '4'].includes(e.key)) {
        const idx = parseInt(e.key, 10) - 1;
        const btns = el.quizOptions.querySelectorAll('.quiz-option');
        if (btns[idx]) btns[idx].click();
      } else if (state.quizAnswered && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        nextQuizQuestion();
      }
    });

    // Modales
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.close).classList.add('hidden');
      });
    });

    [el.summaryModal, el.statsModal].forEach(backdrop => {
      backdrop.addEventListener('click', e => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    el.btnPlayAgain.addEventListener('click', () => {
      el.summaryModal.classList.add('hidden');
      startRound();
    });

    el.btnPracticeMissed.addEventListener('click', () => {
      el.summaryModal.classList.add('hidden');
      startRound(state.missedCodes.slice());
    });

    el.btnStats.addEventListener('click', openStatsModal);

    el.btnPracticeHardest.addEventListener('click', () => {
      const stats = loadStats();
      const codes = Object.entries(stats.misses || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([code]) => code);
      el.statsModal.classList.add('hidden');
      if (codes.length > 0) startRound(codes);
    });

    if (el.btnStartSrs) {
      el.btnStartSrs.addEventListener('click', () => {
        state.roundSize = 'srs';
        el.roundSize.value = 'srs';
        el.statsModal.classList.add('hidden');
        startRound();
      });
    }

    el.btnResetStats.addEventListener('click', () => {
      if (confirm('¿Seguro que quieres borrar todas tus estadísticas, récords y progreso de repetición espaciada?')) {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(SRS_KEY);
        openStatsModal();
      }
    });

    // Sonido activar / silenciar
    if (el.btnSound) {
      el.btnSound.addEventListener('click', toggleSound);
    }

    // Tema claro / oscuro
    el.btnTheme.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });
  }

  // ==================== SINCRONIZACIÓN RESPONSIVA DEL HUD ====================
  function initHudLayoutSync() {
    const topBar = document.getElementById('hud-top-bar');
    const bottomDock = document.querySelector('.hud-bottom-dock');
    const root = document.documentElement;
    if (!topBar && !bottomDock) return;

    let rafId = 0;
    const sync = () => {
      rafId = 0;
      if (topBar) {
        const bottom = Math.ceil(topBar.getBoundingClientRect().bottom);
        if (bottom > 0) root.style.setProperty('--hud-top-offset', `${bottom}px`);
      }
      if (bottomDock) {
        const height = Math.ceil(bottomDock.getBoundingClientRect().height);
        if (height > 0) root.style.setProperty('--hud-bottom-h', `${height}px`);
      }
    };

    const scheduleSync = () => {
      if (!rafId) rafId = requestAnimationFrame(sync);
    };

    sync();
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(scheduleSync);
      if (topBar) ro.observe(topBar);
      if (bottomDock) ro.observe(bottomDock);
    }

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(scheduleSync).catch(() => {});
    }
  }

  // ==================== ARRANQUE ====================
  initTheme();
  initSound();
  initHudLayoutSync();
  buildMap();
  bindEvents();
  startRound();
})();
