# Estudio · Inversiones — notas para Claude

- Web estática sin compilación: `index.html`, `css/style.css`, `js/app.js` (módulo Macro), `js/diario.js` (diario en localStorage). Chart.js 4 por CDN.
- Datos: `scripts/fetch_macro.py` (solo librería estándar) lee `config/series-macro.json` y genera `data/macro/<id>.json` y `data/macro/latest.json`. `data/` está en .gitignore: se genera en GitHub Actions y se publica con Pages.
- Para añadir una variable: nueva entrada en `config/series-macro.json` (bloque, región, fuente y código, transformación, semáforo opcional). La web la muestra sola.
- Idioma de la interfaz: español. Principio: herramienta de estudio, no asesoramiento. Umbrales orientativos.
- Fases siguientes previstas: técnico, fundamental, cripto (ver `docs/estudio-macro.md`).
