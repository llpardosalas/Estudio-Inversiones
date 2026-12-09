/* Estudio · Inversiones — ratios fundamentales y análisis automático.
   Entrada: una ficha {precio, capitalizacion, acciones, per_ttm, moneda, moneda_cuentas, anos:[{ejercicio, ventas, ebitda,
   ebit, beneficio, bpa, tasa_impuestos, deuda, caja, patrimonio, fcf, precio_cierre}]} — la de data/fundamental/ o la del
   formulario manual. Las referencias son las del Investment Score. */
(function () {
  "use strict";

  const ok = (x) => typeof x === "number" && isFinite(x);
  const div = (a, b) => (ok(a) && ok(b) && b !== 0 ? a / b : null);
  const media = (xs) => { const v = xs.filter(ok); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const mediana = (xs) => { const v = xs.filter(ok).sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const cagr = (a, b, n) => (ok(a) && ok(b) && a > 0 && b > 0 && n > 0 ? Math.pow(b / a, 1 / n) - 1 : null);

  function calcular(f) {
    const anos = [...(f.anos || [])].sort((a, b) => a.ejercicio - b.ejercicio);
    const n = anos.length;
    if (!n) return null;
    const u = anos[n - 1], p = anos[0];
    const r = { anos: n, desde: p.ejercicio, hasta: u.ejercicio, porAno: [] };

    anos.forEach((a, i) => {
      const capInv = ok(a.patrimonio) ? a.patrimonio + (a.deuda || 0) - (a.caja || 0) : null;
      const t = ok(a.tasa_impuestos) ? Math.min(Math.max(a.tasa_impuestos, 0), 0.5) : 0.21;
      r.porAno.push({
        ejercicio: a.ejercicio,
        ventas: a.ventas, beneficio: a.beneficio, fcf: a.fcf, ebitda: a.ebitda,
        crec_ventas: i ? div(a.ventas - anos[i - 1].ventas, anos[i - 1].ventas) : null,
        margen_ebit: div(a.ebit, a.ventas),
        margen_neto: div(a.beneficio, a.ventas),
        roic: capInv > 0 && ok(a.ebit) ? (a.ebit * (1 - t)) / capInv : null,
        per: ok(a.precio_cierre) && a.bpa > 0 ? a.precio_cierre / a.bpa : null,
      });
    });

    // crecimiento
    r.crec_ventas = cagr(p.ventas, u.ventas, n - 1);
    r.crec_beneficio = cagr(p.bpa > 0 ? p.bpa : p.beneficio, u.bpa > 0 ? u.bpa : u.beneficio, n - 1);
    r.anos_crecen = r.porAno.slice(1).filter((a) => a.crec_ventas > 0).length;
    // rentabilidad
    r.margen_ebit = div(u.ebit, u.ventas);
    r.margen_ebitda = div(u.ebitda, u.ventas);
    r.margen_neto = div(u.beneficio, u.ventas);
    r.tendencia_margen = ok(r.margen_ebit) && ok(r.porAno[0].margen_ebit) ? r.margen_ebit - r.porAno[0].margen_ebit : null;
    r.roic = r.porAno[n - 1].roic;
    r.roic_medio = media(r.porAno.map((a) => a.roic));
    // solidez
    r.deuda_neta = ok(u.deuda) || ok(u.caja) ? (u.deuda || 0) - (u.caja || 0) : null;
    r.dn_ebitda = u.ebitda > 0 ? div(r.deuda_neta, u.ebitda) : null;
    r.ebitda_negativo = ok(u.ebitda) && u.ebitda <= 0;
    r.fcf_positivos = anos.filter((a) => a.fcf > 0).length;
    r.fcf_con_dato = anos.filter((a) => ok(a.fcf)).length;
    r.margen_fcf = div(u.fcf, u.ventas);
    // valoración (solo si las cuentas y la cotización están en la misma moneda)
    r.misma_moneda = !f.moneda_cuentas || !f.moneda || f.moneda_cuentas === f.moneda;
    r.capitalizacion = f.capitalizacion || (ok(f.precio) && ok(f.acciones) ? f.precio * f.acciones : null);
    if (r.misma_moneda) {
      r.per = f.per_ttm || (u.bpa > 0 ? div(f.precio, u.bpa) : (u.beneficio > 0 ? div(r.capitalizacion, u.beneficio) : null));
      r.per_medio = mediana(r.porAno.map((a) => a.per)); // mediana: un año de beneficio anómalo no la distorsiona
      r.per_vs_medio = ok(r.per) && ok(r.per_medio) ? r.per / r.per_medio - 1 : null;
      r.ev = ok(r.capitalizacion) ? r.capitalizacion + (r.deuda_neta || 0) : null;
      r.ev_ebitda = u.ebitda > 0 ? div(r.ev, u.ebitda) : null;
      r.fcf_yield = div(u.fcf, r.capitalizacion);
    }
    return r;
  }

  // ------------------------------------------------------------ análisis automático
  const pc = (x, d = 1) => `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: d, minimumFractionDigits: d }).format(x * 100)} %`;
  const nx = (x, d = 1) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: d, minimumFractionDigits: d }).format(x);

  function diagnostico(r) {
    const fuertes = [], debiles = [], alertas = [];
    const nota = { calidad: 0, solidez: 0, valoracion: 0 };
    const sumar = (k, v) => { nota[k] += v; };

    if (ok(r.crec_ventas)) {
      if (r.crec_ventas >= 0.10) { fuertes.push(`Ventas creciendo un ${pc(r.crec_ventas)} anual (${r.desde}-${r.hasta}).`); sumar("calidad", 1); }
      else if (r.crec_ventas < 0) { debiles.push(`Ventas cayendo un ${pc(-r.crec_ventas)} anual (${r.desde}-${r.hasta}).`); sumar("calidad", -1); }
    }
    if (ok(r.crec_beneficio) && r.crec_beneficio < 0) debiles.push(`El beneficio por acción ha bajado un ${pc(-r.crec_beneficio)} anual.`);
    if (ok(r.margen_ebit)) {
      if (r.margen_ebit >= 0.20) { fuertes.push(`Margen operativo alto: ${pc(r.margen_ebit)}.`); sumar("calidad", 1); }
      else if (r.margen_ebit < 0.08) { debiles.push(`Margen operativo bajo: ${pc(r.margen_ebit)}.`); sumar("calidad", -1); }
    }
    if (ok(r.tendencia_margen) && r.tendencia_margen < -0.03) { alertas.push(`Los márgenes han caído ${nx(-r.tendencia_margen * 100)} puntos desde ${r.desde}.`); sumar("calidad", -1); }
    if (ok(r.roic_medio)) {
      if (r.roic_medio >= 0.15) { fuertes.push(`Rentabilidad sobre el capital (ROIC) alta: ${pc(r.roic_medio)} de media.`); sumar("calidad", 1); }
      else if (r.roic_medio < 0.08) { debiles.push(`ROIC bajo: ${pc(r.roic_medio)} de media; puede no cubrir su coste de capital.`); sumar("calidad", -1); }
    }
    if (r.ebitda_negativo) { alertas.push("EBITDA negativo: la empresa no genera resultado operativo."); sumar("solidez", -2); }
    else if (ok(r.dn_ebitda)) {
      if (r.dn_ebitda <= 0) { fuertes.push("Tiene más caja que deuda (caja neta)."); sumar("solidez", 2); }
      else if (r.dn_ebitda <= 1.5) { fuertes.push(`Deuda baja: ${nx(r.dn_ebitda)} veces el EBITDA.`); sumar("solidez", 1); }
      else if (r.dn_ebitda > 3) { debiles.push(`Deuda alta: ${nx(r.dn_ebitda)} veces el EBITDA.`); sumar("solidez", -2); }
    }
    if (r.fcf_con_dato) {
      if (r.fcf_positivos === r.fcf_con_dato) { fuertes.push(`Flujo de caja libre positivo los ${r.fcf_con_dato} años.`); sumar("solidez", 1); }
      else if (r.porAno[r.porAno.length - 1].fcf <= 0) { alertas.push("Flujo de caja libre negativo en el último ejercicio."); sumar("solidez", -1); }
    }
    if (!r.misma_moneda) alertas.push("Las cuentas y la cotización están en monedas distintas: no se calculan ratios de valoración.");
    if (ok(r.per_vs_medio)) {
      if (r.per_vs_medio <= -0.10) { fuertes.push(`El PER (${nx(r.per)}) está un ${pc(-r.per_vs_medio, 0)} por debajo de su mediana de ${r.anos} años (${nx(r.per_medio)}).`); sumar("valoracion", 1); }
      else if (r.per_vs_medio >= 0.25) { debiles.push(`El PER (${nx(r.per)}) está un ${pc(r.per_vs_medio, 0)} por encima de su mediana de ${r.anos} años (${nx(r.per_medio)}).`); sumar("valoracion", -1); }
    }
    if (ok(r.fcf_yield)) {
      if (r.fcf_yield >= 0.05) { fuertes.push(`Rentabilidad por flujo de caja libre del ${pc(r.fcf_yield)}.`); sumar("valoracion", 1); }
      else if (r.fcf_yield < 0.02) { debiles.push(`Rentabilidad por flujo de caja libre baja: ${pc(r.fcf_yield)}.`); sumar("valoracion", -1); }
    }
    if (ok(r.ev_ebitda) && r.ev_ebitda > 25) { debiles.push(`Valoración exigente: ${nx(r.ev_ebitda)} veces EV/EBITDA.`); sumar("valoracion", -1); }

    const nivel = (v, sinDato) => (sinDato ? "Sin datos" : v >= 2 ? "Alta" : v >= 0 ? "Media" : "Baja");
    const notas = {
      calidad: nivel(nota.calidad, !ok(r.margen_ebit)),
      solidez: nivel(nota.solidez, !ok(r.dn_ebitda) && !r.ebitda_negativo && !r.fcf_con_dato),
      valoracion: r.misma_moneda ? (nota.valoracion >= 1 ? "Atractiva" : nota.valoracion <= -1 ? "Exigente" : "Neutral") : "Sin datos",
    };
    const resumen = `Calidad ${notas.calidad.toLowerCase()}, solidez ${notas.solidez.toLowerCase()} y valoración ${notas.valoracion.toLowerCase()}.`;
    return { fuertes, debiles, alertas, notas, resumen };
  }

  // ------------------------------------------------------------ respuestas sugeridas para el Investment Score
  function sugerencias(r) {
    const s = {};
    if (!r) return s;
    if (ok(r.crec_ventas)) {
      const ambos = r.crec_ventas > 0 && (!ok(r.crec_beneficio) || r.crec_beneficio > 0);
      const constante = r.anos_crecen >= r.anos - 2;
      s.crecimiento = { v: ambos && constante ? "Sí" : r.crec_ventas > 0 ? "Puede" : "No", dato: `ventas ${pc(r.crec_ventas)} anual y beneficio por acción ${ok(r.crec_beneficio) ? pc(r.crec_beneficio) : "—"} (${r.desde}-${r.hasta})` };
    }
    if (ok(r.tendencia_margen)) s.margenes = { v: r.tendencia_margen >= -0.01 ? "Sí" : r.tendencia_margen >= -0.03 ? "Puede" : "No", dato: `margen operativo ${pc(r.margen_ebit)} (${r.tendencia_margen >= 0 ? "+" : ""}${nx(r.tendencia_margen * 100)} puntos desde ${r.desde}); compáralo con su sector` };
    if (ok(r.roic_medio)) s.roic = { v: r.roic_medio > 0.10 ? "Sí" : r.roic_medio > 0.06 ? "Puede" : "No", dato: `ROIC medio ${pc(r.roic_medio)}` };
    if (r.ebitda_negativo) s.solvencia = { v: "No", dato: "EBITDA negativo" };
    else if (ok(r.dn_ebitda)) s.solvencia = { v: r.dn_ebitda < 1.5 ? "Sí" : r.dn_ebitda < 2.5 ? "Puede" : "No", dato: r.dn_ebitda <= 0 ? "caja neta (más caja que deuda)" : `deuda neta / EBITDA ${nx(r.dn_ebitda)} veces` };
    if (r.fcf_con_dato) s.fcf = { v: r.fcf_positivos === r.fcf_con_dato ? "Sí" : r.fcf_positivos > r.fcf_con_dato / 2 ? "Puede" : "No", dato: `flujo de caja libre positivo ${r.fcf_positivos} de ${r.fcf_con_dato} años` };
    if (ok(r.per_vs_medio)) s.per_historico = { v: r.per_vs_medio <= 0.05 ? "Sí" : r.per_vs_medio <= 0.25 ? "Puede" : "No", dato: `PER ${nx(r.per)} frente a ${nx(r.per_medio)} de mediana en ${r.anos} años` };
    if (ok(r.fcf_yield)) s.fcf_yield = { v: r.fcf_yield > 0.04 ? "Sí" : r.fcf_yield > 0.025 ? "Puede" : "No", dato: `rentabilidad por flujo de caja libre ${pc(r.fcf_yield)}` };
    return s;
  }

  window.EstudioRatios = { calcular, diagnostico, sugerencias };
})();
