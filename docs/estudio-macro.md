# Página de Estudio — Fase 1: Módulo Macro

> Documento de especificación para Claude Code.
> Proyecto: Inversions per tothom · Página de datos y estudio (uso propio)
> Versión 0.1 · diciembre 2026 · Umbrales orientativos, a revisar tras el primer uso

> **Cambio v0.2 (3/12/2026):** zonas EE. UU., Europa (zona euro) y Mundo; España queda fuera por ahora. Se empieza con los indicadores más influyentes (33 visibles) y se añaden G20 y China (indicador adelantado OCDE) y el cobre. El catálogo vigente es `config/series-macro.json`; las tablas de la sección 4 son el plan completo.

---

## 1. Objetivo

Crear una página de estudio **para uso propio** (no para clientes) que reúna en un solo lugar las variables macroeconómicas que influyen en mis inversiones (acciones e índices, ETFs y fondos, criptomonedas), con datos que se actualizan solos.

La página debe responder a tres preguntas en menos de un minuto:

1. **¿En qué fase del ciclo estamos?** (régimen macro)
2. **¿Cuánto riesgo de recesión o de estrés financiero hay?** (panel de alertas)
3. **¿Qué ha cambiado desde la última vez que miré?** (variaciones y semáforos)

### Qué NO hace este módulo

- No predice precios ni fechas. Los indicadores dan **probabilidades y contexto**, no certezas. Todos tienen falsos positivos históricos (por ejemplo, la curva 10a–3m estuvo invertida mucho tiempo en 2022-2024 sin que llegara una recesión oficial en EE. UU.).
- No da órdenes de compra o venta. Es una herramienta de análisis para mí.

### Relación con la app de clientes

Es una sección separada de la app de clientes (núcleos de alertas y posiciones). Puede vivir en el mismo repositorio, en una ruta propia (`/estudio`), sin mezclar código ni datos con la parte de clientes. El principio "informar sin asesorar" de la app de clientes no aplica aquí porque es para mí, pero la página no debe enlazarse desde la app pública.

---

## 2. Arquitectura de datos (decisión clave)

### El problema

Las APIs principales (FRED, CoinGecko y la mayoría de proveedores de cotizaciones) **no permiten llamadas directas desde el navegador** (bloqueo CORS) y además exigen una clave API que no debe quedar visible en el código del navegador.

### La solución: tarea programada + ficheros JSON estáticos

```
GitHub Actions (cron diario)
   └─ scripts/fetch_macro.py
        ├─ FRED API (clave en GitHub Secrets)
        ├─ BCE Data Portal API (sin clave)
        ├─ Eurostat API (sin clave)
        └─ OECD API (sin clave)
   └─ escribe data/macro/*.json  →  commit al repositorio
Página web (estática)
   └─ lee data/macro/*.json  (sin claves, sin CORS)
```

Ventajas: gratis, las claves nunca llegan al navegador, se respetan los límites de las APIs con holgura y se acumula historial propio.

### Reglas para el script

- Lenguaje: Python 3 (`requests`, `pandas`).
- Frecuencia: una vez al día (p. ej. 07:00 hora de Madrid) + ejecución manual (`workflow_dispatch`).
- FRED permite 120 peticiones por minuto: con unas 50 series no hay problema, pero dejar una pausa de 0,6 s entre llamadas.
- Si una serie falla, **no romper todo**: guardar el último dato bueno y anotar el error en `data/macro/_meta.json`.
- Cada serie se guarda como `data/macro/<id>.json`:

```json
{
  "id": "us_core_cpi",
  "nombre": "IPC subyacente EE. UU.",
  "fuente": "FRED",
  "codigo": "CPILFESL",
  "unidad": "% interanual",
  "frecuencia": "mensual",
  "actualizado": "2026-12-03T07:00:00Z",
  "ultimo": { "fecha": "2026-10-01", "valor": 2.9 },
  "anterior": { "fecha": "2026-09-01", "valor": 3.0 },
  "cambio_3m": -0.2,
  "zscore_10a": 0.4,
  "percentil_10a": 62,
  "semaforo": "amarillo",
  "serie": [["2016-11-01", 2.1], ["2016-12-01", 2.2]]
}
```

- `_meta.json`: fecha de la última ejecución, lista de series OK / con error, y el régimen y la puntuación de recesión ya calculados (sección 5).

### Primera tarea para Claude Code

Antes de construir la interfaz: crear `scripts/verify_series.py`, que pida cada serie de `series-macro.json` y diga si responde, cuál es su último dato y su fecha. **Varias claves del BCE, Eurostat y OECD están marcadas como `verificar: true` y hay que confirmarlas o corregirlas.** Una serie con el último dato de hace más de 6 meses (si es mensual) se considera discontinuada.

---

## 3. Regiones

Selector arriba de la página: **EE. UU. · Zona euro · España**. Por defecto EE. UU. (es lo que más mueve los mercados globales y las cripto). Algunas variables solo existen para una región; en ese caso la tarjeta muestra "No disponible para esta región".

---

## 4. Bloques de variables

El catálogo completo, con códigos exactos, está en `series-macro.json`. Resumen:

### Bloque 1 — Ciclo y crecimiento
| Variable | EE. UU. | Zona euro / España |
|---|---|---|
| PIB real (trimestral, variación) | FRED `A191RL1Q225SBEA` | Eurostat `namq_10_gdp` |
| Indicador adelantado OCDE (CLI) | FRED `USALOLITOAASTSAM` | OECD API (verificar) |
| Producción industrial (% interanual) | FRED `INDPRO` | — |
| Confianza del consumidor | FRED `UMCSENT` | — |

Nota: el PMI de S&P Global es de pago; se sustituye por el CLI de la OCDE.

### Bloque 2 — Mercado laboral
| Variable | EE. UU. | Zona euro / España |
|---|---|---|
| Tasa de paro | FRED `UNRATE` | Eurostat `une_rt_m` (EA20 / ES) |
| Creación de empleo mensual | FRED `PAYEMS` (diferencia mensual) | — |
| Peticiones semanales de paro | FRED `ICSA` (media 4 semanas) | — |
| Regla de Sahm | FRED `SAHMREALTIME` | — |

### Bloque 3 — Inflación
| Variable | EE. UU. | Zona euro / España |
|---|---|---|
| IPC general (% interanual) | FRED `CPIAUCSL` | BCE `ICP` (U2 / ES) |
| IPC subyacente | FRED `CPILFESL` | BCE `ICP` subyacente (U2) |
| PCE subyacente (objetivo de la Fed) | FRED `PCEPILFE` | — |
| Expectativas de inflación 10a | FRED `T10YIE` | — |

Para la inflación calcular dos ritmos: **interanual** y **3 meses anualizado** (detecta giros antes).

### Bloque 4 — Política monetaria y liquidez
| Variable | EE. UU. | Zona euro |
|---|---|---|
| Tipo oficial | FRED `DFEDTARU` | BCE facilidad de depósito `FM` |
| Balance del banco central | FRED `WALCL` | — |
| Masa monetaria (% interanual) | FRED `M2SL` | BCE M3 `BSI` (verificar) |
| Tipo real 10a | FRED `DFII10` | — |

La liquidez (balance + M2) es especialmente relevante para cripto y tecnológicas.

### Bloque 5 — Tipos y curva
| Variable | EE. UU. | Zona euro / España |
|---|---|---|
| Bono 3m, 2a, 10a | FRED `DGS3MO`, `DGS2`, `DGS10` | BCE `YC` curva AAA 2a y 10a |
| Pendiente 10a–2a | FRED `T10Y2Y` | calculada |
| Pendiente 10a–3m | FRED `T10Y3M` | — |
| Prima de riesgo España | — | BCE `IRS` ES 10a − DE 10a (mensual) |

### Bloque 6 — Crédito, riesgo y condiciones financieras
| Variable | Fuente |
|---|---|
| Diferencial high yield (OAS) | FRED `BAMLH0A0HYM2` |
| Diferencial investment grade (OAS) | FRED `BAMLC0A0CM` |
| Volatilidad (VIX) | FRED `VIXCLS` |
| Condiciones financieras Chicago Fed | FRED `NFCI` |
| Índice de estrés financiero St. Louis | FRED `STLFSI4` |

Nota: las series ICE BofA de FRED pueden tener el historial limitado por licencia; comprobarlo con `verify_series.py`.

### Bloque 7 — Divisas, materias primas y mercados (contexto)
| Variable | Fuente |
|---|---|
| Dólar amplio | FRED `DTWEXBGS` |
| EUR/USD | FRED `DEXUSEU` |
| Brent | FRED `DCOILBRENTEU` |
| S&P 500 | FRED `SP500` |
| Nasdaq Composite | FRED `NASDAQCOM` |
| Bitcoin | FRED `CBBTCUSD` (verificar) |
| Recesiones oficiales EE. UU. (para sombrear gráficos) | FRED `USREC` |

---

## 5. Indicadores derivados (el "cerebro" de la página)

Se calculan en el script de Python, no en el navegador.

### 5.1 Transformaciones por serie
- Último valor, valor anterior y fecha.
- Cambio a 3 meses (o 13 semanas para semanales).
- **Z-score a 10 años**: cuánto se aleja el dato de su media de 10 años, en desviaciones típicas.
- **Percentil a 10 años**: posición del dato entre 0 y 100.
- Flecha de tendencia: ↑ si el cambio a 3m es positivo y significativo, ↓ si es negativo, → si es plano.

### 5.2 Régimen macro (cuadrante crecimiento / inflación)

Dos ejes, calculados para la región seleccionada:

- **Crecimiento**: CLI de la OCDE. Acelera si su valor sube respecto a hace 3 meses; desacelera si baja.
- **Inflación**: IPC subyacente. Acelera si el ritmo 3m anualizado está por encima del interanual; desacelera si está por debajo.

| | Inflación acelera | Inflación desacelera |
|---|---|---|
| **Crecimiento acelera** | Reflación / expansión | "Goldilocks" |
| **Crecimiento desacelera** | Estanflación | Desinflación / riesgo de recesión |

Mostrar el cuadrante con un punto para el mes actual y una estela con los últimos 12 meses, para ver hacia dónde se mueve.

En una fase posterior: tabla con el comportamiento histórico medio de S&P 500, Nasdaq, bonos y Bitcoin en cada régimen (calculado con los datos propios, indicando el periodo de muestra).

### 5.3 Panel de riesgo de recesión (EE. UU.)

Seis señales; cada una suma 1 punto si está activa:

| # | Señal | Condición de activación |
|---|---|---|
| 1 | Curva | `T10Y3M` < 0, **o** se ha desinvertido en los últimos 6 meses después de estar invertida ≥ 3 meses |
| 2 | Regla de Sahm | `SAHMREALTIME` ≥ 0,5 |
| 3 | Peticiones de paro | media de 4 semanas de `ICSA` > 20 % sobre su mínimo de 52 semanas |
| 4 | Indicador adelantado | CLI < 100 y bajando respecto a hace 3 meses |
| 5 | Crédito | `BAMLH0A0HYM2` ha subido > 1,5 puntos en 6 meses |
| 6 | Condiciones financieras | `NFCI` > 0 |

Lectura: **0-1 = bajo · 2-3 = vigilancia · 4-6 = alto**. Mostrar qué señales están activas, no solo el número. La señal 1 incluye la desinversión porque históricamente el periodo peligroso ha sido justo cuando la curva vuelve a positivo.

### 5.4 Semáforos por variable (orientativos)

| Variable | Verde | Amarillo | Rojo |
|---|---|---|---|
| Pendiente 10a–3m | > 0,5 | 0 a 0,5 | < 0 |
| Regla de Sahm | < 0,3 | 0,3 a 0,5 | ≥ 0,5 |
| IPC subyacente (% interanual) | < 2,5 | 2,5 a 3,5 | > 3,5 |
| Diferencial HY (%) | < 4 | 4 a 6 | > 6 |
| VIX | < 20 | 20 a 30 | > 30 |
| NFCI | < 0 | 0 a 0,5 | > 0,5 |
| CLI OCDE | > 100 y subiendo | resto de casos | < 100 y bajando |
| Peticiones de paro (vs. mínimo 52s) | < +15 % | +15 a +20 % | > +20 % |
| Prima de riesgo España (pb) | < 100 | 100 a 200 | > 200 |

Las variables sin semáforo (tipos, dólar, petróleo, índices) se muestran solo con valor, tendencia y percentil.

---

## 6. Diseño de la pantalla

Debe verse bien en el móvil (mismo criterio que la app de clientes), aunque el uso principal será en ordenador.

```
┌───────────────────────────────────────────────────────────┐
│ ESTUDIO · MACRO      [EE. UU. | Zona euro | España]       │
│ Datos a 03/12/2026 07:00 · 48/49 series OK                │
├──────────────────────────┬────────────────────────────────┤
│ RÉGIMEN ACTUAL           │ RIESGO DE RECESIÓN  2/6        │
│ [cuadrante con estela]   │ ● Curva  ○ Sahm  ● Paro ...    │
│ "Goldilocks → hacia      │ Vigilancia                     │
│  desinflación"           │                                │
├──────────────────────────┴────────────────────────────────┤
│ QUÉ HA CAMBIADO (últimos 30 días)                         │
│ ▲ Diferencial HY +0,6  ▼ IPC subyacente 3m −0,4  ...      │
├───────────────────────────────────────────────────────────┤
│ [Bloque 1] [Bloque 2] [Bloque 3] [Bloque 4]               │
│ [Bloque 5] [Bloque 6] [Bloque 7]                          │
│ Cada tarjeta: valor · flecha · semáforo · minigráfico     │
└───────────────────────────────────────────────────────────┘
```

- **Tarjeta de variable**: nombre, último valor con unidad, fecha del dato, flecha de tendencia, semáforo, minigráfico de 24 meses y percentil a 10 años.
- **Al pulsar una tarjeta**: gráfico grande con selector de periodo (1a, 5a, 10a, máx.), recesiones sombreadas (`USREC`), líneas de umbral del semáforo y un texto breve de "cómo leerlo" (2-3 frases, guardado en `series-macro.json`).
- **Comparador**: poder superponer dos series en el mismo gráfico con doble eje (p. ej. tipo real 10a frente a Nasdaq o Bitcoin).
- **"Qué ha cambiado"**: las 5 variables con mayor cambio de z-score en los últimos 30 días.
- Librería de gráficos sugerida: la misma que use ya el MVP; si no hay ninguna, Chart.js o Apache ECharts.

---

## 7. Diario de hipótesis (para aprender a "predecir")

La mejor forma de mejorar las predicciones es apuntarlas y revisarlas. Sección sencilla:

- Formulario: fecha, hipótesis en texto libre ("El BCE bajará tipos antes de junio"), variable relacionada, plazo de revisión, grado de confianza (50-90 %).
- Al llegar la fecha de revisión, la página la marca como pendiente de evaluar: acertada / fallada / ambigua.
- Resumen: porcentaje de acierto por grado de confianza (calibración).
- Datos guardados en el navegador (`localStorage`), con exportación e importación a JSON para no perderlos.

---

## 8. Hoja de ruta de la página de estudio

| Fase | Módulo | Fuentes previstas | Nota |
|---|---|---|---|
| **1** | **Macro** (este documento) | FRED, BCE, Eurostat, OCDE | Gratis y estable |
| 2 | Análisis técnico (medias, RSI, MACD, volumen) | Precios diarios: Alpha Vantage (gratis 25 peticiones/día), Stooq o similar; cripto: CoinGecko (clave Demo gratuita) | Elegir una lista corta de activos para no pasar los límites |
| 3 | Fundamental (PER, BPA, márgenes, deuda, FCF) | SEC EDGAR para EE. UU. (gratis); Europa y fondos: por decidir | La parte más difícil de conseguir gratis |
| 4 | Cripto específico (dominancia, on-chain, financiación) | CoinGecko y otras por decidir | |
| 5 | Integración: régimen macro + técnico + fundamental en una vista por activo | Datos propios | |

---

## 9. Criterios de aceptación de la Fase 1

- [ ] `verify_series.py` ejecutado; todas las series confirmadas o sustituidas.
- [ ] GitHub Action diaria funcionando, con la clave FRED en Secrets.
- [ ] Ficheros JSON generados con el formato de la sección 2.
- [ ] Página `/estudio` con selector de región, régimen, panel de recesión, "qué ha cambiado" y los 7 bloques.
- [ ] Detalle de cada variable con gráfico histórico y recesiones sombreadas.
- [ ] Una serie caída no rompe la página: muestra el último dato y un aviso.
- [ ] Se ve correctamente en el móvil.
- [ ] Diario de hipótesis con guardado en el navegador y exportación.
