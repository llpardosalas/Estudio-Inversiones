#!/usr/bin/env python3
"""Lee los canales RSS/Atom de config/noticias.json y genera:

- data/noticias/latest.json: titulares de los medios, clasificados en macroeconómicos (economía, bancos
  centrales, inflación, empleo...) y microeconómicos (mercados y empresas), con sus "temas del día".
- data/noticias/empresas.json: titulares de cada acción de config/activos-tecnico.json (Yahoo Finance y
  Google News por empresa). Al añadir una empresa, sus noticias aparecen en la siguiente actualización.

Solo guarda titular, medio, fecha y enlace (no el texto de los artículos).
Solo usa la librería estándar.
"""
import email.utils
import html
import json
import os
import re
import unicodedata
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "config", "noticias.json")
ACTIVOS = os.path.join(ROOT, "config", "activos-tecnico.json")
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
    """Devuelve [(titulo, enlace, fecha, medio)] de un RSS 2.0, RDF o Atom (medio puede ser None)."""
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
        medio = limpiar(texto(it, "source")) or None
        if titulo and enlace and enlace.startswith(("http://", "https://")):
            out.append((titulo, enlace, f, medio))
    return out


# ---------------------------------------------------------------- macro o micro
def normal(t):
    t = unicodedata.normalize("NFKD", (t or "").lower())
    return "".join(c for c in t if not unicodedata.combining(c))


def patron(palabras):
    return re.compile(r"(?<![a-z0-9])(" + "|".join(re.escape(p) for p in palabras) + r")(?![a-z0-9])")


# economía en general: bancos centrales, precios, empleo, crecimiento, política fiscal y comercial
MACRO = patron([
    "fed", "fomc", "powell", "ecb", "bce", "lagarde", "boe", "bank of england", "central bank", "central banks", "banco central",
    "bancos centrales", "interest rate", "interest rates", "rate cut", "rate cuts", "rate hike", "rate hikes", "tipos de interes",
    "bajada de tipos", "subida de tipos", "inflation", "inflacion", "cpi", "ipc", "pce", "deflation", "deflacion", "gdp", "pib",
    "recession", "recesion", "economy", "economic", "economia", "economica", "economico", "jobs report", "payrolls", "nonfarm",
    "unemployment", "jobless", "labor market", "labour market", "wages", "paro", "desempleo", "empleo", "salarios",
    "tariff", "tariffs", "arancel", "aranceles", "trade war", "trade deal", "guerra comercial", "deficit", "debt ceiling",
    "public debt", "deuda publica", "treasury yields", "bond yields", "bund", "prima de riesgo", "budget", "presupuesto",
    "presupuestos", "fiscal", "pmi", "retail sales", "ventas minoristas", "consumer confidence", "consumer spending",
    "confianza del consumidor", "housing starts", "eurozone", "euro area", "zona euro", "imf", "fmi", "opec", "opep",
    "growth forecast", "previsiones de crecimiento", "monetary policy", "politica monetaria", "stagflation", "estanflacion",
])
# mercados y empresas: si un titular no es macro ni habla de esto (política, deportes...), no se muestra
MERCADO = patron([
    "stock", "stocks", "share", "shares", "shareholder", "shareholders", "market", "markets", "wall street", "nasdaq", "s&p", "dow",
    "nyse", "ftse", "dax", "cac", "stoxx", "nikkei", "earnings", "results", "profit", "profits", "revenue", "sales", "guidance",
    "forecast", "outlook", "ipo", "listing", "merger", "mergers", "acquisition", "acquire", "acquires", "takeover", "bid", "deal",
    "deals", "buyout", "investor", "investors", "investment", "invest", "invests", "fund", "funds", "hedge fund", "private equity",
    "etf", "bond", "bonds", "credit", "debt", "refinancing", "oil", "crude", "gas", "gold", "silver", "copper", "commodities",
    "bitcoin", "crypto", "ether", "stablecoin", "bank", "banks", "lender", "lenders", "insurer", "company", "companies", "firm",
    "ceo", "valuation", "billion", "million", "dividend", "buyback", "layoffs", "chipmaker", "chips", "semiconductor", "startup",
    "bolsa", "bolsas", "acciones", "accionistas", "ibex", "beneficio", "beneficios", "resultados", "ventas", "facturacion",
    "cotiza", "cotizacion", "fusion", "adquisicion", "compra", "opa", "salida a bolsa", "inversion", "inversiones", "inversores",
    "fondo", "fondos", "empresa", "empresas", "compania", "companias", "millones", "deuda", "refinancia", "dividendo", "banco",
    "bancos", "petroleo", "oro", "criptomonedas", "aseguradora", "consejero delegado", "valoracion", "despidos", "ere",
])
PISTAS_US = patron(["u.s", "fed", "fomc", "powell", "treasury", "treasuries", "white house", "congress", "trump", "washington",
                    "wall street", "america", "american", "estados unidos", "ee. uu", "eeuu", "nonfarm", "payrolls"])
PISTAS_EU = patron(["ecb", "bce", "lagarde", "euro", "eurozone", "euro area", "zona euro", "europe", "european", "europa",
                    "europeo", "europea", "germany", "german", "alemania", "france", "french", "francia", "spain", "spanish",
                    "espana", "italy", "italia", "uk", "britain", "british", "bank of england", "boe", "brussels", "bruselas",
                    "bund", "ibex", "prima de riesgo"])


def clasificar(titulo, region_fuente):
    """Devuelve (tipo, region): tipo 'macro', 'micro' u 'otra' (no se muestra); region US, EU o BC."""
    t = normal(titulo)
    if region_fuente == "BC":
        return "macro", "BC"
    tipo = "macro" if MACRO.search(t) else "micro" if MERCADO.search(t) else "otra"
    # "US" solo cuenta en mayúsculas, para no confundirlo con el pronombre inglés "us"
    us = bool(PISTAS_US.search(t) or re.search(r"(?<![A-Za-z])US(?![A-Za-z])", titulo))
    eu = bool(PISTAS_EU.search(t))
    region = "US" if us and not eu else "EU" if eu and not us else region_fuente
    return tipo, region


# ---------------------------------------------------------------- noticias por empresa
ALIAS = {"googl": ["google", "alphabet"], "goog": ["google", "alphabet"], "amzn": ["aws"], "meta": ["facebook", "instagram"],
         "unh": ["unitedhealth", "optum"],
         # índices, ETF, materias primas y cripto: palabras con las que salen en los titulares
         "sp500": ["s&p 500", "s&p", "wall street"], "ndx": ["nasdaq"], "sx5e": ["euro stoxx", "stoxx 600", "european stocks", "bolsas europeas"],
         "ibex": ["ibex"], "iwda": ["msci world"], "sxr8": ["s&p 500"], "emim": ["emerging markets", "mercados emergentes"],
         "oro": ["gold", "oro", "bullion"], "btc": ["bitcoin", "btc"], "eth": ["ethereum", "ether", "eth"]}
# búsqueda en Google News para lo que no es una empresa (por id); el resto busca por nombre
BUSQUEDA = {
    "sp500": ('"S&P 500"', "hl=en-US&gl=US&ceid=US:en"), "ndx": ('"Nasdaq 100" OR Nasdaq stocks', "hl=en-US&gl=US&ceid=US:en"),
    "sx5e": ('"Euro Stoxx 50" OR "European stocks"', "hl=en-GB&gl=GB&ceid=GB:en"), "ibex": ('"Ibex 35"', "hl=es&gl=ES&ceid=ES:es"),
    "iwda": ('"MSCI World"', "hl=en-GB&gl=GB&ceid=GB:en"), "sxr8": ('"S&P 500" ETF', "hl=en-US&gl=US&ceid=US:en"),
    "emim": ('"emerging markets" stocks', "hl=en-US&gl=US&ceid=US:en"), "oro": ('"gold price" OR "gold prices"', "hl=en-US&gl=US&ceid=US:en"),
    "btc": ("Bitcoin", "hl=en-US&gl=US&ceid=US:en"), "eth": ("Ethereum", "hl=en-US&gl=US&ceid=US:en"),
}


def busqueda_google(nombre, ticker, ident=None):
    if ident in BUSQUEDA:
        q, extra = BUSQUEDA[ident]
        return f"https://news.google.com/rss/search?q={urllib.parse.quote(q + ' when:7d')}&{extra}"
    nombre = re.sub(r"\s*\(.*?\)", "", nombre).strip()
    base = ticker.split(".")[0].replace("^", "")
    if ticker.endswith(".MC"):
        q, extra = f'"{nombre}" bolsa OR acciones', "hl=es&gl=ES&ceid=ES:es"
    elif "." in ticker:
        q, extra = f'"{nombre}" shares OR stock', "hl=en-GB&gl=GB&ceid=GB:en"
    else:
        q, extra = f'"{nombre}" OR {base} stock', "hl=en-US&gl=US&ceid=US:en"
    return f"https://news.google.com/rss/search?q={urllib.parse.quote(q + ' when:7d')}&{extra}"


def noticias_empresas(leer, ahora):
    with open(ACTIVOS, encoding="utf-8") as fh:
        activos = json.load(fh)["activos"]  # todos: acciones, índices, ETF, materias primas y cripto
    limite = ahora - timedelta(days=7)
    salida = []
    for a in activos:
        ticker = a["ticker"]
        claves = {normal(re.sub(r"\s*\(.*?\)", "", a["nombre"])).split()[0], normal(ticker.split(".")[0].split("-")[0].replace("^", ""))} | {normal(x) for x in ALIAS.get(a["id"], []) + a.get("alias", [])}
        if a.get("grupo") in ("indices", "etf"):
            claves = {normal(x) for x in ALIAS.get(a["id"], []) + a.get("alias", [])} or claves  # "ishares" o "^gspc" no salen en titulares
        urls = [("Yahoo Finance", f"https://feeds.finance.yahoo.com/rss/2.0/headline?s={urllib.parse.quote(ticker)}&region=US&lang=en-US"),
                (None, busqueda_google(a["nombre"], ticker, a["id"]))]
        items, errores, vistos = [], [], set()
        for medio_def, url in urls:
            try:
                for titulo, enlace, fch, medio in leer_canal(leer(url)):
                    medio = medio or medio_def or ""
                    # Google News añade " - Medio" al final del titular
                    if medio and titulo.endswith(f" - {medio}"):
                        titulo = titulo[: -len(medio) - 3].strip()
                    clave = re.sub(r"[^a-z0-9]", "", normal(titulo))[:80]
                    if not titulo or clave in vistos or (fch and (fch < limite or fch > ahora + timedelta(hours=2))):
                        continue
                    vistos.add(clave)
                    tn = normal(titulo)
                    items.append({"titulo": titulo[:300], "enlace": enlace, "medio": medio,
                                  "fecha": fch.replace(microsecond=0).isoformat() if fch else None,
                                  "directa": any(re.search(r"(?<![a-z0-9])" + re.escape(c) + r"(?![a-z0-9])", tn) for c in claves if len(c) >= 2)})
            except Exception as e:  # noqa: BLE001 - un canal caído no para el resto
                errores.append(f"{url.split('?')[0]}: {getattr(e, 'code', '') or e.__class__.__name__}")
        # primero las que nombran a la empresa; dentro, las más recientes
        directas = sorted([i for i in items if i["directa"]], key=lambda i: i["fecha"] or "", reverse=True)
        resto = sorted([i for i in items if not i["directa"]], key=lambda i: i["fecha"] or "", reverse=True)
        elegidas = directas[:15] if len(directas) >= 5 else (directas + resto)[:10]
        for i in elegidas:
            i.pop("directa", None)
        elegidas.sort(key=lambda i: i["fecha"] or "", reverse=True)
        salida.append({"id": a["id"], "nombre": a["nombre"], "ticker": ticker, "noticias": elegidas,
                       "error": "; ".join(errores) if not elegidas and errores else None})
        print(f"{'OK' if elegidas else 'VACIO':<5} {a['id']:<10} {len(elegidas):>3} titulares {('· ' + '; '.join(errores)) if errores else ''}")
    return salida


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
        for titulo, enlace, fch, _medio in items:
            clave = enlace.split("?")[0].rstrip("/")
            if clave in vistos or (fch and fch < limite) or (fch and fch > ahora + timedelta(hours=2)):
                continue
            vistos.add(clave)
            n += 1
            tipo, region = clasificar(titulo, f["region"])
            noticias.append({
                "id": f"n{len(noticias)}",
                "titulo": titulo[:300],
                "enlace": enlace,
                "fecha": fch.replace(microsecond=0).isoformat() if fch else None,
                "fuente": f["nombre"],
                "fuente_id": f["id"],
                "region": region,
                "tipo": tipo,
                "idioma": f["idioma"],
                "pago": bool(f.get("pago")),
                "_tk": tokens(titulo),
            })
        ok = n > 0 or (items and not errores)
        estado.append({"id": f["id"], "nombre": f["nombre"], "region": f["region"], "noticias": n,
                       "ok": bool(ok), "error": "; ".join(errores) if not items else None})
        print(f"{'OK' if ok else 'ERROR':<5} {f['id']:<14} {n:>4} titulares {('· ' + '; '.join(errores)) if errores else ''}")

    temas = agrupar(noticias)
    temas_macro = agrupar([n for n in noticias if n["tipo"] == "macro"])
    temas_micro = agrupar([n for n in noticias if n["tipo"] == "micro"])
    for n in noticias:
        n.pop("_tk", None)
    noticias.sort(key=lambda x: x["fecha"] or "", reverse=True)
    salida = {
        "actualizado": ahora.replace(microsecond=0).isoformat(),
        "fuentes": estado,
        "temas": temas,
        "temas_macro": temas_macro,
        "temas_micro": temas_micro,
        "noticias": noticias,
    }
    with open(os.path.join(OUT, "latest.json"), "w", encoding="utf-8") as fh:
        json.dump(salida, fh, ensure_ascii=False, separators=(",", ":"))
    macro = sum(1 for n in noticias if n["tipo"] == "macro")
    print(f"\n{len(noticias)} titulares de {sum(1 for e in estado if e['ok'])}/{len(estado)} medios: {macro} macro, {len(noticias) - macro} micro, {len(temas_macro)}+{len(temas_micro)} temas")

    print("\nNoticias por empresa")
    empresas = noticias_empresas(leer, ahora)
    with open(os.path.join(OUT, "empresas.json"), "w", encoding="utf-8") as fh:
        json.dump({"actualizado": ahora.replace(microsecond=0).isoformat(), "empresas": empresas}, fh, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
