/* Estudio · Inversiones — comportamiento de la capa de diseño:
   cabecera que se compacta al bajar, barra de pestañas inferior en el móvil y estilo común de los gráficos. */
(function () {
  "use strict";

  // cabecera más fina al hacer scroll
  const top = document.querySelector(".top");
  let compacta = false;
  const alScroll = () => {
    const c = window.scrollY > 8;
    if (c !== compacta) { compacta = c; top.classList.toggle("top--compacta", c); }
  };
  window.addEventListener("scroll", alScroll, { passive: true });
  alScroll();

  // barra inferior: cada botón abre su apartado con la navegación de siempre
  const barra = document.getElementById("barra-inferior");
  if (barra) {
    barra.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-ir]");
      if (!b) return;
      const destino = document.querySelector(`#modulos [data-modulo="${b.dataset.ir}"]`);
      if (b.dataset.ir === "cartera") document.querySelector('#grupos [data-grupo="cartera"]').click();
      else if (destino) destino.click();
    });
    const marcar = (modulo) => {
      const ir = modulo === "cartera-analisis" ? "cartera" : modulo;
      barra.querySelectorAll("[data-ir]").forEach((x) => x.classList.toggle("is-active", x.dataset.ir === ir));
    };
    document.addEventListener("estudio:modulo", (ev) => marcar(ev.detail));
    const activo = document.querySelector("#modulos .subtab.is-active");
    marcar(activo ? activo.dataset.modulo : "macro");
  }

  // gráficos: letra del sistema, rejilla casi invisible y líneas finas
  function estiloGraficos() {
    if (!window.Chart || !Chart.defaults) return;
    const oscuro = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const d = Chart.defaults;
    d.font.family = getComputedStyle(document.body).fontFamily;
    d.font.size = 12;
    d.color = oscuro ? "#98989d" : "#6e6e73";
    d.borderColor = oscuro ? "rgba(255,255,255,.08)" : "rgba(0,0,0,.06)";
    if (d.elements && d.elements.line) { d.elements.line.borderWidth = 1.75; d.elements.line.tension = 0.25; }
    if (d.elements && d.elements.point) { d.elements.point.radius = 0; d.elements.point.hoverRadius = 4; }
    if (d.plugins && d.plugins.tooltip) {
      Object.assign(d.plugins.tooltip, { backgroundColor: oscuro ? "rgba(44,44,46,.95)" : "rgba(29,29,31,.92)", padding: 10, cornerRadius: 10, displayColors: false, titleFont: { weight: "600" } });
    }
    if (d.plugins && d.plugins.legend && d.plugins.legend.labels) Object.assign(d.plugins.legend.labels, { usePointStyle: true, boxWidth: 8, boxHeight: 8 });
  }
  estiloGraficos();
})();
