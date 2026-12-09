#!/usr/bin/env python3
"""Descarga las cuentas anuales de las acciones de config/activos-tecnico.json (grupo «acciones») con yfinance
y genera data/fundamental/.

Solo guarda cifras base por ejercicio; los ratios y el análisis los calcula la web (js/ratios.js), así el
formulario manual usa exactamente las mismas fórmulas.

Salida:
  data/fundamental/<id>.json  ficha de la empresa con sus ejercicios
  data/fundamental/latest.json lista de empresas disponibles y estado
"""
import json
import math
import os
import time
import urllib.request
from datetime import datetime, timezone

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "config", "activos-tecnico.json")
OUT = os.path.join(ROOT, "data", "fundamental")

# nombres de fila de yfinance, por orden de preferencia
CAMPOS = {
    "ventas": ("income", ["Total Revenue", "Operating Revenue"]),
    "ebitda": ("income", ["EBITDA", "Normalized EBITDA"]),
    "ebit": ("income", ["EBIT", "Operating Income"]),
    "beneficio": ("income", ["Net Income", "Net Income Common Stockholders"]),
    "bpa": ("income", ["Diluted EPS", "Basic EPS"]),
    "tasa_impuestos": ("income", ["Tax Rate For Calcs"]),
    "deuda": ("balance", ["Total Debt"]),
    "caja": ("balance", ["Cash Cash Equivalents And Short Term Investments", "Cash And Cash Equivalents"]),
    "patrimonio": ("balance", ["Stockholders Equity", "Common Stock Equity"]),
    "acciones": ("balance", ["Ordinary Shares Number", "Share Issued"]),
    "acciones_medias": ("income", ["Diluted Average Shares", "Basic Average Shares"]),
    "fco": ("cash", ["Operating Cash Flow"]),
    "capex": ("cash", ["Capital Expenditure"]),
    "fcf": ("cash", ["Free Cash Flow"]),
}


def num(x):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else x


def descargar_yahoo(ticker):
    import yfinance as yf

    t = yf.Ticker(ticker)
    info = t.info or {}
    tablas = {"income": t.income_stmt, "balance": t.balance_sheet, "cash": t.cashflow}
    precios = t.history(period="6y", interval="1d", auto_adjust=False)
    return info, tablas, precios


def fila(tabla, nombres, col):
    if tabla is None or tabla.empty or col not in tabla.columns:
        return None
    for n in nombres:
        for variante in (n, n.replace(" ", "")):  # yfinance usa a veces nombres sin espacios
            if variante in tabla.index:
                v = num(tabla.at[variante, col])
                if v is not None:
                    return v
    return None


def ficha(activo, info, tablas, precios):
    inc = tablas.get("income")
    if inc is None or inc.empty:
        raise RuntimeError("Yahoo no devuelve cuenta de resultados")
    cols = sorted(inc.columns)[-5:]  # hasta 5 ejercicios, del más antiguo al más reciente
    if precios is not None and not precios.empty:
        precios = precios.copy()
        precios.index = pd.to_datetime(precios.index).tz_localize(None)
    anos = []
    for col in cols:
        fecha = pd.Timestamp(col)
        e = {"cierre": fecha.date().isoformat(), "ejercicio": fecha.year if fecha.month > 6 else fecha.year - 1}
        for k, (tabla, nombres) in CAMPOS.items():
            e[k] = fila(tablas.get(tabla), nombres, col)
        if e["bpa"] is None and e["beneficio"] is not None:
            acc = e["acciones_medias"] or e["acciones"]
            if acc:
                e["bpa"] = e["beneficio"] / acc
        if e["fcf"] is None and e["fco"] is not None and e["capex"] is not None:
            e["fcf"] = e["fco"] + e["capex"]  # el capex viene en negativo
        e["precio_cierre"] = None
        if precios is not None and not precios.empty:
            previo = precios[precios.index <= fecha]
            if not previo.empty:
                e["precio_cierre"] = num(previo["Close"].iloc[-1])
        if e["ventas"] is not None:
            anos.append(e)
    if not anos:
        raise RuntimeError("Yahoo no devuelve cuentas anuales")
    precio = num(info.get("currentPrice")) or num(info.get("regularMarketPrice"))
    if precio is None and precios is not None and not precios.empty:
        precio = num(precios["Close"].iloc[-1])
    return {
        "id": activo["id"],
        "nombre": info.get("longName") or activo["nombre"],
        "ticker": activo["ticker"],
        "sector": info.get("sector"),
        "industria": info.get("industry"),
        "pais": info.get("country"),
        "moneda": info.get("currency") or activo.get("moneda"),
        "moneda_cuentas": info.get("financialCurrency"),
        "precio": precio,
        "acciones": num(info.get("sharesOutstanding")),
        "capitalizacion": num(info.get("marketCap")),
        "bpa_ttm": num(info.get("trailingEps")),
        "per_ttm": num(info.get("trailingPE")),
        "per_futuro": num(info.get("forwardPE")),
        "crecimiento_esperado": num(info.get("earningsGrowth")),
        "proximos_resultados": None,
        "fuente": "Yahoo Finance (cuentas anuales)",
        "anos": anos,
    }


def anterior_publicado(id_):
    base = os.environ.get("PAGES_URL", "").rstrip("/")
    if not base:
        return None
    try:
        req = urllib.request.Request(f"{base}/data/fundamental/{id_}.json", headers={"User-Agent": "estudio-inversiones"})
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception:  # noqa: BLE001
        return None


def main(descargar=None):
    descargar = descargar or descargar_yahoo
    with open(CATALOG, encoding="utf-8") as fh:
        cat = json.load(fh)
    os.makedirs(OUT, exist_ok=True)
    lista = []
    for a in cat["activos"]:
        if a.get("grupo") != "acciones":
            continue
        estado, error = "ok", None
        try:
            info, tablas, precios = descargar(a["ticker"])
            f = ficha(a, info, tablas, precios)
            time.sleep(1.5)
        except Exception as e:  # noqa: BLE001
            error = str(e) or e.__class__.__name__
            f = anterior_publicado(a["id"])
            estado = "antiguo" if f else "error"
        if f:
            f["estado"], f["actualizado"] = estado, datetime.now(timezone.utc).replace(microsecond=0).isoformat()
            if error:
                f["error"] = error
            with open(os.path.join(OUT, f"{a['id']}.json"), "w", encoding="utf-8") as fh:
                json.dump(f, fh, ensure_ascii=False, separators=(",", ":"))
            ult = f["anos"][-1]
            print(f"{'OK' if estado == 'ok' else 'ANTIG':<5} {a['id']:<8} {len(f['anos'])} ejercicios, último {ult['ejercicio']} · "
                  f"ventas {ult['ventas']} · ebitda {ult['ebitda']} · fcf {ult['fcf']} · deuda {ult['deuda']} · caja {ult['caja']} · "
                  f"bpa {[e['bpa'] for e in f['anos']]} · precio_cierre {[e['precio_cierre'] for e in f['anos']]}")
        else:
            print(f"ERROR {a['id']:<8} {error}")
        lista.append({"id": a["id"], "nombre": a["nombre"], "ticker": a["ticker"], "estado": estado, "error": error})
    salida = {"actualizado": datetime.now(timezone.utc).replace(microsecond=0).isoformat(), "empresas": lista}
    with open(os.path.join(OUT, "latest.json"), "w", encoding="utf-8") as fh:
        json.dump(salida, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"\n{sum(1 for x in lista if x['estado'] == 'ok')}/{len(lista)} empresas OK")


if __name__ == "__main__":
    main()
