#!/usr/bin/env python3
"""Lee los canales RSS/Atom de config/noticias.json y genera data/noticias/latest.json.

Solo guarda titular, medio, fecha y enlace (no el texto de los artículos).
Agrupa los titulares parecidos en "temas": cuantos más medios cubren un tema, más arriba sale.
Solo usa la librería estándar.
"""
import email.utils
import html
import json
import os
import re
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "config", "noticias.json")
OUT = os.path.join(ROOT, "data", "noticias")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; estudio-inversiones/0.1; lector RSS personal)",
    "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
}
HORAS_BC = 24 * 14  # los comunicados de bancos centrales se mantienen dos semanas

STOP = set("""
a al algo ante antes como con contra cual cuando de del desde donde dos el ella ellos en entre era es esa ese eso esta este esto
estos fue ha han hasta hay la las le les lo los mas más me mi muy no nos o para pero por que qué se sea ser si sin sobre su sus
tambien también tras un una uno unos y ya año años hoy según segun cada nuevo nueva puede
the a an and or of to in on for with at by from as is are was were be been has have had it its this that these those
not but after over into about than more most new says say said will would could can may might up out off how why what who
when where which while amid ahead after before just now year years week weeks day days first last also against under
""".split())


def get(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read()


def texto(nodo, *rutas):
    for ruta in rutas:
        e = nodo.find(ruta)
        if e is not None:
            if e.text and e.text.strip():
                return e.text.strip()
            if e.get("href"):
                return e.get("href").strip()
    return None


def fecha(valor):
    if not valor:
        return None
    try:
        d = email.utils.parsedate_to_datetime(valor)
    except (TypeError, ValueError):
        try:
            d = datetime.fromisoformat(valor.replace("Z", "+00:00"))
        except ValueError:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.astimezone(timezone.utc)


def limpiar(t):
    t = html.unescape(re.sub(r"<[^>]+>", "", t or ""))
    return re.sub(r"\s+", " ", t).strip()


def leer_canal(contenido):
    """Devuelve [(titulo, enlace, fecha)] de un RSS 2.0, RDF o Atom."""
    raiz = ET.fromstring(contenido)
    for e in raiz.iter():  # quitar espacios de nombres para buscar por nombre simple
        if isinstance(e.tag, str) and "}" in e.tag:
            e.tag = e.tag.split("}", 1)[1]
    items = raiz.findall(".//item") or raiz.findall(".//entry")
    out = []
    for it in items:
        titulo = limpiar(texto(it, "title"))
        enlace = texto(it, "link", "guid")
        if it.tag == "entry":
            alt = [l for l in it.findall("link") if l.get("rel") in (None, "alternate")]
            if alt:
                enlace = alt[0].get("href") or enlace
        f = fecha(texto(it, "pubDate", "published", "updated", "date"))
        if titulo and enlace and enlace.startswith(("http://", "https://")):
            out.append((titulo, enlace, f))
    return out


def tokens(titulo):
    t = unicodedata.normalize("NFKD", titulo.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return {w for w in re.findall(r"[a-z0-9$€%]+", t) if len(w) >= 3 and w not in STOP}


def agrupar(noticias):
    """Agrupación sencilla: dos titulares van juntos si comparten al menos 2 palabras significativas
    y estas suponen al menos el 40 % del titular más corto."""
    temas = []
    for n in sorted(noticias, key=lambda x: x["fecha"] or "", reverse=True):
        tk = n["_tk"]
        mejor, mejor_sim = None, 0
        for t in temas:
            comunes = len(tk & t["_tk"])
            if comunes >= 2:
                sim = comunes / max(1, min(len(tk), len(t["_tk"])))
                if sim >= 0.4 and sim > mejor_sim:
                    mejor, mejor_sim = t, sim
        if mejor:
            mejor["items"].append(n)
            mejor["_tk"] |= tk
        else:
            temas.append({"_tk": set(tk), "items": [n]})
    # segunda pasada: une temas cuyo núcleo (palabras repetidas en sus titulares) coincide en 2 o más palabras
    def nucleo(t):
        cuenta = {}
        for i in t["items"]:
            for w in i["_tk"]:
                cuenta[w] = cuenta.get(w, 0) + 1
        repetidas = {w for w, c in cuenta.items() if c >= 2}
        return repetidas or set(t["_tk"])

    cambio = True
    while cambio:
        cambio = False
        for i in range(len(temas)):
            for j in range(i + 1, len(temas)):
                if len(nucleo(temas[i]) & nucleo(temas[j])) >= 2:
                    temas[i]["items"] += temas[j]["items"]
                    temas[i]["_tk"] |= temas[j]["_tk"]
                    del temas[j]
                    cambio = True
                    break
            if cambio:
                break

    salida = []
    for t in temas:
        fuentes = sorted({i["fuente"] for i in t["items"]})
        if len(fuentes) < 2:
            continue
        nuc = nucleo(t)
        # titular más representativo: el que más palabras del núcleo contiene (a igualdad, el más corto)
        principal = max(t["items"], key=lambda i: (len(i["_tk"] & nuc), -len(i["titulo"])))
        items = sorted(t["items"], key=lambda i: i["fecha"] or "", reverse=True)
        salida.append({
            "titulo": principal["titulo"],
            "fuentes": fuentes,
            "n_fuentes": len(fuentes),
            "regiones": sorted({i["region"] for i in items}),
            "ultima": max(i["fecha"] or "" for i in items),
            "ids": [i["id"] for i in items],
        })
    salida.sort(key=lambda t: (t["n_fuentes"], len(t["ids"]), t["ultima"]), reverse=True)
    return salida[:12]


def main(leer=None):
    leer = leer or get
    with open(CATALOG, encoding="utf-8") as fh:
        cat = json.load(fh)
    os.makedirs(OUT, exist_ok=True)
    ahora = datetime.now(timezone.utc)
    noticias, estado, vistos = [], [], set()
    for f in cat["fuentes"]:
        limite = ahora - timedelta(hours=HORAS_BC if f["region"] == "BC" else cat.get("horas", 48))
        items, errores = [], []
        for url in f["urls"]:
            try:
                items += leer_canal(leer(url))
            except Exception as e:  # noqa: BLE001 - un medio caído no para el resto
                errores.append(f"{url}: {getattr(e, 'code', '') or e.__class__.__name__}")
        n = 0
        for titulo, enlace, fch in items:
            clave = enlace.split("?")[0].rstrip("/")
            if clave in vistos or (fch and fch < limite) or (fch and fch > ahora + timedelta(hours=2)):
                continue
            vistos.add(clave)
            n += 1
            noticias.append({
                "id": f"n{len(noticias)}",
                "titulo": titulo[:300],
                "enlace": enlace,
                "fecha": fch.replace(microsecond=0).isoformat() if fch else None,
                "fuente": f["nombre"],
                "fuente_id": f["id"],
                "region": f["region"],
                "idioma": f["idioma"],
                "pago": bool(f.get("pago")),
                "_tk": tokens(titulo),
            })
        ok = n > 0 or (items and not errores)
        estado.append({"id": f["id"], "nombre": f["nombre"], "region": f["region"], "noticias": n,
                       "ok": bool(ok), "error": "; ".join(errores) if not items else None})
        print(f"{'OK' if ok else 'ERROR':<5} {f['id']:<14} {n:>4} titulares {('· ' + '; '.join(errores)) if errores else ''}")

    temas = agrupar(noticias)
    for n in noticias:
        n.pop("_tk", None)
    noticias.sort(key=lambda x: x["fecha"] or "", reverse=True)
    salida = {
        "actualizado": ahora.replace(microsecond=0).isoformat(),
        "fuentes": estado,
        "temas": temas,
        "noticias": noticias,
    }
    with open(os.path.join(OUT, "latest.json"), "w", encoding="utf-8") as fh:
        json.dump(salida, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"\n{len(noticias)} titulares de {sum(1 for e in estado if e['ok'])}/{len(estado)} medios, {len(temas)} temas")


if __name__ == "__main__":
    main()
