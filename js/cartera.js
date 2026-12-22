/* Estudio · Inversiones — Tu Cartera: posiciones, precios casi en tiempo real, divisas y gráfico de rueda.
   Todo se guarda en este navegador (localStorage). Clasificación, perfiles y límites: config/cartera.json */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ok = (x) => typeof x === "number" && isFinite(x);
  const nf = (d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
  const eur = (x, d = 0) => (ok(x) ? `${nf(d).format(x)} €` : "—");
  const pct = (x, d = 1) => (ok(x) ? `${x > 0 ? "+" : ""}${nf(d).format(x * 100)} %` : "—");
  const peso = (x) => (ok(x) ? `${nf(1).format(x * 100)} %` : "—");
  const CLAVES = { mov: "estudio.cartera.movimientos.v1", pos: "estudio.cartera.posiciones.v1", aj: "estudio.cartera.ajustes.v1", cambio: "estudio.cartera.cambio" };
  // colores fuera de la paleta de la marca: deben distinguirse bien entre sí en el gráfico
  const PALETA = ["#4E79A7", "#F28E2B", "#59A14F", "#E15759", "#76B7B2", "#EDC948", "#B07AA1", "#FF9DA7", "#9C755F", "#BAB0AC", "#2F4B7C", "#A05195"];
  const CRIPTO_ID = { BTC: "bitcoin", ETH: "ethereum", SOL: "solana", ADA: "cardano", XRP: "ripple", DOT: "polkadot", BNB: "binancecoin", DOGE: "dogecoin", USDT: "tether", USDC: "usd-coin", AVAX: "avalanche-2", LINK: "chainlink", LTC: "litecoin" };

  const st = { movimientos: [], op: null, carga: null, filtro: {}, orden: { col: "valor", dir: -1 }, cfg: null, posiciones: [], ajustes: {}, precios: {}, fx: { EUR: 1 }, fxFuente: "", agrupar: "clase", grafico: null, editando: null, sel: {}, ultimaAct: null, timer: null };

  // ------------------------------------------------------------ almacenamiento
  const leerLS = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch (e) { return def; } };
  const guardarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } };
  function guardarPosiciones() {
    guardarLS(CLAVES.pos, st.posiciones);
    guardarLS(CLAVES.cambio, new Date().toISOString());
    document.dispatchEvent(new CustomEvent("estudio:cartera-cambio"));
  }

  // una sola carga aunque se pida varias veces a la vez (antes duplicaba los eventos y guardaba dos veces)
  function cargarConfig() {
    if (!st.carga) st.carga = cargarConfigUnaVez().catch((e) => { st.carga = null; throw e; });
    return st.carga;
  }
  async function cargarConfigUnaVez() {
    const r = await fetch("config/cartera.json", { cache: "no-cache" });
    st.cfg = await r.json();
    const vistos = new Set();
    st.posiciones = leerLS(CLAVES.pos, []).filter((p) => (vistos.has(p.id) ? false : vistos.add(p.id)));
    st.movimientos = leerLS(CLAVES.mov, []);
    prepararOperaciones();
    st.ajustes = Object.assign({ perfil: "moderado", horizonte: "largo", emergencia: false, clave: "" }, leerLS(CLAVES.aj, {}));
    prepararAjustes();
    prepararFormulario();
    return st.cfg;
  }
  const clase = (id) => st.cfg.clases.find((c) => c.id === id);
  const subclase = (c, id) => (clase(c) ? clase(c).subclases.find((s) => s.id === id) : null);

  // ------------------------------------------------------------ ajustes
  function ponerAjustes() {
    $("#aj-perfil").value = st.ajustes.perfil;
    $("#aj-horizonte").value = st.ajustes.horizonte;
    $("#aj-emergencia").checked = !!st.ajustes.emergencia;
    $("#aj-clave").value = st.ajustes.clave || "";
    resumenAjustes();
  }
  function prepararAjustes() {
    ponerAjustes();
    const guardar = () => {
      st.ajustes.perfil = $("#aj-perfil").value;
      st.ajustes.horizonte = $("#aj-horizonte").value;
      st.ajustes.emergencia = $("#aj-emergencia").checked;
      st.ajustes.clave = $("#aj-clave").value.trim();
      guardarLS(CLAVES.aj, st.ajustes);
      guardarLS(CLAVES.cambio, new Date().toISOString());
      resumenAjustes();
      pintar();
      document.dispatchEvent(new CustomEvent("estudio:cartera-cambio"));
    };
    ["#aj-perfil", "#aj-horizonte", "#aj-emergencia"].forEach((s) => $(s).addEventListener("change", guardar));
    $("#aj-clave").addEventListener("change", () => { guardar(); actualizarPrecios(true); });
    $("#aj-probar").addEventListener("click", async () => {
      guardar();
      $("#aj-clave-estado").textContent = "Probando…";
      try {
        const q = await finnhub("AAPL");
        $("#aj-clave-estado").textContent = q ? `Funciona: Apple a ${nf(2).format(q.precio)} USD.` : "La clave no devuelve precios. Revísala.";
      } catch (e) { $("#aj-clave-estado").textContent = `No funciona (${e.message}). Revisa la clave.`; }
    });
  }
  function resumenAjustes() {
    const p = st.cfg.perfiles[st.ajustes.perfil], h = st.cfg.horizontes[st.ajustes.horizonte];
    $("#ca-ajustes-resumen").textContent = `· Perfil ${p.nombre.toLowerCase()}, horizonte ${h.nombre.toLowerCase()} · ${st.ajustes.clave ? "precios en tiempo real activados" : "sin clave de precios en tiempo real"}`;
  }

  // ------------------------------------------------------------ precios
  async function getJSON(url, ms = 8000) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(url, { signal: c.signal, cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  async function finnhub(ticker) {
    if (!st.ajustes.clave) return null;
    const d = await getJSON(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ticker)}&token=${encodeURIComponent(st.ajustes.clave)}`);
    if (!d || !d.c) return null;
    return { precio: d.c, moneda: "USD", var_dia: ok(d.dp) ? d.dp / 100 : null, hora: d.t ? new Date(d.t * 1000).toISOString() : null, fuente: "en vivo", tipo: "vivo" };
  }
  const criptoSimbolo = (t) => (t || "").toUpperCase().replace(/[-/](EUR|USD|USDT)$/, "");
  async function cripto(ticker) {
    const sym = criptoSimbolo(ticker);
    try {
      const d = await getJSON(`https://api.binance.com/api/v3/ticker/24hr?symbol=${sym}EUR`, 6000);
      if (d && +d.lastPrice > 0) return { precio: +d.lastPrice, moneda: "EUR", var_dia: +d.priceChangePercent / 100, hora: new Date(d.closeTime).toISOString(), fuente: "en vivo", tipo: "vivo" };
    } catch (e) { /* probar otra fuente */ }
    const id = CRIPTO_ID[sym];
    if (!id) return null;
    const d = await getJSON(`https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=eur&include_24hr_change=true&include_last_updated_at=true`, 8000);
    const x = d && d[id];
    if (!x || !x.eur) return null;
    return { precio: x.eur, moneda: "EUR", var_dia: ok(x.eur_24h_change) ? x.eur_24h_change / 100 : null, hora: x.last_updated_at ? new Date(x.last_updated_at * 1000).toISOString() : null, fuente: "en vivo", tipo: "vivo" };
  }
  async function datosWeb() {
    if (window.EstudioTecnico) { await window.EstudioTecnico.cargar(); return window.EstudioTecnico.datos(); }
    return null;
  }
  function deWeb(web, ticker) {
    const a = web && web.activos.find((x) => (x.ticker || "").toUpperCase() === ticker.toUpperCase() && x.precio != null);
    return a ? { precio: a.precio, moneda: a.moneda === "pts" ? null : a.moneda, var_dia: ok(a.var_1d) ? a.var_1d / 100 : null, hora: `${a.fecha}T22:00:00Z`, fuente: "cierre (cada 3 h)", tipo: "diferido" } : null;
  }

  async function actualizarFx() {
    try {
      const d = await getJSON("https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD,GBP,CHF", 6000);
      st.fx = Object.assign({ EUR: 1 }, d.rates);
      st.fxFuente = `BCE (${d.date})`;
      return;
    } catch (e) { /* respaldo */ }
    const m = window.Estudio && window.Estudio.datos;
    const eu = m && m.series.find((s) => s.id === "eurusd");
    if (eu && eu.ultimo && eu.ultimo.valor > 0.5 && eu.ultimo.valor < 2) { st.fx.USD = eu.ultimo.valor; st.fxFuente = `FRED (${eu.ultimo.fecha})`; }
  }

  async function precioDe(p, web) {
    const c = clase(p.clase);
    if (c && c.precio_fijo) return { precio: p.precio || 1, moneda: p.divisa, fuente: "valor nominal", tipo: "fijo" };
    if (p.fuente === "manual" && ok(p.precio_manual)) return { precio: p.precio_manual, moneda: p.divisa, fuente: "manual", tipo: "manual", hora: p.fecha_manual };
    const t = (p.ticker || "").trim();
    if (t) {
      try {
        if (c && c.cripto) { const q = await cripto(t); if (q) return q; }
        else if (st.ajustes.clave && !/[.^=]/.test(t)) { const q = await finnhub(t); if (q) return q; }
      } catch (e) { /* respaldo con datos de la web */ }
      const w = deWeb(web, t) || (c && c.cripto ? deWeb(web, `${criptoSimbolo(t)}-EUR`) : null);
      if (w) return w;
    }
    return { precio: p.precio, moneda: p.divisa, fuente: "sin precio actual (precio de compra)", tipo: "sin" };
  }

  async function actualizarPrecios(forzar) {
    if (!st.cfg) return;
    $("#ca-estado-precios").textContent = "Actualizando precios…";
    await actualizarFx();
    const web = await datosWeb();
    await Promise.all(st.posiciones.map(async (p) => { st.precios[p.id] = await precioDe(p, web); }));
    st.ultimaAct = new Date();
    const vivos = Object.values(st.precios).filter((q) => q.tipo === "vivo").length;
    $("#ca-estado-precios").textContent = `Precios a las ${st.ultimaAct.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })} · ${vivos} en tiempo real${st.fxFuente ? ` · divisas: ${st.fxFuente}` : ""}`;
    pintar();
    document.dispatchEvent(new CustomEvent("estudio:cartera-precios"));
  }

  // ------------------------------------------------------------ valoración (en euros)
  const aEur = (v, mon) => (mon && mon !== "EUR" ? (st.fx[mon] ? v / st.fx[mon] : null) : v);
  function valorar() {
    const filas = st.posiciones.map((p) => {
      const q = st.precios[p.id] || { precio: p.precio, moneda: p.divisa, tipo: "sin", fuente: "pendiente" };
      // si la fuente da otra moneda que la de la posición, se convierte
      let precioPos = q.precio;
      if (q.moneda && q.moneda !== p.divisa) { const e = aEur(q.precio, q.moneda); precioPos = ok(e) ? (p.divisa === "EUR" ? e : e * (st.fx[p.divisa] || NaN)) : q.precio; }
      const valorLoc = p.cantidad * precioPos;
      const costeLoc = p.cantidad * p.precio + (p.comisiones || 0);
      const valor = aEur(valorLoc, p.divisa), coste = aEur(costeLoc, p.divisa);
      const c = clase(p.clase), sc = subclase(p.clase, p.subclase);
      return {
        p, q, precioActual: precioPos, valor, coste,
        gp: ok(valor) && ok(coste) ? valor - coste : null,
        gpPct: costeLoc ? valorLoc / costeLoc - 1 : null,
        hoy: q.var_dia,
        claseNombre: c ? c.nombre : p.clase, subNombre: sc ? sc.nombre : "",
        grupo: (sc && sc.grupo) || (c ? c.grupo : "otros"),
        exposicion: ok(valor) ? valor * (p.apalancamiento || 1) : null,
      };
    });
    const total = filas.reduce((a, f) => a + (ok(f.valor) ? f.valor : 0), 0);
    filas.forEach((f) => (f.peso = total ? f.valor / total : null));
    const coste = filas.reduce((a, f) => a + (ok(f.coste) ? f.coste : 0), 0);
    const hoyEur = filas.reduce((a, f) => a + (ok(f.hoy) && ok(f.valor) ? f.valor - f.valor / (1 + f.hoy) : 0), 0);
    return { filas, total, coste, gp: total - coste, gpPct: coste ? total / coste - 1 : null, hoyEur, hoyPct: total ? hoyEur / (total - hoyEur) : null, fx: { ...st.fx }, actualizado: st.ultimaAct };
  }

  // ------------------------------------------------------------ pintar
  function pintar() {
    if (!st.cfg) return;
    const v = valorar();
    pintarKpis(v);
    pintarRueda(v);
    pintarTabla(v);
    pintarHistorial();
  }

  function pintarKpis(v) {
    const k = $("#ca-kpis");
    k.replaceChildren();
    const item = (t, val, sub, cls) => { const d = el("div", "ca-kpi"); d.append(el("span", "muted small", t), el("strong", cls || "", val)); if (sub) d.append(el("span", `small ${cls || "muted"}`, sub)); k.append(d); };
    // cifra grande arriba (encabezado de la sección)
    $("#ca-hero-valor").textContent = eur(v.total);
    const sub = $("#ca-hero-sub");
    sub.replaceChildren();
    if (st.posiciones.length) {
      sub.append(el("span", v.gp >= 0 ? "pos" : "neg", `${v.gp >= 0 ? "+" : ""}${eur(v.gp)} · ${pct(v.gpPct)}`),
        document.createTextNode(` desde la compra · hoy `), el("span", v.hoyEur >= 0 ? "pos" : "neg", pct(v.hoyPct, 2)),
        document.createTextNode(` · ${st.posiciones.length} posiciones`));
    } else sub.textContent = "Añade tu primera posición para empezar.";
    item("Invertido", eur(v.coste));
    item("Ganancia / pérdida", eur(v.gp), pct(v.gpPct), v.gp >= 0 ? "pos" : "neg");
    item("Hoy", eur(v.hoyEur), pct(v.hoyPct, 2), v.hoyEur >= 0 ? "pos" : "neg");
    const anio = String(new Date().getFullYear());
    const real = st.movimientos.filter((m) => (m.fecha || "").startsWith(anio)).reduce((a, m) => a + (ok(m.gpEur) ? m.gpEur : 0), 0);
    if (st.movimientos.length) item(`Realizado ${anio}`, eur(real), "ventas y traspasos", real >= 0 ? "pos" : "neg");
    const p = st.cfg.perfiles[st.ajustes.perfil];
    item("Perfil", p.nombre, st.cfg.horizontes[st.ajustes.horizonte].nombre);
  }

  function grupos(v) {
    const m = new Map();
    v.filas.forEach((f) => {
      if (!ok(f.valor) || f.valor <= 0) return;
      let k, color;
      if (st.agrupar === "clase") { k = f.claseNombre; color = (clase(f.p.clase) || {}).color; }
      else if (st.agrupar === "subclase") k = f.subNombre ? `${f.subNombre}` : f.claseNombre;
      else if (st.agrupar === "region") k = f.p.region || (f.p.clase === "cripto" ? "Sin región (cripto)" : f.p.clase === "liquidez" ? "Liquidez" : "Sin región");
      else k = f.p.nombre;
      const g = m.get(k) || { nombre: k, valor: 0, color };
      g.valor += f.valor;
      m.set(k, g);
    });
    const lista = [...m.values()].sort((a, b) => b.valor - a.valor);
    lista.forEach((g, i) => { g.color = g.color || PALETA[i % PALETA.length]; g.peso = v.total ? g.valor / v.total : 0; });
    return lista;
  }

  const centroPlugin = {
    id: "centro",
    afterDraw(chart) {
      const t = chart.options.plugins.centro;
      if (!t) return;
      const { ctx, chartArea: a } = chart;
      const x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2;
      ctx.save();
      ctx.textAlign = "center";
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted");
      ctx.font = `500 12px ${getComputedStyle(document.body).fontFamily}`;
      ctx.fillText(t.arriba, x, y - 10);
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--ink");
      ctx.font = `650 22px ${getComputedStyle(document.body).fontFamily}`;
      ctx.fillText(t.valor, x, y + 14);
      ctx.restore();
    },
  };

  function pintarRueda(v) {
    const gs = grupos(v);
    const ley = $("#ca-leyenda");
    ley.replaceChildren();
    if (!gs.length) ley.append(el("li", "muted", "Añade tu primera posición con «+ Añadir posición»."));
    gs.forEach((g) => {
      const li = el("li");
      const dot = el("span", "ca-punto");
      dot.style.background = g.color;
      const barra = el("span", "ca-barra");
      const relleno = el("span");
      relleno.style.background = g.color;
      relleno.style.width = `${Math.max(1, g.peso * 100)}%`;
      barra.append(relleno);
      li.append(dot, el("span", "ca-leyenda__nombre", g.nombre), el("span", "ca-leyenda__pct", peso(g.peso)), el("span", "muted small ca-leyenda__eur", eur(g.valor)), barra);
      ley.append(li);
    });
    if (!window.Chart) return;
    if (st.grafico) st.grafico.destroy();
    st.grafico = new Chart($("#ca-donut"), {
      type: "doughnut",
      data: { labels: gs.map((g) => g.nombre), datasets: [{ data: gs.map((g) => g.valor), backgroundColor: gs.map((g) => g.color), borderWidth: 0, spacing: gs.length > 1 ? 3 : 0, borderRadius: 6, hoverOffset: 6 }] },
      options: {
        maintainAspectRatio: false, cutout: "76%", layout: { padding: 8 }, animation: { duration: 500, easing: "easeOutCubic" },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => `${c.label}: ${peso(gs[c.dataIndex].peso)} · ${eur(c.parsed)}` } },
          centro: { arriba: "Total", valor: eur(v.total) },
        },
      },
      plugins: [centroPlugin],
    });
  }

  // activo de la pestaña Activos que corresponde a una posición (por ticker; en cripto, BTC → BTC-EUR)
  function activoTecnico(p) {
    const d = window.EstudioTecnico && window.EstudioTecnico.datos();
    if (!d || !p.ticker) return null;
    const t = p.ticker.toUpperCase();
    return d.activos.find((a) => { const at = (a.ticker || "").toUpperCase(); return at === t || at === `${criptoSimbolo(t)}-EUR`; }) || null;
  }

  const COLS = [
    ["nombre", "Activo", (f) => f.p.nombre.toLowerCase()],
    ["clase", "Clase", (f) => `${f.claseNombre} ${f.subNombre}`],
    ["cantidad", "Cantidad", (f) => f.p.cantidad],
    ["precio", "Precio compra", (f) => f.p.precio],
    ["actual", "Precio actual", (f) => f.precioActual],
    ["valor", "Valor", (f) => f.valor],
    ["peso", "Peso", (f) => f.peso],
    ["gp", "Ganancia / pérdida", (f) => f.gpPct],
    ["hoy", "Hoy", (f) => f.hoy],
  ];
  const FILTROS = [
    ["#ca-f-clase", "Todas las clases", (f) => f.claseNombre],
    ["#ca-f-sub", "Todos los tipos", (f) => f.subNombre],
    ["#ca-f-region", "Todas las regiones", (f) => f.p.region],
    ["#ca-f-sector", "Todos los sectores", (f) => f.p.sector],
    ["#ca-f-divisa", "Todas las divisas", (f) => f.p.divisa],
  ];
  function pintarFiltros(v) {
    FILTROS.forEach(([sel, vacio, get]) => {
      const s = $(sel), actual = st.filtro[sel] || "";
      const vals = [...new Set(v.filas.map(get).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
      s.replaceChildren(new Option(vacio, ""), ...vals.map((x) => new Option(x, x)));
      s.value = vals.includes(actual) ? actual : "";
      st.filtro[sel] = s.value;
      s.hidden = vals.length < 2 && !actual;
    });
  }
  function pasaFiltro(f) {
    const txt = (st.filtro.texto || "").toLowerCase();
    if (txt && !`${f.p.nombre} ${f.p.ticker}`.toLowerCase().includes(txt)) return false;
    return FILTROS.every(([sel, , get]) => !st.filtro[sel] || get(f) === st.filtro[sel]);
  }

  function pintarTabla(v) {
    pintarFiltros(v);
    const t = $("#ca-tabla");
    t.replaceChildren();
    const h = el("tr");
    COLS.filter(([k]) => k !== "clase").forEach(([k, txt]) => {
      const th = el("th", "ca-ordenable", txt);
      if (st.orden.col === k) th.textContent += st.orden.dir > 0 ? " ▲" : " ▼";
      th.addEventListener("click", () => {
        st.orden = st.orden.col === k ? { col: k, dir: -st.orden.dir } : { col: k, dir: k === "nombre" ? 1 : -1 };
        pintar();
      });
      h.append(th);
    });
    h.append(el("th", null, ""));
    const thead = el("thead");
    thead.append(h);
    const tb = el("tbody");
    const filas = v.filas.filter(pasaFiltro);
    const get = COLS.find(([k]) => k === st.orden.col)[2];
    filas.sort((a, b) => {
      const x = get(a), y = get(b);
      if (x == null || x === "") return 1;
      if (y == null || y === "") return -1;
      return (typeof x === "string" ? x.localeCompare(y, "es") : x - y) * st.orden.dir;
    });
    const total = filas.reduce((a, f) => a + (ok(f.valor) ? f.valor : 0), 0);
    $("#ca-f-cuenta").textContent = filas.length === v.filas.length ? "" : `${filas.length} de ${v.filas.length} posiciones · ${eur(total)} (${peso(v.total ? total / v.total : 0)} de la cartera)`;
    if (!filas.length) { const tr = el("tr"); const td = el("td", "muted", v.filas.length ? "Ninguna posición cumple los filtros." : "Todavía no hay posiciones."); td.colSpan = 9; tr.append(td); tb.append(tr); }
    filas.forEach((f) => {
      const tr = el("tr");
      tr.id = `pos-${f.p.id}`;
      const td0 = el("td");
      td0.append(el("span", "nombre", f.p.nombre));
      if (f.p.ticker) td0.append(el("span", "ticker", f.p.ticker));
      td0.append(el("div", "muted small", [f.claseNombre, f.subNombre, f.p.region, f.p.sector].filter(Boolean).join(" · ")));
      tr.append(td0);
      const precioLoc = (x) => (ok(x) ? `${nf(x < 10 ? 4 : 2).format(x)} ${f.p.divisa}` : "—");
      tr.append(el("td", null, nf(f.p.cantidad < 10 ? 4 : 2).format(f.p.cantidad)));
      tr.append(el("td", null, precioLoc(f.p.precio)));
      const tdP = el("td");
      tdP.append(document.createTextNode(precioLoc(f.precioActual)));
      const b = el("div", `ca-fuente ca-fuente--${f.q.tipo}`, f.q.fuente);
      if (f.q.hora) b.title = new Date(f.q.hora).toLocaleString("es-ES");
      tdP.append(b);
      tr.append(tdP);
      tr.append(el("td", null, eur(f.valor)));
      tr.append(el("td", null, peso(f.peso)));
      const tdG = el("td", f.gp >= 0 ? "pos" : "neg");
      tdG.append(document.createTextNode(eur(f.gp)), el("div", "small", pct(f.gpPct)));
      tr.append(tdG);
      tr.append(el("td", f.hoy >= 0 ? "pos" : f.hoy < 0 ? "neg" : "", pct(f.hoy, 2)));
      const tdA = el("td", "ca-acc");
      const tec = activoTecnico(f.p);
      if (tec && window.EstudioFicha) {
        const bf = el("button", "btn btn--mini", "Ficha");
        bf.type = "button";
        bf.addEventListener("click", (e) => { e.stopPropagation(); window.EstudioFicha.abrir(tec.id); });
        tdA.append(bf);
      }
      [["venta", "Vender"], ["traspaso", "Traspasar"]].forEach(([tipo, txt]) => {
        const b = el("button", "btn btn--mini", txt);
        b.type = "button";
        b.addEventListener("click", (e) => { e.stopPropagation(); abrirOperacion(f.p, tipo); });
        tdA.append(b);
      });
      tr.append(tdA);
      tr.addEventListener("click", () => abrirFormulario(f.p));
      tb.append(tr);
    });
    t.append(thead, tb);
  }

  // ------------------------------------------------------------ formulario de posición (desplegables)
  const SELS = { clase: "#pos-clase", subclase: "#pos-subclase", region: "#pos-region", sector: "#pos-sector", estilo: "#pos-estilo", plazo: "#pos-plazo", direccion: "#pos-direccion" };
  function llenar(sel, opciones, vacio, valor) {
    const s = $(sel);
    s.replaceChildren(new Option(vacio, ""));
    opciones.forEach((o) => s.append(new Option(typeof o === "string" ? o : o.nombre, typeof o === "string" ? o : o.id)));
    s.value = valor || "";
  }
  const valorSel = (k) => $(SELS[k]).value;

  function prepararFormulario() {
    const sel = $("#pos-form select[name=divisa]");
    st.cfg.divisas.forEach((d) => sel.append(new Option(d, d)));
    llenar("#pos-clase", st.cfg.clases, "— Elige la clase —");
    $("#pos-clase").addEventListener("change", () => pintarPasos({}));
    $("#pos-form select[name=fuente]").addEventListener("change", (e) => { $("#pos-l-manual").hidden = e.target.value !== "manual"; });
    $("#pos-cerrar").addEventListener("click", () => $("#pos-dialogo").close());
    $("#pos-cancelar").addEventListener("click", () => $("#pos-dialogo").close());
    $("#pos-buscar").addEventListener("click", buscarTicker);
    $("#pos-form input[name=ticker]").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); buscarTicker(); } });
    $("#pos-form input[name=ticker]").addEventListener("change", previsualizar);
    $("#pos-form select[name=divisa]").addEventListener("change", previsualizar);
    $("#pos-borrar").addEventListener("click", (ev) => {
      const b = ev.currentTarget;
      if (b.dataset.confirmar !== "1") { b.dataset.confirmar = "1"; b.textContent = "¿Seguro? Pulsa otra vez"; return; }
      st.posiciones = st.posiciones.filter((p) => p.id !== st.editando);
      guardarPosiciones();
      $("#pos-dialogo").close();
      actualizarPrecios();
    });
    $("#pos-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (st.guardando) return;
      const f = ev.target.elements;
      const num = (n) => (f[n].value === "" ? null : Number(f[n].value));
      const c = clase(valorSel("clase"));
      if (!c) { $("#pos-nota").textContent = "Elige la clase de activo."; return; }
      if (!valorSel("subclase")) { $("#pos-nota").textContent = "Elige el tipo."; return; }
      const fijo = !!c.precio_fijo;
      const pos = {
        id: st.editando || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        nombre: f.nombre.value.trim(),
        ticker: f.ticker.value.trim().toUpperCase(),
        clase: c.id, subclase: valorSel("subclase"),
        region: c.regiones ? valorSel("region") : "", sector: c.sectores ? valorSel("sector") : "", estilo: c.estilos ? valorSel("estilo") : "",
        plazo: c.plazos ? valorSel("plazo") : "", direccion: c.direccion ? valorSel("direccion") : "",
        cantidad: num("cantidad"), precio: fijo ? 1 : num("precio"), divisa: f.divisa.value,
        fecha: f.fecha.value || null, comisiones: num("comisiones") || 0,
        apalancamiento: c.id === "derivados" ? (num("apalancamiento") || 1) : 1,
        fuente: fijo ? "fijo" : f.fuente.value, precio_manual: num("precio_manual"),
        fecha_manual: f.fuente.value === "manual" ? new Date().toISOString() : null,
      };
      if (!pos.nombre || !ok(pos.cantidad) || !ok(pos.precio)) { $("#pos-nota").textContent = "Faltan el nombre, la cantidad o el precio."; return; }
      st.guardando = true;
      const i = st.posiciones.findIndex((p) => p.id === pos.id);
      if (i >= 0) st.posiciones[i] = pos; else st.posiciones.push(pos);
      guardarPosiciones();
      $("#pos-dialogo").close();
      setTimeout(() => (st.guardando = false), 300);
      actualizarPrecios();
    });
  }

  function pintarPasos(v) {
    const c = clase(valorSel("clase"));
    const fijo = c && c.precio_fijo;
    llenar("#pos-subclase", c ? c.subclases : [], "— Elige el tipo —", v.subclase);
    llenar("#pos-region", st.cfg.regiones, "Sin especificar", v.region);
    llenar("#pos-sector", st.cfg.sectores, "Sin especificar", v.sector);
    llenar("#pos-estilo", st.cfg.estilos, "Sin especificar", v.estilo);
    llenar("#pos-plazo", c && c.plazos ? c.plazos : [], "Sin especificar", v.plazo);
    llenar("#pos-direccion", ["Largo (compra)", "Corto (venta)"], "Sin especificar", v.direccion);
    $("#pos-bloque-sub").hidden = !c;
    $("#pos-bloque-region").hidden = !(c && c.regiones);
    $("#pos-bloque-sector").hidden = !(c && c.sectores);
    $("#pos-bloque-estilo").hidden = !(c && c.estilos);
    $("#pos-bloque-plazo").hidden = !(c && c.plazos);
    $("#pos-bloque-dir").hidden = !(c && c.direccion);
    $("#pos-l-apal").hidden = !(c && c.id === "derivados");
    const f = $("#pos-form").elements;
    $("#pos-l-precio").hidden = !!fijo;
    f.precio.required = !fijo;
    $("#pos-l-cantidad").firstChild.textContent = fijo ? "Importe" : "Cantidad";
    $("#pos-l-ticker").hidden = !!fijo;
    f.fuente.parentElement.hidden = !!fijo;
    $("#pos-busqueda").hidden = true;
    $("#pos-nota").textContent = c && c.cripto ? "Cripto: precio al momento sin clave (Binance o CoinGecko). Escribe el símbolo: BTC, ETH…"
      : fijo ? "Liquidez: indica el importe; su valor no cambia con el mercado."
      : "El precio se busca por el ticker exacto, no por el nombre: cada ETF tiene el suyo (QQQ, QQQM, EQQQ.DE…). Usa «Buscar» con el nombre, el ticker o el ISIN para encontrarlo y comprobar el precio.";
    previsualizar();
  }

  // busca tickers por nombre, símbolo o ISIN (Finnhub, con la clave del usuario)
  async function buscarTicker() {
    const caja = $("#pos-busqueda");
    const q = $("#pos-form input[name=ticker]").value.trim() || $("#pos-form input[name=nombre]").value.trim();
    caja.hidden = false;
    caja.replaceChildren();
    if (!q) { caja.append(el("p", "muted small", "Escribe un nombre, ticker o ISIN.")); return; }
    if (clase(valorSel("clase")) && clase(valorSel("clase")).cripto) { caja.append(el("p", "muted small", "En cripto basta el símbolo (BTC, ETH, SOL…).")); previsualizar(); return; }
    if (!st.ajustes.clave) { caja.append(el("p", "muted small", "Para buscar necesitas la clave gratuita de Finnhub en Ajustes. Sin ella, escribe el ticker exacto de tu bróker o de Yahoo Finance (ej.: EQQQ.DE).")); return; }
    caja.append(el("p", "muted small", "Buscando…"));
    try {
      const d = await getJSON(`https://finnhub.io/api/v1/search?q=${encodeURIComponent(q)}&token=${encodeURIComponent(st.ajustes.clave)}`);
      caja.replaceChildren();
      const res = (d.result || []).slice(0, 12);
      if (!res.length) { caja.append(el("p", "muted small", "Sin resultados. Prueba con el ISIN o con otro nombre.")); return; }
      res.forEach((r) => {
        const b = el("button", "pos-res");
        b.type = "button";
        const euro = r.symbol.includes(".");
        b.append(el("strong", null, r.symbol), el("span", null, r.description), el("span", "muted small", `${r.type || ""}${euro ? " · fuera de EE. UU.: sin precio en vivo" : " · precio en vivo"}`));
        b.addEventListener("click", () => {
          const f = $("#pos-form").elements;
          f.ticker.value = r.symbol;
          if (!f.nombre.value) f.nombre.value = r.description;
          if (!euro) f.divisa.value = "USD";
          caja.hidden = true;
          previsualizar();
        });
        caja.append(b);
      });
    } catch (e) { caja.replaceChildren(el("p", "neg small", `No se pudo buscar (${e.message}).`)); }
  }

  // muestra el precio que se usará con el ticker escrito, antes de guardar
  async function previsualizar() {
    const f = $("#pos-form").elements, out = $("#pos-previo");
    const c = clase(valorSel("clase"));
    const t = f.ticker.value.trim().toUpperCase();
    if (!c || c.precio_fijo || !t) { out.textContent = ""; return; }
    out.className = "small pos-previo muted";
    out.textContent = `Buscando el precio de ${t}…`;
    const q = await precioDe({ clase: c.id, ticker: t, divisa: f.divisa.value, fuente: "auto", precio: null }, await datosWeb());
    if (f.ticker.value.trim().toUpperCase() !== t) return;
    if (q.tipo === "sin") {
      out.className = "small pos-previo neg";
      out.textContent = `No encuentro precio para ${t}. ${/[.]/.test(t) ? "Los tickers europeos solo tienen precio si están en la pestaña Técnico; si no, elige «Lo introduzco yo»." : st.ajustes.clave ? "Revisa el ticker con «Buscar»." : "Pon tu clave de Finnhub en Ajustes o elige «Lo introduzco yo»."}`;
    } else {
      out.className = "small pos-previo pos";
      out.textContent = `Precio encontrado: ${nf(2).format(q.precio)} ${q.moneda || ""} · ${q.fuente}.${q.moneda && q.moneda !== f.divisa.value ? ` Ojo: cotiza en ${q.moneda}.` : ""}`;
    }
  }

  async function abrirFormulario(p) {
    await cargarConfig();
    st.editando = p ? p.id : null;
    const f = $("#pos-form");
    f.reset();
    $("#pos-clase").value = p ? p.clase : "";
    pintarPasos(p || {});
    if (p) {
      ["nombre", "ticker", "cantidad", "precio", "divisa", "fecha", "comisiones", "apalancamiento", "precio_manual"].forEach((k) => { if (p[k] != null) f.elements[k].value = p[k]; });
      f.elements.fuente.value = p.fuente === "manual" ? "manual" : "auto";
    } else { f.elements.divisa.value = "EUR"; f.elements.fuente.value = "auto"; }
    $("#pos-l-manual").hidden = f.elements.fuente.value !== "manual";
    $("#pos-titulo").textContent = p ? "Editar posición" : "Añadir posición";
    $("#pos-vender").hidden = !p;
    const borrar = $("#pos-borrar");
    borrar.hidden = !p;
    borrar.dataset.confirmar = "";
    borrar.textContent = "Borrar posición";
    $("#pos-dialogo").showModal();
    previsualizar();
  }

  // ------------------------------------------------------------ ventas y traspasos
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const hoyISO = () => new Date().toISOString().slice(0, 10);
  // de euros a la divisa indicada (al cambio actual)
  const deEur = (x, mon) => (mon && mon !== "EUR" ? x * (st.fx[mon] || NaN) : x);

  function prepararOperaciones() {
    $("#op-cerrar").addEventListener("click", () => $("#op-dialogo").close());
    $("#op-cancelar").addEventListener("click", () => $("#op-dialogo").close());
    $("#op-tipo").addEventListener("click", (e) => { const b = e.target.closest("[data-tipo]"); if (b) ponerTipo(b.dataset.tipo); });
    $("#op-todo").addEventListener("click", () => { $("#op-form").elements.cantidad.value = st.op.p.cantidad; resumenOperacion(); });
    $("#op-form").addEventListener("input", resumenOperacion);
    $("#op-form").addEventListener("change", resumenOperacion);
    $("#op-form").addEventListener("submit", (e) => { e.preventDefault(); registrarOperacion(); });
    $("#pos-vender").addEventListener("click", () => {
      const p = st.posiciones.find((x) => x.id === st.editando);
      $("#pos-dialogo").close();
      if (p) abrirOperacion(p, "venta");
    });
  }

  function ponerTipo(tipo) {
    st.op.tipo = tipo;
    document.querySelectorAll("#op-tipo .seg__btn").forEach((x) => x.classList.toggle("is-active", x.dataset.tipo === tipo));
    $("#op-bloque-destino").hidden = tipo !== "traspaso";
    $("#op-titulo").textContent = tipo === "venta" ? `Vender ${st.op.p.nombre}` : `Traspasar ${st.op.p.nombre}`;
    $("#op-ok").textContent = tipo === "venta" ? "Registrar venta" : "Registrar traspaso";
    resumenOperacion();
  }

  async function abrirOperacion(p, tipo) {
    await cargarConfig();
    const fila = valorar().filas.find((f) => f.p.id === p.id);
    const fijo = !!(clase(p.clase) || {}).precio_fijo;
    st.op = { p, tipo, fijo };
    const f = $("#op-form");
    f.reset();
    f.elements.cantidad.value = "";
    f.elements.precio.value = fijo ? 1 : fila && ok(fila.precioActual) ? +fila.precioActual.toPrecision(8) : "";
    f.elements.precio.closest("label").hidden = fijo;
    f.elements.cantidad.closest("label").firstChild.textContent = fijo ? "Importe a retirar " : "Cantidad a vender ";
    f.elements.fecha.value = hoyISO();
    $("#op-l-divisa").textContent = `(en ${p.divisa}; se propone el precio actual)`;
    $("#op-sub").textContent = fijo
      ? `Saldo: ${nf(2).format(p.cantidad)} ${p.divisa}`
      : `Tienes ${nf(p.cantidad < 10 ? 4 : 2).format(p.cantidad)} · precio medio ${nf(2).format(p.precio)} ${p.divisa}${fila && ok(fila.precioActual) ? ` · precio actual ${nf(2).format(fila.precioActual)} ${p.divisa}` : ""}`;
    const sel = f.elements.destino;
    sel.replaceChildren();
    st.posiciones.filter((x) => x.id !== p.id).forEach((x) => sel.append(new Option(`${x.nombre}${x.ticker ? ` (${x.ticker})` : ""}`, x.id)));
    sel.append(new Option("Nueva posición…", "__nueva"));
    ponerTipo(tipo);
    $("#op-dialogo").showModal();
  }

  // calcula importe, coste y resultado de la operación que hay en el formulario
  function calcularOperacion() {
    const f = $("#op-form").elements, p = st.op.p;
    const cant = Number(f.cantidad.value), precio = st.op.fijo ? 1 : Number(f.precio.value), com = Number(f.comisiones.value) || 0;
    if (!(cant > 0) || !(precio > 0)) return null;
    const parte = Math.min(cant / p.cantidad, 1);
    const importeLoc = cant * precio - com;
    const costeLoc = cant * p.precio + (p.comisiones || 0) * parte;
    const importeEur = aEur(importeLoc, p.divisa), costeEur = aEur(costeLoc, p.divisa);
    return { cant, precio, com, parte, importeLoc, costeLoc, importeEur, costeEur, gpEur: importeEur - costeEur, gpPct: costeLoc ? importeLoc / costeLoc - 1 : null };
  }

  function resumenOperacion() {
    if (!st.op) return;
    const f = $("#op-form").elements, p = st.op.p, r = calcularOperacion();
    const dest = st.posiciones.find((x) => x.id === f.destino.value);
    const destFijo = dest && (clase(dest.clase) || {}).precio_fijo;
    $("#op-l-recibida").hidden = st.op.tipo !== "traspaso" || !dest || destFijo;
    const out = $("#op-resumen");
    out.replaceChildren();
    $("#op-nota").textContent = "";
    if (!r) return;
    if (r.cant > p.cantidad * 1.000001) { $("#op-nota").textContent = `Solo tienes ${nf(4).format(p.cantidad)}.`; return; }
    const linea = (t, v, cls) => { const d = el("div"); d.append(el("span", "muted small", t), el("strong", cls || "", v)); out.append(d); };
    linea("Importe obtenido", `${eur(r.importeEur, 2)}${p.divisa !== "EUR" ? ` (${nf(2).format(r.importeLoc)} ${p.divisa})` : ""}`);
    if (!st.op.fijo) {
      linea("Coste de lo vendido", eur(r.costeEur, 2));
      linea("Ganancia / pérdida realizada", `${eur(r.gpEur, 2)} · ${pct(r.gpPct)}`, r.gpEur >= 0 ? "pos" : "neg");
    }
    linea("Queda en cartera", r.parte >= 0.999999 ? "Nada: la posición se cierra" : nf(4).format(p.cantidad - r.cant));
    if (st.op.tipo === "traspaso" && dest && !destFijo) {
      const imp = deEur(r.importeEur, dest.divisa);
      $("#op-ayuda-recibida").textContent = `(${dest.divisa}; dispones de ${nf(2).format(imp)} ${dest.divisa})`;
      const q = Number(f.recibida.value);
      if (q > 0) linea(`Nuevo precio medio de ${dest.nombre}`, `${nf(2).format((dest.cantidad * dest.precio + imp) / (dest.cantidad + q))} ${dest.divisa}`);
    }
    if (st.op.tipo === "traspaso" && f.destino.value === "__nueva") $("#op-nota").textContent = "Al registrar se abrirá el formulario para crear la posición de destino.";
  }

  function registrarOperacion() {
    const f = $("#op-form").elements, p = st.op.p, r = calcularOperacion();
    if (!r) { $("#op-nota").textContent = "Indica la cantidad y el precio."; return; }
    if (r.cant > p.cantidad * 1.000001) { $("#op-nota").textContent = `Solo tienes ${nf(4).format(p.cantidad)}.`; return; }
    const traspaso = st.op.tipo === "traspaso";
    const dest = traspaso ? st.posiciones.find((x) => x.id === f.destino.value) : null;
    const destFijo = dest && (clase(dest.clase) || {}).precio_fijo;
    if (traspaso && dest && !destFijo && !(Number(f.recibida.value) > 0)) { $("#op-nota").textContent = `Indica cuántas unidades de ${dest.nombre} has comprado.`; return; }
    const c = clase(p.clase), sc = subclase(p.clase, p.subclase);
    st.movimientos.unshift({
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      fecha: f.fecha.value || hoyISO(), tipo: traspaso ? "traspaso" : "venta",
      nombre: p.nombre, ticker: p.ticker, clase: c ? c.nombre : p.clase, subclase: sc ? sc.nombre : "",
      cantidad: r.cant, precioCompra: p.precio, precioVenta: r.precio, divisa: p.divisa, comisiones: r.com,
      importeEur: r.importeEur, costeEur: st.op.fijo ? r.importeEur : r.costeEur, gpEur: st.op.fijo ? 0 : r.gpEur, gpPct: st.op.fijo ? 0 : r.gpPct,
      destino: traspaso ? (dest ? dest.nombre : "Nueva posición") : "",
    });
    guardarLS(CLAVES.mov, st.movimientos);
    // reducir o cerrar la posición vendida
    if (r.parte >= 0.999999) st.posiciones = st.posiciones.filter((x) => x.id !== p.id);
    else { p.comisiones = (p.comisiones || 0) * (1 - r.parte); p.cantidad -= r.cant; }
    // sumar el importe al destino del traspaso
    if (dest) {
      const imp = deEur(r.importeEur, dest.divisa);
      if (destFijo) dest.cantidad += imp;
      else {
        const q = Number(f.recibida.value);
        dest.precio = (dest.cantidad * dest.precio + imp) / (dest.cantidad + q);
        dest.cantidad += q;
      }
    }
    guardarPosiciones();
    $("#op-dialogo").close();
    pintar();
    actualizarPrecios();
    if (traspaso && !dest) {
      abrirFormulario(null).then(() => { $("#pos-nota").textContent = `Traspaso: dispones de ${eur(r.importeEur, 2)} de la venta de ${p.nombre}. Indica la cantidad comprada y su precio.`; });
    }
  }

  function pintarHistorial() {
    const ms = st.movimientos;
    $("#ca-historial").hidden = !ms.length;
    if (!ms.length) return;
    const anio = String(new Date().getFullYear());
    const suma = (lista) => lista.reduce((a, m) => a + (ok(m.gpEur) ? m.gpEur : 0), 0);
    const delAnio = ms.filter((m) => (m.fecha || "").startsWith(anio));
    const k = $("#ca-hist-kpis");
    k.replaceChildren();
    [[`Realizado en ${anio}`, suma(delAnio)], ["Realizado total", suma(ms)]].forEach(([t, v]) => {
      const d = el("div", "ca-kpi");
      d.append(el("span", "muted small", t), el("strong", v >= 0 ? "pos" : "neg", eur(v, 2)));
      k.append(d);
    });
    const d = el("div", "ca-kpi");
    d.append(el("span", "muted small", "Operaciones"), el("strong", null, String(ms.length)));
    k.append(d);
    const t = $("#ca-hist-tabla");
    t.replaceChildren();
    const h = el("tr");
    ["Fecha", "Operación", "Activo", "Cantidad", "Compra → venta", "Importe", "Ganancia / pérdida", ""].forEach((x) => h.append(el("th", null, x)));
    const thead = el("thead");
    thead.append(h);
    const tb = el("tbody");
    [...ms].sort((a, b) => (b.fecha || "").localeCompare(a.fecha || "")).forEach((m) => {
      const tr = el("tr");
      tr.append(el("td", null, new Date(`${m.fecha}T12:00:00`).toLocaleDateString("es-ES")));
      tr.append(el("td", null, m.tipo === "traspaso" ? `Traspaso → ${m.destino}` : "Venta"));
      const td = el("td");
      td.append(el("span", "nombre", m.nombre));
      if (m.ticker) td.append(el("span", "ticker", m.ticker));
      tr.append(td);
      tr.append(el("td", null, nf(m.cantidad < 10 ? 4 : 2).format(m.cantidad)));
      tr.append(el("td", null, `${nf(2).format(m.precioCompra)} → ${nf(2).format(m.precioVenta)} ${m.divisa}`));
      tr.append(el("td", null, eur(m.importeEur, 2)));
      const tdG = el("td", m.gpEur >= 0 ? "pos" : "neg");
      tdG.append(document.createTextNode(eur(m.gpEur, 2)), el("div", "small", pct(m.gpPct)));
      tr.append(tdG);
      const tdB = el("td");
      const b = el("button", "btn btn--mini", "Quitar");
      b.type = "button";
      b.title = "Quita la operación del historial (no devuelve la posición)";
      b.addEventListener("click", () => {
        if (b.dataset.ok !== "1") { b.dataset.ok = "1"; b.textContent = "¿Seguro?"; return; }
        st.movimientos = st.movimientos.filter((x) => x.id !== m.id);
        guardarLS(CLAVES.mov, st.movimientos);
        pintar();
      });
      tdB.append(b);
      tr.append(tdB);
      tb.append(tr);
    });
    t.append(thead, tb);
  }

  // ------------------------------------------------------------ informe en PDF (con el diálogo de impresión del navegador)
  // dibuja una rueda aparte, sin animación y a buena resolución, solo para el PDF
  function imagenRueda(v, gs) {
    if (!window.Chart || !gs.length) return "";
    const lienzo = document.createElement("canvas");
    lienzo.width = 640;
    lienzo.height = 640;
    lienzo.style.cssText = "position:absolute;left:-10000px;top:0;width:640px;height:640px";
    document.body.append(lienzo);
    let url = "";
    try {
      const g = new Chart(lienzo, {
        type: "doughnut",
        data: { labels: gs.map((x) => x.nombre), datasets: [{ data: gs.map((x) => x.valor), backgroundColor: gs.map((x) => x.color), borderWidth: 4, borderColor: "#ffffff" }] },
        options: {
          responsive: false, animation: false, devicePixelRatio: 1, cutout: "62%",
          plugins: { legend: { display: false }, tooltip: { enabled: false }, centro: { arriba: "Total", valor: eur(v.total) } },
        },
        plugins: [{
          id: "centroPdf",
          afterDraw(chart) {
            const { ctx, chartArea: a } = chart;
            const x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2;
            ctx.save();
            ctx.textAlign = "center";
            ctx.fillStyle = "#6b7088";
            ctx.font = "32px system-ui, sans-serif";
            ctx.fillText("Total", x, y - 18);
            ctx.fillStyle = "#1a1d2e";
            ctx.font = "700 52px system-ui, sans-serif";
            ctx.fillText(eur(v.total), x, y + 40);
            ctx.restore();
          },
        }],
      });
      url = g.toBase64Image("image/png", 1);
      g.destroy();
    } catch (e) { url = ""; }
    lienzo.remove();
    return url;
  }

  function exportarPDF() {
    const v = valorar();
    const gs = grupos(v);
    const img = imagenRueda(v, gs);
    const fecha = new Date();
    const anio = String(fecha.getFullYear());
    const movs = st.movimientos.filter((m) => (m.fecha || "").startsWith(anio));
    const real = movs.reduce((a, m) => a + (ok(m.gpEur) ? m.gpEur : 0), 0);
    const filas = [...v.filas].sort((a, b) => (b.valor || 0) - (a.valor || 0));
    const pl = (x) => (x >= 0 ? "pos" : "neg");
    const perfil = st.cfg.perfiles[st.ajustes.perfil];
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Cartera ${fecha.toISOString().slice(0, 10)}</title>
<style>
@page { size: A4; margin: 14mm; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 10.5pt/1.4 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1a1d2e; margin: 0; }
header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #1D1B77; padding-bottom: 8px; margin-bottom: 14px; }
h1 { font-size: 18pt; margin: 0; color: #1D1B77; } h2 { font-size: 12pt; color: #233B97; margin: 18px 0 6px; }
.muted { color: #6b7088; font-size: 9pt; }
.kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 10px; }
.kpis div { border: 1px solid #dfe2ee; border-radius: 6px; padding: 6px 8px; } .kpis span { display: block; color: #6b7088; font-size: 8.5pt; } .kpis b { font-size: 12.5pt; }
.rueda { display: grid; grid-template-columns: 230px 1fr; gap: 20px; align-items: center; break-inside: avoid; }
.rueda img { width: 230px; height: 230px; }
.ley { list-style: none; margin: 0; padding: 0; } .ley li { display: grid; grid-template-columns: 12px 1fr 60px 90px; gap: 8px; padding: 2px 0; align-items: center; }
.ley i { width: 11px; height: 11px; border-radius: 2px; display: inline-block; }
table { width: 100%; border-collapse: collapse; font-size: 9pt; } th { text-align: left; color: #6b7088; font-weight: 600; border-bottom: 1px solid #c9cde0; padding: 4px; }
td { border-bottom: 1px solid #eceef6; padding: 4px; vertical-align: top; } tr { break-inside: avoid; }
.r { text-align: right; white-space: nowrap; } .pos { color: #1a8a4a; } .neg { color: #c0392b; } small { color: #6b7088; }
footer { margin-top: 18px; color: #6b7088; font-size: 8pt; border-top: 1px solid #dfe2ee; padding-top: 6px; }
</style></head><body>
<header><div><h1>Mi cartera</h1><div class="muted">Perfil ${esc(perfil.nombre)} · horizonte ${esc(st.cfg.horizontes[st.ajustes.horizonte].nombre.toLowerCase())}</div></div>
<div class="muted">${fecha.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })} · ${fecha.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}</div></header>
<div class="kpis">
<div><span>Valor</span><b>${eur(v.total)}</b></div>
<div><span>Invertido</span><b>${eur(v.coste)}</b></div>
<div><span>Ganancia / pérdida</span><b class="${pl(v.gp)}">${eur(v.gp)} · ${pct(v.gpPct)}</b></div>
<div><span>Realizado ${anio}</span><b class="${pl(real)}">${eur(real)}</b></div>
<div><span>Posiciones</span><b>${v.filas.length}</b></div>
</div>
<h2>Distribución por ${{ clase: "clase de activo", subclase: "tipo", region: "región", posicion: "posición" }[st.agrupar] || "clase"}</h2>
<div class="rueda">${img ? `<img src="${img}" alt="">` : "<div></div>"}<ul class="ley">${gs.map((g) => `<li><i style="background:${g.color}"></i><span>${esc(g.nombre)}</span><b class="r">${peso(g.peso)}</b><span class="r">${eur(g.valor)}</span></li>`).join("")}</ul></div>
<h2>Posiciones</h2>
<table><thead><tr><th>Activo</th><th class="r">Cantidad</th><th class="r">Precio compra</th><th class="r">Precio actual</th><th class="r">Valor</th><th class="r">Peso</th><th class="r">Ganancia / pérdida</th></tr></thead><tbody>
${filas.map((f) => `<tr><td><b>${esc(f.p.nombre)}</b>${f.p.ticker ? ` <small>${esc(f.p.ticker)}</small>` : ""}<br><small>${esc([f.claseNombre, f.subNombre, f.p.region, f.p.sector].filter(Boolean).join(" · "))}</small></td>
<td class="r">${nf(f.p.cantidad < 10 ? 4 : 2).format(f.p.cantidad)}</td><td class="r">${nf(2).format(f.p.precio)} ${esc(f.p.divisa)}</td>
<td class="r">${ok(f.precioActual) ? nf(2).format(f.precioActual) : "—"} ${esc(f.p.divisa)}<br><small>${esc(f.q.fuente)}</small></td>
<td class="r">${eur(f.valor)}</td><td class="r">${peso(f.peso)}</td><td class="r ${pl(f.gp)}">${eur(f.gp)}<br><small>${pct(f.gpPct)}</small></td></tr>`).join("")}
</tbody></table>
${movs.length ? `<h2>Ventas y traspasos de ${anio}</h2><table><thead><tr><th>Fecha</th><th>Operación</th><th>Activo</th><th class="r">Importe</th><th class="r">Ganancia / pérdida</th></tr></thead><tbody>
${movs.map((m) => `<tr><td>${new Date(`${m.fecha}T12:00:00`).toLocaleDateString("es-ES")}</td><td>${m.tipo === "traspaso" ? `Traspaso → ${esc(m.destino)}` : "Venta"}</td><td>${esc(m.nombre)}</td><td class="r">${eur(m.importeEur, 2)}</td><td class="r ${pl(m.gpEur)}">${eur(m.gpEur, 2)} <small>${pct(m.gpPct)}</small></td></tr>`).join("")}</tbody></table>` : ""}
<footer>Valores en euros al cambio del día. Herramienta de estudio, no asesoramiento financiero.</footer>
<script>window.onload = () => setTimeout(() => window.print(), 300);<\/script>
</body></html>`;
    const w = window.open("", "_blank");
    if (!w) { $("#ca-estado-precios").textContent = "El navegador ha bloqueado la ventana del PDF. Permite las ventanas emergentes para esta web."; return; }
    w.document.open();
    w.document.write(html);
    w.document.close();
  }

  // ------------------------------------------------------------ eventos
  $("#ca-anadir").addEventListener("click", () => abrirFormulario(null));
  FILTROS.forEach(([sel]) => $(sel).addEventListener("change", (e) => { st.filtro[sel] = e.target.value; pintar(); }));
  $("#ca-f-texto").addEventListener("input", (e) => { st.filtro.texto = e.target.value; pintar(); });
  $("#ca-f-limpiar").addEventListener("click", () => { st.filtro = {}; $("#ca-f-texto").value = ""; pintar(); });
  $("#ca-refrescar").addEventListener("click", () => actualizarPrecios(true));
  $("#ca-pdf").addEventListener("click", async () => { await cargarConfig(); exportarPDF(); });
  $("#ca-agrupar").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-por]");
    if (!b) return;
    st.agrupar = b.dataset.por;
    document.querySelectorAll("#ca-agrupar .seg__btn").forEach((x) => x.classList.toggle("is-active", x === b));
    pintar();
  });
  $("#ca-exportar").addEventListener("click", () => {
    const datos = { exportado: new Date().toISOString(), posiciones: st.posiciones, movimientos: st.movimientos, ajustes: { ...st.ajustes, clave: "" } };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" }));
    a.download = `cartera-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#ca-importar").addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!Array.isArray(d.posiciones)) throw new Error();
      st.posiciones = d.posiciones;
      if (d.ajustes) { st.ajustes = { ...st.ajustes, ...d.ajustes, clave: st.ajustes.clave }; guardarLS(CLAVES.aj, st.ajustes); ponerAjustes(); }
      if (Array.isArray(d.movimientos)) { st.movimientos = d.movimientos; guardarLS(CLAVES.mov, st.movimientos); }
      guardarPosiciones();
      actualizarPrecios(true);
    } catch (e) { $("#ca-estado-precios").textContent = "El fichero no tiene el formato de la cartera."; }
    ev.target.value = "";
  });

  // refresco automático cada minuto mientras la cartera está a la vista
  function programar(activo) {
    clearInterval(st.timer);
    if (activo) st.timer = setInterval(() => { if (!document.hidden) actualizarPrecios(); }, 60000);
  }
  document.addEventListener("estudio:modulo", async (ev) => {
    const enCartera = ev.detail === "cartera" || ev.detail === "cartera-analisis";
    if (enCartera) {
      await cargarConfig();
      pintar();
      if (!st.ultimaAct || Date.now() - st.ultimaAct > 30000) actualizarPrecios();
    }
    programar(ev.detail === "cartera");
  });

  window.EstudioCartera = {
    cargar: cargarConfig, valorar, actualizarPrecios,
    cfg: () => st.cfg, ajustes: () => st.ajustes, posiciones: () => st.posiciones,
    ultimoCambio: () => leerLS(CLAVES.cambio, null), clase, subclase, movimientos: () => st.movimientos,
  };
})();
