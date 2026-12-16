/* Estudio · Inversiones — Noticias.
   · Macro → Noticias: titulares de los principales medios, separados en macroeconómicos (economía, bancos centrales,
     inflación, empleo…) y microeconómicos (mercados y empresas), con los temas del día.
   · Fundamental → Noticias: titulares de cada empresa guardada (data/noticias/empresas.json).
   Solo titular, medio, fecha y enlace; la noticia se lee en el medio original. */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const POR_PAGINA = 60;
  const REGIONES = { US: "EE. UU.", EU: "Europa", BC: "Banco central" };
  const EXPLICA = {
    macro: "Economía de EE. UU. y Europa: bancos centrales, tipos, inflación, empleo, crecimiento, aranceles y política fiscal.",
    micro: "Mercados y empresas: bolsa, resultados, operaciones corporativas, sectores y materias primas.",
  };
  const st = { datos: null, cargando: null, tipo: "macro", region: "", fuente: "", texto: "", mostrar: POR_PAGINA,
    emp: null, empCargando: null, empresa: "" };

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
  const fechaCorta = (iso) => new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });

  // ------------------------------------------------------------ Macro → Noticias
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
    $("#not-estado").textContent = `Actualizado ${fechaCorta(d.actualizado)} · ${ok}/${d.fuentes.length} medios`;
    const box = $("#not-fuentes-estado");
    box.replaceChildren(el("strong", null, "Estado de los medios"));
    const ul = el("ul");
    d.fuentes.forEach((x) => ul.append(el("li", null, `${x.nombre}: ${x.ok ? `${x.noticias} titulares` : `sin datos (${x.error || "canal vacío"})`}`)));
    box.append(ul);
    const sel = $("#not-fuente");
    d.fuentes.filter((x) => x.ok).forEach((x) => sel.append(new Option(x.nombre, x.nombre)));
  }

  // los datos antiguos no traen "tipo": se tratan como micro salvo los de bancos centrales
  const tipoDe = (n) => n.tipo || (n.region === "BC" ? "macro" : "micro");

  function filtradas() {
    const q = normal(st.texto);
    return st.datos.noticias.filter((n) =>
      tipoDe(n) === st.tipo &&
      (!st.region || n.region === st.region) &&
      (!st.fuente || n.fuente === st.fuente) &&
      (!q || normal(n.titulo).includes(q)));
  }

  function pintar() {
    $("#not-explica").textContent = EXPLICA[st.tipo];
    pintarTemas();
    pintarLista();
  }

  function pintarTemas() {
    const ol = $("#temas");
    ol.replaceChildren();
    const porId = new Map(st.datos.noticias.map((n) => [n.id, n]));
    const base = st.datos[`temas_${st.tipo}`] || st.datos.temas || [];
    const temas = base.filter((t) => !st.region || t.regiones.includes(st.region)).slice(0, 8);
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
      if (REGIONES[n.region] && n.region !== "BC") meta.append(el("span", "etq", REGIONES[n.region]));
      if (n.pago) meta.append(el("span", "etq", "🔒 de pago"));
      if (n.region === "BC") meta.append(el("span", "etq", "comunicado oficial"));
      cuerpo.append(meta);
      li.append(cuerpo);
      ul.append(li);
    });
    $("#not-mas").hidden = lista.length <= st.mostrar;
  }

  function ponerTipo(tipo) {
    st.tipo = tipo;
    st.mostrar = POR_PAGINA;
    document.querySelectorAll("#not-tipos .seg__btn").forEach((x) => x.classList.toggle("is-active", x.dataset.tipo === tipo));
    // los comunicados de bancos centrales solo tienen sentido en macro
    const bc = document.querySelector('#not-regiones [data-region="BC"]');
    bc.hidden = tipo !== "macro";
    if (tipo !== "macro" && st.region === "BC") document.querySelector('#not-regiones [data-region=""]').click();
    if (st.datos) pintar();
  }

  function mostrarVista(vista) {
    document.querySelectorAll("#macro-vistas .seg__btn").forEach((x) => x.classList.toggle("is-active", x.dataset.vista === vista));
    $("#macro-indicadores").hidden = vista !== "indicadores";
    $("#macro-noticias").hidden = vista !== "noticias";
    history.replaceState(null, "", vista === "noticias" ? "#noticias" : "#macro");
    if (vista === "noticias") cargar();
    // al volver a los indicadores se redibujan las minigráficas
    else document.dispatchEvent(new CustomEvent("estudio:redibujar-macro"));
  }

  $("#macro-vistas").addEventListener("click", (ev) => { const b = ev.target.closest("[data-vista]"); if (b) mostrarVista(b.dataset.vista); });
  $("#not-tipos").addEventListener("click", (ev) => { const b = ev.target.closest("[data-tipo]"); if (b) ponerTipo(b.dataset.tipo); });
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

  // ------------------------------------------------------------ Fundamental → Noticias de mis empresas
  async function cargarEmpresas() {
    if (st.emp || st.empCargando) return st.empCargando;
    st.empCargando = (async () => {
      try {
        const r = await fetch("data/noticias/empresas.json", { cache: "no-cache" });
        if (!r.ok) throw new Error(r.status);
        st.emp = await r.json();
        const sel = $("#nemp-empresa");
        st.emp.empresas.forEach((e) => sel.append(new Option(`${e.nombre} (${e.ticker})`, e.id)));
        const con = st.emp.empresas.filter((e) => e.noticias.length).length;
        $("#nemp-estado").textContent = `Actualizado ${fechaCorta(st.emp.actualizado)} · ${con}/${st.emp.empresas.length} empresas con noticias`;
        pintarEmpresas();
      } catch (e) {
        st.empCargando = null;
        $("#nemp-estado").textContent = "Sin noticias todavía";
        $("#nemp-lista").replaceChildren(el("p", "muted", "Las noticias de las empresas se generan con la tarea de GitHub."));
      }
    })();
    return st.empCargando;
  }

  function listaNoticias(items) {
    const ul = el("ul", "noticias");
    items.forEach((n) => {
      const li = el("li");
      li.append(el("span", "hora", hace(n.fecha)));
      const cuerpo = el("div");
      cuerpo.append(enlace(n), el("div", "medio", n.medio || ""));
      li.append(cuerpo);
      ul.append(li);
    });
    return ul;
  }

  function pintarEmpresas() {
    const cont = $("#nemp-lista");
    cont.replaceChildren();
    const lista = st.emp.empresas.filter((e) => !st.empresa || e.id === st.empresa);
    lista.forEach((e) => {
      const card = el("article", "card nemp");
      const head = el("div", "card__head");
      const h = el("h2", "card__title", e.nombre);
      h.append(el("span", "ticker", e.ticker));
      head.append(h, el("span", "muted small", e.noticias.length ? `${e.noticias.length} titulares · 7 días` : ""));
      card.append(head);
      if (!e.noticias.length) {
        card.append(el("p", "muted small", e.error ? `No se pudieron leer sus noticias (${e.error}).` : "Sin titulares en los últimos 7 días."));
      } else {
        const visibles = st.empresa ? e.noticias : e.noticias.slice(0, 4);
        card.append(listaNoticias(visibles));
        if (visibles.length < e.noticias.length) {
          const b = el("button", "btn btn--mini", `Ver las ${e.noticias.length}`);
          b.type = "button";
          b.addEventListener("click", () => { $("#nemp-empresa").value = e.id; st.empresa = e.id; pintarEmpresas(); });
          card.append(b);
        }
      }
      cont.append(card);
    });
  }

  $("#nemp-empresa").addEventListener("change", (e) => { st.empresa = e.target.value; if (st.emp) pintarEmpresas(); });
  $("#fund-vistas").addEventListener("click", (ev) => { const b = ev.target.closest("[data-vista]"); if (b && b.dataset.vista === "noticias") cargarEmpresas(); });

  // ------------------------------------------------------------ enlaces directos (#noticias)
  window.addEventListener("DOMContentLoaded", () => { if (location.hash === "#noticias") mostrarVista("noticias"); });
  document.addEventListener("estudio:modulo", (ev) => {
    if (ev.detail === "macro" && !$("#macro-noticias").hidden) history.replaceState(null, "", "#noticias");
  });
  window.EstudioNoticias = { cargar, cargarEmpresas, mostrarVista };
})();
