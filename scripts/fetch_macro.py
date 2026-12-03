#!/usr/bin/env python3
"""Descarga las series del módulo Macro y genera los ficheros de data/macro/.

Fuentes: FRED (necesita FRED_API_KEY), BCE, Eurostat y OCDE (sin clave).
Solo usa la librería estándar de Python.

Salida:
  data/macro/<id>.json   serie completa de cada variable (para el gráfico de detalle)
  data/macro/latest.json resumen para la página: tarjetas, régimen, recesión, cambios y estado
"""
import csv
import io
import json
import math
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from bisect import bisect_right
from datetime import date, datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "config", "series-macro.json")
OUT = os.path.join(ROOT, "data", "macro")
START = "2000-01-01"
HEADERS = {"User-Agent": "estudio-inversiones/0.1 (uso personal)"}


# ---------------------------------------------------------------- utilidades

def http_get(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and i < tries - 1:
                time.sleep(5 * (i + 1))
                continue
            raise RuntimeError(f"HTTP {e.code}") from None
        except urllib.error.URLError as e:
            if i < tries - 1:
                time.sleep(5)
                continue
            raise RuntimeError(f"Error de red: {e.reason}") from None


def norm_date(p):
    """'2024-01' -> '2024-01-01', '2024-Q2' -> '2024-04-01', '2024M03' -> '2024-03-01'."""
    p = p.strip()
    if len(p) == 10:
        return p
    if "Q" in p:
        y, q = p.replace("-", "").split("Q")
        return f"{y}-{(int(q) - 1) * 3 + 1:02d}-01"
    if "M" in p and len(p) == 7:
        y, m = p.split("M")
        return f"{y}-{int(m):02d}-01"
    if len(p) == 7:
        return p + "-01"
    if len(p) == 4:
        return p + "-01-01"
    raise ValueError(f"Fecha no reconocida: {p}")


def D(s):
    return date.fromisoformat(s)


def add_months(dt, n):
    y, m = divmod(dt.month - 1 + n, 12)
    return date(dt.year + y, m + 1, min(dt.day, 28))


class Serie:
    """Serie temporal ordenada con búsqueda del último valor en o antes de una fecha."""

    def __init__(self, pares):
        pares = sorted((D(f) if isinstance(f, str) else f, v) for f, v in pares)
        self.fechas = [f for f, _ in pares]
        self.valores = [v for _, v in pares]

    def __len__(self):
        return len(self.fechas)

    def en(self, fecha, tolerancia_dias=None):
        i = bisect_right(self.fechas, fecha) - 1
        if i < 0:
            return None
        if tolerancia_dias is not None and (fecha - self.fechas[i]).days > tolerancia_dias:
            return None
        return self.valores[i]

    def pares(self):
        return list(zip(self.fechas, self.valores))


# ------------------------------------------------------------------ fuentes

def fetch_fred(s):
    key = os.environ.get("FRED_API_KEY")
    if not key:
        raise RuntimeError("Falta la clave FRED_API_KEY")
    q = urllib.parse.urlencode({
        "series_id": s["codigo"], "api_key": key,
        "file_type": "json", "observation_start": START,
    })
    data = json.loads(http_get("https://api.stlouisfed.org/fred/series/observations?" + q))
    time.sleep(0.6)
    return [(o["date"], float(o["value"])) for o in data.get("observations", [])
            if o.get("value") not in (".", "", None)]


def parse_sdmx_csv(text):
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        t, v = r.get("TIME_PERIOD"), r.get("OBS_VALUE")
        if t and v not in (None, "", "NaN"):
            try:
                out.append((norm_date(t), float(v)))
            except ValueError:
                pass
    return out


def fetch_bce(s):
    url = (f"https://data-api.ecb.europa.eu/service/data/{s['flujo']}/{s['clave']}"
           f"?format=csvdata&startPeriod={START[:7]}")
    return parse_sdmx_csv(http_get(url))


def fetch_oecd(s):
    """Prueba las claves en orden (`claves` o `clave`) y usa la primera que devuelva datos."""
    errores = []
    for clave in s.get("claves") or [s["clave"]]:
        url = (f"https://sdmx.oecd.org/public/rest/data/{s['codigo']}/{clave}"
               f"?startPeriod={START[:7]}&dimensionAtObservation=AllDimensions&format=csvfile")
        try:
            datos = parse_sdmx_csv(http_get(url))
            if datos:
                s["clave_usada"] = clave
                return datos
            errores.append(f"{clave}: vacía")
        except RuntimeError as e:
            errores.append(f"{clave}: {e}")
        time.sleep(1)
    raise RuntimeError("; ".join(errores))


def fetch_eurostat(s):
    """Eurostat JSON-stat. `elegir` = {dimensión: [códigos por orden de preferencia]} para dimensiones con varios valores."""
    url = (f"https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{s['codigo']}"
           f"?{s['filtros']}&sinceTimePeriod={START[:4]}&format=JSON&lang=EN")
    d = json.loads(http_get(url))
    ids, sizes = d["id"], d["size"]
    elegir = s.get("elegir", {})
    strides = []
    acc = 1
    for sz in reversed(sizes):
        strides.insert(0, acc)
        acc *= sz
    # combinaciones posibles: para cada dimensión con varios valores, los candidatos de `elegir`
    opciones = [[(None, 0)]]
    for i, (dim, sz) in enumerate(zip(ids, sizes)):
        if dim == "time" or sz == 1:
            continue
        indice = d["dimension"][dim]["category"]["index"]
        candidatos = [c for c in elegir.get(dim, []) if c in indice]
        if not candidatos:
            raise RuntimeError(f"El filtro deja varios valores en la dimensión '{dim}': {sorted(indice)[:8]}")
        opciones = [o + [(c, indice[c] * strides[i])] for o in opciones for c in candidatos]
    ti = ids.index("time")
    vals = d.get("value", {})
    tiempos = d["dimension"]["time"]["category"]["index"].items()

    def serie(base):
        out = []
        for periodo, pos in tiempos:
            k = base + pos * strides[ti]
            v = vals.get(str(k)) if isinstance(vals, dict) else (vals[k] if k < len(vals) else None)
            if v is not None:
                out.append((norm_date(periodo), float(v)))
        return out

    # entre los candidatos, la serie con el dato más reciente (a igualdad, el primero de la lista)
    mejor, mejor_ult, mejor_cod = [], "", None
    for o in opciones:
        datos = serie(sum(off for _, off in o))
        ult = max((f for f, _ in datos), default="")
        if ult > mejor_ult:
            mejor, mejor_ult, mejor_cod = datos, ult, [c for c, _ in o if c]
    if mejor_cod:
        s["clave_usada"] = ",".join(mejor_cod)
    return mejor


FUENTES = {"FRED": fetch_fred, "BCE": fetch_bce, "EUROSTAT": fetch_eurostat, "OECD": fetch_oecd}


# ------------------------------------------------------------ transformaciones

def t_yoy(serie):
    out = []
    for f, v in serie.pares():
        try:
            base_f = f.replace(year=f.year - 1)
        except ValueError:
            base_f = f.replace(year=f.year - 1, day=28)
        b = serie.en(base_f, tolerancia_dias=40)
        if b:
            out.append((f, (v / b - 1) * 100))
    return Serie(out)


def t_3m_anualizado(serie):
    out = []
    for f, v in serie.pares():
        b = serie.en(add_months(f, -3), tolerancia_dias=40)
        if b and b > 0 and v > 0:
            out.append((f, ((v / b) ** 4 - 1) * 100))
    return Serie(out)


def t_diferencia(serie):
    p = serie.pares()
    return Serie([(p[i][0], p[i][1] - p[i - 1][1]) for i in range(1, len(p))])


def t_media(serie, n):
    p = serie.pares()
    return Serie([(p[i][0], sum(v for _, v in p[i - n + 1:i + 1]) / n) for i in range(n - 1, len(p))])


def transformar(s, cruda):
    t = s.get("transformacion", "ninguna")
    extra = {}
    if t == "yoy":
        return t_yoy(cruda), extra
    if t == "yoy_y_3m_anualizado":
        extra["ritmo_3m"] = t_3m_anualizado(cruda)
        return t_yoy(cruda), extra
    if t == "diferencia_mensual":
        return t_diferencia(cruda), extra
    if t == "media_4":
        return t_media(cruda, 4), extra
    return cruda, extra


def combinar(a, b, fn):
    """Une dos series por fecha exacta y aplica fn(a, b)."""
    bd = dict(b.pares())
    return Serie([(f, fn(v, bd[f])) for f, v in a.pares() if f in bd])


# ---------------------------------------------------------------- estadística

def estadisticas(serie):
    if len(serie) < 2:
        return {}
    ult_f, ult_v = serie.fechas[-1], serie.valores[-1]
    v3 = serie.en(add_months(ult_f, -3))
    ventana = [v for f, v in serie.pares() if f >= add_months(ult_f, -120)]
    media = sum(ventana) / len(ventana)
    sd = math.sqrt(sum((v - media) ** 2 for v in ventana) / len(ventana)) if len(ventana) > 1 else 0
    z = (ult_v - media) / sd if sd else 0
    v30 = serie.en(ult_f - timedelta(days=30))
    z30 = (v30 - media) / sd if (sd and v30 is not None) else z
    cambio = (ult_v - v3) if v3 is not None else None
    if cambio is None or not sd or abs(cambio) < 0.1 * sd:
        tendencia = "plana"
    else:
        tendencia = "sube" if cambio > 0 else "baja"
    return {
        "ultimo": {"fecha": ult_f.isoformat(), "valor": round(ult_v, 4)},
        "anterior": {"fecha": serie.fechas[-2].isoformat(), "valor": round(serie.valores[-2], 4)},
        "cambio_3m": None if cambio is None else round(cambio, 4),
        "zscore_10a": round(z, 2),
        "percentil_10a": round(100 * sum(1 for v in ventana if v <= ult_v) / len(ventana)),
        "cambio_z_30d": round(z - z30, 2),
        "tendencia": tendencia,
    }


def semaforo(s, serie, stats):
    regla = s.get("semaforo")
    if not regla or not stats:
        return None
    v = stats["ultimo"]["valor"]
    tipo = regla["tipo"]
    if tipo == "mayor_es_peor":
        return "verde" if v < regla["verde_max"] else ("rojo" if v >= regla["rojo_min"] else "amarillo")
    if tipo == "menor_es_peor":
        return "verde" if v > regla["verde_min"] else ("rojo" if v < regla["rojo_max"] else "amarillo")
    if tipo == "cli":
        hace3 = serie.en(add_months(serie.fechas[-1], -3))
        if hace3 is None:
            return None
        if v > 100 and v > hace3:
            return "verde"
        if v < 100 and v < hace3:
            return "rojo"
        return "amarillo"
    if tipo == "vs_minimo_52s":
        pct = pct_sobre_minimo_52s(serie)
        if pct is None:
            return None
        return "verde" if pct < regla["verde_max"] else ("rojo" if pct > regla["rojo_min"] else "amarillo")
    return None


def pct_sobre_minimo_52s(serie):
    ult = serie.fechas[-1]
    ventana = [v for f, v in serie.pares() if f > ult - timedelta(weeks=52)]
    m = min(ventana) if ventana else None
    return (serie.valores[-1] / m - 1) * 100 if m else None


def mensual(serie, meses=24):
    """Último valor de cada mes de los últimos `meses` meses (para minigráficos)."""
    if not len(serie):
        return []
    desde = add_months(serie.fechas[-1], -meses)
    por_mes = {}
    for f, v in serie.pares():
        if f >= desde:
            por_mes[(f.year, f.month)] = (f, v)
    return [[f.isoformat(), round(v, 4)] for f, v in sorted(por_mes.values())]


# ------------------------------------------------------- régimen y recesión

CUADRANTES = {
    (True, True): "Reflación / expansión",
    (True, False): "Goldilocks",
    (False, True): "Estanflación",
    (False, False): "Desinflación / riesgo de recesión",
}

REGIMEN_SERIES = {
    "US": ("us_cli", "us_core_cpi", "Indicador adelantado OCDE", "IPC subyacente (ritmo 3m anualizado frente a interanual)"),
    "EA": ("ea_cli", "ea_core_hicp", "Indicador adelantado OCDE", "IPCA subyacente (interanual frente a hace 3 meses)"),
}


def regimen(region, series, extras, crudas):
    cli_id, inf_id, cli_txt, inf_txt = REGIMEN_SERIES[region]
    cli = series.get(cli_id)
    inf = series.get(inf_id)
    if not cli or not inf or len(cli) < 6 or len(inf) < 6:
        return {"disponible": False, "motivo": "Faltan datos del indicador adelantado o de la inflación"}

    def crecimiento(f):
        a, b = cli.en(f), cli.en(add_months(f, -3))
        return None if a is None or b is None else a - b

    if region == "US":
        r3 = extras[inf_id]["ritmo_3m"]

        def inflacion(f):
            a, b = r3.en(f), inf.en(f)
            return None if a is None or b is None else a - b
    else:
        def inflacion(f):
            a, b = inf.en(f), inf.en(add_months(f, -3))
            return None if a is None or b is None else a - b

    estela = []
    for f in cli.fechas[-13:]:
        g, i = crecimiento(f), inflacion(f)
        if g is not None and i is not None:
            estela.append({"fecha": f.isoformat(), "x": round(g, 3), "y": round(i, 3),
                           "cuadrante": CUADRANTES[(g > 0, i > 0)]})
    if not estela:
        return {"disponible": False, "motivo": "No hay meses con los dos datos a la vez"}
    actual = estela[-1]
    previo = estela[-4]["cuadrante"] if len(estela) >= 4 else None
    return {
        "disponible": True,
        "cuadrante": actual["cuadrante"],
        "hace_3m": previo,
        "crecimiento": "acelera" if actual["x"] > 0 else "desacelera",
        "inflacion": "acelera" if actual["y"] > 0 else "desacelera",
        "eje_x": cli_txt,
        "eje_y": inf_txt,
        "estela": estela,
    }


def recesion_us(series):
    senales = []

    def add(id_, nombre, activa, detalle):
        senales.append({"id": id_, "nombre": nombre, "activa": activa, "detalle": detalle})

    curva = series.get("us_10y3m")
    if curva and len(curva):
        v = curva.valores[-1]
        activa, detalle = v < 0, f"Pendiente actual {v:.2f}"
        if not activa:
            # ¿se ha desinvertido en los últimos 6 meses tras >= 3 meses invertida?
            fin, inicio = None, None
            for f, x in reversed(curva.pares()):
                if x < 0 and fin is None:
                    fin = f
                if fin is not None:
                    if x < 0:
                        inicio = f
                    else:
                        break
            if fin and inicio and (curva.fechas[-1] - fin).days <= 183 and (fin - inicio).days >= 90:
                activa = True
                detalle += f"; desinvertida el {fin.isoformat()} tras {round((fin - inicio).days / 30)} meses invertida"
        add("curva", "Curva 10a–3m", activa, detalle)
    else:
        add("curva", "Curva 10a–3m", None, "Sin datos")

    sahm = series.get("us_sahm")
    if sahm and len(sahm):
        v = sahm.valores[-1]
        add("sahm", "Regla de Sahm", v >= 0.5, f"{v:.2f} (se activa en 0,50)")
    else:
        add("sahm", "Regla de Sahm", None, "Sin datos")

    claims = series.get("us_claims")
    pct = pct_sobre_minimo_52s(claims) if claims and len(claims) else None
    if pct is not None:
        add("paro_semanal", "Peticiones de paro", pct > 20, f"{pct:+.1f} % sobre el mínimo de 52 semanas")
    else:
        add("paro_semanal", "Peticiones de paro", None, "Sin datos")

    cli = series.get("us_cli")
    if cli and len(cli) > 3:
        v, b = cli.valores[-1], cli.en(add_months(cli.fechas[-1], -3))
        add("cli", "Indicador adelantado", (v < 100 and b is not None and v < b),
            f"{v:.2f} (hace 3 meses {b:.2f})" if b is not None else f"{v:.2f}")
    else:
        add("cli", "Indicador adelantado", None, "Sin datos")

    hy = series.get("us_hy_oas")
    if hy and len(hy):
        v, b = hy.valores[-1], hy.en(hy.fechas[-1] - timedelta(days=182))
        if b is not None:
            add("credito", "Diferencial high yield", v - b > 1.5, f"{v:.2f} % ({v - b:+.2f} en 6 meses)")
        else:
            add("credito", "Diferencial high yield", None, "Historial insuficiente")
    else:
        add("credito", "Diferencial high yield", None, "Sin datos")

    nfci = series.get("us_nfci")
    if nfci and len(nfci):
        v = nfci.valores[-1]
        add("condiciones", "Condiciones financieras", v > 0, f"NFCI {v:.2f}")
    else:
        add("condiciones", "Condiciones financieras", None, "Sin datos")

    puntos = sum(1 for s in senales if s["activa"])
    con_datos = sum(1 for s in senales if s["activa"] is not None)
    nivel = "bajo" if puntos <= 1 else ("vigilancia" if puntos <= 3 else "alto")
    return {"puntos": puntos, "con_datos": con_datos, "nivel": nivel, "senales": senales}


# ------------------------------------------------------------------- principal

def leer_anterior(id_):
    """Último fichero publicado de la serie (en la web), para no perderla si la fuente falla un día."""
    p = os.path.join(OUT, f"{id_}.json")
    if os.path.exists(p):
        with open(p, encoding="utf-8") as fh:
            return json.load(fh)
    base = os.environ.get("PAGES_URL", "").rstrip("/")
    if not base:
        return None
    try:
        return json.loads(http_get(f"{base}/data/macro/{id_}.json", tries=1))
    except Exception:  # noqa: BLE001
        return None


def main(fetchers=None):
    fetchers = fetchers or FUENTES
    with open(CATALOG, encoding="utf-8") as fh:
        cat = json.load(fh)
    os.makedirs(OUT, exist_ok=True)

    crudas, series, extras, estado = {}, {}, {}, {}

    for s in cat["series"]:
        if s["fuente"] == "CALCULADA":
            continue
        try:
            pares = fetchers[s["fuente"]](s)
            if not pares:
                raise RuntimeError("La fuente no devolvió datos")
            crudas[s["id"]] = Serie(pares)
            ultimo = max(p[0] for p in pares)
            limite = {"diaria": 30, "semanal": 45, "mensual": 200, "trimestral": 300}.get(s.get("frecuencia"), 365)
            if (date.today() - D(ultimo)).days > limite:
                estado[s["id"]] = {"estado": "desfasada", "error": f"Último dato {ultimo}: puede que la serie ya no se actualice"}
            else:
                estado[s["id"]] = {"estado": "ok"}
            print(f"OK    {s['id']:<18} {len(pares):>6} obs, último {max(p[0] for p in pares)}")
        except Exception as e:  # noqa: BLE001 - una serie caída no debe parar el resto
            prev = leer_anterior(s["id"])
            original = prev and (prev.get("serie_original") or prev.get("serie"))
            if original:
                crudas[s["id"]] = Serie(original)
                estado[s["id"]] = {"estado": "antiguo", "error": str(e)}
            else:
                estado[s["id"]] = {"estado": "error", "error": str(e)}
            print(f"ERROR {s['id']:<18} {e}")

    for s in cat["series"]:
        if s["id"] in crudas:
            series[s["id"]], extras[s["id"]] = transformar(s, crudas[s["id"]])

    # series calculadas
    if "ea_10y" in series and "ea_2y" in series:
        series["ea_10y2y"] = combinar(series["ea_10y"], series["ea_2y"], lambda a, b: a - b)
    for s in cat["series"]:
        if s["fuente"] == "CALCULADA":
            ok = s["id"] in series and len(series[s["id"]]) > 0
            estado[s["id"]] = {"estado": "ok"} if ok else {"estado": "error", "error": "Faltan las series de origen"}
            extras.setdefault(s["id"], {})

    ahora = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    resumen = []
    for s in cat["series"]:
        sid = s["id"]
        item = {k: s.get(k) for k in ("id", "nombre", "bloque", "region", "fuente", "codigo", "flujo", "clave", "clave_usada",
                                      "frecuencia", "unidad", "como_leerlo", "semaforo", "oculta", "nota")
                if s.get(k) is not None}
        item["umbrales"] = item.pop("semaforo", None)
        item.update(estado.get(sid, {"estado": "error", "error": "Desconocido"}))
        serie = series.get(sid)
        if serie is not None and len(serie) > 1:
            st = estadisticas(serie)
            item.update(st)
            item["semaforo"] = semaforo(s, serie, st)
            item["spark"] = mensual(serie)
            if "ritmo_3m" in extras.get(sid, {}) and len(extras[sid]["ritmo_3m"]):
                r = extras[sid]["ritmo_3m"]
                item["ritmo_3m"] = {"fecha": r.fechas[-1].isoformat(), "valor": round(r.valores[-1], 4)}
            # fichero de detalle
            detalle = dict(item)
            detalle.pop("spark", None)
            detalle["actualizado"] = ahora
            detalle["serie"] = [[f.isoformat(), round(v, 4)] for f, v in serie.pares()]
            if "ritmo_3m" in extras.get(sid, {}):
                detalle["serie_3m"] = [[f.isoformat(), round(v, 4)] for f, v in extras[sid]["ritmo_3m"].pares()]
            if sid in crudas and s.get("transformacion", "ninguna") != "ninguna":
                detalle["serie_original"] = [[f.isoformat(), v] for f, v in crudas[sid].pares()]
            with open(os.path.join(OUT, f"{sid}.json"), "w", encoding="utf-8") as fh:
                json.dump(detalle, fh, ensure_ascii=False, separators=(",", ":"))
        resumen.append(item)

    visibles = [r for r in resumen if not r.get("oculta") and "cambio_z_30d" in r]
    cambios = sorted(visibles, key=lambda r: abs(r["cambio_z_30d"]), reverse=True)

    salida = {
        "actualizado": ahora,
        "total": len(resumen),
        "ok": sum(1 for r in resumen if r["estado"] == "ok"),
        "errores": [{"id": r["id"], "nombre": r["nombre"], "estado": r["estado"], "error": r.get("error")}
                    for r in resumen if r["estado"] != "ok"],
        "regimen": {reg: regimen(reg, series, extras, crudas) for reg in ("US", "EA")},
        "recesion_us": recesion_us(series),
        "cambios": [{"id": r["id"], "region": r["region"], "cambio_z_30d": r["cambio_z_30d"]} for r in cambios],
        "series": resumen,
    }
    with open(os.path.join(OUT, "latest.json"), "w", encoding="utf-8") as fh:
        json.dump(salida, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"\n{salida['ok']}/{salida['total']} series OK. Errores: {len(salida['errores'])}")


if __name__ == "__main__":
    main()
