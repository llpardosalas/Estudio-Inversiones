/* Estudio · Inversiones — Inicio: lo importante del día de un vistazo.
   Cifras clave (régimen, recesión, cartera), lo que se mueve en tus activos, temas del día y análisis por revisar.
   Todo lleva a su sitio: un activo abre su ficha, un tema abre las noticias y un análisis abre el editor. */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ok = (x) => typeof x === "number" && isFinite(x);
  const nf = (d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
  const pctS = (x, d = 1) => (ok(x) ? `${x > 0 ? "+" : ""}${nf(d).format(x)} %` : "—");
  const eur = (x) => (ok(x) ? `${nf(0).format(x)} €` : "—");
  let pintando = null;

  const esperar = async (fn, ms = 6000) => {
    const t0 = Date.now();
    while (!fn() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 150));
    return fn();
  };
  const ir = (modulo) => { const b = document.querySelector(`#modulos [data-modulo="${modulo}"]`); if (b) b.click(); };

  function fila(lista, { titulo, detalle, derecha, claseDerecha, accion }) {
    const li = el("li", "ini-fila");
    const izq = el("div");
    izq.append(el("strong", null, titulo));
    if (detalle) izq.append(el("div", "muted small", detalle));
    li.append(izq);
    if (derecha) li.append(el("span", `ini-der ${claseDerecha || ""}`, derecha));
    if (accion) {
      li.tabIndex = 0;
      li.addEventListener("click", accion);
      li.addEventListener("keydown", (e) => { if (e.key === "Enter") accion(); });
    }
    lista.append(li);
  }

  function saludo() {
    const h = new Date().getHours();
    $("#ini-saludo").textContent = h < 6 ? "Buenas noches" : h < 14 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches";
    $("#ini-sub").textContent = `${new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })} · lo importante de hoy en el mercado y en tus activos.`;
  }

  async function kpis() {
    const box = $("#ini-kpis");
    const tile = (eti, valor, sub, cls, accion) => {
      const d = el("button", "ini-kpi");
      d.type = "button";
      d.append(el("span", "muted small", eti), el("strong", cls || "", valor));
      if (sub) d.append(el("span", "muted small", sub));
      if (accion) d.addEventListener("click", accion);
      return d;
    };
    const m = await esperar(() => window.Estudio && window.Estudio.datos);
    const lista = [];
    const reg = m && m.regimen && m.regimen.US;
    lista.push(tile("Régimen macro (EE. UU.)", reg && reg.disponible ? reg.cuadrante : "—", reg && reg.disponible ? `crecimiento ${reg.crecimiento}, inflación ${reg.inflacion}` : "", "", () => ir("macro")));
    const rec = m && m.recesion_us;
    lista.push(tile("Riesgo de recesión", rec ? `${rec.puntos}/6` : "—", rec ? rec.nivel : "", rec ? (rec.puntos >= 4 ? "neg" : rec.puntos >= 2 ? "ini-amarillo" : "pos") : "", () => ir("macro")));
    let tCartera = tile("Tu cartera", "—", "Añade tus posiciones", "", () => document.querySelector('#grupos [data-grupo="cartera"]').click());
    lista.push(tCartera);
    box.replaceChildren(...lista);
    // la cartera, con los precios del momento
    if (window.EstudioCartera) {
      try {
        await window.EstudioCartera.cargar();
        const pinta = () => {
          const v = window.EstudioCartera.valorar();
          if (!v.filas.length) return;
          const nuevo = tile("Tu cartera", eur(v.total), `${pctS(ok(v.gpPct) ? v.gpPct * 100 : null)} desde la compra${ok(v.hoyPct) ? ` · hoy ${pctS(v.hoyPct * 100, 2)}` : ""}`, v.gp >= 0 ? "" : "", () => document.querySelector('#grupos [data-grupo="cartera"]').click());
          tCartera.replaceWith(nuevo);
          tCartera = nuevo;
        };
        pinta();
        window.EstudioCartera.actualizarPrecios().then(pinta).catch(() => { /* sin precios */ });
      } catch (e) { /* sin cartera */ }
    }
  }

  async function mueve() {
    const ul = $("#ini-mueve");
    await window.EstudioTecnico.cargar();
    const d = window.EstudioTecnico.datos();
    if (!d) { ul.replaceChildren(el("li", "muted", "Sin cotizaciones todavía.")); return; }
    const noticias = window.EstudioNoticias ? await window.EstudioNoticias.cargarActivos() : null;
    const hace24 = Date.now() - 24 * 3600 * 1000;
    const nuevas = (id) => {
      const e = noticias && noticias.empresas.find((x) => x.id === id);
      return e ? e.noticias.filter((n) => n.fecha && new Date(n.fecha) > hace24).length : 0;
    };
    const motivo = (a) => {
      const m = [];
      if (ok(a.rsi) && a.rsi < 30) m.push(`RSI ${nf(0).format(a.rsi)}, sobreventa`);
      else if (ok(a.rsi) && a.rsi > 70) m.push(`RSI ${nf(0).format(a.rsi)}, sobrecompra`);
      if (ok(a.dist_max52) && a.dist_max52 > -2) m.push("en máximos de 52 semanas");
      if ((a.senales || []).length) m.push(a.senales[0]);
      const n = nuevas(a.id);
      if (n) m.push(`${n} ${n === 1 ? "noticia nueva" : "noticias nuevas"}`);
      if (!m.length && a.tendencia) m.push(`tendencia ${a.tendencia}`);
      return m.slice(0, 2).join(" · ");
    };
    const lista = d.activos.filter((a) => a.estado !== "error" && ok(a.var_1d))
      .map((a) => ({ a, peso: Math.abs(a.var_1d) + (ok(a.rsi) && (a.rsi < 30 || a.rsi > 70) ? 2 : 0) + nuevas(a.id) * 0.3 }))
      .sort((x, y) => y.peso - x.peso).slice(0, 6);
    ul.replaceChildren();
    lista.forEach(({ a }) => fila(ul, { titulo: a.nombre, detalle: motivo(a), derecha: pctS(a.var_1d, 2), claseDerecha: a.var_1d >= 0 ? "pos" : "neg", accion: () => window.EstudioFicha.abrir(a.id) }));
  }

  async function temas() {
    const ul = $("#ini-temas");
    if (!window.EstudioNoticias) return;
    await window.EstudioNoticias.cargar();
    const d = window.EstudioNoticias.datos();
    ul.replaceChildren();
    if (!d) { ul.append(el("li", "muted", "Sin noticias todavía.")); return; }
    const abrirNoticias = () => { ir("macro"); setTimeout(() => window.EstudioNoticias.mostrarVista("noticias"), 50); };
    const lista = [...(d.temas_macro || []).slice(0, 3).map((t) => ({ ...t, tipo: "Macro" })), ...(d.temas_micro || []).slice(0, 2).map((t) => ({ ...t, tipo: "Mercados" }))];
    if (!lista.length) { ul.append(el("li", "muted", "Ningún tema destaca ahora mismo.")); return; }
    lista.forEach((t) => fila(ul, { titulo: t.titulo, detalle: `${t.tipo} · ${t.n_fuentes} medios`, accion: abrirNoticias }));
  }

  function revisar() {
    const ul = $("#ini-revisar");
    ul.replaceChildren();
    if (!window.EstudioAnalisis) return;
    const hoy = new Date().toISOString().slice(0, 10);
    const todos = window.EstudioAnalisis.leer();
    const vencidos = todos.filter((x) => x.prediccion && !x.resultado && x.revision && x.revision <= hoy).sort((a, b) => a.revision.localeCompare(b.revision));
    const proximos = todos.filter((x) => x.prediccion && !x.resultado && x.revision && x.revision > hoy).sort((a, b) => a.revision.localeCompare(b.revision)).slice(0, 2);
    if (!vencidos.length && !proximos.length) {
      ul.append(el("li", "muted", todos.length ? "No tienes hipótesis pendientes de revisar." : "Aún no tienes análisis. Abre un activo y pulsa «+ Nuevo análisis»."));
      return;
    }
    const nombre = (x) => { const id = (x.activo || "").replace("tec:", ""); const a = window.EstudioTecnico.datos() && window.EstudioTecnico.datos().activos.find((y) => y.id === id); return a ? a.nombre : "Mercado"; };
    vencidos.slice(0, 4).forEach((x) => fila(ul, { titulo: x.titulo || "Sin título", detalle: `${nombre(x)} · tocaba revisar el ${new Date(`${x.revision}T12:00:00`).toLocaleDateString("es-ES")}`, derecha: "Revisar", claseDerecha: "neg", accion: () => window.EstudioAnalisis.editar(x.id) }));
    proximos.forEach((x) => fila(ul, { titulo: x.titulo || "Sin título", detalle: `${nombre(x)} · revisar el ${new Date(`${x.revision}T12:00:00`).toLocaleDateString("es-ES")}`, accion: () => window.EstudioAnalisis.editar(x.id) }));
  }

  async function pintar() {
    if (pintando) return pintando;
    pintando = (async () => {
      saludo();
      revisar();
      await Promise.allSettled([kpis(), mueve(), temas()]);
    })().finally(() => { pintando = null; });
    return pintando;
  }

  $("#ini-ver-activos").addEventListener("click", () => ir("tecnico"));
  $("#ini-ver-noticias").addEventListener("click", () => { ir("macro"); setTimeout(() => window.EstudioNoticias.mostrarVista("noticias"), 50); });
  $("#ini-ver-analisis").addEventListener("click", () => ir("analisis"));
  document.addEventListener("estudio:modulo", (e) => { if (e.detail === "inicio") pintar(); });
  window.addEventListener("DOMContentLoaded", () => { if (!$("#modulo-inicio").hidden) pintar(); });
  window.EstudioInicio = { pintar };
})();
