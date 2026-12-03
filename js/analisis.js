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
  const st = { filtro: "", texto: "", editando: null };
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
  function guardar(lista) {
    memoria = lista;
    try { localStorage.setItem(CLAVE, JSON.stringify(lista)); } catch (e) { /* sin almacenamiento: queda en memoria */ }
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
    };
  }

  // borrador automático mientras escribes un análisis nuevo
  $("#an-form").addEventListener("input", () => {
    if (st.editando) return;
    try { localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(leerFormulario())); $("#an-borrador").textContent = "Borrador guardado"; } catch (e) { /* nada */ }
  });

  $("#an-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const datos = leerFormulario();
    const lista = leer();
    if (st.editando) {
      guardar(lista.map((x) => (x.id === st.editando ? { ...x, ...datos, actualizado: hoy() } : x)));
    } else {
      lista.push({ id: Date.now().toString(36), creado: hoy(), actualizado: hoy(), ...datos, precio_inicial: precioActual(datos.activo), resultado: null });
      guardar(lista);
      try { localStorage.removeItem(CLAVE_BORRADOR); } catch (e) { /* nada */ }
    }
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
    if (conTexto.length) {
      const det = el("details");
      det.append(el("summary", null, "Leer el análisis"));
      const cuerpo = el("div", "an__cuerpo");
      conTexto.forEach(([k, t]) => { const d = el("div"); d.append(el("h4", null, t), el("p", null, x.secciones[k])); cuerpo.append(d); });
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
    if (x.activo && x.activo.startsWith("tec:")) boton("Ver gráfico", async () => { await window.EstudioTecnico.cargar(); window.EstudioTecnico.abrir(x.activo.slice(4)); });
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

  function marcar(id, resultado) {
    guardar(leer().map((x) => (x.id === id ? { ...x, resultado, evaluado: resultado ? hoy() : null } : x)));
    pintar();
  }

  function pintarCalibracion() {
    const box = $("#calibracion");
    box.replaceChildren();
    const evaluadas = leer().filter((h) => h.resultado === "acertada" || h.resultado === "fallada");
    if (!evaluadas.length) { box.append(el("p", "muted small", "Cuando evalúes hipótesis verás aquí tu porcentaje de acierto por nivel de confianza.")); return; }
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

  document.addEventListener("estudio:modulo", async (ev) => {
    if (ev.detail !== "analisis") return;
    if (window.EstudioTecnico) await window.EstudioTecnico.cargar();
    pintar();
  });
  pintar();
})();
