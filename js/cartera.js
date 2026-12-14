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
  const CLAVES = { pos: "estudio.cartera.posiciones.v1", aj: "estudio.cartera.ajustes.v1", cambio: "estudio.cartera.cambio" };
  const PALETA = ["#1D7EC4", "#233B97", "#1D1B77", "#310859", "#7FB8E3", "#5B6FC4", "#8C6BB1", "#C9A227", "#2BB3A3", "#9AA3D8", "#B57EDC", "#33003A"];
  const CRIPTO_ID = { BTC: "bitcoin", ETH: "ethereum", SOL: "solana", ADA: "cardano", XRP: "ripple", DOT: "polkadot", BNB: "binancecoin", DOGE: "dogecoin", USDT: "tether", USDC: "usd-coin", AVAX: "avalanche-2", LINK: "chainlink", LTC: "litecoin" };

  const st = { cfg: null, posiciones: [], ajustes: {}, precios: {}, fx: { EUR: 1 }, fxFuente: "", agrupar: "clase", grafico: null, editando: null, sel: {}, ultimaAct: null, timer: null };

  // ------------------------------------------------------------ almacenamiento
  const leerLS = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch (e) { return def; } };
  const guardarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } };
  function guardarPosiciones() {
    guardarLS(CLAVES.pos, st.posiciones);
    guardarLS(CLAVES.cambio, new Date().toISOString());
    document.dispatchEvent(new CustomEvent("estudio:cartera-cambio"));
  }

  async function cargarConfig() {
    if (st.cfg) return st.cfg;
    const r = await fetch("config/cartera.json", { cache: "no-cache" });
    st.cfg = await r.json();
    st.posiciones = leerLS(CLAVES.pos, []);
    st.ajustes = Object.assign({ perfil: "moderado", horizonte: "largo", emergencia: false, clave: "" }, leerLS(CLAVES.aj, {}));
    prepararAjustes();
    prepararFormulario();
    return st.cfg;
  }
  const clase = (id) => st.cfg.clases.find((c) => c.id === id);
  const subclase = (c, id) => (clase(c) ? clase(c).subclases.find((s) => s.id === id) : null);

  // ------------------------------------------------------------ ajustes
  function prepararAjustes() {
    $("#aj-perfil").value = st.ajustes.perfil;
    $("#aj-horizonte").value = st.ajustes.horizonte;
    $("#aj-emergencia").checked = !!st.ajustes.emergencia;
    $("#aj-clave").value = st.ajustes.clave || "";
    resumenAjustes();
    const guardar = () => {
      st.ajustes.perfil = $("#aj-perfil").value;
      st.ajustes.horizonte = $("#aj-horizonte").value;
      st.ajustes.emergencia = $("#aj-emergencia").checked;
      st.ajustes.clave = $("#aj-clave").value.trim();
      guardarLS(CLAVES.aj, st.ajustes);
      guardarLS(CLAVES.cambio, new Date().toISOString());
      resumenAjustes();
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
  }

  function pintarKpis(v) {
    const k = $("#ca-kpis");
    k.replaceChildren();
    const item = (t, val, sub, cls) => { const d = el("div", "ca-kpi"); d.append(el("span", "muted small", t), el("strong", cls || "", val)); if (sub) d.append(el("span", `small ${cls || "muted"}`, sub)); k.append(d); };
    item("Valor de la cartera", eur(v.total), `${st.posiciones.length} posiciones`);
    item("Invertido", eur(v.coste));
    item("Ganancia / pérdida", eur(v.gp), pct(v.gpPct), v.gp >= 0 ? "pos" : "neg");
    item("Hoy", eur(v.hoyEur), pct(v.hoyPct, 2), v.hoyEur >= 0 ? "pos" : "neg");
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
      ctx.font = "12px system-ui, sans-serif";
      ctx.fillText(t.arriba, x, y - 10);
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--ink");
      ctx.font = "700 20px system-ui, sans-serif";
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
      li.append(dot, el("span", "ca-leyenda__nombre", g.nombre), el("span", "ca-leyenda__pct", peso(g.peso)), el("span", "muted small", eur(g.valor)));
      ley.append(li);
    });
    if (!window.Chart) return;
    if (st.grafico) st.grafico.destroy();
    st.grafico = new Chart($("#ca-donut"), {
      type: "doughnut",
      data: { labels: gs.map((g) => g.nombre), datasets: [{ data: gs.map((g) => g.valor), backgroundColor: gs.map((g) => g.color), borderWidth: 2, borderColor: getComputedStyle(document.documentElement).getPropertyValue("--surface") }] },
      options: {
        maintainAspectRatio: false, cutout: "64%", animation: { duration: 300 },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => `${c.label}: ${peso(gs[c.dataIndex].peso)} · ${eur(c.parsed)}` } },
          centro: { arriba: "Total", valor: eur(v.total) },
        },
      },
      plugins: [centroPlugin],
    });
  }

  function pintarTabla(v) {
    const t = $("#ca-tabla");
    t.replaceChildren();
    const h = el("tr");
    ["Activo", "Cantidad", "Precio compra", "Precio actual", "Valor", "Peso", "Ganancia / pérdida", "Hoy"].forEach((x) => h.append(el("th", null, x)));
    const thead = el("thead");
    thead.append(h);
    const tb = el("tbody");
    if (!v.filas.length) { const tr = el("tr"); const td = el("td", "muted", "Todavía no hay posiciones."); td.colSpan = 8; tr.append(td); tb.append(tr); }
    [...v.filas].sort((a, b) => (b.valor || 0) - (a.valor || 0)).forEach((f) => {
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
      tr.addEventListener("click", () => abrirFormulario(f.p));
      tb.append(tr);
    });
    t.append(thead, tb);
  }

  // ------------------------------------------------------------ formulario de posición
  function chips(cont, opciones, clave, alElegir, permitirVacio) {
    const c = $(cont);
    c.replaceChildren();
    opciones.forEach((o) => {
      const val = typeof o === "string" ? o : o.id, txt = typeof o === "string" ? o : o.nombre;
      const b = el("button", "chip-op", txt);
      b.type = "button";
      b.dataset.val = val;
      if (st.sel[clave] === val) b.classList.add("is-active");
      b.addEventListener("click", () => {
        st.sel[clave] = permitirVacio && st.sel[clave] === val ? "" : val;
        c.querySelectorAll(".chip-op").forEach((x) => x.classList.toggle("is-active", x.dataset.val === st.sel[clave]));
        if (alElegir) alElegir(val);
      });
      c.append(b);
    });
  }

  function prepararFormulario() {
    const sel = $("#pos-form select[name=divisa]");
    st.cfg.divisas.forEach((d) => sel.append(new Option(d, d)));
    $("#pos-form select[name=fuente]").addEventListener("change", (e) => { $("#pos-l-manual").hidden = e.target.value !== "manual"; });
    $("#pos-cerrar").addEventListener("click", () => $("#pos-dialogo").close());
    $("#pos-cancelar").addEventListener("click", () => $("#pos-dialogo").close());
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
      const f = ev.target.elements;
      const num = (n) => (f[n].value === "" ? null : Number(f[n].value));
      const c = clase(st.sel.clase);
      if (!c) { $("#pos-nota").textContent = "Elige la clase de activo."; return; }
      if (!st.sel.subclase) { $("#pos-nota").textContent = "Elige el tipo."; return; }
      const fijo = !!c.precio_fijo;
      const pos = {
        id: st.editando || Date.now().toString(36),
        nombre: f.nombre.value.trim(),
        ticker: f.ticker.value.trim().toUpperCase(),
        clase: c.id, subclase: st.sel.subclase,
        region: st.sel.region || "", sector: st.sel.sector || "", estilo: st.sel.estilo || "", plazo: st.sel.plazo || "", direccion: st.sel.direccion || "",
        cantidad: num("cantidad"), precio: fijo ? 1 : num("precio"), divisa: f.divisa.value,
        fecha: f.fecha.value || null, comisiones: num("comisiones") || 0,
        apalancamiento: c.id === "derivados" ? (num("apalancamiento") || 1) : 1,
        fuente: fijo ? "fijo" : f.fuente.value, precio_manual: num("precio_manual"),
        fecha_manual: f.fuente.value === "manual" ? new Date().toISOString() : null,
      };
      if (!pos.nombre || !ok(pos.cantidad) || !ok(pos.precio)) { $("#pos-nota").textContent = "Faltan el nombre, la cantidad o el precio."; return; }
      const i = st.posiciones.findIndex((p) => p.id === pos.id);
      if (i >= 0) st.posiciones[i] = pos; else st.posiciones.push(pos);
      guardarPosiciones();
      $("#pos-dialogo").close();
      actualizarPrecios();
    });
  }

  function pintarPasos() {
    const c = clase(st.sel.clase);
    const fijo = c && c.precio_fijo;
    chips("#pos-subclases", c ? c.subclases : [], "subclase", null);
    $("#pos-bloque-sub").hidden = !c;
    $("#pos-bloque-region").hidden = !(c && c.regiones);
    $("#pos-bloque-sector").hidden = !(c && c.sectores);
    $("#pos-bloque-estilo").hidden = !(c && c.estilos);
    $("#pos-bloque-plazo").hidden = !(c && c.plazos);
    $("#pos-bloque-dir").hidden = !(c && c.direccion);
    $("#pos-l-apal").hidden = !(c && c.id === "derivados");
    chips("#pos-regiones", st.cfg.regiones, "region", null, true);
    chips("#pos-sectores", st.cfg.sectores, "sector", null, true);
    chips("#pos-estilos", st.cfg.estilos, "estilo", null, true);
    chips("#pos-plazos", c && c.plazos ? c.plazos : [], "plazo", null, true);
    chips("#pos-direcciones", ["Largo (compra)", "Corto (venta)"], "direccion", null, true);
    const f = $("#pos-form").elements;
    $("#pos-l-precio").hidden = !!fijo;
    f.precio.required = !fijo;
    $("#pos-l-cantidad").firstChild.textContent = fijo ? "Importe" : "Cantidad";
    $("#pos-l-ticker").hidden = !!fijo;
    f.fuente.parentElement.hidden = !!fijo;
    $("#pos-nota").textContent = c && c.cripto ? "Cripto: precio al momento sin clave (Binance o CoinGecko). Escribe el símbolo: BTC, ETH…"
      : fijo ? "Liquidez: indica el importe; su valor no cambia con el mercado."
      : "Acciones y ETFs de EE. UU. (sin sufijo) se actualizan al momento con tu clave de Finnhub. Los europeos (IWDA.AS, SAN.MC…) usan el cierre de la web si están en Técnico; si no, elige «Lo introduzco yo».";
  }

  async function abrirFormulario(p) {
    await cargarConfig();
    st.editando = p ? p.id : null;
    st.sel = p ? { clase: p.clase, subclase: p.subclase, region: p.region, sector: p.sector, estilo: p.estilo, plazo: p.plazo, direccion: p.direccion } : {};
    const f = $("#pos-form");
    f.reset();
    chips("#pos-clases", st.cfg.clases, "clase", () => { st.sel.subclase = ""; pintarPasos(); });
    pintarPasos();
    if (p) {
      ["nombre", "ticker", "cantidad", "precio", "divisa", "fecha", "comisiones", "apalancamiento", "precio_manual"].forEach((k) => { if (p[k] != null) f.elements[k].value = p[k]; });
      f.elements.fuente.value = p.fuente === "manual" ? "manual" : "auto";
    } else { f.elements.divisa.value = "EUR"; f.elements.fuente.value = "auto"; }
    $("#pos-l-manual").hidden = f.elements.fuente.value !== "manual";
    $("#pos-titulo").textContent = p ? "Editar posición" : "Añadir posición";
    const borrar = $("#pos-borrar");
    borrar.hidden = !p;
    borrar.dataset.confirmar = "";
    borrar.textContent = "Borrar posición";
    $("#pos-dialogo").showModal();
  }

  // ------------------------------------------------------------ eventos
  $("#ca-anadir").addEventListener("click", () => abrirFormulario(null));
  $("#ca-refrescar").addEventListener("click", () => actualizarPrecios(true));
  $("#ca-agrupar").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-por]");
    if (!b) return;
    st.agrupar = b.dataset.por;
    document.querySelectorAll("#ca-agrupar .seg__btn").forEach((x) => x.classList.toggle("is-active", x === b));
    pintar();
  });
  $("#ca-exportar").addEventListener("click", () => {
    const datos = { exportado: new Date().toISOString(), posiciones: st.posiciones, ajustes: { ...st.ajustes, clave: "" } };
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
      if (d.ajustes) { st.ajustes = { ...st.ajustes, ...d.ajustes, clave: st.ajustes.clave }; guardarLS(CLAVES.aj, st.ajustes); prepararAjustes(); }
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
    ultimoCambio: () => leerLS(CLAVES.cambio, null), clase, subclase,
  };
})();
