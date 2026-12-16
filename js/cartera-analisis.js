/* Estudio · Inversiones — Análisis automático de la cartera.
   Reglas del plan de inversión: asignación por perfil, límites de concentración (bloque B), diversificación,
   riesgo, resultados y contexto de mercado (pestañas Macro, Técnico y Fundamental). Se recalcula con el botón. */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ok = (x) => typeof x === "number" && isFinite(x);
  const nf = (d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
  const eur = (x) => (ok(x) ? `${nf(0).format(x)} €` : "—");
  const pc = (x, d = 1) => (ok(x) ? `${nf(d).format(x * 100)} %` : "—");
  const rango = (r) => (r[0] === r[1] ? pc(r[0], 0) : `${pc(r[0], 0)}-${pc(r[1], 0)}`);
  // nombre de categoría dentro de una frase: sin el prefijo de subcategoría y con minúscula inicial salvo siglas (ETFs)
  const corto = (n) => n.replace("· de ella, ", "").replace(/^([A-ZÁÉÍÓÚ])(?=[a-záéíóúñ])/, (m) => m.toLowerCase());
  // los perfiles con nombre propio (Pardo) conservan la mayúscula
  const nomPerfil = (n) => (["Conservador", "Moderado", "Dinámico"].includes(n) ? n.toLowerCase() : n);
  const CLAVE = "estudio.cartera.analisis.v1";
  const CATEGORIAS = [
    ["rv", "Renta variable (total)"], ["etf", "· de ella, ETFs y fondos"], ["acciones", "· de ella, acciones individuales"], ["satelites", "· de ella, satélites"], ["rf", "Renta fija"], ["liquidez", "Liquidez"],
    ["oro", "Oro"], ["cripto", "Cripto"], ["otros", "Otros (derivados, inmobiliario, alternativos…)"],
  ];
  const PRIORIDAD = { alta: 3, media: 2, baja: 1 };

  // ------------------------------------------------------------ análisis
  function analizar() {
    const C = window.EstudioCartera;
    const cfg = C.cfg(), aj = C.ajustes(), v = C.valorar();
    const perfil = cfg.perfiles[aj.perfil], hz = cfg.horizontes[aj.horizonte], L = cfg.limites;
    const total = v.total;
    const r = { fecha: new Date().toISOString(), total, gp: v.gp, gpPct: v.gpPct, n: v.filas.length, perfil: perfil.nombre, horizonte: hz.nombre,
      asignacion: [], concentracion: [], ventajas: [], desventajas: [], recomendaciones: [], posiciones: [], contexto: [] };
    if (!total) return r;
    const rec = (prioridad, que, porque, importe) => r.recomendaciones.push({ prioridad, que, porque, importe });

    // pesos por categoría del plan
    const w = { rv: 0, etf: 0, acciones: 0, satelites: 0, rf: 0, liquidez: 0, oro: 0, cripto: 0, otros: 0 };
    v.filas.forEach((f) => {
      if (!ok(f.valor)) return;
      const sc = C.subclase(f.p.clase, f.p.subclase) || {};
      let g = f.grupo;
      if (f.p.clase === "cripto" && f.p.subclase === "estable") g = "liquidez";
      w[g] = (w[g] || 0) + f.valor / total;
      if (f.p.clase === "rv" && sc.satelite) w.satelites += f.valor / total;
      if (f.p.clase === "rv") w[f.p.subclase === "accion" ? "acciones" : "etf"] += f.valor / total;
    });

    // 1. asignación frente al perfil
    const pendiente = !!perfil.pendiente;
    r.pendiente = pendiente;
    CATEGORIAS.forEach(([k, nombre]) => {
      const obj = perfil[k];
      const actual = w[k] || 0;
      if (!obj && !pendiente) return;
      if (!obj) { r.asignacion.push({ k, nombre, actual, objetivo: null, estado: "sin objetivo", ajuste: 0 }); return; }
      let estado = "dentro", ajuste = 0;
      if (actual > obj[1] + 1e-9) { estado = "por encima"; ajuste = -(actual - obj[1]) * total; }
      else if (actual < obj[0] - 1e-9) { estado = "por debajo"; ajuste = (obj[0] - actual) * total; }
      r.asignacion.push({ k, nombre, actual, objetivo: obj, centro: perfil.centro ? perfil.centro[k] : null, estado, ajuste });
      if (estado === "por encima") rec(["rv", "rf", "cripto"].includes(k) ? "alta" : "media", `Reducir ${corto(nombre)} del ${pc(actual)} al ${pc(obj[1], 0)} como máximo`, `Tu perfil ${nomPerfil(perfil.nombre)} marca ${rango(obj)}. Supone mover unos ${eur(-ajuste)} hacia las categorías que están por debajo, empezando por las aportaciones nuevas.`, -ajuste);
      if (estado === "por debajo") rec("media", `Aumentar ${corto(nombre)} del ${pc(actual)} al ${pc(obj[0], 0)} como mínimo`, `Tu perfil ${nomPerfil(perfil.nombre)} marca ${rango(obj)}. Faltan unos ${eur(ajuste)}; lo más eficiente es destinar ahí las próximas aportaciones.`, ajuste);
    });
    const fuera = r.asignacion.filter((a) => a.objetivo && a.estado !== "dentro");
    if (pendiente) rec("media", `Definir los objetivos del perfil ${perfil.nombre}`, "Todavía no tiene porcentajes por categoría, así que no se puede comprobar si el reparto de tu cartera es el que buscas. El resto del análisis sí se aplica.");
    else if (!fuera.length) r.ventajas.push(`La asignación encaja con tu perfil ${nomPerfil(perfil.nombre)} en todas las categorías.`);
    else r.desventajas.push(`${fuera.length} categoría${fuera.length > 1 ? "s" : ""} fuera de los rangos de tu perfil: ${fuera.map((a) => corto(a.nombre)).join(", ")}.`);

    // horizonte y colchón
    if (w.rv > hz.rv_max) { rec("alta", `Bajar la renta variable al ${pc(hz.rv_max, 0)} como máximo`, `Con un horizonte ${hz.nombre.toLowerCase()} una caída fuerte puede no recuperarse a tiempo. Ahora tienes un ${pc(w.rv)}.`, (w.rv - hz.rv_max) * total); r.desventajas.push("Demasiada renta variable para tu horizonte."); }
    if (!aj.emergencia) rec("alta", "Asegurar primero un fondo de emergencia de 6 meses de gastos", "Sin colchón, un imprevisto puede obligarte a vender en mal momento. Márcalo en Ajustes cuando lo tengas.");

    // 2. concentración (bloque B)
    const avisoConc = (tipo, nombre, peso, lim, etiqueta) => {
      if (peso <= lim[0]) return;
      const nivel = peso > lim[1] ? "rojo" : "amarillo";
      r.concentracion.push({ tipo, nombre, peso, nivel, limite: lim });
      rec(nivel === "rojo" ? "alta" : "media", `Reducir el peso de ${nombre} (${pc(peso)})`, `${etiqueta}: amarillo desde el ${pc(lim[0], 0)} y rojo desde el ${pc(lim[1], 0)}. Bajarlo al ${pc(lim[0], 0)} supone unos ${eur((peso - lim[0]) * total)}.`, (peso - lim[0]) * total);
    };
    v.filas.forEach((f) => {
      const sc = C.subclase(f.p.clase, f.p.subclase) || {};
      if (sc.limite === "valor") avisoConc("posición", f.p.nombre, f.peso, L.valor, "Límite para un valor individual");
      if (sc.limite === "fondo" && !sc.nucleo) avisoConc("fondo", f.p.nombre, f.peso, L.fondo, "Límite para un fondo o ETF");
    });
    const sumaPor = (campo, filtro) => { const m = {}; v.filas.forEach((f) => { if (f.p[campo] && (!filtro || filtro(f))) m[f.p[campo]] = (m[f.p[campo]] || 0) + f.valor / total; }); return m; };
    const sectores = sumaPor("sector", (f) => f.p.sector !== "Diversificado");
    Object.entries(sectores).forEach(([s, p]) => avisoConc("sector", `el sector ${s.toLowerCase()}`, p, L.sector, "Límite por sector"));
    const regiones = sumaPor("region", (f) => f.p.region !== "Global" && f.p.region !== "Otra");
    Object.entries(regiones).forEach(([s, p]) => avisoConc("región", `la región ${s}`, p, L.region, "Límite por país o región"));
    const extranjera = v.filas.filter((f) => f.p.divisa !== "EUR" && f.p.clase !== "cripto").reduce((a, f) => a + f.valor / total, 0);
    if (extranjera > L.divisa_extranjera[0]) {
      r.desventajas.push(`El ${pc(extranjera)} de la cartera está en divisa distinta del euro: el tipo de cambio puede sumar o restar rentabilidad.`);
      rec(extranjera > L.divisa_extranjera[1] ? "media" : "baja", "Revisar la exposición a divisa", `Tienes un ${pc(extranjera)} fuera del euro. Si no quieres ese riesgo, puedes usar clases de fondos o ETFs con divisa cubierta para parte de la cartera.`);
    }
    if (!r.concentracion.length) r.ventajas.push("Ninguna posición, sector ni región supera los límites de concentración.");
    else r.desventajas.push(`${r.concentracion.length} límite${r.concentracion.length > 1 ? "s" : ""} de concentración superado${r.concentracion.length > 1 ? "s" : ""}.`);

    // 3. diversificación
    const hhi = v.filas.reduce((a, f) => a + (ok(f.peso) ? f.peso * f.peso : 0), 0);
    r.posiciones_efectivas = hhi ? 1 / hhi : 0;
    const nucleo = v.filas.filter((f) => (C.subclase(f.p.clase, f.p.subclase) || {}).nucleo).reduce((a, f) => a + f.valor / total, 0);
    r.nucleo = nucleo;
    if (nucleo >= 0.5) r.ventajas.push(`Buen núcleo indexado y diversificado: ${pc(nucleo)} de la cartera.`);
    else if (w.rv > 0.2) { r.desventajas.push(`El núcleo indexado es pequeño (${pc(nucleo)}): la cartera depende mucho de valores concretos.`); rec("media", "Reforzar el núcleo con un ETF o fondo indexado global", `El plan propone un núcleo del 70-90 % de la renta variable. Hoy los fondos indexados amplios suponen un ${pc(nucleo)} del total.`); }
    if (r.posiciones_efectivas < 5 && v.filas.length > 1) r.desventajas.push(`Diversificación baja: equivale a ${nf(1).format(r.posiciones_efectivas)} posiciones del mismo tamaño.`);
    const nSect = Object.keys(sectores).length;
    if (nSect >= 4) r.ventajas.push(`Exposición repartida en ${nSect} sectores.`);

    // 4. riesgo
    const deriv = v.filas.filter((f) => f.p.clase === "derivados").reduce((a, f) => a + (ok(f.exposicion) ? f.exposicion : 0), 0) / total;
    if (deriv > 0) {
      const nivel = deriv > L.derivados[1] ? "alta" : deriv > L.derivados[0] ? "media" : "baja";
      r.desventajas.push(`Exposición con derivados del ${pc(deriv)} contando el apalancamiento: las pérdidas pueden superar lo invertido en ellos.`);
      rec(nivel, "Limitar la exposición con derivados", `Equivale al ${pc(deriv)} de la cartera. Como referencia, no más del ${pc(L.derivados[0], 0)}, y con el límite de pérdida definido antes de abrir la operación.`);
    }
    const hy = v.filas.filter((f) => f.p.clase === "rf" && ["high_yield", "convertible"].includes(f.p.subclase)).reduce((a, f) => a + f.valor / total, 0);
    if (hy > 0.10) r.desventajas.push(`El ${pc(hy)} está en renta fija de más riesgo (high yield o convertibles), que se comporta más como renta variable en las crisis.`);
    if (perfil.liquidez && w.liquidez >= perfil.liquidez[0]) r.ventajas.push(`Liquidez suficiente (${pc(w.liquidez)}) para aprovechar caídas o cubrir imprevistos.`);

    // 5. resultados por posición
    const ganadoras = v.filas.filter((f) => ok(f.gpPct) && f.p.clase !== "liquidez").sort((a, b) => b.gpPct - a.gpPct);
    if (ok(v.gpPct)) (v.gp >= 0 ? r.ventajas : r.desventajas).push(`Rentabilidad total de ${pc(v.gpPct)} (${eur(v.gp)}) sobre lo invertido.`);
    v.filas.forEach((f) => {
      if (ok(f.gpPct) && f.gpPct <= L.perdida_revisar && f.p.clase !== "liquidez") rec("media", `Revisar la tesis de ${f.p.nombre} (${pc(f.gpPct)})`, `Una pérdida de más del ${pc(-L.perdida_revisar, 0)} obliga a comprobar si la razón de compra sigue en pie. Si se ha roto, vender; si no, mantener o promediar dentro del límite de peso. Hazlo con un nuevo análisis en «Mis análisis».`);
      if (ok(f.gpPct) && f.gpPct >= L.ganancia_revisar && f.peso > ((C.subclase(f.p.clase, f.p.subclase) || {}).limite === "valor" ? L.valor[0] / 2 : 0.15)) rec("baja", `Valorar recoger parte de los beneficios de ${f.p.nombre} (${pc(f.gpPct)})`, `Lleva una ganancia alta y pesa un ${pc(f.peso)} de la cartera. Recortar ayuda a que una sola posición no condicione el resultado; ten en cuenta el impacto fiscal de la venta.`);
    });
    if (ganadoras.length >= 2) {
      r.mejor = { nombre: ganadoras[0].p.nombre, gpPct: ganadoras[0].gpPct };
      r.peor = { nombre: ganadoras[ganadoras.length - 1].p.nombre, gpPct: ganadoras[ganadoras.length - 1].gpPct };
    }

    // 6. contexto de mercado (Macro) y datos de cada posición (Técnico y Fundamental)
    const macro = window.Estudio && window.Estudio.datos;
    const reg = macro && macro.regimen && macro.regimen.US;
    const recs = macro && macro.recesion_us;
    if (reg && reg.disponible) {
      r.contexto.push(`Régimen macro en EE. UU.: ${reg.cuadrante.toLowerCase()} (crecimiento ${reg.crecimiento}, inflación ${reg.inflacion}).`);
      const largaRF = v.filas.filter((f) => f.p.clase === "rf" && /Largo/.test(f.p.plazo || "")).reduce((a, f) => a + f.valor / total, 0);
      if (/Estanflación|Reflación/.test(reg.cuadrante) && largaRF > 0.10) rec("media", "Acortar la duración de la renta fija", `Con inflación acelerando, los bonos largos sufren más. Tienes un ${pc(largaRF)} en renta fija a largo plazo.`);
      if (/Desinflación/.test(reg.cuadrante) && w.rf > 0 && largaRF < 0.05) rec("baja", "Valorar alargar algo la duración de la renta fija", "En desinflación o riesgo de recesión, los bonos largos de calidad suelen comportarse mejor.");
      if (/Estanflación/.test(reg.cuadrante) && w.oro < 0.02 && (!perfil.oro || perfil.oro[1] > 0)) rec("baja", "Valorar una pequeña posición en oro", `En estanflación el oro suele proteger. Ahora tienes un ${pc(w.oro)}${perfil.oro ? ` y tu perfil admite hasta un ${pc(perfil.oro[1], 0)}` : ""}.`);
      if (/Goldilocks|Reflación/.test(reg.cuadrante)) r.ventajas.push("El entorno macro favorece a la renta variable.");
    }
    if (recs) {
      r.contexto.push(`Panel de riesgo de recesión: ${recs.puntos}/6 señales (${recs.nivel}).`);
      const satMin = perfil.satelites ? perfil.satelites[0] : 0.05;
      if (recs.puntos >= 4 && w.satelites > satMin) rec("alta", "Reducir satélites hacia el mínimo del perfil", `El panel de recesión tiene ${recs.puntos} señales activas. El plan propone llevar los satélites al ${pc(satMin, 0)} y la renta variable a la parte baja de su rango.`, (w.satelites - satMin) * total);
      else if (recs.puntos >= 2) r.contexto.push("Con 2-3 señales, el plan recomienda no abrir satélites nuevos de alto riesgo y priorizar empresas de calidad.");
    }
    const tec = window.EstudioTecnico && window.EstudioTecnico.datos && window.EstudioTecnico.datos();
    const emp = window.EstudioEmpresas;
    let bajistas = 0, conTecnico = 0;
    v.filas.forEach((f) => {
      const t = f.p.ticker && tec && tec.activos.find((a) => (a.ticker || "").toUpperCase() === f.p.ticker.toUpperCase());
      const fu = t && emp && emp.ficha && emp.ficha(t.id);
      const fila = { nombre: f.p.nombre, peso: f.peso, gpPct: f.gpPct, tendencia: t && t.tendencia, rsi: t && t.rsi, dist: t && t.dist_max52, notas: fu && fu.diag ? fu.diag.notas : null };
      if (t && t.tendencia) { conTecnico++; if (t.tendencia === "bajista") bajistas++; }
      if (fu && fu.diag && (fu.diag.notas.solidez === "Baja" || fu.diag.notas.calidad === "Baja")) rec("media", `Revisar ${f.p.nombre}: sus cuentas muestran ${fu.diag.notas.solidez === "Baja" ? "solidez" : "calidad"} baja`, fu.diag.resumen + " Consulta su ficha en Fundamental → Empresas.");
      r.posiciones.push(fila);
    });
    if (conTecnico) r.contexto.push(`${bajistas} de ${conTecnico} posiciones con datos técnicos están en tendencia bajista (por debajo de su media de 200 sesiones).`);
    if (conTecnico && bajistas / conTecnico > 0.6) r.desventajas.push("La mayoría de tus posiciones con datos técnicos están en tendencia bajista.");

    // puntuación de salud: 100 menos penalizaciones por recomendación
    r.recomendaciones.sort((a, b) => PRIORIDAD[b.prioridad] - PRIORIDAD[a.prioridad]);
    r.salud = Math.max(0, 100 - r.recomendaciones.reduce((a, x) => a + (x.prioridad === "alta" ? 10 : x.prioridad === "media" ? 5 : 2), 0));
    if (!r.recomendaciones.length) rec("baja", "Mantener el plan y revisar en tres meses", "La cartera cumple los criterios de tu perfil. Sigue con las aportaciones periódicas y rebalancea si alguna categoría se sale de su rango.");
    return r;
  }

  // ------------------------------------------------------------ pintar
  function pintar(r) {
    const c = $("#ca-resultado");
    c.replaceChildren();
    if (!r || !r.total) { c.append(el("div", "aviso", "Añade posiciones en «Posiciones» y pulsa «Analizar cartera».")); return; }
    $("#ca-analisis-estado").textContent = `Último análisis: ${new Date(r.fecha).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · perfil ${nomPerfil(r.perfil)}, horizonte ${r.horizonte.toLowerCase()}`;

    const top = el("div", "ca-top ca-top--an");
    const s = el("article", "card ca-salud");
    s.append(el("h2", "card__title", "Salud de la cartera"));
    const n = el("div", "ca-salud__num", `${r.salud}`);
    n.classList.add(r.salud >= 80 ? "pos" : r.salud >= 55 ? "ca-medio" : "neg");
    s.append(n, el("p", "muted small", `${r.recomendaciones.filter((x) => x.prioridad === "alta").length} recomendaciones de prioridad alta · ${nf(1).format(r.posiciones_efectivas || 0)} posiciones efectivas · núcleo indexado ${pc(r.nucleo)}`));
    if (r.mejor) s.append(el("p", "small", `Mejor: ${r.mejor.nombre} (${pc(r.mejor.gpPct)}) · Peor: ${r.peor.nombre} (${pc(r.peor.gpPct)})`));
    const vd = el("article", "card ca-vd");
    [["Ventajas", r.ventajas, "pos"], ["Desventajas", r.desventajas, "neg"]].forEach(([t, items, cls]) => {
      const b = el("div", `emp-lista emp-lista--${cls}`);
      b.append(el("h4", null, t));
      const ul = el("ul");
      (items.length ? items : ["Nada destacable."]).forEach((i) => ul.append(el("li", null, i)));
      b.append(ul);
      vd.append(b);
    });
    top.append(s, vd);
    c.append(top);

    // recomendaciones en tres bloques tipo semáforo, uno debajo de otro
    const rc = el("article", "card");
    rc.append(el("h2", "card__title", "Recomendaciones"));
    const bloques = el("div", "ca-semaforo");
    [["alta", "Importante", "!"], ["media", "Medio", "•"], ["baja", "Leve", "i"]].forEach(([prio, titulo, icono]) => {
      const lista = r.recomendaciones.filter((x) => x.prioridad === prio);
      const b = el("section", `ca-sem ca-sem--${prio}`);
      const cab = el("div", "ca-sem__cab");
      cab.append(el("span", "ca-sem__icono", icono), el("span", "ca-sem__titulo", titulo), el("span", "ca-sem__n", String(lista.length)));
      b.append(cab);
      if (!lista.length) b.append(el("p", "ca-sem__vacio muted small", prio === "alta" ? "Nada urgente." : "Nada en este nivel."));
      lista.forEach((x) => {
        const d = el("details", `ca-rec ca-rec--${prio}`);
        if (prio === "alta") d.open = true;
        const sm = el("summary");
        sm.append(el("span", "ca-rec__que", x.que));
        if (ok(x.importe) && Math.abs(x.importe) >= 1) sm.append(el("span", "ca-rec__imp", `${nf(0).format(Math.abs(x.importe))} €`));
        d.append(sm, el("p", "small", x.porque));
        b.append(d);
      });
      bloques.append(b);
    });
    rc.append(bloques);
    c.append(rc);

    const asig = el("article", "card");
    asig.append(el("h2", "card__title", `Asignación frente a tu perfil ${nomPerfil(r.perfil)}`));
    const t = el("table", "tabla");
    const h = el("tr");
    ["Categoría", "Actual", "Objetivo", "Estado", "Ajuste orientativo"].forEach((x) => h.append(el("th", null, x)));
    t.append(h);
    r.asignacion.forEach((a) => {
      const tr = el("tr");
      tr.append(el("td", null, a.nombre), el("td", null, pc(a.actual)), el("td", null, a.objetivo ? (ok(a.centro) ? `${pc(a.centro, 0)} (${rango(a.objetivo)})` : rango(a.objetivo)) : "por definir"));
      tr.append(el("td", a.estado === "dentro" ? "pos" : a.objetivo ? "neg" : "muted", a.estado));
      tr.append(el("td", null, a.ajuste ? `${a.ajuste > 0 ? "+" : "−"}${eur(Math.abs(a.ajuste))}` : "—"));
      t.append(tr);
    });
    asig.append(t);
    if (r.concentracion.length) {
      asig.append(el("h4", "emp-h4", "Límites de concentración superados"));
      const ul = el("ul", "small");
      r.concentracion.forEach((x) => ul.append(el("li", x.nivel === "rojo" ? "neg" : "ca-medio", `${x.nombre}: ${pc(x.peso)} (amarillo desde ${pc(x.limite[0], 0)}, rojo desde ${pc(x.limite[1], 0)})`)));
      asig.append(ul);
    }
    c.append(asig);

    const ctx = el("article", "card");
    ctx.append(el("h2", "card__title", "Contexto de mercado y posiciones"));
    const ul = el("ul", "small");
    (r.contexto.length ? r.contexto : ["Sin datos de mercado todavía."]).forEach((x) => ul.append(el("li", null, x)));
    ctx.append(ul);
    const t2 = el("table", "tabla");
    const h2 = el("tr");
    ["Posición", "Peso", "Ganancia", "Tendencia", "RSI", "vs máx. 52s", "Calidad / solidez / valoración"].forEach((x) => h2.append(el("th", null, x)));
    t2.append(h2);
    r.posiciones.sort((a, b) => (b.peso || 0) - (a.peso || 0)).forEach((p) => {
      const tr = el("tr");
      tr.append(el("td", null, p.nombre), el("td", null, pc(p.peso)), el("td", p.gpPct >= 0 ? "pos" : "neg", pc(p.gpPct)));
      tr.append(el("td", p.tendencia === "alcista" ? "pos" : p.tendencia === "bajista" ? "neg" : "", p.tendencia || "—"));
      tr.append(el("td", null, ok(p.rsi) ? nf(0).format(p.rsi) : "—"), el("td", null, ok(p.dist) ? `${nf(1).format(p.dist)} %` : "—"));
      tr.append(el("td", null, p.notas ? `${p.notas.calidad} / ${p.notas.solidez} / ${p.notas.valoracion}` : "—"));
      t2.append(tr);
    });
    ctx.append(t2);
    c.append(ctx);
  }

  function comprobarCambios() {
    let guardado = null;
    try { guardado = JSON.parse(localStorage.getItem(CLAVE)); } catch (e) { /* nada */ }
    const cambio = window.EstudioCartera.ultimoCambio();
    $("#ca-aviso-cambios").hidden = !(guardado && cambio && cambio > guardado.fecha);
    return guardado;
  }

  async function ejecutar() {
    const b = $("#ca-analizar");
    b.disabled = true;
    b.textContent = "Analizando…";
    try {
      await window.EstudioCartera.cargar();
      if (window.EstudioTecnico) await window.EstudioTecnico.cargar();
      if (window.EstudioEmpresas) await window.EstudioEmpresas.cargar();
      await window.EstudioCartera.actualizarPrecios();
      const r = analizar();
      try { localStorage.setItem(CLAVE, JSON.stringify(r)); } catch (e) { /* nada */ }
      pintar(r);
      comprobarCambios();
    } finally {
      b.disabled = false;
      b.textContent = "Analizar cartera";
    }
  }

  $("#ca-analizar").addEventListener("click", ejecutar);
  document.addEventListener("estudio:cartera-cambio", comprobarCambios);
  document.addEventListener("estudio:modulo", async (ev) => {
    if (ev.detail !== "cartera-analisis") return;
    await window.EstudioCartera.cargar();
    const g = comprobarCambios();
    if (g) pintar(g);
    else if (window.EstudioCartera.posiciones().length) ejecutar();
    else pintar(null);
  });
  window.EstudioCarteraAnalisis = { analizar, ejecutar };
})();
