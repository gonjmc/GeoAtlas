# GeoAtlas

[![CI Security & Integrity](https://github.com/gonjmc/GeoAtlas/actions/workflows/ci.yml/badge.svg)](https://github.com/gonjmc/GeoAtlas/actions/workflows/ci.yml)

Juego web interactivo de geografía para practicar las **banderas y capitales de los 197 países del mundo** sobre un mapamundi vectorial de estética editorial grabada (100% HTML, CSS y Vanilla JS, sin dependencias ni servidor).

## Características
- **197 países** (193 ONU + Ciudad del Vaticano + Palestina + Taiwán + Kosovo) con polígonos reales de alta precisión (Natural Earth 50m), **382 lagos** y **387 fronteras terrestres** en trazo punto-raya.
- **3 modos de juego**:
  - **Banderas en Mapa**: aparece una bandera y debes ubicar el país en el mapamundi.
  - **Capitales en Mapa**: aparece una capital y debes seleccionar su país en el mapa.
  - **Quiz de Capitales (4 opciones)**: con selector de dirección (*País → Capital* o *Capital → País*) y atajos de teclado (`1`–`4`, `Enter`).
- **Mapa interactivo fluido**: zoom hacia el cursor, arrastre horizontal infinito, encuadre automático por continente, aros grabados en microestados/islas, cursor de pluma de ave (cálamo) con mancha de tinta y paleta de atlas pintado a mano al acertar.
- **Filtros, rachas y estadísticas locales** guardadas en `localStorage`, con repaso de fallos y **tema Claro / Oscuro**.

## Cómo jugar
Abre `index.html` directamente en tu navegador o publícalo con **GitHub Pages** (Settings → Pages → Deploy from branch `main`).

## Seguridad y verificación
- **CSP estricta (`script-src 'self'`)** sin scripts ni handlers inline, política `no-referrer` y **0 usos de `innerHTML`** en toda la aplicación.
- Puerta automatizada en CI (`node scripts/verify.mjs`) que valida sintaxis JS, ausencia de sinks XSS, cobertura de los 197 países e integridad de IDs del DOM.
- Consulta [SECURITY.md](SECURITY.md) y [LICENSE](LICENSE).
