# Estudio · Inversiones

Página personal de datos y estudio para invertir: variables macro (EE. UU., zona euro y España), régimen del ciclo, panel de riesgo de recesión y diario de hipótesis.

- **Web:** se publica con GitHub Pages.
- **Datos:** la tarea `.github/workflows/actualizar.yml` se ejecuta cada día, descarga las series de FRED, BCE, Eurostat y OCDE con `scripts/fetch_macro.py` y publica la web con los datos. Los datos no se guardan en el repositorio.
- **Catálogo de series:** `config/series-macro.json` (códigos, umbrales del semáforo y textos de ayuda).
- **Especificación:** `docs/estudio-macro.md`.

## Puesta en marcha (una sola vez)

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. **Settings → Secrets and variables → Actions → New repository secret**: nombre `FRED_API_KEY`, valor tu clave de FRED.
3. **Actions → «Actualizar datos y publicar» → Run workflow.**

La web queda en `https://llpardosalas.github.io/Estudio-Inversiones/`.

Herramienta de estudio personal: no es asesoramiento.
