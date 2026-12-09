/* Estudio · Inversiones — Investment Score
   Cuestionario de primer vistazo (config/investment-score.json, la misma fuente que el Excel).
   Calcula la puntuación igual que el Excel y sugiere respuestas a partir de los datos de la web. */
(function () {
  "use strict";

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const nf = (d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
  let CFG = null;
  let cargando = null;

  function cargar() {
    if (CFG) return Promise.resolve(CFG);
    if (!cargando) {
      cargando = fetch("config/investment-score.json", { cache: "no-cache" })
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then((d) => (CFG = d));
    }
    return cargando;
  }

  const opciones = (p) => CFG.respuestas[p.respuesta || "spn"];
  const puntos = (p, v) => { const o = opciones(p).find((x) => x.t === v); return o ? o.p : null; };

  // ------------------------------------------------------------ cálculo (mismas reglas que el Excel)
  function calcular(tipo, estado) {
    const q = CFG.cuestionarios[tipo];
    const u = CFG.umbrales;
    const resp = (estado && estado.respuestas) || {};
    const filtro = (estado && estado.filtro) || {};
    const bloques = {};
    q.preguntas.forEach((p) => {
      const b = (bloques[p.bloque] = bloques[p.bloque] || { suma: 0, peso: 0, pesoTotal: 0 });
      b.pesoTotal += p.peso;
      const pt = puntos(p, resp[p.id]);
      if (pt != null) { b.suma += pt * p.peso; b.peso += p.peso; }
    });
    const pct = (b) => (b.peso ? b.suma / (10 * b.peso) : null);
    let fundamental = null, tecnicoCuenta = true;
    if (q.puerta) {
      const fb = q.puerta.bloques_fundamentales.map((n) => bloques[n]);
      const s = fb.reduce((a, b) => a + b.suma, 0), w = fb.reduce((a, b) => a + b.peso, 0);
      fundamental = w ? s / (10 * w) : null;
      tecnicoCuenta = fundamental != null && fundamental >= u.puerta_fundamental;
    }
    let total = 0;
    q.preguntas.forEach((p) => {
      const pt = puntos(p, resp[p.id]);
      if (pt == null) return;
      if (q.puerta && p.bloque === q.puerta.bloque_condicionado && !tecnicoCuenta) return;
      total += pt * p.peso;
    });
    const score = total / 10;
    const faltan = q.filtro.filter((f) => !filtro[f.id]).length + q.preguntas.filter((p) => puntos(p, resp[p.id]) == null).length;
    const filtroNo = q.filtro.some((f) => filtro[f.id] === "No");
    const eliminada = q.preguntas.filter((p) => p.eliminatoria && resp[p.id] === "No");
    let veredicto, detalle = "";
    if (filtroNo) { veredicto = "NO APTO"; detalle = "No supera el filtro previo"; }
    else if (eliminada.length) { veredicto = "DESFAVORABLE"; detalle = "Falla una pregunta eliminatoria"; }
    else if (faltan) { veredicto = "INCOMPLETO"; detalle = `Faltan ${faltan} respuestas`; }
    else veredicto = score >= u.favorable ? "FAVORABLE" : score >= u.moderada ? "MODERADA" : "DESFAVORABLE";
    const t = q.tamano;
    const tamano = veredicto === "FAVORABLE" ? `Posición completa: hasta el ${nf(1).format(t.favorable * 100)} % de la cartera (${t.texto})`
      : veredicto === "MODERADA" ? `Media posición: hasta el ${nf(1).format(t.moderada * 100)} % de la cartera (${t.texto})`
      : veredicto === "INCOMPLETO" ? "Completa el cuestionario" : "No comprar";
    return {
      tipo, score, veredicto, detalle, tamano, faltan, fundamental, tecnicoCuenta,
      bloques: Object.entries(bloques).map(([nombre, b]) => ({ nombre, pct: pct(b), peso: b.pesoTotal })),
      eliminatorias: eliminada.map((p) => p.texto),
    };
  }

  // ------------------------------------------------------------ sugerencias a partir de los datos
  function rsiMensual(ohlcv) {
    const porMes = new Map();
    ohlcv.forEach((r) => { if (r[4] != null) porMes.set(r[0].slice(0, 7), r[4]); });
    const c = [...porMes.values()];
    if (c.length < 16) return null;
    const a = 1 / 14;
    let g = null, p = null, v = null;
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
      g = g === null ? up : a * up + (1 - a) * g;
      p = p === null ? dn : a * dn + (1 - a) * p;
      if (i >= 14) v = p === 0 ? 100 : 100 - 100 / (1 + g / p);
    }
    return v;
  }

  async function sugerencias(tipo, activo) {
    await cargar();
    const out = {};
    const q = CFG.cuestionarios[tipo];
    const autos = new Set(q.preguntas.filter((p) => p.auto).map((p) => p.auto));
    const macro = window.Estudio && window.Estudio.datos;
    const serie = (id) => macro && macro.series.find((s) => s.id === id);

    // técnico: solo con un activo de la pestaña Técnico
    if (activo && activo.startsWith("tec:") && window.EstudioTecnico) {
      await window.EstudioTecnico.cargar();
      const d = window.EstudioTecnico.datos();
      const a = d && d.activos.find((x) => x.id === activo.slice(4));
      if (a && a.estado !== "error") {
        if (autos.has("caida52") && a.dist_max52 != null) {
          const c = -a.dist_max52;
          out.caida52 = { v: c > 30 ? "Más de 30 %" : c > 20 ? "Entre 20 % y 30 %" : c > 10 ? "Entre 10 % y 20 %" : "Menos de 10 %", dato: `${nf(1).format(a.dist_max52)} % desde el máximo de 52 semanas` };
        }
        if (autos.has("mm200") && a.sma200) {
          const dist = (a.precio / a.sma200 - 1) * 100;
          out.mm200 = { v: dist <= 5 ? "Por debajo o a menos del 5 %" : dist <= 15 ? "Entre 5 % y 15 % por encima" : "Más del 15 % por encima", dato: `${dist >= 0 ? "+" : ""}${nf(1).format(dist)} % frente a la media de 200 sesiones` };
        }
        if (autos.has("rsi_mensual") || autos.has("minimos")) {
          try {
            const r = await fetch(`data/tecnico/${a.id}.json`, { cache: "no-cache" });
            const ohlcv = (await r.json()).ohlcv;
            const rsi = rsiMensual(ohlcv);
            if (autos.has("rsi_mensual") && rsi != null) out.rsi_mensual = { v: rsi < 40 ? "Menos de 40" : rsi <= 50 ? "Entre 40 y 50" : "Más de 50", dato: `RSI mensual ${nf(0).format(rsi)}` };
            const lows = ohlcv.map((x) => x[3] ?? x[4]).filter((x) => x != null);
            if (autos.has("minimos") && lows.length > 45) {
              const reciente = Math.min(...lows.slice(-21)), previo = Math.min(...lows.slice(-42, -21));
              const dif = (reciente / previo - 1) * 100;
              out.minimos = { v: dif >= 0 ? "Sí" : dif >= -2 ? "Puede" : "No", dato: `Mínimo del último mes ${dif >= 0 ? "+" : ""}${nf(1).format(dif)} % frente al del mes anterior` };
            }
          } catch (e) { /* sin datos de cotización */ }
        }
      }
    }
    // fundamental: cuentas anuales de la empresa (data/fundamental/)
    if (activo && activo.startsWith("tec:") && window.EstudioRatios) {
      try {
        const r = await fetch(`data/fundamental/${activo.slice(4)}.json`, { cache: "no-cache" });
        if (r.ok) {
          const ratios = window.EstudioRatios.calcular(await r.json());
          Object.entries(window.EstudioRatios.sugerencias(ratios)).forEach(([k, v]) => { if (autos.has(k)) out[k] = v; });
        }
      } catch (e) { /* sin cuentas de esta empresa */ }
    }
    // macro (EE. UU., la referencia de los mercados globales)
    if (macro) {
      const reg = macro.regimen && macro.regimen.US;
      if (autos.has("regimen") && reg && reg.disponible) {
        const c = reg.cuadrante;
        out.regimen = { v: /Goldilocks|Reflación/.test(c) ? "Sí" : /Estanflación/.test(c) ? "No" : "Puede", dato: `Régimen en EE. UU.: ${c}` };
      }
      const rec = macro.recesion_us;
      if (autos.has("recesion") && rec) out.recesion = { v: rec.puntos <= 1 ? "Sí" : rec.puntos <= 3 ? "Puede" : "No", dato: `Panel de recesión: ${rec.puntos}/6 señales` };
      const tipo2 = serie("us_2y"), oficial = serie("us_policy_rate");
      if (autos.has("liquidez") && tipo2 && oficial && tipo2.ultimo && oficial.ultimo) {
        const dif = tipo2.ultimo.valor - oficial.ultimo.valor;
        out.liquidez = { v: dif < -0.25 ? "Sí" : dif <= 0.25 ? "Puede" : "No", dato: `Bono a 2 años ${nf(2).format(tipo2.ultimo.valor)} % frente al tipo de la Fed ${nf(2).format(oficial.ultimo.valor)} % (${dif < -0.25 ? "el mercado espera bajadas" : dif <= 0.25 ? "espera tipos estables" : "espera subidas"})` };
      }
      const hy = serie("us_hy_oas");
      if (autos.has("credito") && hy && hy.semaforo) out.credito = { v: hy.semaforo === "verde" ? "Sí" : hy.semaforo === "amarillo" ? "Puede" : "No", dato: `Diferencial high yield ${nf(2).format(hy.ultimo.valor)} %` };
    }
    return out;
  }

  // ------------------------------------------------------------ formulario
  /* Dibuja el cuestionario en `caja`. `estado` = {tipo, filtro:{}, respuestas:{}, datos:{}} se modifica en sitio. */
  async function pintar(caja, estado, alCambiar) {
    await cargar();
    caja.replaceChildren();
    if (!estado.tipo) { caja.append(el("p", "muted small", "Elige el tipo de activo para ver el cuestionario.")); return; }
    const q = CFG.cuestionarios[estado.tipo];
    estado.filtro = estado.filtro || {};
    estado.respuestas = estado.respuestas || {};
    estado.datos = estado.datos || {};

    const resultado = el("div", "sc-resultado");
    const mini = el("div", "sc-mini");
    const refrescar = () => {
      const r = calcular(estado.tipo, estado);
      pintarResultado(resultado, r);
      pintarMini(mini, r);
      if (alCambiar) alCambiar();
    };

    const selector = (valor, ops, onChange) => {
      const s = el("select", "sc-select");
      s.append(new Option("—", ""));
      ops.forEach((o) => s.append(new Option(o.t, o.t)));
      s.value = valor || "";
      s.addEventListener("change", () => { onChange(s.value); refrescar(); });
      return s;
    };

    const filtro = el("div", "sc-grupo");
    filtro.append(el("h4", null, "Filtro previo"));
    q.filtro.forEach((f) => {
      const fila = el("div", "sc-fila");
      fila.append(el("div", "sc-texto", f.texto), selector(estado.filtro[f.id], CFG.respuestas.sn, (v) => { estado.filtro[f.id] = v; }));
      filtro.append(fila);
    });
    caja.append(filtro);

    let bloqueActual = null, grupo = null;
    q.preguntas.forEach((p) => {
      if (p.bloque !== bloqueActual) {
        bloqueActual = p.bloque;
        grupo = el("div", "sc-grupo");
        const t = el("h4", null, p.bloque);
        t.append(el("span", "muted", ` · ${nf(0).format(q.preguntas.filter((x) => x.bloque === p.bloque).reduce((a, x) => a + x.peso, 0) * 100)} %`));
        grupo.append(t);
        caja.append(grupo);
      }
      const fila = el("div", "sc-fila");
      fila.id = `sc-${p.id}`;
      const texto = el("div", "sc-texto");
      texto.append(document.createTextNode(p.texto));
      if (p.eliminatoria) texto.append(el("span", "etq etq--elim", "eliminatoria"));
      if (p.ayuda) texto.append(el("div", "sc-ayuda", p.ayuda));
      const dato = el("div", "sc-dato", estado.datos[p.id] || "");
      texto.append(dato);
      fila.append(texto, selector(estado.respuestas[p.id], opciones(p), (v) => { estado.respuestas[p.id] = v; delete estado.datos[p.id]; dato.textContent = ""; }));
      grupo.append(fila);
    });
    caja.append(resultado, mini);
    refrescar();
  }

  const claseVeredicto = (v) => `sc-veredicto sc-${v.toLowerCase().replace(" ", "-")}`;
  function pintarMini(caja, r) {
    caja.replaceChildren(
      el("span", "sc-mini__pct", r.veredicto === "INCOMPLETO" ? "—" : `${nf(0).format(r.score * 100)} %`),
      el("span", claseVeredicto(r.veredicto), r.veredicto),
      el("span", "muted small", r.detalle || r.tamano)
    );
  }

  function pintarResultado(caja, r) {
    caja.replaceChildren();
    const cab = el("div", "sc-total");
    cab.append(el("span", "sc-pct", r.veredicto === "INCOMPLETO" ? "—" : `${nf(0).format(r.score * 100)} %`));
    cab.append(el("span", claseVeredicto(r.veredicto), r.veredicto));
    caja.append(cab);
    if (r.detalle) caja.append(el("p", "small muted", r.detalle));
    caja.append(el("p", "small", r.tamano));
    const barras = el("div", "sc-barras");
    r.bloques.forEach((b) => {
      const fila = el("div", "sc-barra");
      const cuenta = !(b.nombre === "Técnico" && CFG.cuestionarios[r.tipo].puerta && !r.tecnicoCuenta);
      fila.append(el("span", null, b.nombre));
      const pista = el("span", "sc-pista");
      const relleno = el("span", "sc-relleno");
      relleno.style.width = `${Math.round((b.pct || 0) * 100)}%`;
      if (!cuenta) relleno.classList.add("sc-relleno--off");
      pista.append(relleno);
      fila.append(pista, el("span", "sc-num", b.pct == null ? "—" : `${nf(0).format(b.pct * 100)} %`));
      barras.append(fila);
    });
    caja.append(barras);
    if (CFG.cuestionarios[r.tipo].puerta && r.fundamental != null && !r.tecnicoCuenta) {
      caja.append(el("p", "small muted", `El técnico no cuenta: el fundamental está en ${nf(0).format(r.fundamental * 100)} % y necesita ${nf(0).format(CFG.umbrales.puerta_fundamental * 100)} %.`));
    }
  }

  /* Rellena las preguntas automáticas. `soloVacias`: no pisa respuestas ya elegidas. Devuelve cuántas rellenó. */
  async function autorrellenar(estado, activo, soloVacias) {
    await cargar();
    const sug = await sugerencias(estado.tipo, activo);
    let n = 0;
    CFG.cuestionarios[estado.tipo].preguntas.forEach((p) => {
      const s = p.auto && sug[p.auto];
      if (!s || (soloVacias && estado.respuestas[p.id])) return;
      estado.respuestas[p.id] = s.v;
      estado.datos[p.id] = `Según los datos: ${s.dato}`;
      n++;
    });
    return n;
  }

  window.EstudioScore = { cargar, calcular, pintar, autorrellenar, config: () => CFG };
})();
