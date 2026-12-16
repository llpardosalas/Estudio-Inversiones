/* Estudio · Inversiones — Editor de texto con formato para las secciones de explicación de «Mis análisis».
   Sustituye a la vista cada <textarea data-formato>, que se queda oculta y guarda el HTML ya limpio.
   Solo admite un conjunto pequeño de etiquetas; el texto antiguo sin formato se convierte al abrirlo. */
(function () {
  "use strict";

  const PERMITIDAS = new Set(["B", "STRONG", "I", "EM", "U", "H3", "H4", "UL", "OL", "LI", "P", "BR", "DIV", "MARK", "SPAN", "BLOCKQUOTE"]);
  const COLORES = { verde: "#1a8a4a", rojo: "#c0392b", azul: "#1D7EC4" };
  const COLORES_OK = new Set(Object.values(COLORES).map((c) => c.toLowerCase()));
  const editores = new Map();

  const esHTML = (t) => /<\/?(b|strong|i|em|u|h3|h4|ul|ol|li|p|br|div|mark|span|blockquote)\b/i.test(t || "");
  const escapar = (t) => String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // pasa a un color en formato #rrggbb para compararlo con la lista permitida
  function hex(color) {
    const m = String(color || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (m) return `#${[m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, "0")).join("")}`;
    return String(color || "").trim().toLowerCase();
  }

  // deja solo las etiquetas y estilos permitidos
  function limpiar(html) {
    const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
    const raiz = doc.body.firstChild;
    (function recorrer(nodo) {
      [...nodo.childNodes].forEach((n) => {
        if (n.nodeType === 3) return;
        if (n.nodeType !== 1) { n.remove(); return; }
        recorrer(n);
        // la negrita y la cursiva del navegador a veces llegan como estilos
        if (n.tagName === "FONT" && n.getAttribute("color") && COLORES_OK.has(hex(n.getAttribute("color")))) {
          const s = doc.createElement("span");
          s.style.color = hex(n.getAttribute("color"));
          s.append(...n.childNodes);
          n.replaceWith(s);
          return;
        }
        if (!PERMITIDAS.has(n.tagName)) { n.replaceWith(...n.childNodes); return; }
        const color = hex(n.style && n.style.color);
        [...n.attributes].forEach((a) => n.removeAttribute(a.name));
        if ((n.tagName === "SPAN") && COLORES_OK.has(color)) n.style.color = color;
        if (n.tagName === "SPAN" && !n.getAttribute("style")) n.replaceWith(...n.childNodes);
      });
    })(raiz);
    if (!raiz.textContent.trim()) return "";
    return raiz.innerHTML.trim();
  }

  // texto guardado → HTML seguro para mostrar (el texto plano antiguo conserva sus saltos de línea)
  function aHTML(t) {
    if (!t) return "";
    return esHTML(t) ? limpiar(t) : escapar(t).replace(/\n/g, "<br>");
  }

  const BOTONES = [
    ["bold", "N", "Negrita (Ctrl+B)", "font-weight:700"],
    ["italic", "C", "Cursiva (Ctrl+I)", "font-style:italic"],
    ["underline", "S", "Subrayado (Ctrl+U)", "text-decoration:underline"],
    ["h3", "Título", "Título de apartado"],
    ["insertUnorderedList", "• Lista", "Lista con viñetas"],
    ["insertOrderedList", "1. Lista", "Lista numerada"],
    ["mark", "Resaltar", "Resaltar en amarillo"],
    ["verde", "A", "Texto en verde (a favor)", `color:${COLORES.verde};font-weight:700`],
    ["rojo", "A", "Texto en rojo (riesgo)", `color:${COLORES.rojo};font-weight:700`],
    ["azul", "A", "Texto en azul", `color:${COLORES.azul};font-weight:700`],
    ["limpiar", "Quitar formato", "Quitar el formato de la selección"],
  ];

  function aplicar(cmd, area) {
    area.focus();
    if (cmd === "h3") {
      const actual = (document.queryCommandValue("formatBlock") || "").toLowerCase();
      document.execCommand("formatBlock", false, actual === "h3" ? "p" : "h3");
    } else if (cmd === "mark") {
      const sel = window.getSelection();
      if (!sel.rangeCount || sel.isCollapsed) return;
      const r = sel.getRangeAt(0);
      const dentro = r.commonAncestorContainer.parentElement && r.commonAncestorContainer.parentElement.closest("mark");
      if (dentro) { dentro.replaceWith(...dentro.childNodes); }
      else {
        const m = document.createElement("mark");
        m.append(r.extractContents());
        r.insertNode(m);
      }
    } else if (COLORES[cmd]) {
      document.execCommand("styleWithCSS", false, true);
      document.execCommand("foreColor", false, COLORES[cmd]);
    } else if (cmd === "limpiar") {
      document.execCommand("removeFormat");
      document.execCommand("formatBlock", false, "p");
    } else {
      document.execCommand(cmd);
    }
    area.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function mejorar(ta) {
    if (editores.has(ta)) return editores.get(ta);
    const caja = document.createElement("div");
    caja.className = "edt";
    const barra = document.createElement("div");
    barra.className = "edt__barra";
    barra.setAttribute("role", "toolbar");
    const area = document.createElement("div");
    area.className = "edt__area";
    area.contentEditable = "true";
    area.setAttribute("role", "textbox");
    area.setAttribute("aria-multiline", "true");
    area.style.minHeight = `${(Number(ta.getAttribute("rows")) || 3) * 1.6 + 1}em`;
    BOTONES.forEach(([cmd, txt, titulo, estilo]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "edt__btn";
      b.textContent = txt;
      b.title = titulo;
      b.setAttribute("aria-label", titulo);
      if (estilo) b.style.cssText = estilo;
      // mousedown evita que el botón se lleve el foco y se pierda la selección
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => aplicar(cmd, area));
      barra.append(b);
    });
    area.addEventListener("input", () => { ta.value = limpiar(area.innerHTML); });
    // al pegar, solo texto: evita traer estilos de otras webs
    area.addEventListener("paste", (e) => {
      e.preventDefault();
      const t = (e.clipboardData || window.clipboardData).getData("text/plain");
      document.execCommand("insertHTML", false, escapar(t).replace(/\n/g, "<br>"));
    });
    caja.append(barra, area);
    // dentro de un <label> el clic iría al textarea oculto: el contenedor pasa a ser un div
    const lab = ta.closest("label");
    if (lab) {
      const d = document.createElement("div");
      d.className = `${lab.className} edt-campo`;
      d.append(...lab.childNodes);
      lab.replaceWith(d);
    }
    ta.hidden = true;
    ta.after(caja);
    const ed = { area, refrescar: () => { area.innerHTML = aHTML(ta.value); ta.value = limpiar(area.innerHTML); } };
    editores.set(ta, ed);
    ed.refrescar();
    return ed;
  }

  function mejorarTodo(raiz) {
    (raiz || document).querySelectorAll("textarea[data-formato]").forEach(mejorar);
  }
  function refrescarTodo(raiz) {
    (raiz || document).querySelectorAll("textarea[data-formato]").forEach((ta) => mejorar(ta).refrescar());
  }

  document.addEventListener("DOMContentLoaded", () => mejorarTodo());
  window.EstudioEditor = { mejorar, mejorarTodo, refrescarTodo, aHTML, limpiar };
})();
