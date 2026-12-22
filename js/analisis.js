/* Estudio · Inversiones — Análisis: desarrollo de análisis por activo o del mercado, con hipótesis verificables
   y calibración de la confianza. Se guarda solo en este navegador (localStorage). */
(function () {
  "use strict";

  const CLAVE = "estudio.analisis.v1";
  const CLAVE_ANTIGUA = "estudio.diario.v1";
  const CLAVE_BORRADOR = "estudio.analisis.borrador";
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const SECCIONES = [["contexto", "Contexto"], ["tesis", "Tesis"], ["favor", "Argumentos a favor"], ["riesgos", "Riesgos y qué me haría cambiar de opinión"], ["conclusion", "Conclusión"]];
  const SESGO = { alcista: "Alcista", bajista: "Bajista", neutral: "Neutral" };
  const HORIZONTE = { corto: "Corto plazo", medio: "Medio plazo", largo: "Largo plazo" };
  const st = { filtro: "", texto: "", editando: null, score: { tipo: "" } };
  const copia = (o) => JSON.parse(JSON.stringify(o || {}));
  let memoria = null;

  // ------------------------------------------------------------ almacenamiento
  function leer() {
    if (memoria) return memoria;
    try {
      const actual = JSON.parse(localStorage.getItem(CLAVE));
      if (actual) return (memoria = actual);
      // primera vez: traer las hipótesis del antiguo "Diario"
      const antiguas = JSON.parse(localStorage.getItem(CLAVE_ANTIGUA)) || [];
      memoria = antiguas.map((h) => ({
        id: h.id, creado: h.creada, actualizado: h.creada, titulo: h.texto, activo: h.variable ? `macro:${h.variable}` : "mercado",
        tipo: "Macro", horizonte: "medio", sesgo: "neutral", secciones: {},
        prediccion: h.texto, confianza: h.confianza, revision: h.revision, resultado: h.resultado || null, evaluado: h.evaluada || null,
      }));
      guardar(memoria);
      return memoria;
    } catch (e) { return (memoria = []); }
  }
  // devuelve false si el navegador no tiene espacio (sobre todo por imágenes grandes)
  function guardar(lista) {
    try {
      localStorage.setItem(CLAVE, JSON.stringify(lista));
      memoria = lista;
      return true;
    } catch (e) {
      if (e && (e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014)) return false;
      memoria = lista; // sin almacenamiento disponible: queda en memoria mientras la página esté abierta
      return true;
    }
  }
  const hoy = () => new Date().toISOString().slice(0, 10);
  const fmt = (iso) => (iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "");
  const nf = (d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });

  // ------------------------------------------------------------ activos disponibles
  function tecnico() { return (window.EstudioTecnico && window.EstudioTecnico.datos && window.EstudioTecnico.datos()) || null; }
  function macro() { return (window.Estudio && window.Estudio.datos) || null; }

  function nombreActivo(v) {
    if (!v || v === "mercado") return "Mercado general";
    const [tipo, id] = v.split(":");
    if (tipo === "tec") { const a = tecnico() && tecnico().activos.find((x) => x.id === id); return a ? a.nombre : id; }
    if (tipo === "macro") { const s = window.Estudio && window.Estudio.porId[id]; return s ? s.nombre : id; }
    return v;
  }

  function rellenarActivos(valor) {
    const sel = $("#an-form select[name=activo]");
    sel.replaceChildren(new Option("Mercado general", "mercado"));
    const t = tecnico();
    if (t) {
      Object.entries(t.grupos).forEach(([g, titulo]) => {
        const og = document.createElement("optgroup");
        og.label = titulo;
        t.activos.filter((a) => a.grupo === g).forEach((a) => og.append(new Option(`${a.nombre} (${a.ticker})`, `tec:${a.id}`)));
        sel.append(og);
      });
    }
    const m = macro();
    if (m) {
      const og = document.createElement("optgroup");
      og.label = "Variables macro";
      m.series.filter((s) => !s.oculta).forEach((s) => og.append(new Option(s.nombre, `macro:${s.id}`)));
      sel.append(og);
    }
    if (valor && ![...sel.options].some((o) => o.value === valor)) sel.append(new Option(nombreActivo(valor), valor));
    sel.value = valor || "mercado";
  }

  function precioActual(activo) {
    if (!activo || !activo.startsWith("tec:")) return null;
    const a = tecnico() && tecnico().activos.find((x) => x.id === activo.slice(4));
    return a && a.precio != null ? { valor: a.precio, fecha: a.fecha, moneda: a.moneda } : null;
  }

  // ------------------------------------------------------------ editor
  function abrirEditor(item) {
    st.editando = item ? item.id : null;
    const f = $("#an-form");
    f.reset();
    const borrador = !item ? (() => { try { return JSON.parse(localStorage.getItem(CLAVE_BORRADOR)); } catch (e) { return null; } })() : null;
    const datos = item || borrador || {};
    rellenarActivos(datos.activo);
    ["titulo", "tipo", "horizonte", "sesgo", "prediccion", "revision"].forEach((k) => { if (datos[k] != null) f.elements[k].value = datos[k]; });
    if (datos.confianza) f.elements.confianza.value = String(datos.confianza);
    SECCIONES.forEach(([k]) => { f.elements[k].value = (datos.secciones && datos.secciones[k]) || ""; });
    if (window.EstudioEditor) window.EstudioEditor.refrescarTodo(f);
    st.score = datos.score && datos.score.tipo ? copia(datos.score) : { tipo: "" };
    delete st.score.resultado;
    $("#an-score-tipo").value = st.score.tipo || "";
    $("#an-score-msg").textContent = "";
    pintarScore();
    $("#an-editor-titulo").textContent = item ? "Editar análisis" : "Nuevo análisis";
    $("#an-borrador").textContent = borrador && !item ? "Recuperado el borrador sin guardar" : "";
    $("#an-editor").hidden = false;
    $("#an-editor").scrollIntoView({ behavior: "smooth", block: "start" });
    f.elements.titulo.focus({ preventScroll: true });
  }
  function cerrarEditor() { $("#an-editor").hidden = true; st.editando = null; }

  function leerFormulario() {
    const f = $("#an-form");
    const v = (k) => f.elements[k].value.trim();
    return {
      titulo: v("titulo"), activo: f.elements.activo.value, tipo: v("tipo"), horizonte: v("horizonte"), sesgo: v("sesgo"),
      secciones: Object.fromEntries(SECCIONES.map(([k]) => [k, v(k)])),
      prediccion: v("prediccion"), revision: v("revision") || null, confianza: Number(f.elements.confianza.value),
      score: st.score.tipo && window.EstudioScore && window.EstudioScore.config()
        ? { ...copia(st.score), resultado: resumenScore() } : null,
    };
  }

  // ------------------------------------------------------------ Investment Score dentro del editor
  function resumenScore() {
    const r = window.EstudioScore.calcular(st.score.tipo, st.score);
    return { score: r.score, veredicto: r.veredicto, detalle: r.detalle, tamano: r.tamano, bloques: r.bloques };
  }
  function guardarBorrador() {
    if (st.editando) return;
    try { localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(leerFormulario())); $("#an-borrador").textContent = "Borrador guardado"; } catch (e) { /* nada */ }
  }
  function pintarScore() {
    if (!window.EstudioScore) return;
    window.EstudioScore.pintar($("#an-score"), st.score, guardarBorrador);
    $("#an-score-auto").hidden = !st.score.tipo;
  }
  async function autoScore(soloVacias) {
    if (!st.score.tipo) return;
    const activo = $("#an-form select[name=activo]").value;
    const n = await window.EstudioScore.autorrellenar(st.score, activo, soloVacias);
    const sinActivo = !activo.startsWith("tec:") && st.score.tipo === "rv";
    $("#an-score-msg").textContent = n
      ? `${n} respuestas rellenadas con datos de la web; revísalas.${sinActivo ? " Para las técnicas, elige un activo de la pestaña Técnico." : ""}`
      : sinActivo ? "Para rellenar las preguntas técnicas, elige un activo de la pestaña Técnico." : "No hay datos nuevos que rellenar.";
    pintarScore();
    guardarBorrador();
  }
  $("#an-score-tipo").addEventListener("change", async (e) => {
    const tipo = e.target.value;
    st.score = tipo === st.score.tipo ? st.score : { tipo, filtro: {}, respuestas: {}, datos: {} };
    $("#an-score-msg").textContent = "";
    pintarScore();
    if (tipo) await autoScore(true);
  });
  $("#an-score-auto").addEventListener("click", () => autoScore(false));
  $("#an-form select[name=activo]").addEventListener("change", async (e) => {
    if (!st.score.tipo && e.target.value.startsWith("tec:")) {
      $("#an-score-tipo").value = "rv";
      st.score = { tipo: "rv", filtro: {}, respuestas: {}, datos: {} };
      pintarScore();
    }
    if (st.score.tipo) await autoScore(true);
  });

  // borrador automático mientras escribes un análisis nuevo
  $("#an-form").addEventListener("input", guardarBorrador);

  $("#an-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const datos = leerFormulario();
    const lista = leer();
    const nueva = st.editando
      ? lista.map((x) => (x.id === st.editando ? { ...x, ...datos, actualizado: hoy() } : x))
      : [...lista, { id: Date.now().toString(36), creado: hoy(), actualizado: hoy(), ...datos, precio_inicial: precioActual(datos.activo), resultado: null }];
    if (!st.editando) { try { localStorage.removeItem(CLAVE_BORRADOR); } catch (e) { /* nada */ } }
    if (!guardar(nueva)) {
      $("#an-borrador").textContent = "No se ha podido guardar: el navegador no tiene más espacio. Quita alguna imagen o usa capturas más pequeñas.";
      $("#an-borrador").classList.add("neg");
      return;
    }
    $("#an-borrador").classList.remove("neg");
    cerrarEditor();
    pintar();
  });
  $("#an-cancelar").addEventListener("click", cerrarEditor);
  $("#an-nuevo").addEventListener("click", () => abrirEditor(null));

  // ------------------------------------------------------------ historial
  function estadoDe(x) {
    if (x.resultado) return "cerrado";
    if (x.revision && x.revision <= hoy()) return "pendiente";
    return "curso";
  }

  function pintar() {
    const q = (st.texto || "").toLowerCase();
    const lista = leer()
      .filter((x) => !st.filtro || estadoDe(x) === st.filtro)
      .filter((x) => !q || JSON.stringify([x.titulo, x.secciones, x.prediccion, nombreActivo(x.activo)]).toLowerCase().includes(q))
      // primero los pendientes de evaluar; después, del más reciente al más antiguo
      .sort((a, b) => (estadoDe(b) === "pendiente") - (estadoDe(a) === "pendiente") || ((b.creado || "") > (a.creado || "") ? 1 : -1));
    const ul = $("#an-lista");
    ul.replaceChildren();
    if (!lista.length) ul.append(el("li", "muted", leer().length ? "Ningún análisis con estos filtros." : "Aún no hay análisis. Pulsa «Nuevo análisis» para empezar."));
    lista.forEach((x) => ul.append(tarjeta(x)));
    pintarCalibracion();
  }

  function tarjeta(x) {
    const estado = estadoDe(x);
    const li = el("li", x.resultado || (estado === "pendiente" ? "pendiente" : ""));
    li.id = `an-${x.id}`;
    li.append(el("div", "an__titulo", x.titulo));
    const meta = el("div", "an__meta");
    meta.append(el("span", null, `${nombreActivo(x.activo)} · ${x.tipo} · ${HORIZONTE[x.horizonte] || ""} · ${fmt(x.creado)}`));
    meta.append(el("span", `chip chip--${x.sesgo}`, SESGO[x.sesgo] || x.sesgo));
    if (x.score && x.score.resultado) {
      const r = x.score.resultado;
      const txt = r.veredicto === "INCOMPLETO" ? "Score incompleto" : `Score ${nf(0).format(r.score * 100)} % · ${r.veredicto}`;
      const c = el("span", `sc-veredicto sc-${r.veredicto.toLowerCase().replace(" ", "-")}`, txt);
      c.title = [r.detalle, r.tamano].filter(Boolean).join(" · ");
      meta.append(c);
    }
    // evolución del precio desde el análisis
    const pa = precioActual(x.activo);
    if (x.precio_inicial && pa) {
      const cambio = (pa.valor / x.precio_inicial.valor - 1) * 100;
      const c = el("span", cambio >= 0 ? "pos" : "neg", `${cambio >= 0 ? "+" : ""}${nf(1).format(cambio)} % desde el análisis`);
      c.title = `${nf(2).format(x.precio_inicial.valor)} (${fmt(x.precio_inicial.fecha)}) → ${nf(2).format(pa.valor)} (${fmt(pa.fecha)})`;
      meta.append(c);
    }
    li.append(meta);

    if (x.prediccion) {
      const h = el("div", "an__hipo");
      const partes = [`Hipótesis: ${x.prediccion}`, `confianza ${x.confianza} %`];
      if (x.revision) partes.push(`revisar el ${fmt(x.revision)}`);
      if (x.resultado) partes.push(x.resultado.toUpperCase());
      else if (estado === "pendiente") partes.push("PENDIENTE DE EVALUAR");
      h.textContent = partes.join(" · ");
      li.append(h);
    }

    const conTexto = SECCIONES.filter(([k]) => x.secciones && x.secciones[k]);
    const conScore = x.score && x.score.resultado && x.score.resultado.bloques;
    if (conTexto.length || conScore) {
      const det = el("details");
      det.append(el("summary", null, "Leer el análisis"));
      const cuerpo = el("div", "an__cuerpo");
      if (conScore) {
        const d = el("div");
        d.append(el("h4", null, "Investment Score por bloques"));
        d.append(el("p", null, x.score.resultado.bloques.map((b) => `${b.nombre}: ${b.pct == null ? "—" : nf(0).format(b.pct * 100) + " %"}`).join(" · ")));
        if (x.score.resultado.tamano) d.append(el("p", "muted", x.score.resultado.tamano));
        cuerpo.append(d);
      }
      conTexto.forEach(([k, t]) => {
        const d = el("div");
        const txt = el("div", "an__texto");
        // el HTML ya viene limpio del editor; se vuelve a limpiar por si llega de un fichero importado
        if (window.EstudioEditor) txt.innerHTML = window.EstudioEditor.aHTML(x.secciones[k]);
        else txt.textContent = x.secciones[k];
        d.append(el("h4", null, t), txt);
        cuerpo.append(d);
      });
      det.append(cuerpo);
      li.append(det);
    }

    const botones = el("div", "botones");
    const boton = (txt, fn) => { const b = el("button", "btn", txt); b.type = "button"; b.addEventListener("click", fn); botones.append(b); };
    if (x.prediccion && !x.resultado) {
      boton("✓ Acertada", () => marcar(x.id, "acertada"));
      boton("✗ Fallada", () => marcar(x.id, "fallada"));
      boton("Ambigua", () => marcar(x.id, "ambigua"));
    } else if (x.resultado) boton("Deshacer evaluación", () => marcar(x.id, null));
    boton("Editar", () => abrirEditor(x));
    boton("Exportar PDF", () => exportarPDF(x));
    if (x.activo && x.activo.startsWith("tec:")) boton("Ver ficha del activo", () => window.EstudioFicha && window.EstudioFicha.abrir(x.activo.slice(4)));
    if (x.activo && x.activo.startsWith("macro:") && window.Estudio && window.Estudio.porId[x.activo.slice(6)]) boton("Ver gráfico", () => window.Estudio.abrirDetalle(x.activo.slice(6)));
    let confirmar = null;
    boton("Borrar", (ev) => {
      const b = ev.currentTarget;
      if (!confirmar) { b.textContent = "¿Seguro?"; confirmar = setTimeout(() => { b.textContent = "Borrar"; confirmar = null; }, 3000); return; }
      clearTimeout(confirmar);
      guardar(leer().filter((y) => y.id !== x.id));
      pintar();
    });
    li.append(botones);
    return li;
  }

  // ------------------------------------------------------------ informe en PDF de un análisis
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function exportarPDF(x) {
    const aHTML = (t) => (window.EstudioEditor ? window.EstudioEditor.aHTML(t) : esc(t).replace(/\n/g, "<br>"));
    const r = x.score && x.score.resultado;
    const pa = precioActual(x.activo);
    const cambio = x.precio_inicial && pa ? (pa.valor / x.precio_inicial.valor - 1) * 100 : null;
    const secciones = SECCIONES.filter(([k]) => x.secciones && x.secciones[k])
      .map(([k, t]) => `<section><h2>${esc(t)}</h2><div class="txt">${aHTML(x.secciones[k])}</div></section>`).join("");
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(x.titulo)}</title>
<style>
@page { size: A4; margin: 16mm; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 11pt/1.55 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1a1d2e; margin: 0; }
header { border-bottom: 3px solid #1D1B77; padding-bottom: 8px; margin-bottom: 14px; }
h1 { font-size: 19pt; margin: 0 0 4px; color: #1D1B77; line-height: 1.25; }
.meta { color: #6b7088; font-size: 9.5pt; display: flex; flex-wrap: wrap; gap: 6px 14px; }
.chip { display: inline-block; padding: 1px 9px; border-radius: 999px; font-size: 9pt; font-weight: 600; }
.alcista { background: #e3f4ea; color: #1a8a4a; } .bajista { background: #fbe6e4; color: #c0392b; } .neutral { background: #eceef6; color: #4b5068; }
.cajas { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin: 12px 0; }
.cajas div { border: 1px solid #dfe2ee; border-radius: 6px; padding: 6px 9px; } .cajas span { display: block; color: #6b7088; font-size: 8.5pt; } .cajas b { font-size: 11.5pt; }
h2 { font-size: 12.5pt; color: #233B97; margin: 16px 0 4px; break-after: avoid; }
.txt h3 { font-size: 11.5pt; color: #233B97; margin: 8px 0 2px; } .txt p { margin: 0 0 6px; } .txt ul, .txt ol { margin: 2px 0 6px; padding-left: 20px; }
.txt mark { background: #fff2a8; } .txt img { max-width: 100%; max-height: 120mm; height: auto; display: block; margin: 8px 0; border-radius: 4px; break-inside: avoid; }
.hipo { border-left: 4px solid #1D7EC4; background: #f2f6fc; padding: 8px 12px; margin: 14px 0; break-inside: avoid; }
.bloques { width: 100%; border-collapse: collapse; font-size: 9.5pt; } .bloques td { padding: 3px 4px; border-bottom: 1px solid #eceef6; } .bloques td:last-child { text-align: right; font-weight: 600; }
.pos { color: #1a8a4a; } .neg { color: #c0392b; }
footer { margin-top: 20px; color: #6b7088; font-size: 8pt; border-top: 1px solid #dfe2ee; padding-top: 6px; }
</style></head><body>
<header><h1>${esc(x.titulo)}</h1>
<div class="meta"><span>${esc(nombreActivo(x.activo))}</span><span>${esc(x.tipo)}</span><span>${esc(HORIZONTE[x.horizonte] || "")}</span><span>Creado el ${esc(fmt(x.creado))}${x.actualizado && x.actualizado !== x.creado ? ` · actualizado el ${esc(fmt(x.actualizado))}` : ""}</span><span class="chip ${esc(x.sesgo)}">${esc(SESGO[x.sesgo] || x.sesgo)}</span></div></header>
<div class="cajas">
${r ? `<div><span>Investment Score</span><b>${r.veredicto === "INCOMPLETO" ? "Incompleto" : `${nf(0).format(r.score * 100)} % · ${esc(r.veredicto)}`}</b></div>` : ""}
${x.precio_inicial ? `<div><span>Precio al analizar</span><b>${nf(2).format(x.precio_inicial.valor)}</b> <small>${esc(fmt(x.precio_inicial.fecha))}</small></div>` : ""}
${pa ? `<div><span>Precio actual</span><b>${nf(2).format(pa.valor)}</b> <small>${esc(fmt(pa.fecha))}</small></div>` : ""}
${cambio != null ? `<div><span>Desde el análisis</span><b class="${cambio >= 0 ? "pos" : "neg"}">${cambio >= 0 ? "+" : ""}${nf(1).format(cambio)} %</b></div>` : ""}
</div>
${r && r.bloques ? `<h2>Investment Score por bloques</h2><table class="bloques">${r.bloques.map((b) => `<tr><td>${esc(b.nombre)}</td><td>${b.pct == null ? "—" : `${nf(0).format(b.pct * 100)} %`}</td></tr>`).join("")}</table>${r.tamano ? `<p class="meta">${esc(r.tamano)}</p>` : ""}` : ""}
${secciones}
${x.prediccion ? `<div class="hipo"><b>Hipótesis:</b> ${esc(x.prediccion)}<br>Confianza ${esc(x.confianza)} %${x.revision ? ` · revisar el ${esc(fmt(x.revision))}` : ""}${x.resultado ? ` · resultado: <b>${esc(x.resultado)}</b>` : ""}</div>` : ""}
<footer>Exportado el ${new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}. Herramienta de estudio, no asesoramiento financiero.</footer>
<script>window.onload = () => setTimeout(() => window.print(), 400);<\/script>
</body></html>`;
    const w = window.open("", "_blank");
    if (!w) { alertaVentana(); return; }
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
  function alertaVentana() {
    const n = $("#an-lista");
    const p = el("p", "aviso", "El navegador ha bloqueado la ventana del PDF. Permite las ventanas emergentes para esta web y vuelve a pulsar «Exportar PDF».");
    n.before(p);
    setTimeout(() => p.remove(), 8000);
  }

  function marcar(id, resultado) {
    guardar(leer().map((x) => (x.id === id ? { ...x, resultado, evaluado: resultado ? hoy() : null } : x)));
    pintar();
  }

  function pintarCalibracion() {
    const box = $("#calibracion");
    box.replaceChildren();
    const evaluadas = leer().filter((h) => h.resultado === "acertada" || h.resultado === "fallada");
    if (!evaluadas.length) {
      box.append(el("p", "muted small", "Cuando evalúes hipótesis verás aquí tu porcentaje de acierto por nivel de confianza."));
    } else {
      const t = el("table", "tabla");
      const thead = el("tr");
      ["Confianza", "Evaluadas", "Acertadas", "% acierto", "Lectura"].forEach((x) => thead.append(el("th", null, x)));
      t.append(thead);
      [50, 60, 70, 80, 90].forEach((c) => {
        const grupo = evaluadas.filter((h) => Number(h.confianza) === c);
        if (!grupo.length) return;
        const ok = grupo.filter((h) => h.resultado === "acertada").length;
        const pct = Math.round((100 * ok) / grupo.length);
        const lectura = grupo.length < 5 ? "pocas todavía" : pct < c - 10 ? "exceso de confianza" : pct > c + 10 ? "falta de confianza" : "bien calibrado";
        const tr = el("tr");
        [`${c} %`, grupo.length, ok, `${pct} %`, lectura].forEach((x) => tr.append(el("td", null, String(x))));
        t.append(tr);
      });
      const total = evaluadas.filter((h) => h.resultado === "acertada").length;
      box.append(t, el("p", "muted small", `Total: ${total} de ${evaluadas.length} acertadas (${Math.round((100 * total) / evaluadas.length)} %).`));
    }
    // aprendizaje: ¿acierta más el análisis cuando el Investment Score es favorable?
    const conScore = leer().filter((h) => h.score && h.score.resultado && h.score.resultado.veredicto !== "INCOMPLETO");
    if (conScore.length) {
      const t2 = el("table", "tabla");
      const h2 = el("tr");
      ["Resultado del score", "Análisis", "Hipótesis acertadas", "Variación media del precio"].forEach((x) => h2.append(el("th", null, x)));
      t2.append(h2);
      ["FAVORABLE", "MODERADA", "DESFAVORABLE", "NO APTO"].forEach((v) => {
        const g = conScore.filter((h) => h.score.resultado.veredicto === v);
        if (!g.length) return;
        const ev = g.filter((h) => h.resultado === "acertada" || h.resultado === "fallada");
        const ok = ev.filter((h) => h.resultado === "acertada").length;
        const cambios = g.map((h) => { const pa = precioActual(h.activo); return h.precio_inicial && pa ? (pa.valor / h.precio_inicial.valor - 1) * 100 : null; }).filter((c) => c != null);
        const media = cambios.length ? cambios.reduce((a, b) => a + b, 0) / cambios.length : null;
        const tr = el("tr");
        [v, g.length, ev.length ? `${ok} de ${ev.length}` : "—", media == null ? "—" : `${media >= 0 ? "+" : ""}${nf(1).format(media)} %`].forEach((c) => tr.append(el("td", null, String(c))));
        t2.append(tr);
      });
      box.append(el("h4", "sc-subtitulo", "Según el Investment Score"), t2);
    }
  }

  // ------------------------------------------------------------ filtros, exportar e importar
  $("#an-filtro").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-estado]");
    if (!b) return;
    st.filtro = b.dataset.estado;
    document.querySelectorAll("#an-filtro .seg__btn").forEach((x) => x.classList.toggle("is-active", x === b));
    pintar();
  });
  $("#an-buscar").addEventListener("input", (e) => { st.texto = e.target.value; pintar(); });

  $("#exportar").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(leer(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `analisis-${hoy()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#importar").addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const nuevas = JSON.parse(await file.text());
      if (!Array.isArray(nuevas)) throw new Error();
      const actuales = leer();
      const ids = new Set(actuales.map((h) => h.id));
      const validas = nuevas.filter((h) => h && h.id && (h.titulo || h.texto) && !ids.has(h.id))
        .map((h) => (h.titulo ? h : { id: h.id, creado: h.creada, titulo: h.texto, activo: "mercado", tipo: "Macro", horizonte: "medio", sesgo: "neutral", secciones: {}, prediccion: h.texto, confianza: h.confianza, revision: h.revision, resultado: h.resultado || null }));
      guardar(actuales.concat(validas));
      pintar();
    } catch (e) {
      $("#an-lista").prepend(el("li", "muted", "El fichero no tiene el formato de los análisis."));
    }
    ev.target.value = "";
  });

  // abrir un análisis nuevo ya preparado para un activo (lo usan las fichas de empresa)
  window.EstudioAnalisis = {
    leer,
    async editar(id) {
      const x = leer().find((a) => a.id === id);
      if (!x) return;
      const tab = document.querySelector('#modulos [data-modulo="analisis"]');
      if (tab) tab.click();
      if (window.EstudioTecnico) await window.EstudioTecnico.cargar();
      abrirEditor(x);
    },
    async nuevo(activo) {
      const tab = document.querySelector('#modulos [data-modulo="analisis"]');
      if (tab) tab.click();
      if (window.EstudioTecnico) await window.EstudioTecnico.cargar();
      try { localStorage.removeItem(CLAVE_BORRADOR); } catch (e) { /* nada */ }
      abrirEditor(null);
      const sel = $("#an-form select[name=activo]");
      sel.value = activo;
      sel.dispatchEvent(new Event("change"));
    },
  };

  document.addEventListener("estudio:modulo", async (ev) => {
    if (ev.detail !== "analisis") return;
    if (window.EstudioTecnico) await window.EstudioTecnico.cargar();
    pintar();
  });
  pintar();
})();
