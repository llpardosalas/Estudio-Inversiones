/* Estudio · Inversiones — Editor de texto con formato para las secciones de explicación de «Mis análisis».
   Sustituye a la vista cada <textarea data-formato>, que se queda oculta y guarda el HTML ya limpio.
   Solo admite un conjunto pequeño de etiquetas; el texto antiguo sin formato se convierte al abrirlo. */
(function () {
  "use strict";

  const PERMITIDAS = new Set(["B", "STRONG", "I", "EM", "U", "H3", "H4", "UL", "OL", "LI", "P", "BR", "DIV", "MARK", "SPAN", "BLOCKQUOTE", "IMG"]);
  // solo imágenes incrustadas (data:) de tipos de imagen normales; nunca enlaces externos
  const IMG_OK = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
  const MAX_LADO = 1400;
  const COLORES = { verde: "#1a8a4a", rojo: "#c0392b", azul: "#1D7EC4" };
  const COLORES_OK = new Set(Object.values(COLORES).map((c) => c.toLowerCase()));
  const editores = new Map();

  const esHTML = (t) => /<\/?(b|strong|i|em|u|h3|h4|ul|ol|li|p|br|div|mark|span|blockquote|img)\b/i.test(t || "");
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
        if (n.tagName === "IMG") {
          const src = n.getAttribute("src") || "";
          [...n.attributes].forEach((a) => n.removeAttribute(a.name));
          if (IMG_OK.test(src)) n.setAttribute("src", src); else n.remove();
          return;
        }
        const color = hex(n.style && n.style.color);
        [...n.attributes].forEach((a) => n.removeAttribute(a.name));
        if ((n.tagName === "SPAN") && COLORES_OK.has(color)) n.style.color = color;
        if (n.tagName === "SPAN" && !n.getAttribute("style")) n.replaceWith(...n.childNodes);
      });
    })(raiz);
    if (!raiz.textContent.trim() && !raiz.querySelector("img")) return "";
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
    ["imagen", "🖼 Imagen", "Añadir una imagen (también puedes pegar una captura con Ctrl+V o arrastrarla)"],
    ["limpiar", "Quitar formato", "Quitar el formato de la selección"],
  ];

  // reduce la imagen (máx. 1400 px de lado) y la pasa a JPEG para que ocupe poco en el navegador
  function reducir(file) {
    return new Promise((ok, mal) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, MAX_LADO / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        ok(c.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); mal(new Error("imagen no válida")); };
      img.src = url;
    });
  }

  // inserta imágenes donde estaba el cursor (o al final)
  async function insertarImagenes(files, ed, rango) {
    const imgs = [...files].filter((f) => /^image\//.test(f.type));
    if (!imgs.length) return;
    ed.aviso("Añadiendo imagen…");
    let kb = 0;
    for (const f of imgs) {
      try {
        const data = await reducir(f);
        kb += Math.round((data.length * 3) / 4 / 1024);
        ed.area.focus();
        const sel = window.getSelection();
        if (rango && ed.area.contains(rango.commonAncestorContainer)) { sel.removeAllRanges(); sel.addRange(rango); }
        else { const r = document.createRange(); r.selectNodeContents(ed.area); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
        document.execCommand("insertHTML", false, `<img src="${data}"><br>`);
        rango = sel.rangeCount ? sel.getRangeAt(0) : null;
      } catch (e) { ed.aviso("No se pudo leer la imagen."); return; }
    }
    ed.area.dispatchEvent(new Event("input", { bubbles: true }));
    ed.aviso(`${imgs.length > 1 ? `${imgs.length} imágenes añadidas` : "Imagen añadida"} (${kb} KB). Para quitarla, haz clic detrás y pulsa borrar.`);
  }

  function aplicar(cmd, area, ed) {
    if (cmd === "imagen") { ed.elegirImagen(); return; }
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
      b.addEventListener("click", () => aplicar(cmd, area, editores.get(ta)));
      barra.append(b);
    });
    area.addEventListener("input", () => { ta.value = limpiar(area.innerHTML); });
    // al pegar: una captura se añade como imagen; el texto, sin los estilos de otras webs
    area.addEventListener("paste", (e) => {
      e.preventDefault();
      const cd = e.clipboardData || window.clipboardData;
      const files = cd.files && cd.files.length ? cd.files : [...(cd.items || [])].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter(Boolean);
      if (files.length) { const sel = window.getSelection(); insertarImagenes(files, editores.get(ta), sel.rangeCount ? sel.getRangeAt(0) : null); return; }
      const t = cd.getData("text/plain");
      document.execCommand("insertHTML", false, escapar(t).replace(/\n/g, "<br>"));
    });
    // arrastrar fotos al cuadro
    area.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); caja.classList.add("edt--soltar"); } });
    area.addEventListener("dragleave", () => caja.classList.remove("edt--soltar"));
    area.addEventListener("drop", (e) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      caja.classList.remove("edt--soltar");
      let rango = null;
      if (document.caretRangeFromPoint) rango = document.caretRangeFromPoint(e.clientX, e.clientY);
      insertarImagenes(e.dataTransfer.files, editores.get(ta), rango);
    });
    // recordar dónde estaba el cursor para insertar ahí la imagen elegida con el botón
    let ultimoRango = null;
    const recordar = () => { const sel = window.getSelection(); if (sel.rangeCount && area.contains(sel.getRangeAt(0).commonAncestorContainer)) ultimoRango = sel.getRangeAt(0).cloneRange(); };
    area.addEventListener("keyup", recordar);
    area.addEventListener("mouseup", recordar);
    area.addEventListener("input", recordar);
    const fichero = document.createElement("input");
    fichero.type = "file";
    fichero.accept = "image/*";
    fichero.multiple = true;
    fichero.hidden = true;
    fichero.addEventListener("change", () => { insertarImagenes(fichero.files, editores.get(ta), ultimoRango); fichero.value = ""; });
    const nota = document.createElement("div");
    nota.className = "edt__nota";
    caja.append(barra, area, nota, fichero);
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
    let tAviso = null;
    const ed = {
      area,
      refrescar: () => { area.innerHTML = aHTML(ta.value); ta.value = limpiar(area.innerHTML); nota.textContent = ""; },
      elegirImagen: () => fichero.click(),
      aviso: (t) => { nota.textContent = t; clearTimeout(tAviso); tAviso = setTimeout(() => (nota.textContent = ""), 6000); },
    };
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
