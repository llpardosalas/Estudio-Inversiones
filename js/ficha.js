/* Estudio · Inversiones — Ficha de un activo: todo lo de un activo en un solo sitio.
   Pestañas: Gráfico (js/tecnico.js), Datos (cuentas de js/empresas.js en acciones; datos de mercado en el resto),
   Noticias (data/noticias/empresas.json) y Mis análisis (análisis guardados de ese activo).
   «+ Nuevo análisis» abre el editor con el activo elegido, un resumen automático y la imagen del gráfico. */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ok = (x) => typeof x === "number" && isFinite(x);
  const nf = (d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
  const pctS = (x, d = 1) => (ok(x) ? `${x > 0 ? "+" : ""}${nf(d).format(x)} %` : "—");
  const GRUPOS = { indices: "Índice", etf: "ETF", cripto: "Criptomoneda", acciones: "Acción" };
  const st = { id: null, pestana: "grafico", activo: null };

  const tec = () => window.EstudioTecnico;
  const analisisDe = (id) => (window.EstudioAnalisis ? window.EstudioAnalisis.leer() : []).filter((x) => x.activo === `tec:${id}`);
  const precioTxt = (a) => (ok(a.precio) ? `${nf(a.precio < 10 ? 3 : 2).format(a.precio)}${a.moneda && a.moneda !== "pts" ? ` ${a.moneda === "EUR" ? "€" : a.moneda === "USD" ? "$" : a.moneda}` : ""}` : "—");

  // ------------------------------------------------------------ abrir
  async function abrir(id, pestana = "grafico") {
    await tec().cargar();
    const a = tec().datos() && tec().datos().activos.find((x) => x.id === id);
    if (!a) return;
    const mostrar = () => {
      st.id = id;
      st.activo = a;
      document.querySelectorAll("main > section[id^=modulo-]").forEach((s) => (s.hidden = s.id !== "modulo-activo"));
      $("#modulos").dataset.grupo = "estudio";
      document.querySelectorAll("#grupos .tab").forEach((x) => x.classList.toggle("is-active", x.dataset.grupo === "estudio"));
      document.querySelectorAll("#modulos .subtab").forEach((x) => x.classList.toggle("is-active", x.dataset.modulo === "tecnico"));
      history.replaceState(null, "", `#activo-${id}`);
      cabecera(a);
      window.scrollTo(0, 0);
      document.dispatchEvent(new CustomEvent("estudio:modulo", { detail: "activo" }));
      ponerPestana(pestana, true);
    };
    const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (document.startViewTransition && !reducir && $("#modulo-activo").hidden) document.startViewTransition(mostrar);
    else mostrar();
  }

  function cabecera(a) {
    $("#tec-titulo").textContent = a.nombre;
    $("#tec-sub").textContent = [GRUPOS[a.grupo] || a.grupo, a.ticker, a.sector, a.fecha ? `cierre del ${new Date(`${a.fecha}T12:00:00`).toLocaleDateString("es-ES")}` : null].filter(Boolean).join(" · ");
    $("#fi-precio").textContent = precioTxt(a);
    const v = $("#fi-var");
    v.textContent = ok(a.var_1d) ? `${pctS(a.var_1d, 2)} hoy` : "";
    v.className = ok(a.var_1d) ? (a.var_1d >= 0 ? "pos" : "neg") : "muted";
    const chips = $("#fi-chips");
    chips.replaceChildren();
    const chip = (txt, cls) => chips.append(el("span", `fi-chip ${cls || ""}`, txt));
    if (a.tendencia) chip(`Tendencia ${a.tendencia}`, a.tendencia === "alcista" ? "fi-chip--pos" : a.tendencia === "bajista" ? "fi-chip--neg" : "");
    if (ok(a.rsi)) chip(`RSI ${nf(0).format(a.rsi)}${a.rsi < 30 ? " · sobreventa" : a.rsi > 70 ? " · sobrecompra" : ""}`, a.rsi < 30 || a.rsi > 70 ? "fi-chip--aviso" : "");
    if (ok(a.dist_max52)) chip(`${pctS(a.dist_max52)} desde máximos de 52 semanas`);
    if (ok(a.var_ytd)) chip(`${pctS(a.var_ytd)} en el año`, a.var_ytd >= 0 ? "fi-chip--pos" : "fi-chip--neg");
    // peso en la cartera, si la tienes
    if (window.EstudioCartera) {
      window.EstudioCartera.cargar().then(() => {
        if (st.id !== a.id) return;
        const v2 = window.EstudioCartera.valorar();
        const t = (a.ticker || "").toUpperCase();
        const filas = v2.filas.filter((f) => { const pt = (f.p.ticker || "").toUpperCase(); return pt && (pt === t || `${pt.replace(/[-/](EUR|USD|USDT)$/, "")}-EUR` === t); });
        const peso = filas.reduce((s, f) => s + (ok(f.peso) ? f.peso : 0), 0);
        if (filas.length) chip(`En tu cartera: ${nf(1).format(peso * 100)} %`, "fi-chip--azul");
      }).catch(() => { /* sin cartera */ });
    }
    const n = analisisDe(a.id).length;
    $('#fi-pestanas [data-pestana="analisis"]').textContent = n ? `Mis análisis (${n})` : "Mis análisis";
  }

  // ------------------------------------------------------------ pestañas
  function ponerPestana(p, forzar) {
    if (p === st.pestana && !forzar) return;
    st.pestana = p;
    document.querySelectorAll("#fi-pestanas .seg__btn").forEach((x) => x.classList.toggle("is-active", x.dataset.pestana === p));
    ["grafico", "datos", "noticias", "analisis"].forEach((k) => ($(`#fi-${k}`).hidden = k !== p));
    if (p === "grafico") requestAnimationFrame(() => tec().abrir(st.id));
    else tec().cerrar();
    if (p === "datos") pintarDatos();
    if (p === "noticias") pintarNoticias();
    if (p === "analisis") pintarAnalisis();
  }

  async function pintarDatos() {
    const c = $("#fi-datos");
    const a = st.activo;
    c.replaceChildren();
    if (a.grupo === "acciones" && window.EstudioEmpresas) {
      const caja = el("article", "card");
      caja.append(el("p", "muted", "Cargando las cuentas…"));
      c.append(caja);
      await window.EstudioEmpresas.cargar();
      if (st.id !== a.id) return;
      if (window.EstudioEmpresas.pintar(a.id, caja)) return;
      caja.replaceChildren(el("p", "muted", "Todavía no hay cuentas anuales de esta empresa. Se descargan en la siguiente actualización."));
    }
    // datos de mercado (para todos; en acciones, además de las cuentas)
    const card = el("article", "card");
    card.append(el("h2", "card__title", a.grupo === "acciones" ? "Datos de mercado" : "Datos del activo"));
    const tiles = el("div", "fi-datos");
    const tile = (k, v, cls) => { const d = el("div", "fi-dato"); d.append(el("span", "muted small", k), el("strong", cls || "", v)); tiles.append(d); };
    const signo = (x) => (ok(x) ? (x >= 0 ? "pos" : "neg") : "");
    tile("Precio", precioTxt(a));
    tile("Hoy", pctS(a.var_1d, 2), signo(a.var_1d));
    tile("1 mes", pctS(a.var_1m), signo(a.var_1m));
    tile("En el año", pctS(a.var_ytd), signo(a.var_ytd));
    tile("12 meses", pctS(a.var_1a), signo(a.var_1a));
    tile("Desde máximos de 52 semanas", pctS(a.dist_max52), signo(a.dist_max52));
    tile("Media de 50 sesiones", ok(a.sma50) ? nf(2).format(a.sma50) : "—");
    tile("Media de 200 sesiones", ok(a.sma200) ? nf(2).format(a.sma200) : "—");
    tile("RSI (14)", ok(a.rsi) ? nf(0).format(a.rsi) : "—");
    tile("Tendencia", a.tendencia || "—", a.tendencia === "alcista" ? "pos" : a.tendencia === "bajista" ? "neg" : "");
    card.append(tiles);
    if ((a.senales || []).length) {
      card.append(el("h4", "emp-h4", "Señales técnicas"));
      const ul = el("ul", "fi-senales");
      a.senales.forEach((s) => ul.append(el("li", null, s)));
      card.append(ul);
    }
    if (a.grupo === "cripto") card.append(el("p", "muted small", "Las criptomonedas no tienen cuentas anuales: aquí van sus datos de mercado. La capitalización y los datos de la red no están en las fuentes actuales."));
    if (a.grupo === "etf" || a.grupo === "indices") card.append(el("p", "muted small", "Un índice o un ETF no tiene cuentas propias: aquí van sus datos de mercado."));
    c.append(card);
  }

  async function pintarNoticias() {
    const c = $("#fi-noticias");
    const id = st.id;
    c.replaceChildren(el("h2", "card__title", `Noticias de ${st.activo.nombre}`), el("p", "muted", "Cargando…"));
    const d = window.EstudioNoticias ? await window.EstudioNoticias.deActivo(id) : null;
    if (st.id !== id) return;
    c.replaceChildren(el("h2", "card__title", `Noticias de ${st.activo.nombre}`));
    if (!d || !d.noticias || !d.noticias.length) {
      c.append(el("p", "muted", d && d.error ? `No se pudieron leer sus noticias (${d.error}).` : "Sin titulares en los últimos 7 días. Las noticias de este activo aparecen en la siguiente actualización (cada 3 horas)."));
      return;
    }
    c.append(window.EstudioNoticias.listaNoticias(d.noticias));
    c.append(el("p", "muted small", "Titulares de los últimos 7 días (Yahoo Finance y Google News), primero los que lo nombran. La noticia se lee en el medio original."));
  }

  function pintarAnalisis() {
    const c = $("#fi-analisis");
    const lista = analisisDe(st.id).sort((a, b) => (b.creado || "").localeCompare(a.creado || ""));
    c.replaceChildren(el("h2", "card__title", `Tus análisis de ${st.activo.nombre}`));
    if (!lista.length) {
      c.append(el("p", "muted", `Aún no has analizado ${st.activo.nombre}. Pulsa «+ Nuevo análisis»: se abrirá con el activo, un resumen de la situación y la imagen del gráfico.`));
      return;
    }
    const ul = el("ul", "ini-lista");
    lista.forEach((x) => {
      const li = el("li", "ini-fila");
      li.tabIndex = 0;
      const izq = el("div");
      izq.append(el("strong", null, x.titulo || "Sin título"), el("div", "muted small", [x.creado ? new Date(`${x.creado}T12:00:00`).toLocaleDateString("es-ES") : null, x.confianza ? `confianza ${x.confianza} %` : null, x.prediccion].filter(Boolean).join(" · ")));
      const estado = x.resultado === "acertada" ? ["Acertado", "fi-chip--pos"] : x.resultado === "fallada" ? ["Fallado", "fi-chip--neg"] : x.resultado ? ["Parcial", "fi-chip--aviso"] : ["Pendiente", ""];
      li.append(izq, el("span", `fi-chip ${estado[1]}`, estado[0]));
      const ir = () => window.EstudioAnalisis.editar(x.id);
      li.addEventListener("click", ir);
      li.addEventListener("keydown", (e) => { if (e.key === "Enter") ir(); });
      ul.append(li);
    });
    c.append(ul);
  }

  // ------------------------------------------------------------ nuevo análisis ya preparado
  async function nuevoAnalisis(id) {
    id = id || st.id;
    const a = tec().datos().activos.find((x) => x.id === id);
    const img = id === st.id ? tec().captura() : null;
    await window.EstudioAnalisis.nuevo(`tec:${id}`);
    const ta = document.querySelector('#an-form textarea[name="contexto"]');
    if (!ta || !a || ta.value) return;
    const m = window.Estudio && window.Estudio.datos;
    const reg = m && m.regimen && m.regimen.US;
    const rec = m && m.recesion_us;
    const partes = [
      `Precio: ${precioTxt(a)} (${a.fecha ? new Date(`${a.fecha}T12:00:00`).toLocaleDateString("es-ES") : "último cierre"}).`,
      a.tendencia ? `Tendencia ${a.tendencia}${ok(a.rsi) ? `, RSI ${nf(0).format(a.rsi)}` : ""}${ok(a.dist_max52) ? `, ${pctS(a.dist_max52)} desde máximos de 52 semanas` : ""}.` : null,
      ok(a.var_ytd) ? `En el año: ${pctS(a.var_ytd)}; en 12 meses: ${pctS(a.var_1a)}.` : null,
      reg && reg.disponible ? `Entorno macro (EE. UU.): ${reg.cuadrante.toLowerCase()}.` : null,
      rec ? `Riesgo de recesión: ${rec.puntos}/6 (${rec.nivel}).` : null,
    ].filter(Boolean);
    const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
    ta.value = `<p><i>Resumen automático:</i> ${esc(partes.join(" "))}</p>${img ? `<img src="${img}"><br>` : ""}<p></p>`;
    if (window.EstudioEditor) window.EstudioEditor.refrescarTodo(document.getElementById("an-form"));
    const tit = document.querySelector('#an-form input[name="titulo"]');
    if (tit && !tit.value) tit.value = `${a.nombre}: `;
  }

  // ------------------------------------------------------------ eventos
  $("#fi-pestanas").addEventListener("click", (e) => { const b = e.target.closest("[data-pestana]"); if (b) ponerPestana(b.dataset.pestana); });
  $("#fi-volver").addEventListener("click", () => document.querySelector('#modulos [data-modulo="tecnico"]').click());
  $("#fi-nuevo").addEventListener("click", () => nuevoAnalisis());
  // Activos: vistas Cotizaciones / Cuentas de empresas
  $("#act-vistas").addEventListener("click", (e) => {
    const b = e.target.closest("[data-vista]");
    if (!b) return;
    document.querySelectorAll("#act-vistas .seg__btn").forEach((x) => x.classList.toggle("is-active", x === b));
    $("#act-cotizaciones").hidden = b.dataset.vista !== "cotizaciones";
    $("#act-cuentas").hidden = b.dataset.vista !== "cuentas";
    if (b.dataset.vista === "cuentas" && window.EstudioEmpresas) window.EstudioEmpresas.cargar();
  });
  // al salir de la ficha se libera el gráfico
  document.addEventListener("estudio:modulo", (e) => { if (e.detail !== "activo" && st.id) { tec().cerrar(); st.pestana = null; } });
  // enlaces directos: #activo-btc y el antiguo #fundamental (al abrir la página o al cambiar el enlace)
  function seguirEnlace(alCargar) {
    const h = location.hash;
    if (h.startsWith("#activo-")) { const id = decodeURIComponent(h.slice(8)); if (id !== st.id || $("#modulo-activo").hidden) abrir(id); }
    else if (h === "#fundamental") {
      if (!alCargar) document.querySelector('#modulos [data-modulo="tecnico"]').click();
      setTimeout(() => { const b = document.querySelector('#act-vistas [data-vista="cuentas"]'); if (b) b.click(); }, alCargar ? 0 : 400);
    }
  }
  window.addEventListener("DOMContentLoaded", () => seguirEnlace(true));
  window.addEventListener("hashchange", () => seguirEnlace(false));

  window.EstudioFicha = { abrir, nuevoAnalisis, pestana: ponerPestana, actual: () => st.id };
})();
