#!/usr/bin/env python3
"""Render the 8 social images of the Jornada campaign (1080x1080 PNG).

Usage (from the repository root):
    python3 -I workflows/04-omnichannel-social/campaigns/jornada-2026/images-src/render.py

Needs Google Chrome or Chromium on PATH. Writes the PNGs to
hosting3m-workspace/projects/hosting3m-site/public/images/social/jornada/ so they ship with the
site and get a stable public URL (https://hosting3m.com/images/social/jornada/<file>).

Palette and fonts are the site's design tokens (src/styles.css). Every mock screen uses invented
data and carries the label "Ejemplo ilustrativo", like the systems demo of the site.
No client names, no prices, no features that do not exist yet.
"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[4]
SITE = REPO / "hosting3m-workspace/projects/hosting3m-site/public"
OUT = SITE / "images/social/jornada"
FONTS = (SITE / "fonts").as_uri()
LOGO = (SITE / "images/logo-112.webp").as_uri()
PHOTO = (SITE / "images/profile-400.webp").as_uri()

CSS = f"""
@font-face {{ font-family: 'DM Sans'; src: url('{FONTS}/dm-sans-latin-wght-normal.woff2') format('woff2'); font-weight: 100 1000; }}
@font-face {{ font-family: 'Fraunces'; src: url('{FONTS}/fraunces-latin-wght-normal.woff2') format('woff2'); font-weight: 100 900; }}
@font-face {{ font-family: 'JetBrains Mono'; src: url('{FONTS}/jetbrains-mono-latin-500-normal.woff2') format('woff2'); font-weight: 500; }}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: 1080px; height: 1080px; overflow: hidden; }}
body {{ font-family: 'DM Sans', sans-serif; color: #e6f1f2; background: #0b1a1d; position: relative; }}
.glow {{ position: absolute; inset: 0; background:
  radial-gradient(circle at 88% 8%, rgba(29,107,120,.55), transparent 42%),
  radial-gradient(circle at 0% 100%, rgba(18,58,65,.9), transparent 50%); }}
.page {{ position: absolute; inset: 0; padding: 84px 84px 0; display: flex; flex-direction: column; }}
.kicker {{ font-size: 24px; letter-spacing: .08em; text-transform: uppercase; color: #8fb0b4; font-weight: 600; }}
.kicker b {{ color: #5fd4c8; font-weight: 700; }}
h1 {{ font-family: 'Fraunces', serif; font-weight: 700; font-size: 84px; line-height: 1.02; margin-top: 22px; letter-spacing: -.01em; }}
h1 em {{ font-style: normal; color: #f58220; }}
.lead {{ font-size: 34px; line-height: 1.32; color: #b4cbce; margin-top: 26px; font-weight: 500; }}
.lead strong {{ color: #e6f1f2; font-weight: 700; }}
ul.dots {{ list-style: none; margin-top: 34px; }}
ul.dots li {{ font-size: 32px; line-height: 1.3; color: #e6f1f2; padding-left: 40px; position: relative; margin: 0 0 18px; }}
ul.dots li::before {{ content: ''; position: absolute; left: 4px; top: 14px; width: 14px; height: 14px; border-radius: 50%; background: #f58220; }}
.foot {{ position: absolute; left: 0; right: 0; bottom: 0; height: 132px; padding: 0 84px; display: flex; align-items: center;
  justify-content: space-between; border-top: 2px solid #1d3b41; background: rgba(11,26,29,.85); }}
.brand {{ display: flex; align-items: center; gap: 18px; font-size: 30px; font-weight: 700; }}
.brand img {{ width: 64px; height: 64px; }}
.brand small {{ display: block; font-size: 20px; font-weight: 500; color: #8fb0b4; }}
.url {{ font-size: 32px; font-weight: 700; color: #f58220; }}
.tag {{ display: inline-block; font-size: 18px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #1f2a2e;
  background: #8fe0d6; padding: 6px 14px; border-radius: 999px; }}
.card {{ background: #112a2f; border: 2px solid #1d3b41; border-radius: 28px; }}
.mono {{ font-family: 'JetBrains Mono', monospace; }}
.row {{ display: flex; gap: 40px; }}
.page.center {{ justify-content: center; padding-bottom: 150px; }}
"""

FOOT = f"""<div class="foot"><div class="brand"><img src="{LOGO}" alt=""><div>Hosting3M<small>Mérida, Yucatán</small></div></div>
<div class="url">hosting3m.com/jornada</div></div>"""

PHONE = """
<div class="card" style="width:360px;height:600px;border-radius:44px;padding:26px;background:#0f2226;border:3px solid #3a6168;position:relative">
  <div style="width:90px;height:8px;border-radius:9px;background:#1d3b41;margin:0 auto 26px"></div>
  <div style="font-size:20px;color:#8fb0b4">Sede Centro</div>
  <div style="font-size:30px;font-weight:700;margin-top:4px">Hola, Ana</div>
  <div class="mono" style="font-size:64px;margin-top:34px;text-align:center;color:#e6f1f2">08:57</div>
  <div style="font-size:18px;color:#8fb0b4;text-align:center;margin-top:4px">Hora del servidor</div>
  <div style="margin-top:36px;background:#f58220;color:#1f2a2e;font-weight:800;font-size:28px;text-align:center;padding:22px;border-radius:18px">Marcar entrada</div>
  <div style="margin-top:22px;display:flex;align-items:center;gap:10px;font-size:19px;color:#8fe0d6">
    <span style="width:12px;height:12px;border-radius:50%;background:#2fb344;display:inline-block"></span>Ubicación validada en la sede</div>
  <div style="position:absolute;left:0;right:0;bottom:24px;text-align:center"><span class="tag">Ejemplo ilustrativo</span></div>
</div>"""


def page(body, extra_css=""):
    return f"<!doctype html><html lang='es-MX'><head><meta charset='utf-8'><style>{CSS}{extra_css}</style></head><body><div class='glow'></div>{body}{FOOT}</body></html>"


POSTS = {}

# 1. Presentación de Jornada
POSTS["01-presentacion.png"] = page(f"""
<div class="page"><div class="kicker">Nuevo · <b>Sistemas propios de Hosting3M</b></div>
<div class="row" style="margin-top:10px;align-items:flex-start">
  <div style="flex:1">
    <h1 style="font-size:112px">Jornada</h1>
    <div class="lead" style="font-size:36px"><strong>Registro electrónico de jornada laboral</strong> para empresas en México.</div>
    <ul class="dots" style="margin-top:40px">
      <li>Entrada y salida desde el celular o una tablet</li>
      <li>La hora la pone el servidor</li>
      <li>Ubicación validada contra la sede</li>
      <li>Registros que no se pueden alterar</li>
    </ul>
  </div>
  <div style="margin-top:34px">{PHONE}</div>
</div></div>""")

# 2. Qué dice la ley
POSTS["02-que-dice-la-ley.png"] = page("""
<div class="page"><div class="kicker">Reforma a la Ley Federal del Trabajo</div>
<h1 style="font-size:84px;margin-top:30px">El registro de jornada será <em>electrónico</em>.</h1>
<div class="lead" style="margin-top:34px">El artículo 132, fracción XXXIV, obliga a los patrones a llevar un <strong>registro electrónico de entradas y salidas</strong>. La STPS lo aplica por etapas: <strong>empresas grandes desde mayo de 2027</strong>, medianas desde 2029 y pequeñas desde 2030.</div>
<div class="row" style="margin-top:44px;gap:24px">
  <div class="card" style="flex:1;padding:28px"><div style="font-size:44px">🕘</div><div style="font-size:27px;margin-top:10px;font-weight:700">Una hora que nadie pueda cambiar</div></div>
  <div class="card" style="flex:1;padding:28px"><div style="font-size:44px">📍</div><div style="font-size:27px;margin-top:10px;font-weight:700">Saber desde dónde se marcó</div></div>
  <div class="card" style="flex:1;padding:28px"><div style="font-size:44px">🧾</div><div style="font-size:27px;margin-top:10px;font-weight:700">Historial de cada corrección</div></div>
</div></div>""")

# 3. Cómo se marca en 3 pasos
STEP = "<div style='display:flex;gap:24px;align-items:flex-start;margin-bottom:34px'><div style='flex:none;width:64px;height:64px;border-radius:50%;background:#f58220;color:#1f2a2e;font-weight:800;font-size:34px;display:flex;align-items:center;justify-content:center'>{n}</div><div style='font-size:32px;line-height:1.3;padding-top:8px'>{t}</div></div>"
POSTS["03-como-se-marca.png"] = page(f"""
<div class="page"><div class="kicker">Jornada · <b>Así se marca</b></div>
<h1>Marcar toma <em>segundos</em>.</h1>
<div class="row" style="margin-top:44px;align-items:flex-start">
  <div style="flex:1;padding-top:14px">
    {STEP.format(n=1, t="Abre Jornada en el celular o en la tablet de la sede.")}
    {STEP.format(n=2, t="Marca la entrada o la salida.")}
    {STEP.format(n=3, t="Se guarda la hora del servidor y se valida que esté en la sede.")}
    <div style="font-size:26px;color:#8fb0b4;margin-top:10px">Sin reloj checador que comprar ni tarjetas que perder.</div>
  </div>
  <div>{PHONE}</div>
</div></div>""")

# 4. Registros que no se pueden alterar
EV = "<div style='display:flex;gap:22px;align-items:flex-start;margin-bottom:22px'><div style='flex:none;width:22px;height:22px;border-radius:50%;background:{c};margin-top:10px'></div><div class='card' style='flex:1;padding:22px 26px;{s}'><div style='display:flex;justify-content:space-between;font-size:26px;font-weight:700'><span>{a}</span><span class='mono' style='color:#8fe0d6'>{h}</span></div><div style='font-size:22px;color:#b4cbce;margin-top:6px'>{b}</div></div></div>"
POSTS["04-registros-inalterables.png"] = page(f"""
<div class="page"><div class="kicker">Jornada · <b>Correcciones</b></div>
<h1 style="font-size:76px">¿Alguien olvidó marcar su salida?</h1>
<div class="lead" style="font-size:31px;margin-top:20px">Nadie borra ni edita una marca. La corrección es <strong>un registro nuevo que aprueba otra persona</strong>.</div>
<div style="margin-top:36px;position:relative">
  <div style="position:absolute;left:10px;top:20px;bottom:30px;width:2px;background:#3a6168"></div>
  {EV.format(c="#5fd4c8", s="", a="Entrada · Luis M.", h="08:58", b="Marca original. Se conserva tal cual.")}
  {EV.format(c="#f59f00", s="", a="Corrección solicitada: salida", h="18:00", b="Motivo: olvidó marcar al salir.")}
  {EV.format(c="#2fb344", s="border-color:#1d6b78", a="Aprobada por la supervisora", h="✓", b="Queda en el historial, con quién y cuándo la aprobó.")}
  <div style="padding-left:44px"><span class="tag">Ejemplo ilustrativo</span></div>
</div></div>""")

# 5. ¿Cuándo le toca a tu empresa? (STPS calendar, DOF Dec 2026)
CAL = "<div class='card' style='display:flex;align-items:center;gap:30px;padding:16px 30px;margin-bottom:14px;{s}'><div style='flex:none;width:300px;font-family:Fraunces,serif;font-weight:700;font-size:40px;color:{c}'>{d}</div><div style='font-size:30px;line-height:1.25'><strong>{t}</strong><div style='font-size:24px;color:#8fb0b4;margin-top:2px'>{n}</div></div></div>"
POSTS["05-cuando-te-toca.png"] = page(f"""
<div class="page"><div class="kicker">Registro electrónico de jornada · <b>Calendario de la STPS</b></div>
<h1 style="font-size:80px">¿Cuándo le toca a <em>tu empresa</em>?</h1>
<div style="margin-top:30px">
  {CAL.format(d="1 may 2027", c="#f58220", t="Grandes", n="251 o más personas trabajadoras", s="border-color:#f58220")}
  {CAL.format(d="1 ene 2029", c="#5fd4c8", t="Medianas", n="De 51 a 250", s="")}
  {CAL.format(d="1 ene 2030", c="#5fd4c8", t="Pequeñas", n="De 11 a 50", s="")}
  {CAL.format(d="Exentos", c="#8fb0b4", t="Centros de trabajo de 1 a 10", n="¿Varias sucursales? Consulta tu caso", s="")}
</div>
<div class="lead" style="margin-top:12px;font-size:30px">Para todas desde el 1 de enero de 2027: <strong>límite de 46 h a la semana</strong>.</div>
</div>""")

# 6. El panel del administrador
BAR = "<div style='display:flex;flex-direction:column;align-items:center;gap:8px'><div style='width:46px;height:{h}px;border-radius:10px 10px 4px 4px;background:{c}'></div><div style='font-size:18px;color:#8fb0b4'>{d}</div></div>"
bars = "".join(BAR.format(h=h, c="#5fd4c8" if i != 3 else "#f58220", d=d) for i, (h, d) in enumerate(zip([150, 172, 160, 188, 140, 70], ["L", "M", "M", "J", "V", "S"])))
POSTS["06-panel-administrador.png"] = page(f"""
<div class="page"><div class="kicker">Jornada · <b>Panel del administrador</b></div>
<h1 style="font-size:78px">Todo tu personal, <em>en un vistazo</em>.</h1>
<div class="card" style="margin-top:40px;padding:30px;position:relative">
  <div style="display:flex;gap:20px">
    <div class="card" style="flex:1;padding:20px;background:#0f2226"><div style="font-size:20px;color:#8fb0b4">En sede ahora</div><div style="font-size:48px;font-weight:800;margin-top:4px">18 <span style="font-size:22px;color:#8fb0b4;font-weight:500">de 21</span></div></div>
    <div class="card" style="flex:1;padding:20px;background:#0f2226"><div style="font-size:20px;color:#8fb0b4">Horas esta semana</div><div style="font-size:48px;font-weight:800;margin-top:4px">612</div></div>
    <div class="card" style="flex:1;padding:20px;background:#0f2226"><div style="font-size:20px;color:#8fb0b4">Correcciones</div><div style="font-size:48px;font-weight:800;margin-top:4px">2 <span style="font-size:22px;color:#f6a45c;font-weight:600">por aprobar</span></div></div>
  </div>
  <div style="display:flex;align-items:flex-end;justify-content:space-between;margin-top:30px">
    <div style="display:flex;gap:22px;align-items:flex-end">{bars}</div>
    <div style="display:flex;flex-direction:column;gap:14px">
      <div style="border:2px solid #3a6168;border-radius:14px;padding:12px 22px;font-size:22px;font-weight:700">⬇ Reporte PDF</div>
      <div style="border:2px solid #3a6168;border-radius:14px;padding:12px 22px;font-size:22px;font-weight:700">⬇ Exportar CSV</div>
    </div>
  </div>
  <div style="position:absolute;right:26px;top:-18px"><span class="tag">Ejemplo ilustrativo</span></div>
</div>
<div style="font-size:26px;color:#b4cbce;margin-top:26px">Gráficas · personal por sede · reportes para nómina · límite semanal de horas</div>
</div>""")

# 7. El límite de 46 horas
METER = "<div style='margin-bottom:24px'><div style='display:flex;justify-content:space-between;font-size:24px;margin-bottom:8px'><span>{n}</span><span class='mono' style='color:{c}'>{v} h</span></div><div style='height:18px;border-radius:9px;background:#0f2226;border:1px solid #1d3b41;overflow:hidden'><div style='height:100%;width:{w}%;background:{c}'></div></div></div>"
POSTS["07-limite-46-horas.png"] = page(f"""
<div class="page center"><div class="kicker">Para todas las empresas · <b>desde el 1 de enero de 2027</b></div>
<div style="display:flex;align-items:baseline;gap:30px;margin-top:30px">
  <div style="font-family:'Fraunces',serif;font-weight:700;font-size:150px;color:#8fb0b4;text-decoration:line-through;text-decoration-thickness:8px">48</div>
  <div style="font-size:80px;color:#8fb0b4">→</div>
  <div style="font-family:'Fraunces',serif;font-weight:700;font-size:190px;color:#f58220">46</div>
  <div style="font-size:44px;font-weight:700">horas<br>a la semana</div>
</div>
<div class="lead" style="margin-top:6px">Jornada lleva la cuenta de las horas de cada persona contra ese límite, <strong>para verlo a tiempo y no al cerrar la nómina</strong>.</div>
<div class="card" style="margin-top:36px;padding:30px 30px 8px;position:relative">
  {METER.format(n="Carlos R.", v="38.5", w=84, c="#5fd4c8")}
  {METER.format(n="María P.", v="44.0", w=96, c="#f59f00")}
  <div style="position:absolute;right:26px;top:-18px"><span class="tag">Ejemplo ilustrativo</span></div>
</div></div>""")

# 8. Hecho en Mérida (personal profile)
POSTS["08-hecho-en-merida.png"] = page(f"""
<div class="page center"><div class="kicker">Hosting3M · <b>Mérida, Yucatán</b></div>
<div class="row" style="margin-top:34px;align-items:center">
  <div style="flex:1"><h1 style="font-size:100px;margin:0">Hecho en <em>Mérida</em>.</h1>
  <div class="lead" style="margin-top:26px">Sistemas para empresas pequeñas y medianas de México.</div></div>
  <img src="{PHOTO}" alt="" style="width:300px;height:300px;border-radius:50%;object-fit:cover;border:6px solid #1d6b78">
</div>
<div class="row" style="margin-top:56px;gap:24px">
  <div class="card" style="flex:1;padding:30px"><div style="font-size:22px;color:#8fb0b4">Hoteles</div><div style="font-size:34px;font-weight:800;margin-top:6px">ERP hotelero</div></div>
  <div class="card" style="flex:1;padding:30px"><div style="font-size:22px;color:#8fb0b4">Campo</div><div style="font-size:34px;font-weight:800;margin-top:6px">Agro ERP</div></div>
  <div class="card" style="flex:1;padding:30px;border-color:#f58220"><div style="font-size:22px;color:#f6a45c">Nuevo</div><div style="font-size:34px;font-weight:800;margin-top:6px">Jornada</div></div>
</div>
<div style="font-size:28px;color:#b4cbce;margin-top:34px">Registro electrónico de jornada laboral, como pide la Ley Federal del Trabajo.</div>
</div>""")


def chrome():
    for name in ("google-chrome", "chromium", "chromium-browser"):
        path = shutil.which(name)
        if path:
            return path
    sys.exit("Chrome or Chromium not found on PATH")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    exe = chrome()
    with tempfile.TemporaryDirectory() as tmp:
        for name, html in POSTS.items():
            src = Path(tmp) / (name + ".html")
            src.write_text(html, encoding="utf-8")
            target = OUT / name
            subprocess.run([exe, "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                            "--allow-file-access-from-files", "--force-device-scale-factor=1",
                            "--virtual-time-budget=3000", "--window-size=1080,1080",
                            f"--screenshot={target}", src.as_uri()],
                           check=True, capture_output=True)
            if not target.exists():
                sys.exit(f"Chrome did not write {target}")
            print("wrote", target.relative_to(REPO))


if __name__ == "__main__":
    main()
