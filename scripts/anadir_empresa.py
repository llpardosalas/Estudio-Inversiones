#!/usr/bin/env python3
"""Añade una empresa a config/activos-tecnico.json (grupo «acciones»). Lo usa la tarea «Añadir empresa» de GitHub.

Uso: python scripts/anadir_empresa.py TICKER ["Nombre"]
Comprueba el ticker en Yahoo Finance antes de añadirlo.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "config", "activos-tecnico.json")


def main(ticker, nombre=None):
    ticker = ticker.strip().upper()
    if not re.fullmatch(r"[A-Z0-9.\-^=]{1,20}", ticker):
        sys.exit(f"Ticker no válido: {ticker}")
    with open(CATALOG, encoding="utf-8") as fh:
        cat = json.load(fh)
    if any(a["ticker"].upper() == ticker for a in cat["activos"]):
        print(f"{ticker} ya está en la lista; no se cambia nada.")
        return
    import yfinance as yf

    info = yf.Ticker(ticker).info or {}
    if not (info.get("longName") or info.get("shortName")):
        sys.exit(f"Yahoo Finance no reconoce el ticker {ticker}. Revisa el sufijo de la bolsa (por ejemplo .MC para Madrid, .DE para Fráncfort).")
    base = re.sub(r"[^a-z0-9]", "", ticker.lower()) or "empresa"
    ids = {a["id"] for a in cat["activos"]}
    id_, i = base, 2
    while id_ in ids:
        id_, i = f"{base}{i}", i + 1
    nuevo = {
        "id": id_,
        "nombre": nombre or info.get("shortName") or info.get("longName"),
        "ticker": ticker,
        "grupo": "acciones",
        "moneda": info.get("currency") or "",
        "sector": info.get("sector") or "",
    }
    cat["activos"].append(nuevo)
    with open(CATALOG, "w", encoding="utf-8") as fh:
        json.dump(cat, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(f"Añadida: {nuevo}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Falta el ticker")
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 and sys.argv[2].strip() else None)
