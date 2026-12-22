#!/usr/bin/env python3
"""Comprobación automática de la web con un navegador real (se ejecuta en GitHub Actions al subir cambios).
Imprime los errores de la página y capturas en base64 entre marcadores, para revisarlas desde el registro."""
import base64
import json
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8765"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
resultado = {"errores": [], "comprobaciones": {}}


def captura(pg, nombre, **kw):
    img = pg.screenshot(type="jpeg", quality=50, **kw)
    datos = base64.b64encode(img).decode()
    print(f"===CAPTURA {nombre}===")
    for i in range(0, len(datos), 2000):  # el registro de GitHub corta las líneas largas
        print(datos[i:i + 2000])
    print(f"===FIN {nombre}===", flush=True)


try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")  # Chrome ya instalado en los ejecutores de GitHub
        pg = b.new_page(viewport={"width": 1280, "height": 900})
        pg.set_default_timeout(15000)
        pg.on("pageerror", lambda e: resultado["errores"].append(f"pageerror: {e}"))
        pg.on("console", lambda m: resultado["errores"].append(f"console: {m.text}") if m.type == "error" else None)
        pg.goto("http://localhost:8765/index.html")
        pg.wait_for_timeout(3000)
        # Inicio (portada)
        resultado["comprobaciones"]["inicio"] = {
            "kpis": pg.locator("#ini-kpis .ini-kpi").count(),
            "se_mueve": pg.locator("#ini-mueve .ini-fila").count(),
            "temas": pg.locator("#ini-temas .ini-fila").count(),
        }
        captura(pg, "inicio")
        pg.click("#modulos [data-modulo=macro]")
        pg.wait_for_timeout(1200)
        resultado["comprobaciones"]["macro_tarjetas"] = pg.locator(".var").count()
        print("macro tarjetas:", resultado["comprobaciones"]["macro_tarjetas"], flush=True)
        captura(pg, "macro")

        pg.click("[data-modulo=tecnico]")
        pg.wait_for_selector(".tec-tabla tbody tr", timeout=15000)
        pg.wait_for_timeout(800)
        resultado["comprobaciones"]["tecnico_filas"] = pg.locator(".tec-tabla tbody tr").count()
        captura(pg, "tecnico_tabla", full_page=True)

        pg.locator(".tec-tabla tbody tr").first.click()
        pg.wait_for_timeout(2500)
        resultado["comprobaciones"]["ficha_visible"] = pg.is_visible("#modulo-activo")
        resultado["comprobaciones"]["ficha_titulo"] = pg.text_content("#tec-titulo")
        resultado["comprobaciones"]["lightweight_cargada"] = pg.evaluate("!!window.LightweightCharts")
        resultado["comprobaciones"]["canvas_grafico"] = pg.locator("#tec-chart canvas").count()
        captura(pg, "tecnico_grafico")

        pg.click(".tec-ind summary")
        pg.locator("#tec-indicadores label", has_text="MACD").click()
        pg.wait_for_timeout(1200)
        pg.click(".tec-ind summary")
        pg.click("[data-herr=linea]")
        pg.locator("#tec-chart-wrap").scroll_into_view_if_needed()
        pg.wait_for_timeout(900)  # el desplazamiento es suave: esperar a que la página se quede quieta
        box = pg.locator("#tec-chart-wrap").bounding_box()
        x0, y0 = box["x"] + box["width"] * 0.45, box["y"] + 80
        pg.mouse.move(x0, y0)
        pg.mouse.down()
        pg.mouse.move(x0 + 250, y0 + 120, steps=8)
        pg.mouse.up()
        pg.click("[data-herr=rect]")
        pg.wait_for_timeout(600)
        box = pg.locator("#tec-chart-wrap").bounding_box()
        x0, y0 = box["x"] + box["width"] * 0.45, box["y"] + 80
        pg.mouse.move(x0 - 300, y0 + 60)
        pg.mouse.down()
        pg.mouse.move(x0 - 120, y0 + 160, steps=8)
        pg.mouse.up()
        pg.wait_for_timeout(500)
        resultado["comprobaciones"]["dibujos_guardados"] = pg.evaluate(
            "Object.keys(localStorage).filter(k=>k.startsWith('estudio.dibujos')).map(k=>JSON.parse(localStorage[k]).length)")
        captura(pg, "tecnico_dibujo_macd")

        # pestañas de la ficha: noticias y mis análisis
        pg.click("#fi-pestanas [data-pestana=noticias]")
        pg.wait_for_timeout(2000)
        resultado["comprobaciones"]["ficha_noticias"] = pg.locator("#fi-noticias .noticias li").count()
        captura(pg, "ficha_noticias")
        pg.click("#fi-pestanas [data-pestana=datos]")
        pg.wait_for_timeout(800)
        resultado["comprobaciones"]["ficha_datos"] = pg.locator("#fi-datos .fi-dato").count()

        # Activos → cuentas de empresas → ficha en «Datos»
        pg.click("#fi-volver")
        pg.wait_for_timeout(800)
        pg.click("#act-vistas [data-vista=cuentas]")
        pg.wait_for_selector("#emp-tabla tbody tr", timeout=20000)
        pg.wait_for_timeout(800)
        resultado["comprobaciones"]["empresas_filas"] = pg.locator("#emp-tabla tbody tr").count()
        captura(pg, "empresas_tabla", full_page=False)
        pg.locator("#emp-tabla tbody tr").first.click()
        pg.wait_for_timeout(2500)
        resultado["comprobaciones"]["empresa_resumen"] = pg.text_content(".emp-frase")
        captura(pg, "empresa_ficha", full_page=False)
        pg.click("#fi-pestanas [data-pestana=noticias]")
        pg.wait_for_timeout(1500)
        resultado["comprobaciones"]["empresa_noticias"] = pg.locator("#fi-noticias .noticias li").count()
        # nuevo análisis desde la ficha: activo, resumen automático e imagen del gráfico
        pg.click("#fi-pestanas [data-pestana=grafico]")
        pg.wait_for_timeout(2500)
        pg.click("#fi-nuevo")
        pg.wait_for_timeout(2500)
        resultado["comprobaciones"]["ficha_nuevo_analisis"] = {
            "activo": pg.input_value("#an-form select[name=activo]"),
            "resumen": "Resumen automático" in pg.eval_on_selector("#an-form textarea[name=contexto]", "t => t.value"),
            "imagen": "<img" in pg.eval_on_selector("#an-form textarea[name=contexto]", "t => t.value"),
        }
        captura(pg, "ficha_nuevo_analisis")
        pg.click("#an-cancelar")
        pg.wait_for_timeout(500)

        # Macro → noticias macroeconómicas y microeconómicas
        pg.click("#modulos [data-modulo=macro]")
        pg.wait_for_timeout(500)
        pg.click("#macro-vistas [data-vista=noticias]")
        pg.wait_for_selector("#noticias li", timeout=15000)
        pg.wait_for_timeout(500)
        resultado["comprobaciones"]["noticias_macro"] = pg.locator("#noticias li").count()
        resultado["comprobaciones"]["temas_macro"] = pg.locator("#temas > li").count()
        resultado["comprobaciones"]["titulares_macro"] = pg.locator("#noticias li a").all_text_contents()[:8]
        captura(pg, "macro_noticias", full_page=False)
        pg.click("#not-tipos [data-tipo=micro]")
        pg.wait_for_timeout(400)
        resultado["comprobaciones"]["noticias_micro"] = pg.locator("#noticias li").count()
        resultado["comprobaciones"]["titulares_micro"] = pg.locator("#noticias li a").all_text_contents()[:8]
        pg.click("#macro-vistas [data-vista=indicadores]")
        pg.wait_for_timeout(300)

        pg.click("[data-modulo=analisis]")
        pg.wait_for_timeout(800)
        pg.click("#an-nuevo")
        pg.fill("#an-form input[name=titulo]", "Prueba automática: Nvidia tras la corrección")
        pg.select_option("#an-form select[name=activo]", "tec:nvda")
        pg.wait_for_timeout(2500)
        resultado["comprobaciones"]["score_tipo"] = pg.input_value("#an-score-tipo")
        resultado["comprobaciones"]["score_autorrelleno"] = pg.text_content("#an-score-msg")
        resultado["comprobaciones"]["score_datos"] = [t for t in pg.locator(".sc-dato").all_text_contents() if t]
        resultado["comprobaciones"]["score_mini"] = pg.text_content(".sc-mini")
        captura(pg, "score_editor", full_page=False)
        pg.select_option("#an-form select[name=sesgo]", "alcista")
        tesis = pg.locator("#an-form textarea[name=tesis] + .edt .edt__area")
        tesis.click()
        pg.keyboard.type("Texto de prueba ")
        pg.keyboard.press("Control+b")
        pg.keyboard.type("en negrita")
        resultado["comprobaciones"]["editor_html"] = pg.eval_on_selector("#an-form textarea[name=tesis]", "t => t.value")
        pg.fill("#an-form input[name=prediccion]", "Hipótesis de prueba")
        pg.fill("#an-form input[name=revision]", "2027-03-31")
        pg.click("#an-form button[type=submit]")
        pg.wait_for_timeout(500)
        resultado["comprobaciones"]["analisis_guardados"] = pg.locator("#an-lista > li").count()
        pg.wait_for_timeout(1500)
        resultado["comprobaciones"]["pwa_service_worker"] = pg.evaluate("navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(r => r.length) : -1")
        resultado["comprobaciones"]["sync_boton"] = pg.text_content("#sync-btn-txt")
        resultado["comprobaciones"]["analisis_boton_pdf"] = pg.locator("#an-lista button", has_text="Exportar PDF").count()
        pg.locator("#an-lista details summary").first.click()
        captura(pg, "analisis", full_page=True)

        # Tu Cartera: posiciones de ejemplo, rueda y análisis automático
        def anadir(clase, sub, nombre, ticker, cant, precio, divisa, region=None, sector=None):
            pg.click("#ca-anadir")
            pg.select_option("#pos-clase", label=clase)
            pg.select_option("#pos-subclase", label=sub)
            if region:
                pg.select_option("#pos-region", label=region)
            if sector:
                pg.select_option("#pos-sector", label=sector)
            pg.fill("#pos-form input[name=nombre]", nombre)
            if ticker:
                pg.fill("#pos-form input[name=ticker]", ticker)
            pg.fill("#pos-form input[name=cantidad]", str(cant))
            if precio is not None:
                pg.fill("#pos-form input[name=precio]", str(precio))
            pg.select_option("#pos-form select[name=divisa]", divisa)
            pg.click("#pos-form button[type=submit]")
            pg.wait_for_timeout(1500)

        pg.click("#grupos [data-grupo=cartera]")
        pg.wait_for_timeout(1000)
        anadir("Renta variable", "Acción individual", "Microsoft", "MSFT", 10, 400, "USD", "EE. UU.", "Tecnología")
        anadir("Renta variable", "ETF/fondo indexado amplio", "iShares MSCI World", "IWDA.AS", 60, 95, "EUR", "Global")
        anadir("Criptomonedas", "Bitcoin", "Bitcoin", "BTC", 0.02, 60000, "EUR")
        anadir("Monetario y liquidez", "Cuenta remunerada / efectivo", "Cuenta", "", 2000, None, "EUR")
        pg.wait_for_timeout(2000)
        resultado["comprobaciones"]["cartera_filas"] = pg.locator("#ca-tabla tbody tr").count()
        resultado["comprobaciones"]["cartera_kpis"] = pg.text_content("#ca-kpis")
        resultado["comprobaciones"]["cartera_precios"] = pg.text_content("#ca-estado-precios")
        resultado["comprobaciones"]["cartera_fuentes"] = pg.locator(".ca-fuente").all_text_contents()
        pg.select_option("#ca-f-clase", label="Renta variable")
        pg.wait_for_timeout(300)
        resultado["comprobaciones"]["cartera_filtro_rv"] = pg.locator("#ca-tabla tbody tr").count()
        pg.click("#ca-f-limpiar")
        pg.locator("#ca-tabla th", has_text="Activo").click()
        resultado["comprobaciones"]["cartera_orden_nombre"] = pg.locator("#ca-tabla tbody tr .nombre").all_text_contents()
        captura(pg, "cartera", full_page=True)
        # informe PDF: debe llevar la imagen de la rueda
        with pg.context.expect_page() as nueva:
            pg.click("#ca-pdf")
        inf = nueva.value
        inf.wait_for_load_state()
        inf.evaluate("window.print = () => {}")
        resultado["comprobaciones"]["pdf_rueda_bytes"] = inf.eval_on_selector(".rueda img", "i => i.src.length") if inf.locator(".rueda img").count() else 0
        captura(inf, "pdf", full_page=True)
        inf.close()
        pg.click("#modulos [data-modulo=cartera-analisis]")
        pg.wait_for_selector(".ca-rec", timeout=20000)
        resultado["comprobaciones"]["cartera_salud"] = pg.text_content(".ca-salud__num")
        resultado["comprobaciones"]["cartera_recs"] = pg.locator(".ca-rec").count()
        captura(pg, "cartera_analisis", full_page=True)

        # venta parcial: registra la operación en el historial
        pg.click("#modulos [data-modulo=cartera]")
        pg.wait_for_timeout(800)
        pg.locator("#ca-tabla tbody tr", has_text="Cuenta").locator("button", has_text="Vender").click()
        pg.fill("#op-form input[name=cantidad]", "100")
        pg.click("#op-ok")
        pg.wait_for_timeout(800)
        resultado["comprobaciones"]["cartera_historial"] = pg.locator("#ca-hist-tabla tbody tr").count()

        m = b.new_page(viewport={"width": 390, "height": 844})
        m.set_default_timeout(15000)
        m.on("pageerror", lambda e: resultado["errores"].append(f"movil pageerror: {e}"))
        m.goto("http://localhost:8765/index.html#tecnico")
        m.wait_for_selector(".tec-tabla tbody tr", timeout=15000)
        m.locator(".tec-tabla tbody tr").first.click()
        m.wait_for_timeout(2000)
        captura(m, "movil_grafico")
        b.close()
finally:
    srv.terminate()
    print("===RESULTADO===")
    print(json.dumps(resultado, ensure_ascii=False, indent=1))
