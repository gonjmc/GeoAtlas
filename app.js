/* =========================================================
   GeoAtlas — Lógica del juego (Mapa interactivo + Quiz)
   100% Vanilla JS, funciona abriendo index.html directamente
   ========================================================= */

(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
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
  const ATLAS_COLOR_CLASSES = Array.from({ length: ATLAS_PALETTE_SIZE }, (_, i) => `atlas-c${i}`);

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

  function getAtlasColorClass(code) {
    const idx = ATLAS_COLOR_BY_CODE[code] ?? 0;
    return `atlas-c${idx}`;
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

    // Vista SVG (pan/zoom)
    vb: { x: 0, y: 0, w: MAP_DATA.width, h: MAP_DATA.height },
    lastPatternScale: null,
    animFrame: null,
    isDragging: false,
    dragMoved: false,
    dragStart: { x: 0, y: 0, vbX: 0, vbY: 0 }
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

    // Mapa SVG
    mapContainer: document.getElementById('map-container'),
    svg: document.getElementById('world-svg'),
    landSilhouette: document.getElementById('land-silhouette'),
    missHatchPattern: document.getElementById('miss-hatch'),
    tileUnderlay: document.getElementById('tile-underlay'),
    tileUnderlayLeft: document.getElementById('tile-underlay-left'),
    tileUnderlayRight: document.getElementById('tile-underlay-right'),
    tileOverlay: document.getElementById('tile-overlay'),
    tileOverlayLeft: document.getElementById('tile-overlay-left'),
    tileOverlayRight: document.getElementById('tile-overlay-right'),
    layerDecor: document.getElementById('layer-decor'),
    layerCountries: document.getElementById('layer-countries'),
    layerLakes: document.getElementById('layer-lakes'),
    layerBorders: document.getElementById('layer-borders'),
    layerMicros: document.getElementById('layer-microstates'),
    layerEffects: document.getElementById('layer-effects'),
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

  // Índices rápidos de elementos SVG por código de país + grupos de tiles para culling horizontal
  const svgPathsByCode = {};
  const svgMicrosByCode = {};
  const countryTileGroups = [];
  const microTileGroups = [];
  const tileVisibilityCache = [true, true, true];
  const OVERSCAN = 0.25;
  const OVERSCAN_COMMIT_RATIO = 0.21;
  let pendingVbRaf = null;
  let pendingPanRaf = null;
  let pendingResizeRaf = null;
  let dragPanX = 0;
  let dragPanY = 0;
  let lastZoomW = -1;
  let lastPxUnit = -1;
  let lastLodFar = null;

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
  }

  // ==================== RENDERIZADO DEL MAPA SVG ====================
  function buildMap() {
    // 0. Silueta unificada en <defs> para batimetría, costa sólida, base opaca y textura
    if (el.landSilhouette) {
      const silFrag = document.createDocumentFragment();
      const addSilhouette = d => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('class', 'silhouette-shape');
        silFrag.appendChild(p);
      };
      MAP_DATA.decor.forEach(addSilhouette);
      Object.values(MAP_DATA.paths).forEach(addSilhouette);
      el.landSilhouette.appendChild(silFrag);
    }

    // 1. Tierras decorativas (Groenlandia, territorios no soberanos):
    // Ya se pintan con --land-decor y costa grabada en #layer-coastline (.coast-and-land),
    // por lo que omitimos duplicar los 40 paths (120 en 3 tiles) en #layer-decor.

    // 2. Polígonos de países jugables (3 copias horizontales para arrastre infinito sin cortes)
    const TILE_OFFSETS = [-MAP_DATA.width, 0, MAP_DATA.width];
    const countryFrag = document.createDocumentFragment();
    TILE_OFFSETS.forEach(offsetX => {
      const tileG = document.createElementNS(SVG_NS, 'g');
      if (offsetX !== 0) tileG.setAttribute('transform', `translate(${offsetX}, 0)`);
      Object.entries(MAP_DATA.paths).forEach(([code, d]) => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('class', 'country-path');
        p.dataset.code = code;
        if (!svgPathsByCode[code]) svgPathsByCode[code] = [];
        svgPathsByCode[code].push(p);
        tileG.appendChild(p);
      });
      countryTileGroups.push(tileG);
      countryFrag.appendChild(tileG);
    });
    el.layerCountries.appendChild(countryFrag);

    // 2b. Lagos reales (con islas interiores preservadas vía fill-rule="evenodd")
    if (el.layerLakes && Array.isArray(MAP_DATA.lakes)) {
      const lakesFrag = document.createDocumentFragment();
      MAP_DATA.lakes.forEach(d => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('class', 'lake-path');
        lakesFrag.appendChild(p);
      });
      el.layerLakes.appendChild(lakesFrag);
    }

    // 2c. Fronteras terrestres interiores en estilo punto-raya sepia grabada
    if (el.layerBorders && Array.isArray(MAP_DATA.borders)) {
      const bordersFrag = document.createDocumentFragment();
      MAP_DATA.borders.forEach(d => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('class', 'border-line');
        bordersFrag.appendChild(p);
      });
      el.layerBorders.appendChild(bordersFrag);
    }

    // 3. Microestados e islas pequeñas en 3 copias horizontales (símbolo de lupa grabada)
    const microFrag = document.createDocumentFragment();
    TILE_OFFSETS.forEach((offsetX, tileIdx) => {
      const tileG = document.createElementNS(SVG_NS, 'g');
      if (offsetX !== 0) tileG.setAttribute('transform', `translate(${offsetX}, 0)`);
      COUNTRIES.forEach(c => {
        const pt = MAP_DATA.points[c.code];
        if (!pt) return;
        const hasPoly = Boolean(MAP_DATA.paths[c.code]);
        if (hasPoly && !TINY_POLYGON_CODES.has(c.code)) return;

        const g = document.createElementNS(SVG_NS, 'g');
        g.setAttribute('class', hasPoly ? 'micro-marker has-poly' : 'micro-marker');
        g.dataset.code = c.code;
        g.dataset.hasPoly = hasPoly ? '1' : '0';

        const hit = document.createElementNS(SVG_NS, 'circle');
        hit.setAttribute('class', 'micro-hit');
        hit.setAttribute('cx', pt.x);
        hit.setAttribute('cy', pt.y);
        g.appendChild(hit);

        const sheen = document.createElementNS(SVG_NS, 'circle');
        sheen.setAttribute('class', 'micro-sheen');
        sheen.setAttribute('cx', pt.x);
        sheen.setAttribute('cy', pt.y);
        g.appendChild(sheen);

        const ring = document.createElementNS(SVG_NS, 'circle');
        ring.setAttribute('class', 'micro-ring');
        ring.setAttribute('cx', pt.x);
        ring.setAttribute('cy', pt.y);
        g.appendChild(ring);

        let core = null;
        if (!hasPoly) {
          core = document.createElementNS(SVG_NS, 'circle');
          core.setAttribute('class', 'micro-core');
          core.setAttribute('cx', pt.x);
          core.setAttribute('cy', pt.y);
          g.appendChild(core);
        }

        g._parts = { hit, sheen, ring, core };
        // Sincronizar hover bidireccional entre el aro y el polígono real de la misma copia
        if (hasPoly) {
          const p = svgPathsByCode[c.code] && svgPathsByCode[c.code][tileIdx];
          g.addEventListener('pointerenter', () => {
            if (!state.isDragging && p) p.classList.add('is-hovered');
          });
          g.addEventListener('pointerleave', () => {
            if (p) p.classList.remove('is-hovered');
          });
          if (p) {
            p.addEventListener('pointerenter', () => {
              if (!state.isDragging) g.classList.add('is-hovered');
            });
            p.addEventListener('pointerleave', () => g.classList.remove('is-hovered'));
          }
        }
        if (!svgMicrosByCode[c.code]) svgMicrosByCode[c.code] = [];
        svgMicrosByCode[c.code].push(g);
        tileG.appendChild(g);
      });
      microTileGroups.push(tileG);
      microFrag.appendChild(tileG);
    });
    el.layerMicros.appendChild(microFrag);

    applyViewBox();
    setupMapInteractions();
  }

  function getMapMetrics() {
    const rect = el.mapContainer.getBoundingClientRect();
    const rectW = rect.width || window.innerWidth || 1000;
    const rectH = rect.height || window.innerHeight || 600;
    // preserveAspectRatio="xMidYMid meet" usa la escala mínima entre X e Y
    const pxPerUnit = Math.min(rectW / state.vb.w, rectH / state.vb.h) || 1;
    return { rect, rectW, rectH, pxPerUnit };
  }

  function scheduleViewBox() {
    if (pendingVbRaf !== null) return;
    pendingVbRaf = requestAnimationFrame(() => {
      pendingVbRaf = null;
      applyViewBox();
    });
  }

  function scheduleDragTransform() {
    if (pendingPanRaf !== null) return;
    pendingPanRaf = requestAnimationFrame(() => {
      pendingPanRaf = null;
      el.svg.style.transform = `translate3d(${dragPanX.toFixed(1)}px, ${dragPanY.toFixed(1)}px, 0)`;
    });
  }

  function commitDragPan(nextClientX, nextClientY) {
    if (pendingPanRaf !== null) {
      cancelAnimationFrame(pendingPanRaf);
      pendingPanRaf = null;
    }
    if (dragPanX === 0 && dragPanY === 0) return;

    const pxPerUnit = state.dragStart.pxPerUnit || getMapMetrics().pxPerUnit;
    state.vb = clampViewBox({
      x: state.vb.x - dragPanX / pxPerUnit,
      y: state.vb.y - dragPanY / pxPerUnit,
      w: state.vb.w,
      h: state.vb.h
    });

    dragPanX = 0;
    dragPanY = 0;
    el.svg.style.transform = 'translate3d(0, 0, 0)';

    if (nextClientX !== undefined && nextClientY !== undefined) {
      state.dragStart.x = nextClientX;
      state.dragStart.y = nextClientY;
      state.dragStart.vbX = state.vb.x;
      state.dragStart.vbY = state.vb.y;
    }

    applyViewBox();
  }

  function updateTileCulling(vx, vw) {
    const W = MAP_DATA.width;
    const offsets = [-W, 0, W];
    const underlayEls = [el.tileUnderlayLeft, el.tileUnderlay, el.tileUnderlayRight];
    const overlayEls = [el.tileOverlayLeft, el.tileOverlay, el.tileOverlayRight];

    for (let i = 0; i < 3; i++) {
      const tx = offsets[i];
      const visible = (tx + W > vx - 12) && (tx < vx + vw + 12);
      if (visible !== tileVisibilityCache[i]) {
        tileVisibilityCache[i] = visible;
        const disp = visible ? '' : 'none';
        if (underlayEls[i]) underlayEls[i].style.display = disp;
        if (overlayEls[i]) overlayEls[i].style.display = disp;
        if (countryTileGroups[i]) countryTileGroups[i].style.display = disp;
        if (microTileGroups[i]) microTileGroups[i].style.display = disp;
      }
    }
  }

  function applyViewBox(forceScaleUpdate = false) {
    const { x, y, w, h } = state.vb;
    const ovX = x - w * OVERSCAN;
    const ovY = y - h * OVERSCAN;
    const ovW = w * (1 + OVERSCAN * 2);
    const ovH = h * (1 + OVERSCAN * 2);
    el.svg.setAttribute('viewBox', `${ovX.toFixed(2)} ${ovY.toFixed(2)} ${ovW.toFixed(2)} ${ovH.toFixed(2)}`);

    // Culling horizontal sobre el área con overscan: oculta tiles fuera de pantalla
    updateTileCulling(ovX, ovW);

    const { pxPerUnit } = getMapMetrics();
    const svgPerPx = 1 / pxPerUnit;
    const pxChanged = forceScaleUpdate || lastPxUnit <= 0 || Math.abs(svgPerPx - lastPxUnit) / lastPxUnit >= 0.015;
    const zoomChanged = forceScaleUpdate || lastZoomW <= 0 || Math.abs(w - lastZoomW) / lastZoomW >= 0.02;

    // En pan puro (sin cambio de zoom ni de ventana): 0 escrituras de estilos/CSS vars
    if (!pxChanged && !zoomChanged) {
      return;
    }

    if (pxChanged) {
      lastPxUnit = svgPerPx;
      // 1 CSS var en #world-svg sustituye vector-effect: non-scaling-stroke en 1,400+ paths (permite caché GPU)
      el.svg.style.setProperty('--px', svgPerPx.toFixed(4));
      if (el.layerBorders) {
        const d1 = (4.5 * svgPerPx).toFixed(2);
        const d2 = (2.0 * svgPerPx).toFixed(2);
        const d3 = (1.1 * svgPerPx).toFixed(2);
        el.layerBorders.style.strokeDasharray = `${d1} ${d2} ${d3} ${d2}`;
      }
    }

    if (!zoomChanged) {
      return;
    }
    lastZoomW = w;

    if (el.missHatchPattern) {
      const patScale = (w / MAP_DATA.width).toFixed(4);
      if (patScale !== state.lastPatternScale) {
        state.lastPatternScale = patScale;
        el.missHatchPattern.setAttribute('patternTransform', `scale(${patScale}) rotate(45)`);
      }
    }

    const zoomFactor = MAP_DATA.width / w;
    const isFar = zoomFactor < 1.7;
    if (isFar !== lastLodFar) {
      lastLodFar = isFar;
      el.svg.classList.toggle('lod-far', isFar);
    }

    // 1 escritura de CSS Custom Properties en vez de 180 mutaciones DOM
    const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const touchBoost = isTouch ? 1.35 : 1;
    const hitR = Math.max(1.2, Math.min(7.8, (5.5 * touchBoost) / Math.pow(zoomFactor, 0.70)));
    const hitRPoly = Math.max(1.05, hitR * 0.85);
    const ringR = Math.max(1.18, Math.min(3.5, 3.45 / Math.pow(zoomFactor, 0.56)));
    const coreR = Math.max(0.45, Math.min(1.1, 1.05 / Math.pow(zoomFactor, 0.50)));

    el.svg.style.setProperty('--micro-hit-r', hitR.toFixed(2));
    el.svg.style.setProperty('--micro-hit-poly-r', hitRPoly.toFixed(2));
    el.svg.style.setProperty('--micro-ring-r', ringR.toFixed(2));
    el.svg.style.setProperty('--micro-core-r', coreR.toFixed(2));
  }

  function wrapWorldX(x) {
    const W = MAP_DATA.width;
    return ((x % W) + W) % W;
  }

  function clampViewBox(vb) {
    const minW = 95;
    const maxW = MAP_DATA.width;
    const aspect = MAP_DATA.height / MAP_DATA.width;
    const w = Math.max(minW, Math.min(maxW, vb.w));
    const h = w * aspect;
    // Envolver el centro horizontal en [0, W) garantiza que el overscan 150% siempre cae dentro de [-W, 2W]
    const cx = wrapWorldX(vb.x + w * 0.5);
    const x = cx - w * 0.5;
    const y = Math.max(-30, Math.min(MAP_DATA.height - h + 30, vb.y));
    return { x, y, w, h };
  }

  function animateViewBox(targetVb, durationMs = 420) {
    if (dragPanX !== 0 || dragPanY !== 0) commitDragPan();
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
      applyViewBox();
      if (t < 1) {
        state.animFrame = requestAnimationFrame(step);
      } else {
        state.animFrame = null;
      }
    }
    state.animFrame = requestAnimationFrame(step);
  }

  function fitContinentView(continent, instant = false) {
    const view = MAP_DATA.views[continent] || MAP_DATA.views['Todos'];
    // Ajustar relación de aspecto para que no se deforme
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
    const target = { x: cx - w / 2, y: cy - h / 2, w, h };
    if (instant) {
      state.vb = clampViewBox(target);
      applyViewBox();
    } else {
      animateViewBox(target, 450);
    }
  }

  function focusCountryOnMap(code) {
    const pt = MAP_DATA.points[code];
    if (!pt) return;
    const targetW = Math.min(state.vb.w, 340);
    const aspect = MAP_DATA.height / MAP_DATA.width;
    const targetH = targetW * aspect;
    // Elegir la copia horizontal más cercana a la vista actual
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
    animateViewBox({
      x: bestX - targetW / 2,
      y: pt.y - targetH / 2,
      w: targetW,
      h: targetH
    }, 500);
  }

  function zoomByFactor(factor, clientX, clientY) {
    if (dragPanX !== 0 || dragPanY !== 0) commitDragPan();
    if (state.animFrame) {
      cancelAnimationFrame(state.animFrame);
      state.animFrame = null;
    }

    const oldW = state.vb.w;
    const aspect = MAP_DATA.height / MAP_DATA.width;
    const clampedW = Math.max(95, Math.min(MAP_DATA.width, oldW * factor));
    const clampedH = clampedW * aspect;
    const ratio = clampedW / oldW;

    let newX;
    let newY;
    if (clientX !== undefined && clientY !== undefined) {
      const anchor = clientToSvgCoords(clientX, clientY);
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
    scheduleViewBox();
  }

  function setupMapInteractions() {
    // Rueda de ratón para zoom hacia el cursor (coalescido en rAF)
    el.mapContainer.addEventListener('wheel', e => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 0.82 : 1.22;
      zoomByFactor(factor, e.clientX, e.clientY);
    }, { passive: false });

    // Soporte multitáctil: 1 dedo = pan 100% GPU con translate3d; 2 dedos = pinch-to-zoom fluido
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
      const { rectW, rectH, pxPerUnit } = getMapMetrics();
      state.isDragging = true;
      dragPanX = 0;
      dragPanY = 0;
      state.dragStart = {
        x: clientX,
        y: clientY,
        vbX: state.vb.x,
        vbY: state.vb.y,
        rectW,
        rectH,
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

      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 1) {
        state.dragMoved = false;
        pinchState = null;
        beginSingleDrag(e.clientX, e.clientY);
      } else if (activePointers.size === 2) {
        // Transición limpia de pan de 1 dedo a pinch-to-zoom de 2 dedos
        if (state.isDragging) {
          commitDragPan();
          state.isDragging = false;
        }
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
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Pinch-to-zoom con 2 dedos (anclado al punto medio exacto entre los dedos)
      if (activePointers.size === 2 && pinchState) {
        const m = getPinchMetrics();
        const factor = pinchState.lastDist / m.dist;
        const panDx = m.midX - pinchState.lastMidX;
        const panDy = m.midY - pinchState.lastMidY;

        if (Math.abs(panDx) > 0.2 || Math.abs(panDy) > 0.2) {
          const { pxPerUnit } = getMapMetrics();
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
          scheduleViewBox();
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
      }

      const pxPerUnit = state.dragStart.pxPerUnit;
      const minY = -30;
      const maxY = MAP_DATA.height - state.vb.h + 30;
      const desiredY = state.dragStart.vbY - dyPx / pxPerUnit;
      const clampedY = Math.max(minY, Math.min(maxY, desiredY));

      dragPanX = dxPx;
      dragPanY = (state.dragStart.vbY - clampedY) * pxPerUnit;

      // Si nos acercamos al borde del overscan (21% del viewport), hacer commit instantáneo y seguir en GPU
      if (
        Math.abs(dragPanX) >= state.dragStart.rectW * OVERSCAN_COMMIT_RATIO ||
        Math.abs(dragPanY) >= state.dragStart.rectH * OVERSCAN_COMMIT_RATIO
      ) {
        commitDragPan(e.clientX, e.clientY);
        return;
      }

      scheduleDragTransform();
    });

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

      pinchState = null;
      if (state.isDragging) {
        state.isDragging = false;
        commitDragPan();
      }
      el.mapContainer.classList.remove('dragging');
      // Restablecer dragMoved tras el ciclo de clic
      setTimeout(() => { state.dragMoved = false; }, 40);
    };

    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);

    // Recalcular grosor de trazo (--px) al redimensionar la ventana
    window.addEventListener('resize', () => {
      if (pendingResizeRaf !== null) return;
      pendingResizeRaf = requestAnimationFrame(() => {
        pendingResizeRaf = null;
        applyViewBox(true);
      });
    });

    // Clic en país o microestado (delegación en el SVG)
    el.svg.addEventListener('click', e => {
      if (state.dragMoved) return;
      const target = e.target.closest('[data-code]');
      if (!target) return;
      const clickedCode = target.dataset.code;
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
    const activeSet = state.continent === 'Todos'
      ? null
      : new Set(COUNTRIES.filter(c => c.continent === state.continent).map(c => c.code));

    COUNTRIES.forEach(c => {
      const dim = activeSet && !activeSet.has(c.code);
      const paths = svgPathsByCode[c.code] || [];
      const micros = svgMicrosByCode[c.code] || [];
      paths.forEach(p => {
        p.setAttribute('class', dim ? 'country-path dimmed' : 'country-path');
      });
      micros.forEach(m => {
        const base = m.dataset.hasPoly === '1' ? 'micro-marker has-poly' : 'micro-marker';
        m.setAttribute('class', dim ? `${base} dimmed` : base);
      });
    });
  }

  function setCountryVisualState(code, stateClass) {
    const paths = svgPathsByCode[code] || [];
    const micros = svgMicrosByCode[code] || [];
    const isGuessed = stateClass === 'state-first' || stateClass === 'state-second';
    const atlasClass = isGuessed ? getAtlasColorClass(code) : null;

    paths.forEach(p => {
      p.classList.remove('state-first', 'state-second', 'state-miss', 'state-reveal', 'state-flash', ...ATLAS_COLOR_CLASSES);
      if (stateClass) p.classList.add(stateClass);
      if (atlasClass) p.classList.add(atlasClass);
    });
    micros.forEach(m => {
      m.classList.remove('state-first', 'state-second', 'state-miss', 'state-reveal', 'state-flash', ...ATLAS_COLOR_CLASSES);
      if (stateClass) m.classList.add(stateClass);
      if (atlasClass) m.classList.add(atlasClass);
    });
  }

  function flashWrongCountry(code) {
    const paths = svgPathsByCode[code] || [];
    const micros = svgMicrosByCode[code] || [];
    paths.forEach(p => p.classList.add('state-flash'));
    micros.forEach(m => m.classList.add('state-flash'));
    setTimeout(() => {
      paths.forEach(p => p.classList.remove('state-flash'));
      micros.forEach(m => m.classList.remove('state-flash'));
    }, 520);
  }

  function showPingEffect(code) {
    clearPingEffects();
    const pt = MAP_DATA.points[code];
    if (!pt) return;
    const W = MAP_DATA.width;
    [-W, 0, W].forEach(offsetX => {
      const ring = document.createElementNS(SVG_NS, 'circle');
      ring.setAttribute('cx', pt.x + offsetX);
      ring.setAttribute('cy', pt.y);
      ring.setAttribute('r', '5');
      ring.setAttribute('class', 'ping-ring');
      el.layerEffects.appendChild(ring);
    });
  }

  function clearPingEffects() {
    el.layerEffects.querySelectorAll('.ping-ring').forEach(node => node.remove());
  }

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

  function clientToSvgCoords(clientX, clientY) {
    const ctm = el.svg.getScreenCTM();
    if (ctm) {
      const pt = el.svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      return { x: svgPt.x, y: svgPt.y };
    }
    const rect = el.mapContainer.getBoundingClientRect();
    return {
      x: state.vb.x + ((clientX - rect.left) / (rect.width || 1)) * state.vb.w,
      y: state.vb.y + ((clientY - rect.top) / (rect.height || 1)) * state.vb.h
    };
  }

  function spawnInkBlot(clickEvent, tone, atlasClass = null) {
    if (!clickEvent || !el.layerEffects) return;
    const { x, y } = clientToSvgCoords(clickEvent.clientX, clickEvent.clientY);
    const scale = (state.vb.w / MAP_DATA.width) * (0.92 + Math.random() * 0.22);
    const rot = (Math.random() * 360).toFixed(1);
    const shape = INK_BLOT_SHAPES[Math.floor(Math.random() * INK_BLOT_SHAPES.length)];

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', atlasClass ? `ink-blot ink-${tone} ${atlasClass}` : `ink-blot ink-${tone}`);
    g.setAttribute('aria-hidden', 'true');
    g.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${rot}) scale(${scale.toFixed(4)})`);

    const inner = document.createElementNS(SVG_NS, 'g');
    inner.setAttribute('class', 'ink-blot-inner');

    const core = document.createElementNS(SVG_NS, 'path');
    core.setAttribute('class', 'ink-blot-core');
    core.setAttribute('d', shape.core);
    inner.appendChild(core);

    shape.drops.forEach(d => {
      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('class', 'ink-blot-drop');
      c.setAttribute('cx', d.cx);
      c.setAttribute('cy', d.cy);
      c.setAttribute('r', d.r);
      inner.appendChild(c);
    });

    g.appendChild(inner);
    el.layerEffects.appendChild(g);

    let removed = false;
    const cleanup = () => {
      if (removed) return;
      removed = true;
      g.remove();
    };
    inner.addEventListener('animationend', cleanup, { once: true });
    setTimeout(cleanup, 1100);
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
      spawnInkBlot(clickEvent, 'atlas', getAtlasColorClass(target.code));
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
