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
      const ir = modulo === "cartera-analisis" ? "cartera" : modulo === "activo" ? "tecnico" : modulo;
      barra.querySelectorAll("[data-ir]").forEach((x) => x.classList.toggle("is-active", x.dataset.ir === ir));
    };
    document.addEventListener("estudio:modulo", (ev) => marcar(ev.detail));
    const activo = document.querySelector("#modulos .subtab.is-active");
    marcar(activo ? activo.dataset.modulo : "inicio");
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

/* ================= movimiento suave ================= */
(function () {
  "use strict";
  const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const raiz = document.documentElement;

  // ---------- 1. transición entre pantallas (View Transitions, si el navegador la tiene) ----------
  if (document.startViewTransition && !reducir) {
    raiz.classList.add("vt");
    let dentro = false;
    document.addEventListener("click", (ev) => {
      if (dentro) return;
      const b = ev.target.closest("#modulos [data-modulo], #grupos [data-grupo], #barra-inferior [data-ir], #macro-vistas [data-vista], #act-vistas [data-vista], #fi-pestanas [data-pestana]");
      if (!b || b.classList.contains("is-active")) return;
      ev.stopImmediatePropagation();
      ev.preventDefault();
      dentro = true;
      const t = document.startViewTransition(() => { b.click(); });
      t.finished.finally(() => { dentro = false; });
      // si el navegador se salta la transición, el clic ya se ha hecho dentro del callback
    }, true);
  }

  // ---------- 2. indicador que se desliza en píldoras y pestañas ----------
  const ACTIVO = ".is-active";
  function conIndicador(cont) {
    if (cont.dataset.indicador) return;
    cont.dataset.indicador = "1";
    cont.classList.add("con-indicador");
    const ind = document.createElement("span");
    ind.className = "indicador";
    ind.setAttribute("aria-hidden", "true");
    cont.prepend(ind);
    let primera = true;
    const mover = () => {
      if (ind.parentNode !== cont) cont.prepend(ind); // un módulo ha vuelto a pintar los botones
      const a = [...cont.querySelectorAll(ACTIVO)].find((x) => x.offsetParent !== null && x !== ind);
      if (!a || !cont.offsetWidth) { ind.style.opacity = "0"; return; }
      if (primera) ind.style.transition = "none";
      ind.style.opacity = "1";
      ind.style.width = `${a.offsetWidth}px`;
      ind.style.height = `${a.offsetHeight}px`;
      ind.style.transform = `translate(${a.offsetLeft}px, ${a.offsetTop}px)`;
      if (primera) { ind.getBoundingClientRect(); ind.style.transition = ""; primera = false; }
    };
    new MutationObserver(mover).observe(cont, { attributes: true, childList: true, subtree: true, attributeFilter: ["class", "hidden"] });
    new ResizeObserver(mover).observe(cont);
    mover();
  }
  const prepararIndicadores = (r) => (r || document).querySelectorAll(".seg, #modulos, #grupos").forEach(conIndicador);

  // ---------- 3. números que se animan al cambiar ----------
  const formato = (txt) => {
    const m = txt.match(/^([^\d−-]*)([−-]?[\d.]+(?:,\d+)?)(.*)$/s);
    if (!m) return null;
    const dec = (m[2].split(",")[1] || "").length;
    const n = Number(m[2].replace("−", "-").replace(/\./g, "").replace(",", "."));
    return isFinite(n) ? { pre: m[1], n, dec, suf: m[3], neg: m[2].startsWith("−") } : null;
  };
  function animarNumero(el) {
    if (!el || el.dataset.anima) return;
    el.dataset.anima = "1";
    // el observador avisa más tarde (no al momento), así que se distinguen las escrituras propias por su texto
    let anterior = el.textContent, raf = 0, escrito = null;
    new MutationObserver(() => {
      const nuevo = el.textContent;
      if (nuevo === escrito) return;
      const a = formato(anterior), b = formato(nuevo);
      anterior = nuevo;
      if (reducir || !a || !b || a.n === b.n || a.suf.trim() !== b.suf.trim()) return;
      cancelAnimationFrame(raf);
      const nf = new Intl.NumberFormat("es-ES", { minimumFractionDigits: b.dec, maximumFractionDigits: b.dec });
      const t0 = performance.now(), dur = 650;
      const paso = (t) => {
        const k = Math.min(1, (t - t0) / dur);
        const e = 1 - Math.pow(1 - k, 3);
        const v = a.n + (b.n - a.n) * e;
        escrito = k < 1 ? `${b.pre}${nf.format(v).replace("-", "−")}${b.suf}` : nuevo;
        el.textContent = escrito;
        if (k < 1) raf = requestAnimationFrame(paso);
      };
      raf = requestAnimationFrame(paso);
    }).observe(el, { childList: true, characterData: true, subtree: true });
  }

  // ---------- 4. ventanas que también se animan al cerrarse ----------
  if (!reducir && window.HTMLDialogElement) {
    const cerrar = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.close = function (v) {
      if (!this.open || this.classList.contains("cerrando")) return cerrar.call(this, v);
      this.classList.add("cerrando");
      const fin = () => { this.classList.remove("cerrando"); cerrar.call(this, v); };
      setTimeout(fin, 190);
    };
    document.addEventListener("cancel", (e) => {
      if (e.target instanceof HTMLDialogElement) { e.preventDefault(); e.target.close(); }
    }, true);
  }

  // ---------- 5. tarjetas que aparecen al bajar ----------
  const SELECTOR = "main .card, main .var, main .nemp, main .ca-sem";
  let io = null;
  if (!reducir && "IntersectionObserver" in window) {
    io = new IntersectionObserver((entradas) => {
      entradas.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.classList.add("visto");
        io.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -6% 0px" });
  }
  function revelar(el) {
    if (!io || el.dataset.revelar) return;
    el.dataset.revelar = "1";
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight && r.bottom > 0) return; // lo que ya se ve no se anima
    el.classList.add("revelar");
    io.observe(el);
  }

  function preparar(r) {
    prepararIndicadores(r);
    document.querySelectorAll("#ca-hero-valor, .ca-salud__num, .score, .ca-kpi strong").forEach(animarNumero);
    (r || document).querySelectorAll(SELECTOR).forEach(revelar);
  }
  // los módulos pintan su contenido más tarde: se vigila lo que se añade
  let pendiente = false;
  new MutationObserver(() => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => { pendiente = false; preparar(); });
  }).observe(document.body, { childList: true, subtree: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => preparar());
  else preparar();
})();
