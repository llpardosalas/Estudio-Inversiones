/* Estudio · Inversiones — Sincronización entre dispositivos y app instalable.
   · Los datos del usuario (todo lo que la web guarda con claves "estudio.*") se suben CIFRADOS (AES-GCM con una clave
     sacada de su contraseña con PBKDF2) a un fichero de un repositorio PRIVADO suyo de GitHub, con su propia clave de acceso.
   · Cada dispositivo guarda en su navegador el repositorio, la clave de acceso y la contraseña (estudio.sync.config).
   · Mezcla: por apartado, gana el cambio más reciente; en las listas con id (análisis, posiciones, operaciones)
     se mezcla elemento a elemento y se respetan los borrados.
   Se carga en <head> para registrar los cambios desde el primer guardado. */
(function () {
  "use strict";

  const CONFIG = "estudio.sync.config";
  const META = "estudio.sync.meta";
  const ESTADO = "estudio.sync.estado";
  const FICHERO = "estudio-datos.cifrado.json";
  const NO_SINCRONIZAR = ["estudio.sync.", "estudio.analisis.borrador"];
  const ITERACIONES = 250000;

  const sincronizable = (k) => typeof k === "string" && k.startsWith("estudio.") && !NO_SINCRONIZAR.some((p) => k.startsWith(p));
  const ahora = () => Date.now();
  const ls = window.localStorage;
  const setOrig = Storage.prototype.setItem;
  const removeOrig = Storage.prototype.removeItem;
  let aplicando = false;
  let temporizador = null;
  let enCurso = null;
  let pendiente = false;
  let ultimaSync = 0;

  const leerJSON = (k, def) => { try { return JSON.parse(ls.getItem(k)) ?? def; } catch (e) { return def; } };
  const guardarJSON = (k, v) => { try { setOrig.call(ls, k, JSON.stringify(v)); } catch (e) { /* nada */ } };
  const config = () => leerJSON(CONFIG, null);
  const configurado = () => { const c = config(); return !!(c && c.repo && c.token && c.pass); };

  // ------------------------------------------------------------ registro de cambios locales
  // una lista de objetos con "id" (análisis, posiciones, operaciones) se mezcla elemento a elemento
  function listaConId(texto) {
    try {
      const v = JSON.parse(texto);
      return Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === "object" && x.id != null) ? v : null;
    } catch (e) { return null; }
  }

  function registrar(k, antes, despues) {
    const meta = leerJSON(META, {});
    const t = ahora();
    const m = meta[k] || {};
    m.t = t;
    delete m.del;
    if (despues === null) m.del = true;
    const nueva = despues === null ? null : listaConId(despues);
    const vieja = antes === null ? null : listaConId(antes);
    if (nueva || vieja) {
      m.items = m.items || {};
      m.borr = m.borr || {};
      const previos = new Map((vieja || []).map((x) => [String(x.id), JSON.stringify(x)]));
      (nueva || []).forEach((x) => {
        const id = String(x.id);
        if (previos.get(id) !== JSON.stringify(x)) m.items[id] = t;
        delete m.borr[id];
        previos.delete(id);
      });
      previos.forEach((_, id) => { m.borr[id] = t; });
    }
    meta[k] = m;
    guardarJSON(META, meta);
  }

  Storage.prototype.setItem = function (k, v) {
    if (this !== ls || aplicando || !sincronizable(k)) return setOrig.call(this, k, v);
    const antes = ls.getItem(k);
    setOrig.call(this, k, v);
    if (antes !== String(v)) { registrar(k, antes, String(v)); programar(); }
  };
  Storage.prototype.removeItem = function (k) {
    if (this !== ls || aplicando || !sincronizable(k)) return removeOrig.call(this, k);
    const antes = ls.getItem(k);
    removeOrig.call(this, k);
    if (antes !== null) { registrar(k, antes, null); programar(); }
  };

  function programar() {
    if (!configurado()) return;
    pintarEstado("cambios");
    clearTimeout(temporizador);
    temporizador = setTimeout(() => sincronizar(), 3000);
  }

  // ------------------------------------------------------------ cifrado (WebCrypto)
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  function aB64(bytes) {
    let s = "";
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const claves = new Map();
  async function clave(pass, sal) {
    const id = `${pass}|${aB64(sal)}`;
    if (!claves.has(id)) {
      const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
      claves.set(id, await crypto.subtle.deriveKey({ name: "PBKDF2", salt: sal, iterations: ITERACIONES, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    }
    return claves.get(id);
  }
  async function cifrar(obj, pass, sal) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await clave(pass, sal), enc.encode(JSON.stringify(obj)));
    return { v: 1, kdf: "PBKDF2-SHA256", iter: ITERACIONES, sal: aB64(sal), iv: aB64(iv), datos: aB64(new Uint8Array(ct)) };
  }
  async function descifrar(paquete, pass) {
    try {
      const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(paquete.iv) }, await clave(pass, deB64(paquete.sal)), deB64(paquete.datos));
      return JSON.parse(dec.decode(pt));
    } catch (e) {
      throw new Error("La contraseña no coincide con la que usaste en tu otro dispositivo.");
    }
  }

  // ------------------------------------------------------------ GitHub (repositorio privado del usuario)
  async function gh(c, metodo, cuerpo, aceptar) {
    const r = await fetch(`https://api.github.com/repos/${c.repo}/contents/${FICHERO}`, {
      method: metodo,
      cache: "no-store",
      headers: { Authorization: `Bearer ${c.token}`, Accept: aceptar || "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    return r;
  }
  function errorGitHub(r) {
    if (r.status === 401) return new Error("La clave de acceso de GitHub no es válida o ha caducado.");
    if (r.status === 403) return new Error("La clave de acceso no tiene permiso de escritura en el repositorio (Contents: Read and write).");
    if (r.status === 404) return new Error("No encuentro el repositorio. Revisa que el nombre sea usuario/repositorio y que la clave tenga acceso a él.");
    return new Error(`GitHub respondió con un error (${r.status}).`);
  }
  async function leerRemoto(c) {
    const r = await gh(c, "GET");
    if (r.status === 404) {
      // ¿no existe el fichero o no existe el repositorio?
      const repo = await fetch(`https://api.github.com/repos/${c.repo}`, { headers: { Authorization: `Bearer ${c.token}`, Accept: "application/vnd.github+json" } });
      if (!repo.ok) throw errorGitHub(repo);
      const info = await repo.json();
      if (!info.private) throw new Error("El repositorio es público. Por seguridad, usa un repositorio privado.");
      return null;
    }
    if (!r.ok) throw errorGitHub(r);
    const j = await r.json();
    let texto;
    if (j.content && j.encoding === "base64") texto = dec.decode(deB64(j.content.replace(/\n/g, "")));
    else {
      const raw = await gh(c, "GET", null, "application/vnd.github.raw");
      if (!raw.ok) throw errorGitHub(raw);
      texto = await raw.text();
    }
    return { sha: j.sha, paquete: JSON.parse(texto) };
  }
  async function escribirRemoto(c, paquete, sha) {
    const r = await gh(c, "PUT", {
      message: `Sincronización ${new Date().toISOString()}`,
      content: aB64(enc.encode(JSON.stringify(paquete))),
      ...(sha ? { sha } : {}),
    });
    if (r.status === 409 || r.status === 422) return false; // otro dispositivo escribió a la vez: se repite
    if (!r.ok) throw errorGitHub(r);
    return true;
  }

  // ------------------------------------------------------------ mezcla
  function leerLocal() {
    const datos = {};
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (sincronizable(k)) datos[k] = ls.getItem(k);
    }
    const meta = leerJSON(META, {});
    // datos de antes de activar la sincronización: cuentan como muy antiguos
    Object.keys(datos).forEach((k) => { if (!meta[k]) meta[k] = { t: 1 }; });
    return { datos, meta };
  }

  function mezclar(L, R) {
    const datos = {}, meta = {};
    const claves = new Set([...Object.keys(L.datos), ...Object.keys(L.meta), ...Object.keys(R.datos), ...Object.keys(R.meta)]);
    claves.forEach((k) => {
      if (!sincronizable(k)) return;
      const lm = L.meta[k] || { t: 0 }, rm = R.meta[k] || { t: 0 };
      const lv = k in L.datos ? L.datos[k] : null, rv = k in R.datos ? R.datos[k] : null;
      const la = lv != null ? listaConId(lv) : null, ra = rv != null ? listaConId(rv) : null;
      if ((la || ra) && (la || lv == null || lv === "[]") && (ra || rv == null || rv === "[]")) {
        // lista con id: elemento a elemento
        const items = {}, borr = { ...(rm.borr || {}) };
        Object.entries(lm.borr || {}).forEach(([id, t]) => { borr[id] = Math.max(borr[id] || 0, t); });
        const porId = new Map();
        const meter = (lista, m, lado) => (lista || []).forEach((x) => {
          const id = String(x.id);
          const t = (m.items && m.items[id]) || m.t || 1;
          const actual = porId.get(id);
          if (!actual || t > actual.t || (t === actual.t && lado === "L")) porId.set(id, { x, t });
        });
        meter(ra, rm, "R");
        meter(la, lm, "L");
        const orden = [...(la || []).map((x) => String(x.id)), ...(ra || []).map((x) => String(x.id))];
        const vistos = new Set();
        const lista = [];
        orden.forEach((id) => {
          if (vistos.has(id)) return;
          vistos.add(id);
          const e = porId.get(id);
          if (!e) return;
          if ((borr[id] || 0) >= e.t) return; // borrado después de su último cambio
          items[id] = e.t;
          lista.push(e.x);
        });
        Object.keys(borr).forEach((id) => { if (items[id]) delete borr[id]; });
        datos[k] = JSON.stringify(lista);
        meta[k] = { t: Math.max(lm.t || 0, rm.t || 0), items, borr };
        return;
      }
      // resto: gana el cambio más reciente (empate: el de este dispositivo)
      const gana = (lm.t || 0) >= (rm.t || 0) ? "L" : "R";
      const m = gana === "L" ? lm : rm;
      const v = gana === "L" ? lv : rv;
      meta[k] = { t: m.t || 0, ...(m.del ? { del: true } : {}) };
      if (!m.del && v != null) datos[k] = v;
    });
    return { datos, meta };
  }

  function aplicarLocal(M) {
    const L = leerLocal();
    let cambio = false;
    aplicando = true;
    try {
      Object.keys(L.datos).forEach((k) => { if (!(k in M.datos)) { removeOrig.call(ls, k); cambio = true; } });
      Object.entries(M.datos).forEach(([k, v]) => { if (L.datos[k] !== v) { setOrig.call(ls, k, v); cambio = true; } });
    } finally { aplicando = false; }
    guardarJSON(META, M.meta);
    return cambio;
  }

  const igualesDatos = (a, b) => {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
  };

  // ------------------------------------------------------------ sincronizar
  async function sincronizar(opciones = {}) {
    if (!configurado()) return { ok: false };
    if (enCurso) { pendiente = true; return enCurso; }
    clearTimeout(temporizador);
    enCurso = (async () => {
      const c = config();
      pintarEstado("sincronizando");
      try {
        for (let intento = 0; intento < 3; intento++) {
          const remoto = await leerRemoto(c);
          let R = { datos: {}, meta: {} }, sal;
          if (remoto) {
            const d = await descifrar(remoto.paquete, c.pass);
            R = { datos: d.datos || {}, meta: d.meta || {} };
            sal = deB64(remoto.paquete.sal);
          } else sal = crypto.getRandomValues(new Uint8Array(16));
          const L = leerLocal();
          const M = mezclar(L, R);
          const cambioLocal = aplicarLocal(M);
          let escrito = true;
          if (!remoto || !igualesDatos(M.datos, R.datos)) {
            escrito = await escribirRemoto(c, await cifrar({ v: 1, actualizado: new Date().toISOString(), datos: M.datos, meta: M.meta }, c.pass, sal), remoto && remoto.sha);
          }
          if (!escrito) continue;
          ultimaSync = ahora();
          guardarJSON(ESTADO, { ok: true, fecha: new Date().toISOString() });
          pintarEstado("ok");
          if (cambioLocal) hayDatosNuevos(opciones.alAbrir);
          return { ok: true, cambioLocal };
        }
        throw new Error("Otro dispositivo estaba guardando a la vez. Vuelve a intentarlo.");
      } catch (e) {
        guardarJSON(ESTADO, { ok: false, fecha: new Date().toISOString(), error: e.message });
        pintarEstado("error", e.message);
        return { ok: false, error: e.message };
      } finally {
        enCurso = null;
        if (pendiente) { pendiente = false; setTimeout(() => sincronizar(), 500); }
      }
    })();
    return enCurso;
  }

  // los módulos ya han leído sus datos: hay que recargar para verlos
  function hayDatosNuevos(alAbrir) {
    const editando = document.querySelector("dialog[open]") || (document.querySelector("#an-editor") && !document.querySelector("#an-editor").hidden);
    let reciente = 0;
    try { reciente = Number(sessionStorage.getItem("estudio-sync-recarga")) || 0; } catch (e) { /* nada */ }
    if ((alAbrir || !editando) && ahora() - reciente > 15000) {
      try { sessionStorage.setItem("estudio-sync-recarga", String(ahora())); } catch (e) { /* nada */ }
      location.reload();
      return;
    }
    const b = document.getElementById("sync-aviso");
    if (b) b.hidden = false;
  }

  // ------------------------------------------------------------ interfaz
  const $ = (s) => document.querySelector(s);
  function pintarEstado(estado, detalle) {
    const b = $("#sync-btn");
    if (!b) return;
    const txt = $("#sync-btn-txt");
    const e = leerJSON(ESTADO, null);
    const hora = e && e.fecha ? new Date(e.fecha).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
    const textos = {
      off: ["Sin sincronizar", "Pulsa para sincronizar entre tus dispositivos"],
      sincronizando: ["Sincronizando…", "Sincronizando con tu repositorio privado"],
      cambios: ["Cambios sin subir", "Se subirán en unos segundos"],
      ok: [`Sincronizado ${hora}`, `Última sincronización: ${hora}`],
      error: ["Error de sincronización", detalle || (e && e.error) || ""],
    };
    const [t, titulo] = textos[estado] || textos.off;
    b.dataset.estado = estado;
    txt.textContent = t;
    b.title = titulo;
    const d = $("#sync-detalle");
    if (d) {
      d.textContent = estado === "error" ? titulo : estado === "ok" ? `Todo al día. ${titulo}.` : estado === "off" ? "Este dispositivo no está conectado." : t;
      d.className = `small ${estado === "error" ? "neg" : estado === "ok" ? "pos" : "muted"}`;
    }
  }

  function prepararInterfaz() {
    const dlg = $("#sync-dialogo");
    if (!dlg) return;
    const f = $("#sync-form");
    const rellenar = () => {
      const c = config() || {};
      f.elements.repo.value = c.repo || "";
      f.elements.token.value = c.token || "";
      f.elements.pass.value = c.pass || "";
      $("#sync-desconectar").hidden = !configurado();
      $("#sync-ahora").hidden = !configurado();
    };
    $("#sync-btn").addEventListener("click", () => { rellenar(); pintarEstado(configurado() ? (leerJSON(ESTADO, {}).ok === false ? "error" : "ok") : "off"); dlg.showModal(); });
    $("#sync-cerrar").addEventListener("click", () => dlg.close());
    $("#sync-ver").addEventListener("change", (e) => { f.elements.token.type = f.elements.pass.type = e.target.checked ? "text" : "password"; });
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      // limpia lo que se cuela al copiar: comillas, acentos graves, espacios, caracteres invisibles, la dirección completa…
      const repo = f.elements.repo.value
        .normalize("NFKC")
        .replace(/[\u200B-\u200D\u2060\uFEFF`'"´‘’“”«»\s]/g, "")
        .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "")
        .replace(/\.git$/i, "")
        .replace(/^\/+|\/+$/g, "");
      f.elements.repo.value = repo;
      const token = f.elements.token.value.replace(/[\u200B-\u200D\u2060\uFEFF`'"\s]/g, "");
      const pass = f.elements.pass.value;
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { pintarEstado("error", `El repositorio debe tener la forma usuario/nombre (he leído «${repo}»).`); return; }
      if (!token) { pintarEstado("error", "Falta la clave de acceso de GitHub."); return; }
      if (pass.length < 8) { pintarEstado("error", "La contraseña de cifrado debe tener al menos 8 caracteres."); return; }
      guardarJSON(CONFIG, { repo, token, pass });
      const r = await sincronizar({ alAbrir: true });
      if (r.ok) { $("#sync-desconectar").hidden = false; $("#sync-ahora").hidden = false; }
      else if (/contraseña|clave de acceso|repositorio/.test(r.error || "")) { /* se queda abierto para corregir */ }
    });
    $("#sync-ahora").addEventListener("click", () => sincronizar());
    $("#sync-desconectar").addEventListener("click", (ev) => {
      const b = ev.currentTarget;
      if (b.dataset.ok !== "1") { b.dataset.ok = "1"; b.textContent = "¿Seguro? Pulsa otra vez"; return; }
      removeOrig.call(ls, CONFIG);
      removeOrig.call(ls, ESTADO);
      b.dataset.ok = "";
      b.textContent = "Desconectar este dispositivo";
      rellenar();
      pintarEstado("off");
    });
    $("#sync-aviso-recargar").addEventListener("click", () => location.reload());
    pintarEstado(configurado() ? (leerJSON(ESTADO, {}).ok === false ? "error" : "ok") : "off");
  }

  // ------------------------------------------------------------ app instalable
  let instalador = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    instalador = e;
    const b = $("#pwa-instalar");
    if (b) b.hidden = false;
  });
  window.addEventListener("appinstalled", () => { const b = $("#pwa-instalar"); if (b) b.hidden = true; });
  function prepararInstalacion() {
    const b = $("#pwa-instalar");
    if (!b) return;
    const instalada = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const ayuda = $("#pwa-ayuda");
    if (instalada) ayuda.textContent = "Ya la estás usando como app.";
    else if (ios) ayuda.textContent = "En iPhone o iPad: abre la web en Safari, pulsa Compartir y luego «Añadir a pantalla de inicio».";
    else ayuda.textContent = "En el ordenador: Chrome o Edge muestran un icono de instalar en la barra de direcciones. En Android: menú ⋮ → «Instalar aplicación».";
    b.hidden = !instalador;
    b.addEventListener("click", async () => {
      if (!instalador) return;
      instalador.prompt();
      await instalador.userChoice;
      instalador = null;
      b.hidden = true;
    });
  }
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => { /* sin modo sin conexión */ }));
  }

  // ------------------------------------------------------------ arranque
  document.addEventListener("DOMContentLoaded", () => {
    prepararInterfaz();
    prepararInstalacion();
    if (configurado()) sincronizar({ alAbrir: true });
  });
  // al volver a la app (por ejemplo, del móvil al ordenador) se traen los cambios
  document.addEventListener("visibilitychange", () => {
    if (!configurado()) return;
    if (document.visibilityState === "visible" && ahora() - ultimaSync > 30000) sincronizar();
    if (document.visibilityState === "hidden" && temporizador) sincronizar();
  });

  window.EstudioSync = { sincronizar, configurado, mezclar, _leerLocal: leerLocal };
})();
