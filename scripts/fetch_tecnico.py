#!/usr/bin/env python3
"""Descarga cotizaciones diarias (Yahoo Finance vía yfinance) y genera data/tecnico/.

Salida:
  data/tecnico/<id>.json   OHLCV diario de 5 años (la web calcula los indicadores del gráfico)
  data/tecnico/latest.json resumen por activo: precio, rentabilidades, tendencia, RSI, distancia a máximos y señales
"""
import json
import os
import time
import urllib.request
from datetime import datetime, timezone

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "config", "activos-tecnico.json")
OUT = os.path.join(ROOT, "data", "tecnico")


def descargar_yahoo(ticker):
    import yfinance as yf  # se importa aquí para poder probar el resto sin la librería

    df = yf.Ticker(ticker).history(period="5y", interval="1d", auto_adjust=True)
    if df is None or df.empty:
        raise RuntimeError("Sin datos")
    df = df[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"])
    df.index = pd.to_datetime(df.index).tz_localize(None).normalize()
    df = df[~df.index.duplicated(keep="last")]
    return df


def anterior_publicado(id_):
    base = os.environ.get("PAGES_URL", "").rstrip("/")
    if not base:
        return None
    try:
        req = urllib.request.Request(f"{base}/data/tecnico/{id_}.json", headers={"User-Agent": "estudio-inversiones"})
        with urllib.request.urlopen(req, timeout=60) as r:
            prev = json.loads(r.read().decode("utf-8"))
        df = pd.DataFrame(prev["ohlcv"], columns=["fecha", "Open", "High", "Low", "Close", "Volume"])
        df.index = pd.to_datetime(df.pop("fecha"))
        return df
    except Exception:  # noqa: BLE001
        return None


# ------------------------------------------------------------------ indicadores
# Las mismas fórmulas que js/tecnico.js, para que tabla y gráfico coincidan.

def rsi(close, n=14):
    delta = close.diff()
    ganancia = delta.clip(lower=0).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    perdida = (-delta.clip(upper=0)).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    rs = ganancia / perdida
    return 100 - 100 / (1 + rs)


def macd(close):
    linea = close.ewm(span=12, adjust=False).mean() - close.ewm(span=26, adjust=False).mean()
    senal = linea.ewm(span=9, adjust=False).mean()
    return linea, senal


def rentabilidad(close, desde):
    previo = close[close.index <= desde]
    if previo.empty:
        return None
    return round((close.iloc[-1] / previo.iloc[-1] - 1) * 100, 2)


def resumen(activo, df):
    c = df["Close"]
    ult = df.index[-1]
    sma50, sma200 = c.rolling(50).mean(), c.rolling(200).mean()
    r = rsi(c)
    m, s = macd(c)
    max52 = c[c.index > ult - pd.Timedelta(days=365)].max()

    senales = []
    if pd.notna(sma200.iloc[-1]):
        tendencia = "alcista" if c.iloc[-1] > sma200.iloc[-1] else "bajista"
        cruce = (sma50 > sma200).astype(int).diff()
        ult20 = cruce.iloc[-20:]
        if (ult20 == 1).any():
            senales.append("Cruce dorado (media 50 sobre 200) en las últimas 20 sesiones")
        if (ult20 == -1).any():
            senales.append("Cruce de la muerte (media 50 bajo 200) en las últimas 20 sesiones")
    else:
        tendencia = None
    rsi_v = r.iloc[-1]
    if pd.notna(rsi_v):
        if rsi_v >= 70:
            senales.append("RSI en sobrecompra (≥ 70)")
        elif rsi_v <= 30:
            senales.append("RSI en sobreventa (≤ 30)")
    cruce_macd = (m > s).astype(int).diff().iloc[-5:]
    if (cruce_macd == 1).any():
        senales.append("MACD cruza al alza su señal (últimas 5 sesiones)")
    if (cruce_macd == -1).any():
        senales.append("MACD cruza a la baja su señal (últimas 5 sesiones)")

    def r2(x):
        return None if pd.isna(x) else round(float(x), 4)

    return {
        **{k: activo[k] for k in ("id", "nombre", "ticker", "grupo", "moneda") if k in activo},
        **{k: activo[k] for k in ("isin", "sector", "nota") if k in activo},
        "fecha": ult.date().isoformat(),
        "precio": r2(c.iloc[-1]),
        "var_1d": rentabilidad(c, df.index[-2]) if len(c) > 1 else None,
        "var_1m": rentabilidad(c, ult - pd.DateOffset(months=1)),
        "var_ytd": rentabilidad(c, pd.Timestamp(ult.year - 1, 12, 31)),
        "var_1a": rentabilidad(c, ult - pd.DateOffset(years=1)),
        "tendencia": tendencia,
        "sma50": r2(sma50.iloc[-1]),
        "sma200": r2(sma200.iloc[-1]),
        "rsi": None if pd.isna(rsi_v) else round(float(rsi_v), 1),
        "dist_max52": round((c.iloc[-1] / max52 - 1) * 100, 2) if max52 else None,
        "senales": senales,
        "spark": [round(float(v), 4) for v in c.iloc[-120:].tolist()],
    }


def main(descargar=None):
    descargar = descargar or descargar_yahoo
    with open(CATALOG, encoding="utf-8") as fh:
        cat = json.load(fh)
    os.makedirs(OUT, exist_ok=True)
    filas, errores = [], []
    for a in cat["activos"]:
        estado, error = "ok", None
        try:
            df = descargar(a["ticker"])
            time.sleep(1)
        except Exception as e:  # noqa: BLE001
            error = str(e) or e.__class__.__name__
            df = anterior_publicado(a["id"])
            estado = "antiguo" if df is not None else "error"
        if df is None or len(df) < 2:
            print(f"ERROR {a['id']:<8} {a['ticker']:<10} {error}")
            filas.append({**{k: a[k] for k in ("id", "nombre", "ticker", "grupo", "moneda")}, "estado": "error", "error": error})
            errores.append({"id": a["id"], "nombre": a["nombre"], "error": error})
            continue
        fila = resumen(a, df)
        fila["estado"] = estado
        if error:
            fila["error"] = error
            errores.append({"id": a["id"], "nombre": a["nombre"], "error": error})
        filas.append(fila)
        print(f"{'OK' if estado == 'ok' else 'ANTIG':<5} {a['id']:<8} {a['ticker']:<10} {len(df):>5} sesiones, último {fila['fecha']}")
        ohlcv = [[d.date().isoformat(), *[None if pd.isna(x) else round(float(x), 4) for x in row]]
                 for d, row in zip(df.index, df[["Open", "High", "Low", "Close", "Volume"]].values)]
        with open(os.path.join(OUT, f"{a['id']}.json"), "w", encoding="utf-8") as fh:
            json.dump({"id": a["id"], "nombre": a["nombre"], "ticker": a["ticker"], "moneda": a.get("moneda"),
                       "ohlcv": ohlcv}, fh, ensure_ascii=False, separators=(",", ":"))

    salida = {
        "actualizado": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "grupos": cat["grupos"],
        "total": len(filas),
        "ok": sum(1 for f in filas if f["estado"] == "ok"),
        "errores": errores,
        "activos": filas,
    }
    with open(os.path.join(OUT, "latest.json"), "w", encoding="utf-8") as fh:
        json.dump(salida, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"\n{salida['ok']}/{salida['total']} activos OK")


if __name__ == "__main__":
    main()
