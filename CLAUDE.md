# Estudio · Inversiones — notas para Claude

- **Tras cada cambio publicado, dar al usuario el enlace directo a la parte cambiada**: https://llpardosalas.github.io/Estudio-Inversiones/ con `#macro`, `#tecnico`, `#fundamental` o `#analisis`.
- Web estática sin compilación: `index.html`, `css/style.css`, `js/app.js` (módulo Macro), `js/analisis.js` (análisis con hipótesis y calibración, en localStorage; migra el antiguo diario `estudio.diario.v1`). Chart.js 4 por CDN.
- Datos: `scripts/fetch_macro.py` (solo librería estándar) lee `config/series-macro.json` y genera `data/macro/<id>.json` y `data/macro/latest.json`. `data/` está en .gitignore: se genera en GitHub Actions y se publica con Pages.
- Para añadir una variable: nueva entrada en `config/series-macro.json` (bloque, región, fuente y código, transformación, semáforo opcional). La web la muestra sola.
- Idioma de la interfaz: español. Principio: herramienta de estudio, no asesoramiento. Umbrales orientativos.
- Módulo Técnico: `config/activos-tecnico.json` (tickers de Yahoo), `scripts/fetch_tecnico.py` (yfinance → `data/tecnico/`), `js/tecnico.js` (Lightweight Charts v5 por CDN). Por defecto el gráfico muestra medias 50/200, volumen y RSI; el resto de indicadores se activan desde el menú. Los dibujos (líneas y rectángulos) y las preferencias se guardan en localStorage por activo.
- Investment Score: `config/investment-score.json` es la fuente única de preguntas, pesos, eliminatorias y umbrales. La web lo usa en `js/score.js` (dentro del editor de Análisis, con autorrelleno técnico y macro) y el Excel del usuario se genera con `python scripts/excel_investment_score.py "Investment Score vN.xlsx"`. Al cambiar preguntas, regenerar el Excel y subirlo a su Drive.
- Fundamental · noticias: `config/noticias.json` (canales RSS por medio, región US/EU/BC), `scripts/fetch_noticias.py` (solo titular, medio, fecha y enlace; agrupa temas por palabras comunes), `js/noticias.js`. Nunca guardar ni mostrar el texto de los artículos.
- La tarea de datos se ejecuta cada 3 horas (06:17-21:17 hora de Madrid en invierno).
- Al subir cambios, la tarea de GitHub ejecuta `scripts/verificar_web.py` (Playwright): errores de la página y capturas en base64 en el registro (marcadores ===CAPTURA nombre===).
- Fases siguientes previstas: fundamental, cripto (ver `docs/estudio-macro.md`).
