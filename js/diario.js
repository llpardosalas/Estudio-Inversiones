/* Estudio · Inversiones — Diario de hipótesis (se guarda solo en este navegador) */
(function () {
  "use strict";

  const CLAVE = "estudio.diario.v1";
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  let memoria = []; // respaldo si el navegador no deja guardar

  function leer() {
    try { return JSON.parse(localStorage.getItem(CLAVE)) || []; } catch (e) { return memoria; }
  }
  function guardar(lista) {
    memoria = lista;
    try { localStorage.setItem(CLAVE, JSON.stringify(lista)); } catch (e) { /* sin almacenamiento: queda en memoria */ }
  }
  const hoy = () => new Date().toISOString().slice(0, 10);
  const fmt = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });

  function rellenarVariables() {
    const sel = $("#form-hipotesis select[name=variable]");
    sel.replaceChildren(new Option("— Ninguna —", ""));
    const datos = window.Estudio && window.Estudio.datos;
    if (!datos) return;
    datos.series.filter((s) => !s.oculta).forEach((s) => sel.append(new Option(s.nombre, s.id)));
  }

  function nombreVariable(id) {
    const s = window.Estudio && window.Estudio.porId[id];
    return s ? s.nombre : id;
  }

  function pintar() {
    const lista = leer().sort((a, b) => (a.revision < b.revision ? -1 : 1));
    const ul = $("#lista-hipotesis");
    ul.replaceChildren();
    if (!lista.length) ul.append(el("li", null, "Aún no hay hipótesis."));
    lista.forEach((h) => {
      const vencida = !h.resultado && h.revision <= hoy();
      const li = el("li", h.resultado || (vencida ? "pendiente" : ""));
      li.append(el("div", null, h.texto));
      const meta = [`Creada ${fmt(h.creada)}`, `revisar ${fmt(h.revision)}`, `confianza ${h.confianza} %`];
      if (h.variable) meta.push(nombreVariable(h.variable));
      if (h.resultado) meta.push(h.resultado.toUpperCase());
      else if (vencida) meta.push("PENDIENTE DE EVALUAR");
      li.append(el("div", "meta", meta.join(" · ")));
      const botones = el("div", "botones");
      const boton = (txt, fn) => { const b = el("button", "btn", txt); b.type = "button"; b.addEventListener("click", fn); botones.append(b); };
      if (!h.resultado) {
        boton("Acertada", () => marcar(h.id, "acertada"));
        boton("Fallada", () => marcar(h.id, "fallada"));
        boton("Ambigua", () => marcar(h.id, "ambigua"));
      } else {
        boton("Deshacer", () => marcar(h.id, null));
      }
      if (h.variable && window.Estudio && window.Estudio.porId[h.variable]) boton("Ver gráfico", () => window.Estudio.abrirDetalle(h.variable));
      boton("Borrar", () => { guardar(leer().filter((x) => x.id !== h.id)); pintar(); });
      li.append(botones);
      ul.append(li);
    });
    pintarCalibracion(lista);
  }

  function marcar(id, resultado) {
    guardar(leer().map((h) => (h.id === id ? { ...h, resultado, evaluada: resultado ? hoy() : null } : h)));
    pintar();
  }

  function pintarCalibracion(lista) {
    const box = $("#calibracion");
    box.replaceChildren();
    const evaluadas = lista.filter((h) => h.resultado === "acertada" || h.resultado === "fallada");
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
    box.append(t);
  }

  $("#form-hipotesis").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const lista = leer();
    lista.push({
      id: Date.now().toString(36),
      texto: String(f.get("texto")).trim(),
      variable: f.get("variable") || "",
      revision: f.get("revision"),
      confianza: Number(f.get("confianza")),
      creada: hoy(),
      resultado: null,
    });
    guardar(lista);
    ev.target.reset();
    pintar();
  });

  $("#exportar").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(leer(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `diario-hipotesis-${hoy()}.json`;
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
      guardar(actuales.concat(nuevas.filter((h) => h && h.id && h.texto && !ids.has(h.id))));
      pintar();
    } catch (e) {
      alert("El fichero no tiene el formato del diario.");
    }
    ev.target.value = "";
  });

  document.addEventListener("estudio:datos", () => { rellenarVariables(); pintar(); });
  rellenarVariables();
  pintar();
})();
