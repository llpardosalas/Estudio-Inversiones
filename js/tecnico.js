/* Estudio · Inversiones — módulo Técnico
   Tabla resumen + gráfico configurable (Lightweight Charts) con herramientas de dibujo. */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const C = () => ({
    bg: css("--surface"), ink: css("--ink"), muted: css("--muted"), line: css("--line"),
    verde: css("--verde"), rojo: css("--rojo"), amarillo: css("--amarillo"), accent: css("--accent"),
  });

  // ------------------------------------------------------------ preferencias
  const INDICADORES = [
    { id: "sma20", nombre: "Media 20", color: "#8b5cf6", def: false },
    { id: "sma50", nombre: "Media 50", color: "#f59e0b", def: true },
    { id: "sma200", nombre: "Media 200", color: "#233B97", def: true },
    { id: "boll", nombre: "Bandas de Bollinger (20, 2)", color: "#94a3b8", def: false },
    { id: "vol", nombre: "Volumen", color: "#94a3b8", def: true },
    { id: "rsi", nombre: "RSI (14)", color: "#8b5cf6", def: true },
    { id: "macd", nombre: "MACD (12, 26, 9)", color: "#2563eb", def: false },
  ];
  const CLAVE_PREFS = "estudio.tecnico.prefs.v1";
  const guardado = (() => { try { return JSON.parse(localStorage.getItem(CLAVE_PREFS)) || {}; } catch (e) { return {}; } })();
  const prefs = Object.assign(
    { tipo: "velas", periodo: "1A" },
    Object.fromEntries(INDICADORES.map((i) => [i.id, i.def])),
    guardado
  );
  function guardarPrefs() { try { localStorage.setItem(CLAVE_PREFS, JSON.stringify(prefs)); } catch (e) { /* sin almacenamiento */ } }

  const st = { datos: null, cargando: null, id: null, serie: null, chart: null, principal: null, herramienta: "mover", borrador: null, cache: {} };

  // ------------------------------------------------------------ formato
  const nf = (d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
  const dec = (v) => (Math.abs(v) < 10 ? 3 : Math.abs(v) < 1000 ? 2 : 0);
  const fmtPrecio = (v) => (v == null ? "—" : nf(dec(v)).format(v));
  const fmtPct = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${nf(1).format(v)} %`);
  const clasePct = (v) => (v == null ? "" : v >= 0 ? "pos" : "neg");

  // ------------------------------------------------------------ carga y tabla
  async function cargar() {
    if (st.datos || st.cargando) return st.cargando;
    st.cargando = (async () => {
      try {
        const r = await fetch("data/tecnico/latest.json", { cache: "no-cache" });
        if (!r.ok) throw new Error(r.status);
        st.datos = await r.json();
        pintarTabla();
      } catch (e) {
        $("#tec-estado").textContent = "Sin datos todavía";
        $("#tec-grupos").replaceChildren(el("div", "aviso", "Todavía no hay cotizaciones. Se generan con la tarea diaria de GitHub."));
      }
    })();
    return st.cargando;
  }

  function pintarTabla() {
    const d = st.datos;
    const f = new Date(d.actualizado).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
    $("#tec-estado").textContent = `Datos a ${f} · ${d.ok}/${d.total} activos OK`;
    const err = $("#tec-errores");
    err.replaceChildren();
    if (d.errores.length) {
      err.append(el("strong", null, `${d.errores.length} activos con problemas`));
      const ul = el("ul");
      d.errores.forEach((e) => ul.append(el("li", null, `${e.nombre}: ${e.error}`)));
      err.append(ul);
    }
    err.hidden = true;

    const cont = $("#tec-grupos");
    cont.replaceChildren();
    Object.entries(d.grupos).forEach(([g, titulo]) => {
      const filas = d.activos.filter((a) => a.grupo === g);
      if (!filas.length) return;
      const sec = el("section", "bloque");
      sec.id = `tec-grupo-${g}`;
      sec.append(el("h3", "bloque__title", titulo));
      const wrap = el("div", "tabla-wrap");
      const t = el("table", "tec-tabla");
      const thead = el("thead");
      const trh = el("tr");
      ["Activo", "Precio", "1 día", "1 mes", "Año", "12 meses", "Tendencia", "RSI", "vs máx. 52s", "6 meses"].forEach((h) => trh.append(el("th", null, h)));
      thead.append(trh);
      const tbody = el("tbody");
      filas.forEach((a) => tbody.append(fila(a)));
      t.append(thead, tbody);
      wrap.append(t);
      sec.append(wrap);
      cont.append(sec);
    });
    requestAnimationFrame(() => document.querySelectorAll(".tec-tabla canvas").forEach(spark));
  }

  function fila(a) {
    const tr = el("tr");
    tr.id = `tec-fila-${a.id}`;
    const td0 = el("td");
    td0.append(el("span", "nombre", a.nombre), el("span", "ticker", a.ticker));
    if (a.senales && a.senales.length) { const s = el("span", "senal-dot", "●"); s.title = a.senales.join("\n"); td0.append(s); }
    tr.append(td0);
    if (a.estado === "error") {
      const td = el("td", "muted", a.error || "Sin datos");
      td.colSpan = 9;
      tr.append(td);
      return tr;
    }
    const precio = el("td", null, `${fmtPrecio(a.precio)} ${a.moneda === "pts" ? "" : a.moneda}`);
    precio.title = `Cierre del ${a.fecha}${a.estado === "antiguo" ? " (dato antiguo)" : ""}`;
    tr.append(precio);
    ["var_1d", "var_1m", "var_ytd", "var_1a"].forEach((k) => tr.append(el("td", clasePct(a[k]), fmtPct(a[k]))));
    const tdT = el("td");
    if (a.tendencia) { const c = el("span", `chip chip--${a.tendencia}`, a.tendencia === "alcista" ? "Alcista" : "Bajista"); c.title = "Precio frente a la media de 200 sesiones"; tdT.append(c); }
    else tdT.textContent = "—";
    tr.append(tdT);
    const cr = a.rsi == null ? "" : a.rsi >= 70 ? "rsi--alto" : a.rsi <= 30 ? "rsi--bajo" : "";
    tr.append(el("td", cr, a.rsi == null ? "—" : nf(0).format(a.rsi)));
    tr.append(el("td", clasePct(a.dist_max52), fmtPct(a.dist_max52)));
    const tdS = el("td");
    const cv = el("canvas");
    cv.dataset.id = a.id;
    tdS.append(cv);
    tr.append(tdS);
    tr.addEventListener("click", () => (window.EstudioFicha ? window.EstudioFicha.abrir(a.id) : abrir(a.id)));
    return tr;
  }

  function spark(cv) {
    const a = st.datos.activos.find((x) => x.id === cv.dataset.id);
    const v = (a && a.spark) || [];
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    if (v.length < 2) return;
    const min = Math.min(...v), max = Math.max(...v), r = max - min || 1;
    const col = C();
    ctx.strokeStyle = v[v.length - 1] >= v[0] ? col.verde : col.rojo;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    v.forEach((x, i) => { const px = (i / (v.length - 1)) * (w - 2) + 1, py = h - 2 - ((x - min) / r) * (h - 4); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke();
  }

  // ------------------------------------------------------------ indicadores (mismas fórmulas que fetch_tecnico.py)
  function sma(v, n) {
    const out = new Array(v.length).fill(null);
    let s = 0;
    for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= n) s -= v[i - n]; if (i >= n - 1) out[i] = s / n; }
    return out;
  }
  function ema(v, n) {
    const a = 2 / (n + 1), out = new Array(v.length);
    out[0] = v[0];
    for (let i = 1; i < v.length; i++) out[i] = a * v[i] + (1 - a) * out[i - 1];
    return out;
  }
  function rsi(v, n = 14) {
    const out = new Array(v.length).fill(null), a = 1 / n;
    let g = null, p = null;
    for (let i = 1; i < v.length; i++) {
      const d = v[i] - v[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
      g = g === null ? up : a * up + (1 - a) * g;
      p = p === null ? dn : a * dn + (1 - a) * p;
      if (i >= n) out[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p);
    }
    return out;
  }
  function bollinger(v, n = 20, k = 2) {
    const m = sma(v, n), sup = new Array(v.length).fill(null), inf = new Array(v.length).fill(null);
    for (let i = n - 1; i < v.length; i++) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += (v[j] - m[i]) ** 2;
      const sd = Math.sqrt(s / (n - 1));
      sup[i] = m[i] + k * sd; inf[i] = m[i] - k * sd;
    }
    return { m, sup, inf };
  }
  function macd(v) {
    const e12 = ema(v, 12), e26 = ema(v, 26), linea = v.map((_, i) => e12[i] - e26[i]);
    const senal = ema(linea, 9);
    return { linea, senal, hist: linea.map((x, i) => x - senal[i]) };
  }
  const puntos = (fechas, vals) => vals.map((v, i) => (v == null || isNaN(v) ? null : { time: fechas[i], value: v })).filter(Boolean);

  // ------------------------------------------------------------ gráfico
  async function abrir(id) {
    const a = st.datos.activos.find((x) => x.id === id);
    if (!a || a.estado === "error") return;
    st.id = id;
    // el título y el subtítulo los pone la ficha del activo (js/ficha.js)
    const ul = $("#tec-senales");
    ul.replaceChildren();
    (a.senales || []).forEach((s) => ul.append(el("li", null, s)));
    try {
      if (!st.cache[id]) {
        const r = await fetch(`data/tecnico/${id}.json`, { cache: "no-cache" });
        if (!r.ok) throw new Error(r.status);
        st.cache[id] = await r.json();
      }
    } catch (e) {
      ul.replaceChildren(el("li", null, "No se pudo cargar la cotización."));
      return;
    }
    const filas = st.cache[id].ohlcv.filter((r) => r[4] != null);
    st.serie = {
      fechas: filas.map((r) => r[0]),
      o: filas.map((r) => r[1] ?? r[4]), h: filas.map((r) => r[2] ?? r[4]), l: filas.map((r) => r[3] ?? r[4]),
      c: filas.map((r) => r[4]), v: filas.map((r) => r[5] || 0),
    };
    st.indice = new Map(st.serie.fechas.map((f, i) => [f, i]));
    construir();
  }

  function construir() {
    const LC = window.LightweightCharts;
    const caja = $("#tec-chart");
    if (st.chart) { st.chart.remove(); st.chart = null; }
    if (!LC) { caja.replaceChildren(el("p", "muted", "No se pudo cargar la librería de gráficos.")); return; }
    const col = C();
    const s = st.serie, f = s.fechas;
    const chart = LC.createChart(caja, {
      autoSize: true,
      layout: { background: { type: "solid", color: col.bg }, textColor: col.muted, fontFamily: "system-ui, sans-serif", panes: { separatorColor: col.line } },
      grid: { vertLines: { visible: false }, horzLines: { color: col.line } },
      rightPriceScale: { borderColor: col.line },
      timeScale: { borderColor: col.line, rightOffset: 8 },
      crosshair: { mode: LC.CrosshairMode.Normal },
      localization: { locale: "es-ES" },
    });
    st.chart = chart;
    const lin = (color, ancho = 1, pane = 0, extra = {}) => chart.addSeries(LC.LineSeries, Object.assign({ color, lineWidth: ancho, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, extra), pane);

    // serie principal
    if (prefs.tipo === "velas") {
      st.principal = chart.addSeries(LC.CandlestickSeries, { upColor: col.verde, downColor: col.rojo, wickUpColor: col.verde, wickDownColor: col.rojo, borderVisible: false });
      st.principal.setData(f.map((t, i) => ({ time: t, open: s.o[i], high: s.h[i], low: s.l[i], close: s.c[i] })));
    } else {
      st.principal = chart.addSeries(LC.LineSeries, { color: col.accent, lineWidth: 2 });
      st.principal.setData(f.map((t, i) => ({ time: t, value: s.c[i] })));
    }
    // medias y bandas en el gráfico principal
    if (prefs.sma20) lin("#8b5cf6").setData(puntos(f, sma(s.c, 20)));
    if (prefs.sma50) lin("#f59e0b", 1.5).setData(puntos(f, sma(s.c, 50)));
    if (prefs.sma200) lin("#233B97", 1.5).setData(puntos(f, sma(s.c, 200)));
    if (prefs.boll) {
      const b = bollinger(s.c);
      lin("#94a3b8", 1, 0, { lineStyle: LC.LineStyle.Dashed }).setData(puntos(f, b.sup));
      lin("#94a3b8", 1, 0, { lineStyle: LC.LineStyle.Dashed }).setData(puntos(f, b.inf));
    }
    // volumen, superpuesto en la parte baja
    if (prefs.vol && s.v.some((x) => x > 0)) {
      const vol = chart.addSeries(LC.HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "vol", lastValueVisible: false, priceLineVisible: false });
      vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      vol.setData(f.map((t, i) => ({ time: t, value: s.v[i], color: s.c[i] >= s.o[i] ? "rgba(31,157,85,.35)" : "rgba(214,69,69,.35)" })));
    }
    // paneles inferiores
    let pane = 1;
    if (prefs.rsi) {
      const r = lin("#8b5cf6", 1.5, pane, { lastValueVisible: true });
      r.setData(puntos(f, rsi(s.c)));
      [70, 30].forEach((p) => r.createPriceLine({ price: p, color: col.muted, lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: true, title: "" }));
      pane++;
    }
    if (prefs.macd) {
      const m = macd(s.c);
      const h = chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
      h.setData(f.map((t, i) => ({ time: t, value: m.hist[i], color: m.hist[i] >= 0 ? "rgba(31,157,85,.5)" : "rgba(214,69,69,.5)" })));
      lin("#2563eb", 1.3, pane, { lastValueVisible: true }).setData(puntos(f, m.linea));
      lin("#f59e0b", 1.3, pane).setData(puntos(f, m.senal));
      pane++;
    }
    // reparto de alto: el gráfico de precio se queda con la mayor parte y cada indicador con una porción fija
    try {
      const panes = chart.panes();
      if (panes.length > 1 && typeof panes[0].setStretchFactor === "function") {
        panes[0].setStretchFactor(panes.length > 2 ? 3 : 4);
        for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(1);
      } else {
        for (let i = 1; i < panes.length; i++) panes[i].setHeight(110);
      }
    } catch (e) { /* versión sin alturas de panel */ }

    aplicarPeriodo();
    chart.timeScale().subscribeVisibleLogicalRangeChange(dibujar);
    chart.subscribeCrosshairMove(dibujar);
    requestAnimationFrame(() => { ajustarLienzo(); dibujar(); });
  }

  function aplicarPeriodo() {
    if (!st.chart) return;
    const f = st.serie.fechas;
    const n = f.length;
    const sesiones = { "6M": 126, "1A": 252, "3A": 756 }[prefs.periodo];
    if (!sesiones || sesiones >= n) { st.chart.timeScale().fitContent(); return; }
    st.chart.timeScale().setVisibleLogicalRange({ from: n - sesiones, to: n + 5 });
  }

  // ------------------------------------------------------------ dibujo
  const claveDibujos = () => `estudio.dibujos.${st.id}`;
  function leerDibujos() { try { return JSON.parse(localStorage.getItem(claveDibujos())) || []; } catch (e) { return st.memoria?.[st.id] || []; } }
  function guardarDibujos(lista) {
    st.memoria = st.memoria || {};
    st.memoria[st.id] = lista;
    try { localStorage.setItem(claveDibujos(), JSON.stringify(lista)); } catch (e) { /* queda en memoria */ }
  }

  function ajustarLienzo() {
    const wrap = $("#tec-chart-wrap"), cv = $("#tec-dibujo");
    const dpr = window.devicePixelRatio || 1;
    cv.style.width = `${wrap.clientWidth}px`;
    cv.style.height = `${altoPanelPrincipal()}px`;
    cv.width = wrap.clientWidth * dpr;
    cv.height = altoPanelPrincipal() * dpr;
  }
  function altoPanelPrincipal() {
    try { return st.chart.panes()[0].getHeight(); } catch (e) { return $("#tec-chart-wrap").clientHeight; }
  }
  function anchoPrecio() {
    try { return st.chart.priceScale("right").width(); } catch (e) { return 60; }
  }

  // punto en coordenadas de datos: { fecha, extra (sesiones más allá del último dato), precio }
  function aDatos(x, y) {
    const ts = st.chart.timeScale();
    const logico = ts.coordinateToLogical(x);
    const precio = st.principal.coordinateToPrice(y);
    if (logico == null || precio == null) return null;
    const n = st.serie.fechas.length;
    const idx = Math.max(0, Math.min(n - 1, Math.round(logico)));
    return { fecha: st.serie.fechas[idx], extra: Math.round(logico) - idx, precio };
  }
  function aPantalla(p) {
    const idx = st.indice.has(p.fecha) ? st.indice.get(p.fecha) : buscarFecha(p.fecha);
    const x = st.chart.timeScale().logicalToCoordinate(idx + (p.extra || 0));
    const y = st.principal.priceToCoordinate(p.precio);
    return x == null || y == null ? null : { x, y };
  }
  function buscarFecha(fecha) {
    const f = st.serie.fechas;
    let lo = 0, hi = f.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (f[m] <= fecha) lo = m; else hi = m - 1; }
    return lo;
  }

  function dibujar() {
    if (!st.chart) return;
    const cv = $("#tec-dibujo");
    const ctx = cv.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = cv.width / dpr, h = cv.height / dpr;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w - anchoPrecio(), h);
    ctx.clip();
    const col = C();
    const lista = leerDibujos().concat(st.borrador ? [st.borrador] : []);
    lista.forEach((d) => {
      const a = aPantalla(d.a), b = aPantalla(d.b);
      if (!a || !b) return;
      ctx.strokeStyle = d.color || col.accent;
      ctx.lineWidth = 1.6;
      if (d.tipo === "linea") {
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        [a, b].forEach((p) => { ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill(); });
      } else {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), ww = Math.abs(a.x - b.x), hh = Math.abs(a.y - b.y);
        ctx.fillStyle = "rgba(47,91,211,.10)";
        ctx.fillRect(x, y, ww, hh);
        ctx.strokeRect(x, y, ww, hh);
      }
    });
    ctx.restore();
  }

  function posicion(ev) {
    const r = $("#tec-dibujo").getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }
  const lienzo = $("#tec-dibujo");
  let inicio = null;
  lienzo.addEventListener("pointerdown", (ev) => {
    if (st.herramienta === "mover") return;
    const p = posicion(ev);
    const d = aDatos(p.x, p.y);
    if (!d) return;
    inicio = p;
    lienzo.setPointerCapture(ev.pointerId);
    st.borrador = { tipo: st.herramienta, a: d, b: d };
    dibujar();
  });
  lienzo.addEventListener("pointermove", (ev) => {
    if (!st.borrador) return;
    const p = posicion(ev);
    const d = aDatos(p.x, p.y);
    if (d) { st.borrador.b = d; dibujar(); }
  });
  lienzo.addEventListener("pointerup", (ev) => {
    if (!st.borrador) return;
    const p = posicion(ev);
    if (inicio && Math.hypot(p.x - inicio.x, p.y - inicio.y) > 4) guardarDibujos(leerDibujos().concat([st.borrador]));
    st.borrador = null;
    inicio = null;
    dibujar();
  });

  function elegirHerramienta(h) {
    st.herramienta = h;
    document.querySelectorAll("#tec-herramientas .seg__btn").forEach((b) => b.classList.toggle("is-active", b.dataset.herr === h));
    $("#tec-chart-wrap").classList.toggle("dibujando", h !== "mover");
  }
  $("#tec-herramientas").addEventListener("click", (ev) => { const b = ev.target.closest("[data-herr]"); if (b) elegirHerramienta(b.dataset.herr); });
  $("#tec-deshacer").addEventListener("click", () => { guardarDibujos(leerDibujos().slice(0, -1)); dibujar(); });
  let confirmar = null;
  $("#tec-borrar").addEventListener("click", (ev) => {
    const b = ev.currentTarget;
    if (!confirmar) {
      b.textContent = "¿Borrar todos?";
      confirmar = setTimeout(() => { b.textContent = "Borrar dibujos"; confirmar = null; }, 3000);
      return;
    }
    clearTimeout(confirmar); confirmar = null;
    b.textContent = "Borrar dibujos";
    guardarDibujos([]);
    dibujar();
  });

  // ------------------------------------------------------------ controles
  function pintarIndicadores() {
    const panel = $("#tec-indicadores");
    panel.replaceChildren();
    INDICADORES.forEach((i) => {
      const lab = el("label");
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = !!prefs[i.id];
      cb.addEventListener("change", () => { prefs[i.id] = cb.checked; guardarPrefs(); if (st.serie) construir(); });
      const m = el("span", "muestra");
      m.style.background = i.color;
      lab.append(cb, m, document.createTextNode(i.nombre));
      panel.append(lab);
    });
  }
  function marcarSeg(sel, attr, val) { document.querySelectorAll(`${sel} .seg__btn`).forEach((b) => b.classList.toggle("is-active", b.dataset[attr] === val)); }
  $("#tec-periodos").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-periodo]");
    if (!b) return;
    prefs.periodo = b.dataset.periodo; guardarPrefs(); marcarSeg("#tec-periodos", "periodo", prefs.periodo);
    aplicarPeriodo();
  });
  $("#tec-tipo").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-tipo]");
    if (!b) return;
    prefs.tipo = b.dataset.tipo; guardarPrefs(); marcarSeg("#tec-tipo", "tipo", prefs.tipo);
    if (st.serie) construir();
  });
  // al salir de la ficha se libera el gráfico
  function cerrar() { elegirHerramienta("mover"); if (st.chart) { st.chart.remove(); st.chart = null; } }
  // imagen del gráfico (para ponerla en un análisis nuevo)
  function captura() {
    try { return st.chart ? st.chart.takeScreenshot().toDataURL("image/jpeg", 0.85) : null; } catch (e) { return null; }
  }
  $("#tec-estado").addEventListener("click", () => { const e = $("#tec-errores"); if (e.childElementCount) e.hidden = !e.hidden; });
  new ResizeObserver(() => { if (st.chart) { ajustarLienzo(); dibujar(); } }).observe($("#tec-chart-wrap"));
  window.addEventListener("resize", () => { if (st.datos) document.querySelectorAll(".tec-tabla canvas").forEach(spark); });

  pintarIndicadores();
  marcarSeg("#tec-periodos", "periodo", prefs.periodo);
  marcarSeg("#tec-tipo", "tipo", prefs.tipo);
  document.addEventListener("estudio:modulo", (ev) => { if (ev.detail === "tecnico") cargar(); });
  window.EstudioTecnico = { abrir, cargar, cerrar, captura, datos: () => st.datos, actual: () => st.id };
})();
