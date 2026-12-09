/* Estudio · Inversiones — Fundamental · Empresas: ratios, gráficos y análisis automático por empresa */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const ok = (x) => typeof x === "number" && isFinite(x);
  const nf = (d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (x, d = 1) => (ok(x) ? `${nf(d).format(x * 100)} %` : "—");
  const veces = (x) => (ok(x) ? `${nf(1).format(x)}x` : "—");
  const milM = (x) => (ok(x) ? nf(1).format(x / 1e9) : "—");
  const st = { lista: null, fichas: {}, cargando: null, grafico: null };

  // ------------------------------------------------------------ vistas Empresas / Noticias
  $("#fund-vistas").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-vista]");
    if (!b) return;
    document.querySelectorAll("#fund-vistas .seg__btn").forEach((x) => x.classList.toggle("is-active", x === b));
    $("#fund-empresas").hidden = b.dataset.vista !== "empresas";
    $("#fund-noticias").hidden = b.dataset.vista !== "noticias";
  });

  // ------------------------------------------------------------ carga
  async function cargar() {
    if (st.lista || st.cargando) return st.cargando;
    st.cargando = (async () => {
      try {
        const r = await fetch("data/fundamental/latest.json", { cache: "no-cache" });
        if (!r.ok) throw new Error(r.status);
        st.lista = await r.json();
        await Promise.all(st.lista.empresas.filter((e) => e.estado !== "error").map(async (e) => {
          try {
            const f = await (await fetch(`data/fundamental/${e.id}.json`, { cache: "no-cache" })).json();
            const ratios = window.EstudioRatios.calcular(f);
            st.fichas[e.id] = { f, ratios, diag: ratios ? window.EstudioRatios.diagnostico(ratios) : null };
          } catch (err) { /* ficha no disponible */ }
        }));
        pintarTabla();
      } catch (e) {
        $("#emp-estado").textContent = "Sin datos todavía";
        $("#emp-tabla").replaceChildren(el("caption", "muted", "Las cuentas se descargan con la tarea de GitHub."));
      }
    })();
    return st.cargando;
  }

  // ------------------------------------------------------------ tabla
  const COLS = [
    ["Empresa", null],
    ["Ventas (crec. anual)", (r) => [pct(r.crec_ventas), r.crec_ventas >= 0.10 ? "pos" : r.crec_ventas < 0 ? "neg" : ""]],
    ["Margen operativo", (r) => [pct(r.margen_ebit), r.margen_ebit >= 0.20 ? "pos" : r.margen_ebit < 0.08 ? "neg" : ""]],
    ["ROIC medio", (r) => [pct(r.roic_medio), r.roic_medio >= 0.15 ? "pos" : r.roic_medio < 0.08 ? "neg" : ""]],
    ["Deuda neta / EBITDA", (r) => [r.ebitda_negativo ? "EBITDA < 0" : ok(r.dn_ebitda) && r.dn_ebitda <= 0 ? "Caja neta" : veces(r.dn_ebitda), r.ebitda_negativo || r.dn_ebitda > 3 ? "neg" : ok(r.dn_ebitda) && r.dn_ebitda <= 1.5 ? "pos" : ""]],
    ["Rent. FCF", (r) => [pct(r.fcf_yield), r.fcf_yield >= 0.05 ? "pos" : ok(r.fcf_yield) && r.fcf_yield < 0.02 ? "neg" : ""]],
    ["PER (vs su mediana)", (r) => [ok(r.per) ? `${nf(1).format(r.per)}${ok(r.per_vs_medio) ? ` (${r.per_vs_medio >= 0 ? "+" : ""}${nf(0).format(r.per_vs_medio * 100)} %)` : ""}` : "—", r.per_vs_medio <= -0.10 ? "pos" : r.per_vs_medio >= 0.25 ? "neg" : ""]],
    ["EV / EBITDA", (r) => [veces(r.ev_ebitda), r.ev_ebitda > 25 ? "neg" : ""]],
    ["Calidad", null], ["Solidez", null], ["Valoración", null],
  ];
  const claseNota = (v) => (/Alta|Atractiva/.test(v) ? "chip--alcista" : /Baja|Exigente/.test(v) ? "chip--bajista" : "chip--neutral");

  function pintarTabla() {
    const d = st.lista;
    const okN = d.empresas.filter((e) => e.estado === "ok").length;
    const f = new Date(d.actualizado).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
    $("#emp-estado").textContent = `Datos a ${f} · ${okN}/${d.empresas.length} empresas OK`;
    const err = $("#emp-errores");
    err.replaceChildren();
    const malas = d.empresas.filter((e) => e.estado !== "ok");
    if (malas.length) {
      err.append(el("strong", null, "Empresas con problemas"));
      const ul = el("ul");
      malas.forEach((e) => ul.append(el("li", null, `${e.nombre} (${e.ticker}): ${e.estado === "antiguo" ? "muestra los últimos datos guardados" : "sin datos"}. ${e.error || ""}`)));
      err.append(ul);
    }
    err.hidden = true;

    const t = $("#emp-tabla");
    t.replaceChildren();
    const thead = el("thead"), tr0 = el("tr");
    COLS.forEach(([h]) => tr0.append(el("th", null, h)));
    thead.append(tr0);
    const tbody = el("tbody");
    d.empresas.forEach((e) => {
      const x = st.fichas[e.id];
      const tr = el("tr");
      tr.id = `emp-fila-${e.id}`;
      const td0 = el("td");
      td0.append(el("span", "nombre", x ? x.f.nombre : e.nombre), el("span", "ticker", e.ticker));
      tr.append(td0);
      if (!x || !x.ratios) {
        const td = el("td", "muted", e.error || "Sin datos");
        td.colSpan = COLS.length - 1;
        tr.append(td);
      } else {
        COLS.slice(1, 8).forEach(([, fn]) => { const [txt, cls] = fn(x.ratios); tr.append(el("td", cls, txt)); });
        ["calidad", "solidez", "valoracion"].forEach((k) => { const td = el("td"); td.append(el("span", `chip ${claseNota(x.diag.notas[k])}`, x.diag.notas[k])); tr.append(td); });
        tr.addEventListener("click", () => abrir(e.id));
      }
      tbody.append(tr);
    });
    t.append(thead, tbody);
  }
  $("#emp-estado").addEventListener("click", () => { const e = $("#emp-errores"); if (e.childElementCount) e.hidden = !e.hidden; });

  // ------------------------------------------------------------ ficha
  function abrir(id) {
    const x = st.fichas[id];
    if (!x) return;
    const { f, ratios: r, diag } = x;
    $("#emp-titulo").textContent = f.nombre;
    $("#emp-sub").textContent = [f.ticker, f.sector, f.industria, f.pais, `cifras en ${f.moneda_cuentas || f.moneda}`, `ejercicios ${r.desde}-${r.hasta}`].filter(Boolean).join(" · ");
    const c = $("#emp-cuerpo");
    c.replaceChildren();

    const cab = el("div", "emp-resumen");
    cab.append(el("p", "emp-frase", diag.resumen));
    const chips = el("div", "an__meta");
    [["Calidad", diag.notas.calidad], ["Solidez", diag.notas.solidez], ["Valoración", diag.notas.valoracion]].forEach(([k, v]) => chips.append(el("span", `chip ${claseNota(v)}`, `${k}: ${v}`)));
    cab.append(chips);
    const acc = el("div", "acciones");
    const b1 = el("button", "btn btn--primary", "Hacer Investment Score");
    b1.type = "button";
    b1.addEventListener("click", () => { $("#emp-detalle").close(); window.EstudioAnalisis && window.EstudioAnalisis.nuevo(`tec:${id}`); });
    const b2 = el("button", "btn", "Ver cotización");
    b2.type = "button";
    b2.addEventListener("click", async () => { $("#emp-detalle").close(); await window.EstudioTecnico.cargar(); window.EstudioTecnico.abrir(id); });
    acc.append(b1, b2);
    cab.append(acc);
    c.append(cab);

    const cols = el("div", "emp-cols");
    [["Puntos fuertes", diag.fuertes, "pos"], ["Puntos débiles", diag.debiles, "neg"], ["Alertas", diag.alertas, "alerta"]].forEach(([t, items, cls]) => {
      const box = el("div", `emp-lista emp-lista--${cls}`);
      box.append(el("h4", null, t));
      const ul = el("ul");
      (items.length ? items : ["Nada destacable."]).forEach((i) => ul.append(el("li", items.length ? null : "muted", i)));
      box.append(ul);
      cols.append(box);
    });
    c.append(cols);

    const g = el("div", "chart-box emp-grafico");
    const cv = el("canvas");
    cv.id = "emp-chart";
    g.append(cv);
    c.append(el("h4", "emp-h4", `Ventas, beneficio neto y flujo de caja libre (miles de millones de ${f.moneda_cuentas || f.moneda})`), g);

    // tabla por ejercicio
    const tw = el("div", "tabla-wrap");
    const t = el("table", "tec-tabla emp-anos");
    const filas = [
      ["Ventas", (a) => milM(a.ventas)],
      ["Crecimiento de ventas", (a) => pct(a.crec_ventas)],
      ["Beneficio neto", (a) => milM(a.beneficio)],
      ["Margen operativo", (a) => pct(a.margen_ebit)],
      ["Margen neto", (a) => pct(a.margen_neto)],
      ["ROIC", (a) => pct(a.roic)],
      ["Flujo de caja libre", (a) => milM(a.fcf)],
      ["PER al cierre del ejercicio", (a) => (ok(a.per) ? nf(1).format(a.per) : "—")],
    ];
    const h = el("tr");
    h.append(el("th", null, "Ejercicio"));
    r.porAno.forEach((a) => h.append(el("th", null, String(a.ejercicio))));
    t.append(h);
    filas.forEach(([n, fn]) => { const tr = el("tr"); tr.append(el("td", null, n)); r.porAno.forEach((a) => tr.append(el("td", null, fn(a)))); t.append(tr); });
    tw.append(t);
    c.append(el("h4", "emp-h4", "Evolución por ejercicio"), tw);

    const actuales = [
      ["Capitalización", ok(r.capitalizacion) ? `${milM(r.capitalizacion)} mil M ${f.moneda}` : "—"],
      ["PER actual", ok(r.per) ? nf(1).format(r.per) : "—"],
      ["PER mediano del periodo", ok(r.per_medio) ? nf(1).format(r.per_medio) : "—"],
      ["PER esperado (Yahoo)", ok(f.per_futuro) ? nf(1).format(f.per_futuro) : "—"],
      ["EV / EBITDA", veces(r.ev_ebitda)],
      ["Rentabilidad por FCF", pct(r.fcf_yield)],
      ["Deuda neta", ok(r.deuda_neta) ? `${milM(r.deuda_neta)} mil M` : "—"],
      ["Deuda neta / EBITDA", r.ebitda_negativo ? "EBITDA negativo" : veces(r.dn_ebitda)],
      ["Margen EBITDA", pct(r.margen_ebitda)],
      ["Margen de FCF", pct(r.margen_fcf)],
    ];
    const t2 = el("table", "tabla emp-actual");
    actuales.forEach(([k, v]) => { const tr = el("tr"); tr.append(el("td", null, k), el("td", null, v)); t2.append(tr); });
    c.append(el("h4", "emp-h4", "Ratios actuales"), t2);
    c.append(el("p", "muted small", `Fuente: ${f.fuente}. ROIC = EBIT × (1 − impuestos) / (patrimonio + deuda − caja). Las referencias (por ejemplo, deuda neta / EBITDA por debajo de 2,5 veces) son orientativas y no tienen en cuenta el sector. Herramienta de estudio, no asesoramiento.`));

    const dlg = $("#emp-detalle");
    if (!dlg.open) dlg.showModal();
    dibujar(r, f);
  }

  function dibujar(r, f) {
    if (st.grafico) { st.grafico.destroy(); st.grafico = null; }
    if (!window.Chart) return;
    const lab = r.porAno.map((a) => String(a.ejercicio));
    const serie = (k) => r.porAno.map((a) => (ok(a[k]) ? a[k] / 1e9 : null));
    st.grafico = new Chart($("#emp-chart"), {
      type: "bar",
      data: {
        labels: lab,
        datasets: [
          { label: "Ventas", data: serie("ventas"), backgroundColor: css("--accent") },
          { label: "Beneficio neto", data: serie("beneficio"), backgroundColor: css("--verde") },
          { label: "Flujo de caja libre", data: serie("fcf"), backgroundColor: css("--amarillo") },
        ],
      },
      options: {
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${nf(1).format(c.parsed.y)} mil M ${f.moneda_cuentas || f.moneda}` } } },
        scales: { y: { grid: { color: css("--line") } }, x: { grid: { display: false } } },
      },
    });
  }

  $("#emp-cerrar").addEventListener("click", () => $("#emp-detalle").close());
  document.addEventListener("estudio:modulo", (ev) => { if (ev.detail === "fundamental") cargar(); });
  window.EstudioEmpresas = { cargar, abrir, ficha: (id) => st.fichas[id] };
})();
