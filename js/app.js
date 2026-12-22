/* Estudio · Inversiones — módulo Macro */
(function () {
  "use strict";

  const BLOQUES = {
    1: "Ciclo y crecimiento",
    2: "Mercado laboral",
    3: "Inflación",
    4: "Política monetaria y liquidez",
    5: "Tipos y curva",
    6: "Crédito, riesgo y condiciones financieras",
    7: "Divisas, materias primas y mercados",
  };
  const REGIONES = { US: "EE. UU.", EA: "Europa (zona euro)", GLOBAL: "Mundo" };
  const COLORES = {
    verde: getVar("--verde"), amarillo: getVar("--amarillo"), rojo: getVar("--rojo"),
    accent: getVar("--accent"), muted: getVar("--muted"), line: getVar("--line"), ink: getVar("--ink"),
  };

  const estado = { datos: null, region: "US", porId: {}, detalle: null, anios: 10, comparar: "", recesiones: null };
  window.Estudio = estado; // lo usa analisis.js

  function getVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  // ------------------------------------------------------------ formato
  const nf = (dec) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  function decimales(v) { const a = Math.abs(v); return a < 10 ? 2 : a < 1000 ? 1 : 0; }
  function fmtValor(s, v) {
    if (v == null || isNaN(v)) return "—";
    if (s.unidad === "millones USD") return nf(2).format(v / 1e6);
    return nf(decimales(v)).format(v);
  }
  function fmtUnidad(s) {
    const u = s.unidad || "";
    if (u === "millones USD") return "bill. USD";
    if (u === "% interanual" || u === "%") return "%";
    return u;
  }
  function fmtFecha(iso, frecuencia) {
    if (!iso) return "";
    const d = new Date(iso + "T00:00:00");
    if (frecuencia === "mensual") return d.toLocaleDateString("es-ES", { month: "short", year: "numeric" });
    if (frecuencia === "trimestral") return `T${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
    return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
  }
  const flechas = { sube: "↑", baja: "↓", plana: "→" };

  // ------------------------------------------------------------ carga
  async function cargar() {
    try {
      const r = await fetch("data/macro/latest.json", { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status);
      estado.datos = await r.json();
    } catch (e) {
      sinDatos();
      return;
    }
    estado.datos.series.forEach((s) => (estado.porId[s.id] = s));
    pintarEstado();
    pintarTodo();
    document.dispatchEvent(new CustomEvent("estudio:datos"));
  }

  function sinDatos() {
    $("#estado").textContent = "Sin datos todavía";
    const a = $("#aviso");
    a.hidden = false;
    a.replaceChildren();
    a.append(
      el("strong", null, "Todavía no hay datos. "),
      document.createTextNode("Se generan con la tarea diaria de GitHub. Comprueba que la clave FRED_API_KEY está guardada en el repositorio (Settings → Secrets and variables → Actions) y lanza la tarea a mano desde la pestaña Actions → «Actualizar datos y publicar» → Run workflow.")
    );
  }

  function pintarEstado() {
    const d = estado.datos;
    const f = new Date(d.actualizado);
    const fecha = f.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
    $("#estado").textContent = `Datos a ${fecha} · ${d.ok}/${d.total} series OK`;
    const box = $("#errores");
    box.replaceChildren();
    if (!d.errores.length) { box.hidden = true; return; }
    box.append(el("strong", null, `${d.errores.length} series con problemas`));
    const ul = el("ul");
    d.errores.forEach((e) => {
      const txt = e.estado === "antiguo" ? "muestra el último dato guardado" : e.estado === "desfasada" ? "datos antiguos" : "sin datos";
      ul.append(el("li", null, `${e.nombre} (${e.id}): ${txt}. ${e.error || ""}`));
    });
    box.append(ul);
    box.hidden = true; // se abre al pulsar el estado
  }

  $("#estado").addEventListener("click", () => {
    const box = $("#errores");
    if (box.childElementCount) box.hidden = !box.hidden;
  });

  // ------------------------------------------------------------ región
  $("#regiones").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-region]");
    if (!b) return;
    estado.region = b.dataset.region;
    document.querySelectorAll("#regiones .seg__btn").forEach((x) => x.classList.toggle("is-active", x === b));
    if (estado.datos) pintarTodo();
  });

  function visibles() {
    return estado.datos.series.filter((s) => !s.oculta && s.region === estado.region);
  }

  function pintarTodo() {
    pintarRegimen();
    pintarRecesion();
    pintarCambios();
    pintarBloques();
  }

  // ------------------------------------------------------------ régimen
  let chartRegimen = null;
  const cuadrantesPlugin = {
    id: "cuadrantes",
    beforeDraw(chart) {
      const { ctx, chartArea: a, scales: { x, y } } = chart;
      if (!a) return;
      const cx = Math.min(Math.max(x.getPixelForValue(0), a.left), a.right);
      const cy = Math.min(Math.max(y.getPixelForValue(0), a.top), a.bottom);
      const zonas = [
        [a.left, a.top, cx - a.left, cy - a.top, "rgba(214,69,69,.07)", "Estanflación", "left", "top"],
        [cx, a.top, a.right - cx, cy - a.top, "rgba(214,158,0,.07)", "Reflación", "right", "top"],
        [a.left, cy, cx - a.left, a.bottom - cy, "rgba(47,91,211,.07)", "Desinflación", "left", "bottom"],
        [cx, cy, a.right - cx, a.bottom - cy, "rgba(31,157,85,.08)", "Goldilocks", "right", "bottom"],
      ];
      ctx.save();
      ctx.font = "11px system-ui, sans-serif";
      ctx.fillStyle = COLORES.muted;
      zonas.forEach(([zx, zy, w, h, c, t, ha, va]) => {
        ctx.fillStyle = c; ctx.fillRect(zx, zy, w, h);
        ctx.fillStyle = COLORES.muted;
        ctx.textAlign = ha === "left" ? "left" : "right";
        ctx.textBaseline = va === "top" ? "top" : "bottom";
        ctx.fillText(t, ha === "left" ? zx + 6 : zx + w - 6, va === "top" ? zy + 4 : zy + h - 4);
      });
      ctx.strokeStyle = COLORES.line;
      ctx.beginPath(); ctx.moveTo(cx, a.top); ctx.lineTo(cx, a.bottom); ctx.moveTo(a.left, cy); ctx.lineTo(a.right, cy); ctx.stroke();
      ctx.restore();
    },
  };

  function pintarRegimen() {
    const r = estado.datos.regimen[estado.region];
    $("#regimen-region").textContent = `(${REGIONES[estado.region]})`;
    if (chartRegimen) { chartRegimen.destroy(); chartRegimen = null; }
    $("#regimen-chart").parentElement.hidden = !(r && r.disponible);
    if (!r || !r.disponible) {
      $("#regimen-label").textContent = "No disponible";
      $("#regimen-sub").textContent = r ? r.motivo : "El régimen se calcula por zona: mira EE. UU. o Europa.";
      $("#regimen-ejes").textContent = "";
      return;
    }
    $("#regimen-label").textContent = r.cuadrante;
    const desde = r.hace_3m && r.hace_3m !== r.cuadrante ? ` Hace 3 meses: ${r.hace_3m}.` : "";
    $("#regimen-sub").textContent = `Crecimiento ${r.crecimiento}, inflación ${r.inflacion}.${desde}`;
    $("#regimen-ejes").textContent = `Eje horizontal: ${r.eje_x} (cambio a 3 meses). Eje vertical: ${r.eje_y}. Estela: últimos 12 meses.`;
    const pts = r.estela.map((p) => ({ x: p.x, y: p.y, fecha: p.fecha }));
    const n = pts.length;
    const maxAbs = (k) => Math.max(0.2, ...pts.map((p) => Math.abs(p[k]))) * 1.25;
    chartRegimen = new Chart($("#regimen-chart"), {
      type: "scatter",
      data: {
        datasets: [{
          data: pts,
          showLine: true,
          borderColor: COLORES.muted,
          borderWidth: 1,
          pointRadius: pts.map((_, i) => (i === n - 1 ? 7 : 3)),
          pointBackgroundColor: pts.map((_, i) => (i === n - 1 ? COLORES.accent : `rgba(107,114,128,${0.25 + 0.6 * (i / n)})`)),
          pointBorderWidth: 0,
        }],
      },
      options: {
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => `${fmtFecha(c.raw.fecha, "mensual")}: crec. ${nf(2).format(c.raw.x)}, infl. ${nf(2).format(c.raw.y)}` } },
        },
        scales: {
          x: { min: -maxAbs("x"), max: maxAbs("x"), grid: { display: false }, ticks: { display: false }, title: { display: true, text: "← frena · Crecimiento · acelera →", color: COLORES.muted } },
          y: { min: -maxAbs("y"), max: maxAbs("y"), grid: { display: false }, ticks: { display: false }, title: { display: true, text: "Inflación", color: COLORES.muted } },
        },
      },
      plugins: [cuadrantesPlugin],
    });
  }

  // ------------------------------------------------------------ recesión
  function pintarRecesion() {
    const r = estado.datos.recesion_us;
    $("#recesion-score").textContent = `${r.puntos}/6`;
    const nivel = $("#recesion-nivel");
    nivel.textContent = r.nivel + (r.con_datos < 6 ? ` (${r.con_datos} señales con datos)` : "");
    nivel.className = `nivel nivel--${r.nivel}`;
    const ul = $("#recesion-senales");
    ul.replaceChildren();
    r.senales.forEach((s) => {
      const li = el("li");
      const clase = s.activa === null ? "nodata" : s.activa ? "activa" : "inactiva";
      li.append(el("span", `punto punto--${clase}`), el("span", null, `${s.nombre}${s.activa ? " · activa" : ""}`), el("span", "det", s.detalle));
      ul.append(li);
    });
  }

  // ------------------------------------------------------------ cambios
  function pintarCambios() {
    const ids = new Set(visibles().map((s) => s.id));
    const top = estado.datos.cambios.filter((c) => ids.has(c.id)).slice(0, 6);
    const ul = $("#cambios");
    ul.replaceChildren();
    if (!top.length) { ul.append(el("li", null, "Sin cambios destacables")); return; }
    top.forEach((c) => {
      const s = estado.porId[c.id];
      const li = el("li");
      const dir = c.cambio_z_30d >= 0 ? "sube" : "baja";
      li.append(el("span", dir, dir === "sube" ? "▲ " : "▼ "), document.createTextNode(`${s.nombre} `), el("span", "muted", `${fmtValor(s, s.ultimo.valor)} ${fmtUnidad(s)}`));
      li.title = `Cambio de ${nf(2).format(c.cambio_z_30d)} desviaciones típicas`;
      li.addEventListener("click", () => abrirDetalle(c.id));
      ul.append(li);
    });
  }

  // ------------------------------------------------------------ bloques
  function pintarBloques() {
    const cont = $("#bloques");
    cont.replaceChildren();
    const vs = visibles();
    Object.entries(BLOQUES).forEach(([num, titulo]) => {
      const lista = vs.filter((s) => String(s.bloque) === num);
      if (!lista.length) return;
      const sec = el("section", "bloque");
      sec.id = `bloque-${num}`;
      sec.append(el("h3", "bloque__title", titulo));
      const grid = el("div", "vars");
      lista.forEach((s) => grid.append(tarjeta(s)));
      sec.append(grid);
      cont.append(sec);
    });
    requestAnimationFrame(() => document.querySelectorAll(".var canvas").forEach(dibujarSpark));
  }

  function tarjeta(s) {
    const b = el("button", "var");
    b.type = "button";
    b.id = `var-${s.id}`;
    const head = el("div", "var__head");
    head.append(el("span", "var__name", s.nombre));
    if (s.semaforo) head.append(el("span", `punto punto--${s.semaforo}`));
    b.append(head);
    if (!s.ultimo) {
      b.classList.add("var--error");
      b.append(el("div", "var__value", "—"), el("div", "var__meta", s.error || "Sin datos"));
      b.disabled = true;
      return b;
    }
    const val = el("div", "var__value");
    val.append(document.createTextNode(fmtValor(s, s.ultimo.valor)), el("span", "var__unit", fmtUnidad(s)), el("span", `flecha--${s.tendencia}`, flechas[s.tendencia] || ""));
    b.append(val);
    if (s.ritmo_3m) b.append(el("div", "var__meta", `Ritmo 3m anualizado: ${nf(1).format(s.ritmo_3m.valor)} %`));
    const c = el("canvas");
    c.dataset.id = s.id;
    b.append(c);
    const meta = el("div", "var__meta");
    meta.append(el("span", null, fmtFecha(s.ultimo.fecha, s.frecuencia)), el("span", null, `P${s.percentil_10a} en 10 años${s.estado === "antiguo" || s.estado === "desfasada" ? " · dato antiguo" : ""}`));
    b.append(meta);
    b.addEventListener("click", () => abrirDetalle(s.id));
    return b;
  }

  function dibujarSpark(canvas) {
    const s = estado.porId[canvas.dataset.id];
    const pts = (s && s.spark) || [];
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    if (pts.length < 2) return;
    const vals = pts.map((p) => p[1]);
    const min = Math.min(...vals), max = Math.max(...vals);
    const rango = max - min || 1;
    ctx.strokeStyle = s.semaforo ? COLORES[s.semaforo] : COLORES.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    vals.forEach((v, i) => {
      const x = (i / (vals.length - 1)) * (w - 2) + 1;
      const y = h - 2 - ((v - min) / rango) * (h - 4);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
  }
  window.addEventListener("resize", () => document.querySelectorAll(".var canvas").forEach(dibujarSpark));

  // ------------------------------------------------------------ detalle
  let chartDetalle = null;
  const cacheSeries = {};

  async function cargarSerie(id) {
    if (!cacheSeries[id]) {
      const r = await fetch(`data/macro/${id}.json`, { cache: "no-cache" });
      if (!r.ok) throw new Error("No se pudo cargar la serie");
      cacheSeries[id] = await r.json();
    }
    return cacheSeries[id];
  }

  async function abrirDetalle(id) {
    const s = estado.porId[id];
    estado.detalle = id;
    estado.comparar = "";
    $("#detalle-titulo").textContent = s.nombre;
    const cod = s.codigo || [s.flujo, s.clave].filter(Boolean).join(".") || "calculada";
    $("#detalle-fuente").textContent = `${s.fuente} · ${cod} · ${s.frecuencia}${s.nota ? " · " + s.nota : ""}`;
    $("#detalle-leer").textContent = s.como_leerlo || "";
    const sel = $("#comparar");
    sel.replaceChildren(new Option("—", ""));
    estado.datos.series.filter((x) => x.id !== id && !x.oculta && x.ultimo).forEach((x) => sel.append(new Option(`${x.nombre}`, x.id)));
    const dlg = $("#detalle");
    if (!dlg.open) dlg.showModal();
    await pintarDetalle();
  }

  $("#detalle-cerrar").addEventListener("click", () => $("#detalle").close());
  $("#detalle").addEventListener("click", (e) => { if (e.target.id === "detalle") e.target.close(); });
  $("#periodos").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-anios]");
    if (!b) return;
    estado.anios = Number(b.dataset.anios);
    document.querySelectorAll("#periodos .seg__btn").forEach((x) => x.classList.toggle("is-active", x === b));
    pintarDetalle();
  });
  $("#comparar").addEventListener("change", (e) => { estado.comparar = e.target.value; pintarDetalle(); });

  const recesionesPlugin = {
    id: "recesiones",
    beforeDatasetsDraw(chart) {
      const tramos = chart.options.plugins.recesiones && chart.options.plugins.recesiones.tramos;
      if (!tramos || !tramos.length) return;
      const { ctx, chartArea: a, scales: { x } } = chart;
      ctx.save();
      ctx.fillStyle = "rgba(127,127,127,.15)";
      tramos.forEach(([ini, fin]) => {
        const x1 = Math.max(x.getPixelForValue(ini), a.left), x2 = Math.min(x.getPixelForValue(fin), a.right);
        if (x2 > x1) ctx.fillRect(x1, a.top, x2 - x1, a.bottom - a.top);
      });
      ctx.restore();
    },
  };
  const umbralesPlugin = {
    id: "umbrales",
    afterDatasetsDraw(chart) {
      const lineas = chart.options.plugins.umbrales && chart.options.plugins.umbrales.lineas;
      if (!lineas) return;
      const { ctx, chartArea: a, scales: { y } } = chart;
      ctx.save();
      ctx.setLineDash([4, 4]);
      lineas.forEach(([v, color]) => {
        const py = y.getPixelForValue(v);
        if (py < a.top || py > a.bottom) return;
        ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(a.left, py); ctx.lineTo(a.right, py); ctx.stroke();
      });
      ctx.restore();
    },
  };

  async function tramosRecesion() {
    if (estado.recesiones) return estado.recesiones;
    try {
      const r = await cargarSerie("us_rec");
      const tramos = [];
      let ini = null;
      r.serie.forEach(([f, v]) => {
        if (v >= 1 && ini === null) ini = f;
        if (v < 1 && ini !== null) { tramos.push([ini, f]); ini = null; }
      });
      if (ini) tramos.push([ini, r.serie[r.serie.length - 1][0]]);
      estado.recesiones = tramos;
    } catch (e) { estado.recesiones = []; }
    return estado.recesiones;
  }

  function recortar(serie) {
    if (!estado.anios || !serie.length) return serie;
    const ult = new Date(serie[serie.length - 1][0]);
    ult.setFullYear(ult.getFullYear() - estado.anios);
    const desde = ult.toISOString().slice(0, 10);
    return serie.filter((p) => p[0] >= desde);
  }

  function lineasUmbral(u) {
    if (!u) return null;
    if (u.tipo === "mayor_es_peor") return [[u.verde_max, COLORES.amarillo], [u.rojo_min, COLORES.rojo]];
    if (u.tipo === "menor_es_peor") return [[u.verde_min, COLORES.amarillo], [u.rojo_max, COLORES.rojo]];
    if (u.tipo === "cli") return [[100, COLORES.muted]];
    return null;
  }

  async function pintarDetalle() {
    const id = estado.detalle;
    if (!id) return;
    const s = estado.porId[id];
    let d;
    try { d = await cargarSerie(id); } catch (e) { $("#detalle-pie").textContent = e.message; return; }
    const datasets = [{
      label: s.nombre,
      data: recortar(d.serie).map(([x, y]) => ({ x, y })),
      borderColor: COLORES.accent, backgroundColor: COLORES.accent, borderWidth: 1.6, pointRadius: 0, tension: 0, yAxisID: "y",
    }];
    if (d.serie_3m) {
      datasets.push({
        label: "Ritmo 3m anualizado",
        data: recortar(d.serie_3m).map(([x, y]) => ({ x, y })),
        borderColor: COLORES.muted, borderWidth: 1, borderDash: [3, 3], pointRadius: 0, yAxisID: "y",
      });
    }
    let comp = null;
    if (estado.comparar) {
      try {
        comp = await cargarSerie(estado.comparar);
        const desde = datasets[0].data.length ? datasets[0].data[0].x : "";
        datasets.push({
          label: comp.nombre,
          data: comp.serie.filter((p) => p[0] >= desde).map(([x, y]) => ({ x, y })),
          borderColor: COLORES.amarillo, backgroundColor: COLORES.amarillo, borderWidth: 1.4, pointRadius: 0, yAxisID: "y2",
        });
      } catch (e) { /* se ignora la comparación si falla */ }
    }
    const tramos = await tramosRecesion();
    if (chartDetalle) chartDetalle.destroy();
    chartDetalle = new Chart($("#detalle-chart"), {
      type: "line",
      data: { datasets },
      options: {
        maintainAspectRatio: false,
        animation: false,
        parsing: true,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: datasets.length > 1, labels: { boxWidth: 12 } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${nf(decimales(c.parsed.y)).format(c.parsed.y)}` } },
          recesiones: { tramos },
          umbrales: { lineas: lineasUmbral(s.umbrales) },
        },
        scales: {
          x: { type: "time", time: { tooltipFormat: "dd/MM/yyyy" }, grid: { display: false } },
          y: { position: "left", grid: { color: COLORES.line }, title: { display: true, text: fmtUnidad(s), color: COLORES.muted } },
          y2: { display: !!comp, position: "right", grid: { display: false }, title: { display: !!comp, text: comp ? fmtUnidad(comp) : "", color: COLORES.muted } },
        },
      },
      plugins: [recesionesPlugin, umbralesPlugin],
    });
    const pie = [`Último: ${fmtValor(s, s.ultimo.valor)} ${fmtUnidad(s)} (${fmtFecha(s.ultimo.fecha, s.frecuencia)})`];
    if (s.cambio_3m != null) pie.push(`cambio a 3 meses ${nf(decimales(s.cambio_3m)).format(s.cambio_3m)}`);
    pie.push(`percentil ${s.percentil_10a} y z-score ${nf(2).format(s.zscore_10a)} en 10 años`);
    if (tramos.length) pie.push("zonas grises: recesiones oficiales en EE. UU.");
    if (s.umbrales) pie.push("líneas discontinuas: umbrales del semáforo");
    $("#detalle-pie").textContent = pie.join(" · ");
  }

  // ------------------------------------------------------------ secciones y módulos
  document.addEventListener("estudio:redibujar-macro", () => requestAnimationFrame(() => document.querySelectorAll(".var canvas").forEach(dibujarSpark)));
  const ultimoDeGrupo = { estudio: "inicio", cartera: "cartera" };
  $("#modulos").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-modulo]");
    if (!b || b.disabled) return;
    const grupo = b.dataset.grupo;
    ultimoDeGrupo[grupo] = b.dataset.modulo;
    $("#modulos").dataset.grupo = grupo;
    document.querySelectorAll("#grupos .tab").forEach((x) => x.classList.toggle("is-active", x.dataset.grupo === grupo));
    document.querySelectorAll("#modulos .subtab").forEach((x) => x.classList.toggle("is-active", x === b));
    document.querySelectorAll("main > section[id^=modulo-]").forEach((sec) => (sec.hidden = sec.id !== `modulo-${b.dataset.modulo}`));
    history.replaceState(null, "", `#${b.dataset.modulo}`);
    document.dispatchEvent(new CustomEvent("estudio:modulo", { detail: b.dataset.modulo }));
    if (b.dataset.modulo === "macro") requestAnimationFrame(() => document.querySelectorAll(".var canvas").forEach(dibujarSpark));
    window.scrollTo(0, 0);
  });
  $("#grupos").addEventListener("click", (ev) => {
    const g = ev.target.closest("[data-grupo]");
    if (!g) return;
    const b = document.querySelector(`#modulos [data-modulo="${ultimoDeGrupo[g.dataset.grupo]}"]`);
    if (b) b.click();
  });

  estado.abrirDetalle = abrirDetalle;
  cargar();
  // abre el módulo indicado en la dirección (#tecnico, #fundamental, #analisis) cuando todos los scripts están listos
  window.addEventListener("DOMContentLoaded", () => {
    const h = location.hash.slice(1);
    const inicial = h === "diario" ? "analisis" : h === "fundamental" ? "tecnico" : h === "noticias" ? "macro" : h;
    const b = inicial && inicial !== "inicio" && document.querySelector(`#modulos [data-modulo="${inicial}"]`);
    if (b) b.click();
  });
})();
