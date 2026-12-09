#!/usr/bin/env python3
"""Genera el Excel «Investment Score» a partir de config/investment-score.json (la misma fuente que usa la web).

Uso: python scripts/excel_investment_score.py "Investment Score v3.xlsx"
"""
import json
import os
import sys

from openpyxl import Workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = json.load(open(os.path.join(ROOT, "config", "investment-score.json"), encoding="utf-8"))
RESP = CFG["respuestas"]
UMB = CFG["umbrales"]

F = "Arial"
GRIS = PatternFill("solid", fgColor="EFEFEF")
GRIS2 = PatternFill("solid", fgColor="D9D9D9")
AMARILLO = PatternFill("solid", fgColor="FFF2CC")
AZUL_RES = PatternFill("solid", fgColor="C9DAF8")
BORDE = Border(bottom=Side(style="thin", color="D0D0D0"))
INPUT = Font(name=F, size=11, color="0000FF")
NORMAL = Font(name=F, size=11)
NEGRITA = Font(name=F, size=11, bold=True)
AYUDA = Font(name=F, size=9, italic=True, color="666666")
WRAP = Alignment(wrap_text=True, vertical="center")
CENTRO = Alignment(horizontal="center", vertical="center", wrap_text=True)
MEDIO = Alignment(vertical="center")


def lista(tipo):
    return '"' + ",".join(o["t"] for o in RESP[tipo]) + '"'


def score_formula(c, tipo):
    expr = "0"
    for op in reversed(RESP[tipo]):
        expr = f'IF({c}="{op["t"]}",{op["p"]},{expr})'
    return f'=IF({c}="","",{expr})'


def pct_texto(ref, dec=0):
    """Porcentaje como texto sin TEXT(), que depende del idioma de Excel."""
    return f'ROUND({ref}*100,{dec})&" %"'


def hoja(wb, q):
    ws = wb.create_sheet(q["hoja"])
    puerta = q.get("puerta")
    for col, w in {"A": 24, "B": 70, "C": 26, "D": 8, "E": 9, "F": 10, "G": 12, "H": 46, "I": 3, "J": 58, "K": 10}.items():
        ws.column_dimensions[col].width = w

    # ---------------- cabecera
    ws["B1"] = q["titulo_excel"]
    ws["B1"].font = Font(name=F, size=13, bold=True)
    ws["C1"] = "Fecha"
    ws["C1"].font = NEGRITA
    ws["C1"].alignment = Alignment(horizontal="right")
    ws["D1"].number_format = "dd/mm/yyyy"
    ws["D1"].font = INPUT
    ws["D1"].fill = AMARILLO
    ws.merge_cells("D1:E1")
    for r, etq in ((3, "Nombre activo"), (4, "Ticker / ISIN")):
        ws.cell(r, 1, etq).font = NEGRITA
        ws.cell(r, 1).fill = AMARILLO
        ws.cell(r, 2).fill = AMARILLO
        ws.cell(r, 2).font = INPUT

    # ---------------- parámetros editables
    ws["J3"] = "Parámetros (editables)"
    ws["J3"].font = NEGRITA
    params = [
        ("Puntuación mínima para FAVORABLE", UMB["favorable"]),
        ("Puntuación mínima para MODERADA", UMB["moderada"]),
        ("Mínimo del fundamental para que cuente el técnico", UMB["puerta_fundamental"] if puerta else None),
        (f"Tamaño máximo con FAVORABLE ({q['tamano']['texto']})", q["tamano"]["favorable"]),
        (f"Tamaño máximo con MODERADA ({q['tamano']['texto']})", q["tamano"]["moderada"]),
    ]
    for i, (txt, v) in enumerate(params):
        r = 4 + i
        ws.cell(r, 10, txt).font = NORMAL
        c = ws.cell(r, 11, v if v is not None else "—")
        if v is not None:
            c.font, c.number_format, c.fill = INPUT, "0.0%", AMARILLO
    P_FAV, P_MOD, P_PUERTA, P_TAM1, P_TAM2 = "$K$4", "$K$5", "$K$6", "$K$7", "$K$8"

    # ---------------- filtro previo
    ws["A6"] = "FILTRO PREVIO"
    ws["B6"] = "Si alguna respuesta es «No», no tiene sentido puntuar: primero hay que resolverlo."
    for c in range(1, 4):
        ws.cell(6, c).fill = GRIS
        ws.cell(6, c).font = NEGRITA
    ws["B6"].font = Font(name=F, size=10, italic=True)
    dv_f = DataValidation(type="list", formula1=lista("sn"), allow_blank=True)
    ws.add_data_validation(dv_f)
    f0 = 7
    for i, fq in enumerate(q["filtro"]):
        r = f0 + i
        ws.cell(r, 1, "Filtro").font = NORMAL
        ws.cell(r, 1).alignment = MEDIO
        ws.cell(r, 2, fq["texto"]).font = NORMAL
        ws.cell(r, 2).alignment = WRAP
        c = ws.cell(r, 3)
        c.fill, c.font, c.alignment = AMARILLO, INPUT, CENTRO
        dv_f.add(f"C{r}")
        for col in range(1, 4):
            ws.cell(r, col).border = BORDE
    f1 = f0 + len(q["filtro"]) - 1

    # ---------------- preguntas
    h = f1 + 2
    for c, t in enumerate(["Bloque", "Pregunta", "Respuesta", "Score", "Peso", "Score real", "Eliminatoria", "Cómo responder"], 1):
        ws.cell(h, c, t).font = NEGRITA
        ws.cell(h, c).fill = GRIS
        ws.cell(h, c).alignment = CENTRO if 2 < c < 8 else MEDIO
    validaciones = {}
    p0 = h + 1
    filas = {}
    for i, p in enumerate(q["preguntas"]):
        r = p0 + i
        tipo = p.get("respuesta", "spn")
        filas.setdefault(p["bloque"], []).append(r)
        ws.cell(r, 1, p["bloque"]).font = NORMAL
        ws.cell(r, 1).alignment = MEDIO
        ws.cell(r, 2, p["texto"]).font = NORMAL
        ws.cell(r, 2).alignment = WRAP
        c = ws.cell(r, 3)
        c.fill, c.font, c.alignment = AMARILLO, INPUT, CENTRO
        if tipo not in validaciones:
            validaciones[tipo] = DataValidation(type="list", formula1=lista(tipo), allow_blank=True)
            ws.add_data_validation(validaciones[tipo])
        validaciones[tipo].add(f"C{r}")
        ws.cell(r, 4, score_formula(f"C{r}", tipo)).alignment = CENTRO
        ws.cell(r, 5, p["peso"]).number_format = "0%"
        ws.cell(r, 5).font = INPUT
        ws.cell(r, 5).alignment = CENTRO
        elim = bool(p.get("eliminatoria"))
        ws.cell(r, 7, "Sí" if elim else "").font = Font(name=F, size=11, bold=True, color="C00000")
        ws.cell(r, 7).alignment = CENTRO
        ayuda = p.get("ayuda", "")
        if p.get("auto"):
            ayuda = (ayuda + " " if ayuda else "") + "La web lo calcula con los datos."
        ws.cell(r, 8, ayuda).font = AYUDA
        ws.cell(r, 8).alignment = WRAP
        for col in range(1, 9):
            ws.cell(r, col).border = BORDE
        ws.row_dimensions[r].height = 32
    p1 = p0 + len(q["preguntas"]) - 1
    bloques = list(filas)

    # filas de resumen (se calculan antes para poder referenciarlas)
    tot = p1 + 1
    res0 = tot + 2
    fila_bloque = {b: res0 + 1 + i for i, b in enumerate(bloques)}
    fila_fund = None
    if puerta:
        fila_fund = res0 + 1 + len(bloques)
        fund_rows = [r for b in puerta["bloques_fundamentales"] for r in filas[b]]
        fa, fb = min(fund_rows), max(fund_rows)

    for i, p in enumerate(q["preguntas"]):
        r = p0 + i
        base = f'IF(D{r}="",0,D{r}*E{r})'
        if puerta and p["bloque"] == puerta["bloque_condicionado"]:
            g = f"C{fila_fund}"
            ws.cell(r, 6, f'=IF(AND({g}<>"",{g}>={P_PUERTA}),{base},0)')
        else:
            ws.cell(r, 6, f"={base}")
        ws.cell(r, 6).number_format = "0.00"
        ws.cell(r, 6).alignment = CENTRO

    ws.cell(tot, 2, "Total").font = NEGRITA
    ws.cell(tot, 5, f"=SUM(E{p0}:E{p1})").number_format = "0%"
    ws.cell(tot, 6, f"=SUM(F{p0}:F{p1})").number_format = "0.00"
    for c in (5, 6):
        ws.cell(tot, c).font = NEGRITA
        ws.cell(tot, c).alignment = CENTRO
    ws.cell(tot, 8, f'=IF(ROUND(E{tot},4)<>1,"Los pesos deben sumar 100 %","")').font = Font(name=F, size=10, color="C00000")

    # ---------------- resumen por bloque
    for c, t in enumerate(["Bloque", "Detalle", "% del bloque"], 1):
        ws.cell(res0, c, t).font = NEGRITA
        ws.cell(res0, c).fill = GRIS

    def pct_bloque(a, b):
        resp = f'SUMPRODUCT((D{a}:D{b}<>"")*E{a}:E{b})'
        return f'=IF({resp}=0,"",SUMPRODUCT(D{a}:D{b},E{a}:E{b})/(10*{resp}))'

    for b in bloques:
        r = fila_bloque[b]
        a, z = filas[b][0], filas[b][-1]
        ws.cell(r, 1, b).font = NORMAL
        ws.cell(r, 3, pct_bloque(a, z))
        if puerta and b == puerta["bloque_condicionado"]:
            g = f"C{fila_fund}"
            ws.cell(r, 2, f'=IF({g}="","",IF({g}>={P_PUERTA},"Cuenta en la puntuación","No cuenta: el fundamental no llega al "&{pct_texto(P_PUERTA)}))')
        else:
            ws.cell(r, 2, f'="Peso del bloque: "&{pct_texto(f"SUM(E{a}:E{z})")}')
    if puerta:
        ws.cell(fila_fund, 1, "Fundamental (total)").font = NEGRITA
        ws.cell(fila_fund, 2, "Suma de los bloques de negocio, solidez, valoración y perspectivas").font = NORMAL
        ws.cell(fila_fund, 3, pct_bloque(fa, fb))
    ultima = fila_fund or fila_bloque[bloques[-1]]
    for r in range(res0 + 1, ultima + 1):
        ws.cell(r, 2).font = ws.cell(r, 2).font if ws.cell(r, 2).font.b else NORMAL
        ws.cell(r, 3).number_format = "0%"
        ws.cell(r, 3).font = NEGRITA
        ws.cell(r, 3).alignment = CENTRO

    # ---------------- comprobaciones y resultado
    k = ultima + 2
    sin_resp, fil, eli = k, k + 1, k + 2
    ws.cell(sin_resp, 1, "Preguntas sin responder").font = NORMAL
    ws.cell(sin_resp, 3, f"=COUNTBLANK(C{f0}:C{f1})+COUNTBLANK(C{p0}:C{p1})")
    ws.cell(fil, 1, "Filtro previo").font = NORMAL
    ws.cell(fil, 3, f'=IF(COUNTIF(C{f0}:C{f1},"No")>0,"No superado",IF(COUNTBLANK(C{f0}:C{f1})>0,"Pendiente","Superado"))')
    ws.cell(eli, 1, "Preguntas eliminatorias").font = NORMAL
    ws.cell(eli, 3, f'=IF(COUNTIFS(G{p0}:G{p1},"Sí",C{p0}:C{p1},"No")>0,"Alguna en «No»","Superadas")')
    for r in (sin_resp, fil, eli):
        ws.cell(r, 3).font = NEGRITA
        ws.cell(r, 3).alignment = CENTRO
    k = eli + 1
    caja = next((p0 + i for i, p in enumerate(q["preguntas"]) if p["id"] == "s1"), None)
    if caja:
        ws.cell(k, 2, f'=IF(C{caja}="No","OJO!! PELIGRO DE QUIEBRA ANTE CRISIS","")').font = Font(name=F, size=11, bold=True, color="FF0000")

    res = k + 2
    ws.cell(res, 1, "INVESTMENT SCORE (%)").font = Font(name=F, size=13, bold=True)
    ws.cell(res, 1).fill = GRIS2
    ws.cell(res, 1).alignment = MEDIO
    ws.cell(res, 2, f"=F{tot}/(10*E{tot})").number_format = "0.0%"
    ws.cell(res, 2).font = Font(name=F, size=15, bold=True)
    ws.cell(res, 2).fill = AZUL_RES
    ws.cell(res, 2).alignment = CENTRO
    ws.cell(res, 3, (
        f'=IF(C{fil}="No superado","NO APTO: no supera el filtro previo",'
        f'IF(C{eli}="Alguna en «No»","DESFAVORABLE: falla una pregunta eliminatoria",'
        f'IF(C{sin_resp}>0,"INCOMPLETO: faltan "&C{sin_resp}&" respuestas",'
        f'IF(B{res}>={P_FAV},"FAVORABLE",IF(B{res}>={P_MOD},"MODERADA","DESFAVORABLE")))))'))
    ws.cell(res, 3).font = Font(name=F, size=13, bold=True)
    ws.cell(res, 3).alignment = MEDIO
    ws.row_dimensions[res].height = 26
    ws.cell(res + 1, 1, "Tamaño orientativo").font = NEGRITA
    ws.cell(res + 1, 3, (
        f'=IF(C{res}="FAVORABLE","Posición completa: hasta el "&{pct_texto(P_TAM1, 1)}&" de la cartera",'
        f'IF(C{res}="MODERADA","Media posición: hasta el "&{pct_texto(P_TAM2, 1)}&" de la cartera",'
        f'IF(LEFT(C{res},10)="INCOMPLETO","Completa el cuestionario","No comprar")))')).font = NORMAL
    rng = f"C{res}"
    for texto, color in (("FAVORABLE", "B7E1CD"), ("MODERADA", "FCE8B2"), ("DESFAVORABLE", "F4C7C3"), ("NO APTO", "F4C7C3"), ("INCOMPLETO", "E0E0E0")):
        ws.conditional_formatting.add(rng, FormulaRule(formula=[f'LEFT({rng},{len(texto)})="{texto}"'], fill=PatternFill("solid", fgColor=color)))
    ws.cell(res + 3, 1, "Celdas amarillas con texto azul: lo que se rellena. El resto se calcula solo.").font = Font(name=F, size=9, italic=True)

    ws.freeze_panes = f"A{p0}"
    ws.sheet_view.zoomScale = 90
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 1
    return {"p0": p0, "p1": p1, "f0": f0, "res": res}


def leyenda(wb):
    ws = wb.active
    ws.title = "Leyenda"
    ws.column_dimensions["A"].width = 4
    ws.column_dimensions["B"].width = 30
    ws.column_dimensions["C"].width = 100
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    rv, rf = CFG["cuestionarios"]["rv"], CFG["cuestionarios"]["rf"]

    def pesos(q):
        b = {}
        for p in q["preguntas"]:
            b[p["bloque"]] = b.get(p["bloque"], 0) + p["peso"]
        return " · ".join(f"{k} {round(v * 100)} %" for k, v in b.items())

    filas = [
        ("t", f"INVESTMENT SCORE · versión {CFG['version']} ({CFG['fecha']})"),
        ("", ""),
        ("h", "Para qué sirve"),
        ("p", "Primer análisis, rápido y ordenado, para decidir si una inversión a largo plazo merece la pena antes de profundizar. Preguntas sencillas, poca información y muy clara. No sustituye al análisis completo ni es asesoramiento."),
        ("", ""),
        ("h", "Cómo se usa"),
        ("l", ("1. Filtro previo", "Tres preguntas Sí/No. Si alguna es «No», el resultado es NO APTO: primero hay que resolverlo.")),
        ("l", ("2. Preguntas", "Responde con el desplegable. Sí = 10 puntos, Puede = 5, No = 0; las preguntas con tramos indican su puntuación en el desplegable. La columna «Cómo responder» da una referencia.")),
        ("l", ("3. Resultado", "Aparece cuando todas las preguntas tienen respuesta; si falta alguna, sale INCOMPLETO.")),
        ("l", ("En la web", "El mismo cuestionario está en la pestaña Análisis, que rellena sola las preguntas que salen de los datos (técnico y macro).")),
        ("", ""),
        ("h", "Bloques y pesos"),
        ("l", ("Renta variable", pesos(rv))),
        ("l", ("Renta fija", pesos(rf))),
        ("l", ("Condición del técnico", f"En renta variable el técnico premia comprar en caídas. Solo cuenta si el fundamental (negocio, solidez, valoración y perspectivas) llega al {round(UMB['puerta_fundamental'] * 100)} %: así se evita comprar algo que cae porque el negocio se está estropeando. La pregunta de mínimos decrecientes evita comprar mientras la caída sigue.")),
        ("", ""),
        ("h", "Preguntas eliminatorias"),
        ("p", "Marcadas en rojo. Un «No» en cualquiera da DESFAVORABLE, sea cual sea la puntuación. Renta variable: entender el negocio, aguantar 2 años de crisis y seguir cómodo con una caída del 30 %. Renta fija: entender lo que se compra y seguir cómodo con una caída del 10 %."),
        ("", ""),
        ("h", "Resultado y tamaño orientativo"),
        ("l", (f"FAVORABLE (≥ {round(UMB['favorable'] * 100)} %)", f"Posición completa: hasta el {rv['tamano']['favorable'] * 100:g} % por empresa; hasta el {rf['tamano']['favorable'] * 100:g} % por fondo o bono de renta fija.")),
        ("l", (f"MODERADA ({round(UMB['moderada'] * 100)}-{round(UMB['favorable'] * 100) - 1} %)", f"Media posición: hasta el {rv['tamano']['moderada'] * 100:g} % por empresa; hasta el {rf['tamano']['moderada'] * 100:g} % por fondo o bono.")),
        ("l", (f"DESFAVORABLE (< {round(UMB['moderada'] * 100)} %)", "No comprar.")),
        ("p", "Los umbrales y tamaños se pueden cambiar en «Parámetros», a la derecha de cada hoja."),
        ("", ""),
        ("h", "Cambios de la versión 3"),
        ("l", ("Fundamental más completo", "Se divide en negocio y calidad, solidez financiera, valoración y perspectivas (50 % del total). Nuevas: crecimiento de ventas y beneficios, márgenes, ROIC, dirección, flujo de caja libre, comparación con el sector, rentabilidad por flujo de caja y riesgos.")),
        ("l", ("Técnico", "Nueva pregunta de mínimos decrecientes y tramos claros para la media de 200 sesiones.")),
        ("l", ("Macro", "Preguntas ligadas a la pestaña Macro: régimen, panel de recesión y liquidez.")),
        ("l", ("Cartera y psicología", "Nueva pregunta de diversificación; la de la caída del 30 % pregunta también si comprarías más.")),
        ("l", ("Renta fija", "Reorganizada en calidad del emisor, rentabilidad y costes, tipos y plazo, macro y cartera.")),
        ("l", ("Versión 2", "Filtro previo, eliminatorias, condición del técnico, tamaño orientativo y corrección de errores de la versión original.")),
    ]
    r = 1
    for tipo, v in filas:
        if tipo == "t":
            ws.cell(r, 2, v).font = Font(name=F, size=14, bold=True)
        elif tipo == "h":
            ws.cell(r, 2, v).font = Font(name=F, size=12, bold=True)
            ws.cell(r, 2).fill = GRIS
            ws.cell(r, 3).fill = GRIS
        elif tipo == "p":
            ws.cell(r, 2, v).font = NORMAL
            ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=3)
            ws.cell(r, 2).alignment = Alignment(wrap_text=True, vertical="top")
            ws.row_dimensions[r].height = 15 * (len(v) // 115 + 1)
        elif tipo == "l":
            ws.cell(r, 2, v[0]).font = NEGRITA
            ws.cell(r, 2).alignment = Alignment(vertical="top", wrap_text=True)
            ws.cell(r, 3, v[1]).font = NORMAL
            ws.cell(r, 3).alignment = Alignment(wrap_text=True, vertical="top")
            ws.row_dimensions[r].height = 15 * (len(v[1]) // 95 + 1)
        r += 1


def construir(salida):
    wb = Workbook()
    leyenda(wb)
    info = {k: hoja(wb, q) for k, q in CFG["cuestionarios"].items()}
    wb.save(salida)
    return info


if __name__ == "__main__":
    print(construir(sys.argv[1] if len(sys.argv) > 1 else "Investment Score.xlsx"))
