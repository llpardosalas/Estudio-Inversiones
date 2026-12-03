/* Estudio · Inversiones — Fundamental: noticias (titulares y enlaces de los principales medios económicos) */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const POR_PAGINA = 60;
  const REGIONES = { US: "EE. UU.", EU: "Europa", BC: "Banco central" };
  const st = { datos: null, cargando: null, region: "", fuente: "", texto: "", mostrar: POR_PAGINA };

  const seguro = (url) => /^https?:\/\//i.test(url || "");
  function enlace(n) {
    const a = el("a", null, n.titulo);
    if (seguro(n.enlace)) { a.href = n.enlace; a.target = "_blank"; a.rel = "noopener noreferrer"; }
    return a;
  }
  function hace(iso) {
    if (!iso) return "";
    const min = Math.round((Date.now() - new Date(iso)) / 60000);
    if (min < 60) return `${Math.max(min, 1)} min`;
    if (min < 60 * 24) return `${Math.round(min / 60)} h`;
    return new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
  }
  const normal = (t) => (t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  async function cargar() {
    if (st.datos || st.cargando) return st.cargando;
    st.cargando = (async () => {
      try {
        const r = await fetch("data/noticias/latest.json", { cache: "no-cache" });
        if (!r.ok) throw new Error(r.status);
        st.datos = await r.json();
        prepararFiltros();
        pintar();
      } catch (e) {
        $("#not-estado").textContent = "Sin noticias todavía";
        $("#temas").replaceChildren(el("li", "muted", "Las noticias se generan con la tarea de GitHub."));
      }
    })();
    return st.cargando;
  }

  function prepararFiltros() {
    const d = st.datos;
    const ok = d.fuentes.filter((f) => f.ok).length;
    const f = new Date(d.actualizado).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
    $("#not-estado").textContent = `Actualizado ${f} · ${ok}/${d.fuentes.length} medios`;
    const box = $("#not-fuentes-estado");
    box.replaceChildren(el("strong", null, "Estado de los medios"));
    const ul = el("ul");
    d.fuentes.forEach((x) => ul.append(el("li", null, `${x.nombre}: ${x.ok ? `${x.noticias} titulares` : `sin datos (${x.error || "canal vacío"})`}`)));
    box.append(ul);
    const sel = $("#not-fuente");
    d.fuentes.filter((x) => x.ok).forEach((x) => sel.append(new Option(x.nombre, x.nombre)));
  }

  function filtradas() {
    const q = normal(st.texto);
    return st.datos.noticias.filter((n) =>
      (!st.region || n.region === st.region) &&
      (!st.fuente || n.fuente === st.fuente) &&
      (!q || normal(n.titulo).includes(q)));
  }

  function pintar() {
    pintarTemas();
    pintarLista();
  }

  function pintarTemas() {
    const ol = $("#temas");
    ol.replaceChildren();
    const porId = new Map(st.datos.noticias.map((n) => [n.id, n]));
    const temas = st.datos.temas.filter((t) => !st.region || t.regiones.includes(st.region)).slice(0, 8);
    if (!temas.length) { ol.append(el("li", "muted", "Ningún tema aparece en varios medios a la vez en este momento.")); return; }
    temas.forEach((t) => {
      const li = el("li");
      const det = el("details");
      const sum = el("summary");
      sum.append(el("span", "tema__titulo", t.titulo), el("span", "etq", `${t.n_fuentes} medios`));
      det.append(sum);
      det.append(el("div", "tema__meta", `${t.n_fuentes} medios: ${t.fuentes.join(", ")} · último ${hace(t.ultima)}`));
      const ul = el("ul");
      t.ids.map((id) => porId.get(id)).filter(Boolean).forEach((n) => {
        const it = el("li");
        it.append(el("span", "medio", `${n.fuente} · `), enlace(n));
        ul.append(it);
      });
      det.append(ul);
      li.append(det);
      ol.append(li);
    });
  }

  function pintarLista() {
    const lista = filtradas();
    const ul = $("#noticias");
    ul.replaceChildren();
    if (!lista.length) ul.append(el("li", "muted", "No hay titulares con estos filtros."));
    lista.slice(0, st.mostrar).forEach((n) => {
      const li = el("li");
      li.append(el("span", "hora", hace(n.fecha)));
      const cuerpo = el("div");
      cuerpo.append(enlace(n));
      const meta = el("div", "medio", n.fuente);
      if (n.pago) meta.append(el("span", "etq", "🔒 de pago"));
      if (n.region === "BC") meta.append(el("span", "etq", "comunicado oficial"));
      cuerpo.append(meta);
      li.append(cuerpo);
      ul.append(li);
    });
    $("#not-mas").hidden = lista.length <= st.mostrar;
  }

  $("#not-regiones").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-region]");
    if (!b) return;
    st.region = b.dataset.region;
    st.mostrar = POR_PAGINA;
    document.querySelectorAll("#not-regiones .seg__btn").forEach((x) => x.classList.toggle("is-active", x === b));
    if (st.datos) pintar();
  });
  $("#not-fuente").addEventListener("change", (e) => { st.fuente = e.target.value; st.mostrar = POR_PAGINA; if (st.datos) pintarLista(); });
  $("#not-buscar").addEventListener("input", (e) => { st.texto = e.target.value; st.mostrar = POR_PAGINA; if (st.datos) pintarLista(); });
  $("#not-mas").addEventListener("click", () => { st.mostrar += POR_PAGINA; pintarLista(); });
  $("#not-estado").addEventListener("click", () => { const b = $("#not-fuentes-estado"); if (b.childElementCount) b.hidden = !b.hidden; });

  document.addEventListener("estudio:modulo", (ev) => { if (ev.detail === "fundamental") cargar(); });
})();
