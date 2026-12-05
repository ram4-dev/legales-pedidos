import json, random, sys

random.seed(21)
els = []
_id = [0]


def nid(p="e"):
    _id[0] += 1
    return f"{p}{_id[0]}"


def base(t, x, y, w, h, **kw):
    e = {
        "id": nid(t[:2]), "type": t, "x": x, "y": y, "width": w, "height": h,
        "angle": 0, "strokeColor": kw.get("stroke", "#1e1e1e"),
        "backgroundColor": kw.get("bg", "transparent"), "fillStyle": "solid",
        "strokeWidth": kw.get("sw", 2), "strokeStyle": kw.get("style", "solid"),
        "roughness": 1, "opacity": 100, "groupIds": [], "frameId": None,
        "roundness": kw.get("roundness", {"type": 3}), "seed": random.randint(1, 2**30),
        "version": 1, "versionNonce": random.randint(1, 2**30), "isDeleted": False,
        "boundElements": [], "updated": 1, "link": None, "locked": False,
    }
    return e


def tsize(text, fs, family=2):
    lines = text.split("\n")
    return max(len(l) for l in lines) * fs * (0.62 if family == 3 else 0.56), len(lines) * fs * 1.25


def text(x, y, s, fs=16, align="left", color="#1e1e1e", container=None, family=2):
    w, h = tsize(s, fs, family)
    e = base("text", x, y, w, h, stroke=color, roundness=None)
    e.update({"text": s, "originalText": s, "fontSize": fs, "fontFamily": family,
              "textAlign": align, "verticalAlign": "middle" if container else "top",
              "containerId": container, "lineHeight": 1.25, "autoResize": True})
    els.append(e)
    return e


BOXES = {}


def box(key, x, y, s, w=None, bg="#a5d8ff", fs=16, style="solid", align="center", shape="rectangle", pad=16, stroke="#1e1e1e", family=2):
    tw, th = tsize(s, fs, family)
    w = w or tw + 2 * pad
    h = th + 2 * pad
    e = base(shape, x, y, w, h, bg=bg, style=style, stroke=stroke)
    els.append(e)
    t = text(x + pad if align == "left" else x + (w - tw) / 2, y + pad, s, fs, align, container=e["id"], family=family)
    e["boundElements"].append({"type": "text", "id": t["id"]})
    if key:
        BOXES[key] = e
    return e


def anchor(b, side, f=0.5):
    x, y, w, h = b["x"], b["y"], b["width"], b["height"]
    return {"l": (x, y + h * f), "r": (x + w, y + h * f), "t": (x + w * f, y), "b": (x + w * f, y + h)}[side]


def arrow(a, b, label=None, sa="r", sb="l", fa=0.5, fb=0.5, via=None, dashed=False, color="#1e1e1e", fs=13, lpos=None):
    A, B = BOXES[a], BOXES[b]
    p0, p1 = anchor(A, sa, fa), anchor(B, sb, fb)
    pts = [p0] + (via or []) + [p1]
    rel = [[px - p0[0], py - p0[1]] for px, py in pts]
    xs, ys = [p[0] for p in rel], [p[1] for p in rel]
    e = base("arrow", p0[0], p0[1], max(xs) - min(xs), max(ys) - min(ys),
             stroke=color, style="dashed" if dashed else "solid", roundness=None if via else {"type": 2})
    e.update({"points": rel, "lastCommittedPoint": None,
              "startBinding": {"elementId": A["id"], "focus": 0, "gap": 4},
              "endBinding": {"elementId": B["id"], "focus": 0, "gap": 4},
              "startArrowhead": None, "endArrowhead": "arrow", "elbowed": False})
    els.append(e)
    A["boundElements"].append({"type": "arrow", "id": e["id"]})
    B["boundElements"].append({"type": "arrow", "id": e["id"]})
    if label:
        # midpoint of middle segment
        i = (len(pts) - 1) // 2
        mx = (pts[i][0] + pts[i + 1][0]) / 2
        my = (pts[i][1] + pts[i + 1][1]) / 2
        if lpos:
            mx, my = lpos
        tw, th = tsize(label, fs)
        if via or lpos:
            text(mx - tw / 2, my - th / 2, label, fs, "center", color="#495057")
        else:
            t = text(mx - tw / 2, my - th / 2, label, fs, "center", color="#495057", container=e["id"])
            e["boundElements"].append({"type": "text", "id": t["id"]})
    return e


def zone(x, y, w, h, title, color="#868e96"):
    e = base("rectangle", x, y, w, h, stroke=color, style="dashed", sw=1, roundness={"type": 3})
    els.append(e)
    text(x + 16, y + 10, title, 22, color=color, family=1)


PERSON = "#d0bfff"
SYS = "#a5d8ff"
BUILT = "#b2f2bb"
PIECE = "#ffec99"
SIM = "#e9ecef"
PROB = "#ffc9c9"
NOTE = "#fff9db"

# ---------------- Título ----------------
text(0, -450, "Legales · Circuito de pedidos de contratos — modelo v0 (primera revisión)", 36, family=1)
text(0, -395, "Objetivo: 2x pedidos con las mismas 4 personas, sin perder seguimiento ni bajar la calidad de revisión. "
     "Todo lo que se ve acá es un supuesto a validar con el equipo.", 18, color="#495057")

# ---------------- Zona 1: arquitectura ----------------
OX = 160  # desplazamiento horizontal de la zona
zone(-60, -330, 2620, 1330, "1 · Arquitectura de alto nivel: piezas, quién las usa y qué información pasa")

def group(x, y, w, h, title, color):
    e = base("rectangle", x, y, w, h, stroke=color, style="dashed", sw=1, roundness={"type": 3})
    els.append(e)
    text(x + 12, y + 8, title, 15, color=color)

# grupos (dibujados primero, quedan detrás)
group(OX + 615, -40, 1185, 330, "APLICACIÓN DE PEDIDOS (módulos)", "#1971c2")
group(OX + 1880, -40, 520, 400, "LEGALES  ·  4 personas", "#7048e8")
group(OX + 250, 770, 1560, 190, "MÓDULOS TRANSVERSALES  ·  reciben eventos de Intake, Gestor, Repositorio y API  ·  nunca el contenido del contrato", "#1971c2")

box("sol", OX - 20, 60, "SOLICITANTES\nCompras · Comercial\n\nNDA, contratos con\nproveedores, revisiones", w=230, bg=PERSON)

box(None, OX + 260, -250,
    "AUTORIZACIÓN DE LECTURA (v1)\n• el Intake lee SOLO el buzón legales@\n  (permiso acotado a ese buzón)\n"
    "• no lee casillas personales\n• lo que llegue a otra casilla se\n  reenvía a legales@",
    w=290, bg=NOTE, fs=14, align="left", stroke="#e67700")
box("mail", OX + 270, -10, "Buzón dedicado\nlegales@empresa\n[canal existente]", w=270, bg=SIM, style="dashed")
box("chat", OX + 270, 130, "Canal de chat de Legales\n(el bot lee solo ese canal)\n[canal existente]", w=270, bg=SIM, style="dashed")

box("intake", OX + 640, 20,
    "INTAKE  ·  módulo  ·  pieza a construir (2)\n\n• normaliza correo y chat a un pedido\n• identifica el tipo: NDA / proveedor /\n  revisión de documento\n"
    "• valida campos mínimos de ese tipo\n• detecta duplicados (mismo pedido por\n  los 2 canales) y los fusiona\n• asigna ID único de pedido",
    w=340, bg=PIECE, align="left", stroke="#e67700", fs=15)
box("triage", OX + 1070, 40,
    "TRIAGE  ·  módulo\nentrada: pedido + tipo\n\n• ¿encaja en plantilla aprobada?\n• ¿la contraparte propone\n  cambios importantes?\n• ¿requiere revisión especializada?\n→ ruta inicial",
    w=290, bg=SYS, fs=15)
box("gestor", OX + 1430, 10,
    "GESTOR DE PEDIDOS  ·  módulo\nfuente única de verdad\n\n• estado del pedido\n• quién lo tomó\n• qué falta / bloqueos\n"
    "• una cola por ruta\n• link al documento vigente\n• quiénes pueden ver el contenido",
    w=340, bg=SYS, align="left", fs=15)

box("tpl", OX + 1900, -210, "Biblioteca de plantillas aprobadas\n[sistema existente]", w=330, bg=SYS, fs=15)
box("op", OX + 1900, 10, "Operador/a de plantillas\n(pedidos habituales)", w=330, bg=PERSON, fs=15)
box("red", OX + 1900, 130, "Redactor/a\n(contratos desde cero)", w=330, bg=PERSON, fs=15)
box("rev", OX + 1900, 250, "Revisor/a especializado/a\n(casos complejos)", w=330, bg=PERSON, fs=15)

box("repo", OX + 1900, 470,
    "REPOSITORIO DE DOCUMENTOS\n[sistema existente aprobado]\n\n• una sola versión vigente por pedido\n• historial de versiones\n"
    "• acceso por pedido, sin links públicos",
    w=330, bg=SYS, align="left", fs=15)
box("api", OX + 1360, 470,
    "API DE PERMISOS  ·  servicio aparte (021)\nobligatoria (3)\n\nGET /pedidos/{id}/estado\n"
    "• decide del lado del servidor\n• devuelve solo campos permitidos\n• no autorizado → 404",
    w=340, bg=BUILT, align="left", stroke="#2b8a3e", fs=15)
box("portal", OX + 300, 490, "CONSULTA DE ESTADO\n«¿en qué quedó mi contrato?»\nportal o bot · solo muestra", w=270, bg=SYS, fs=15)

box("notif", OX + 290, 830, "NOTIFICACIONES\nID + estado + link interno\n(sin contenido ni adjuntos)", w=380, bg=SYS, fs=15)
box("metrics", OX + 820, 830, "MÉTRICAS\nvolumen, tiempos, retrabajo,\ncalidad (ver zona 5)", w=380, bg=SYS, fs=15)
box("audit", OX + 1350, 830, "AUDITORÍA (solo agregar)\nquién · qué · cuándo · pedido\n(sin contenido)", w=420, bg=SYS, fs=15)

# flechas zona 1 (todas sin cruces)
arrow("sol", "mail", "pedido", sa="r", sb="l", fa=0.25, fs=14)
arrow("sol", "chat", "pedido", sa="r", sb="l", fa=0.75, fs=14)
arrow("mail", "intake", "mensaje +\nadjuntos", sa="r", sb="l", fb=0.2, fs=14)
arrow("chat", "intake", "mensaje +\nadjuntos", sa="r", sb="l", fb=0.7, fs=14)
I, S = BOXES["intake"], BOXES["sol"]
arrow("intake", "sol", "falta info → pide los datos (mismo ID)", sa="t", sb="t", fa=0.85, fb=0.5,
      via=[(I["x"] + I["width"] * 0.85, -60), (S["x"] + S["width"] / 2, -60)], dashed=True, color="#e03131",
      lpos=(OX + 140, -78), fs=14)
arrow("intake", "triage", "pedido\n+ ID + tipo", sa="r", sb="l", fs=14)
arrow("triage", "gestor", "ruta\ninicial", sa="r", sb="l", fs=14)
G = BOXES["gestor"]
for k, f, lab in (("op", 0.18, "cola plantilla"), ("red", 0.5, "cola redacción"), ("rev", 0.82, "cola revisión")):
    arrow("gestor", k, lab, sa="r", sb="l", fa=f, fs=13)
T, O, R, RP = BOXES["tpl"], BOXES["op"], BOXES["rev"], BOXES["repo"]
arrow("tpl", "op", "", sa="b", sb="t", fa=0.75, fb=0.75)
text(OX + 1900 + 258, -110, "plantilla aprobada", 14, color="#495057")
xr = O["x"] + O["width"] + 40
arrow("op", "rev", "ESCALA\ncondiciones\nfuera de lo\ncomún", sa="r", sb="r",
      via=[(xr, O["y"] + O["height"] / 2), (xr, R["y"] + R["height"] / 2)], color="#e03131",
      lpos=(xr + 55, (O["y"] + R["y"]) / 2 + 36), fs=14)
arrow("rev", "repo", "", sa="b", sb="t", fa=0.6, fb=0.6)
text(R["x"] + R["width"] * 0.6 + 10, 400, "Legales trabaja sobre\nla versión vigente", 14, color="#495057")
gx = G["x"] + G["width"] * 0.85
arrow("gestor", "repo", "", sa="b", sb="t", fa=0.85, fb=0.15,
      via=[(gx, 420), (RP["x"] + RP["width"] * 0.15, 420)])
text(gx - 140, 330, "link al doc\nvigente", 14, color="#495057")
A, P = BOXES["api"], BOXES["portal"]
ax = OX + 1500
arrow("api", "gestor", "", sa="t", sb="b", fa=(ax - A["x"]) / A["width"], fb=(ax - G["x"]) / G["width"])
text(ax - 135, 330, "lee estado y\nmetadatos", 14, color="#495057")
arrow("api", "repo", "contenido solo\nsi autorizado", sa="r", sb="l", fa=0.5, fb=0.6, dashed=True, fs=14)
arrow("sol", "portal", "", sa="b", sb="l", fa=0.5, fb=0.5,
      via=[(S["x"] + S["width"] / 2, P["y"] + P["height"] / 2)])
text(S["x"] + S["width"] / 2 + 10, 330, "consulta", 14, color="#495057")
y1, y2 = P["y"] + P["height"] * 0.25, P["y"] + P["height"] * 0.8
arrow("portal", "api", "GET /pedidos/{id}/estado + identidad", sa="r", sb="l",
      fa=0.25, fb=(y1 - A["y"]) / A["height"], fs=14)
arrow("api", "portal", "solo campos permitidos  ·  o 404", sa="l", sb="r",
      fa=(y2 - A["y"]) / A["height"], fb=0.8, color="#2b8a3e", fs=14)
N = BOXES["notif"]
arrow("api", "audit", "accesos y\ndenegaciones", sa="b", sb="t", fa=(ax - A["x"]) / A["width"],
      fb=(ax - BOXES["audit"]["x"]) / BOXES["audit"]["width"], fs=14)
arrow("notif", "sol", "", sa="l", sb="l", fa=0.5, fb=0.5,
      via=[(-30, N["y"] + N["height"] / 2), (-30, S["y"] + S["height"] / 2)], dashed=True)
text(-20, 600, "aviso\n(sin\ncontenido)", 14, color="#495057")

# ---------------- Zona 2: máquina de estados ----------------
Y2 = 1080
zone(-60, Y2, 1500, 590, "2 · Ciclo de vida de un pedido (estados en el Gestor)")
sy = Y2 + 130
X = 180  # desplazamiento
box("s_dup", X - 170, sy, "Fusionado\n(duplicado)", w=170, bg=SIM, shape="ellipse")
box("s_rec", X - 160, sy + 150, "Recibido", w=150, bg=SYS, shape="ellipse")
box("s_inc", X - 170, sy + 290, "Incompleto\n(esperando info)", w=170, bg=PROB, shape="ellipse")
box("s_tri", X + 100, sy + 150, "En triage", w=150, bg=SYS, shape="ellipse")
box("s_tpl", X + 380, sy, "En plantilla", w=230, bg=SYS, shape="ellipse")
box("s_rev", X + 380, sy + 130, "En revisión especializada\n(incluye idas y vueltas\ncon la contraparte)", w=230, bg=SYS, shape="ellipse", fs=14)
box("s_red", X + 380, sy + 300, "En redacción", w=230, bg=SYS, shape="ellipse")
box("s_ok", X + 760, sy + 140, "Listo para\nentrega", w=170, bg=SYS, shape="ellipse")
box("s_done", X + 1010, sy + 150, "Completado", w=170, bg=BUILT, shape="ellipse")

arrow("s_rec", "s_tri", "datos OK", fs=14)
arrow("s_rec", "s_dup", "mismo pedido,\notro canal", sa="t", sb="b", fs=14)
arrow("s_rec", "s_inc", "", sa="b", sb="t", fa=0.3, fb=0.36)
arrow("s_inc", "s_rec", "", sa="t", sb="b", fa=0.64, fb=0.7)
text(X - 178, sy + 225, "faltan\ndatos", 14, color="#495057")
text(X + 0, sy + 225, "completa", 14, color="#495057")
Tr = BOXES["s_tri"]
tx = Tr["x"] + Tr["width"] / 2
arrow("s_tri", "s_tpl", "", sa="t", sb="l", via=[(tx, BOXES["s_tpl"]["y"] + BOXES["s_tpl"]["height"] / 2)])
text(tx + 10, sy - 20, "hay plantilla", 14, color="#495057")
arrow("s_tri", "s_rev", "complejo", fs=14)
arrow("s_tri", "s_red", "", sa="b", sb="l", via=[(tx, BOXES["s_red"]["y"] + BOXES["s_red"]["height"] / 2)])
text(tx + 10, sy + 340, "sin modelo", 14, color="#495057")
arrow("s_tpl", "s_rev", "", sa="b", sb="t", color="#e03131")
text(X + 505, sy + 82, "escala", 14, color="#e03131")
Ok = BOXES["s_ok"]
ox = Ok["x"] + Ok["width"] / 2
arrow("s_tpl", "s_ok", "", sa="r", sb="t", via=[(ox, BOXES["s_tpl"]["y"] + BOXES["s_tpl"]["height"] / 2)])
arrow("s_rev", "s_ok", "")
arrow("s_red", "s_ok", "", sa="r", sb="b", via=[(ox, BOXES["s_red"]["y"] + BOXES["s_red"]["height"] / 2)])
arrow("s_ok", "s_done", "entregado", fs=14)
text(-20, Y2 + 540, "Cada transición = evento en auditoría (quién, cuándo, de → a). «Qué falta» y «quién lo tomó» viven en el pedido, no en el mail.", 15, color="#495057")

# ---------------- Zona 3: permisos ----------------
X3 = 1500
zone(X3, Y2, 1060, 590, "3 · API de permisos — qué ve cada uno de un pedido")
matrix = (
    "Rol (sobre el pedido P)          estado  responsable  qué falta  contenido  adjuntos\n"
    "─────────────────────────────────────────────────────────────────────────────\n"
    "Solicitante de P                   ✔         ✔           ✔         ✘          ✘\n"
    "Otro empleado (no es de P)         ✘         ✘           ✘         ✘          ✘   → 404\n"
    "Legales que tomó P                 ✔         ✔           ✔         ✔          ✔\n"
    "Otro de Legales                    ✔         ✔           ✔         ✘          ✘   (supuesto)"
)
box(None, X3 + 30, Y2 + 70, matrix, bg="#ffffff", fs=13, align="left", family=3)
box(None, X3 + 30, Y2 + 330,
    "Prueba A (autorizada): GET /pedidos/P-001/estado  · X-User: ana (solicitante)\n"
    "   → 200 {id, estado, responsable, falta}  — sin contenido ni adjuntos\n\n"
    "Prueba B (no autorizada): GET /pedidos/P-001/estado  · X-User: beto (otra área)\n"
    "   → 404 {error: \"no encontrado\"}  — idéntico a un ID inexistente",
    bg=BUILT, fs=14, align="left", stroke="#2b8a3e")
text(X3 + 30, Y2 + 500, "Regla: ver el estado NO da acceso al contrato. Deny by default. Decisión en servidor, nunca en UI ni agente.", 15, color="#495057")

# ---------------- Zona 4: problemas → solución ----------------
Y4 = 1740
zone(-60, Y4, 1240, 560, "4 · Problema del caso → cómo lo resuelve el diseño")
probs = [
    ("Pedidos por correo y chat, sin un lugar único", "Intake unifica todo en un pedido con ID; el Gestor es la fuente de verdad"),
    ("Falta información para empezar", "Campos mínimos por tipo; estado «Incompleto» vuelve al solicitante"),
    ("Mismo pedido por 2 canales → 2 versiones", "Detección de duplicados + fusión; una sola versión vigente en el repo"),
    ("«¿En qué quedó?» obliga a reconstruir", "Consulta self-service vía API de permisos (estado, responsable, qué falta)"),
    ("Habitual que se vuelve complejo", "Transición explícita «escala» plantilla → revisión, con motivo"),
    ("Contratos con info que no debe ver toda la empresa", "Acceso por pedido vía API de permisos: contenido solo para autorizados"),
    ("2x volumen, mismo equipo", "Más pedidos por plantilla, triage automático, menos idas y vueltas"),
]
yy = Y4 + 70
for p, s in probs:
    a = box(f"p{yy}", -20, yy, p, w=440, bg=PROB, fs=14, pad=10)
    b = box(f"q{yy}", 560, yy, s, w=580, bg=BUILT if "API" in s else SYS, fs=14, pad=10)
    arrow(f"p{yy}", f"q{yy}")
    yy += 66

# ---------------- Zona 5: métricas ----------------
zone(1260, Y4, 1300, 560, "5 · ¿Cómo sabemos si funciona?")
box(None, 1300, Y4 + 70,
    "CAPACIDAD (más pedidos, mismo equipo)\n"
    "• pedidos completados / persona / semana\n"
    "• tiempo de ciclo por ruta (p50 / p90) y tiempo en cola\n"
    "• % pedidos resueltos por plantilla\n"
    "• % pedidos incompletos al ingresar (meta ↓)\n"
    "• duplicados detectados vs. trabajo duplicado real\n"
    "• consultas «¿en qué quedó?» que llegan a Legales (meta ↓)",
    w=560, bg=SYS, fs=14, align="left")
box(None, 1900, Y4 + 70,
    "CALIDAD (no bajar la revisión)\n"
    "• % escalamientos plantilla → revisión\n"
    "• retrabajo: versiones devueltas / pedido\n"
    "• revisión por muestreo de pedidos de plantilla\n"
    "• desvíos de plantilla aprobada sin revisión\n"
    "• incidentes de acceso indebido (meta = 0)\n"
    "• % accesos denegados correctamente (tests)",
    w=560, bg=SYS, fs=14, align="left")
box(None, 1300, Y4 + 300,
    "COMPROBACIONES CONCRETAS DE LAS PIEZAS\n"
    "• Intake: set ficticio de 20 mensajes (correo+chat) con duplicados y faltantes →\n"
    "  esperado: N pedidos únicos, duplicados fusionados, faltantes marcados. Medir precisión/recall.\n"
    "• API: tests A y B ejecutables + test «ver estado ≠ ver contenido».\n"
    "FALTA VALIDAR ANTES DE USAR CON PEDIDOS REALES\n"
    "• reglas de triage y campos mínimos con Legales • umbral de duplicados con mails reales\n"
    "• con IT: permiso de lectura acotado solo al buzón legales@ y al canal de Legales\n"
    "• quiénes son «personas autorizadas» al contenido, con el equipo • identidad real (SSO)",
    w=1160, bg=NOTE, fs=14, align="left")

# ---------------- Zona 6: alcance, supuestos, leyenda ----------------
Y6 = 2380
zone(-60, Y6, 2620, 520, "6 · Alcance v1, supuestos y leyenda")
box(None, -20, Y6 + 70,
    "DENTRO DE V1\n• Intake del buzón legales@ y del canal\n• Validación de campos mínimos\n• Dedupe + ID único\n"
    "• Triage por reglas simples\n• Gestor con estados y responsable\n• Repositorio único versionado\n"
    "• API de permisos (lectura de estado)\n• Auditoría de eventos\n• Notificaciones sin contenido",
    w=380, bg=BUILT, fs=14, align="left")
box(None, 400, Y6 + 70,
    "FUERA DE V1\n• Firma electrónica\n• Redacción/revisión asistida por IA\n• Integración con CRM / ERP de compras\n"
    "• Negociación con contraparte dentro del sistema\n• Endpoints de escritura en la API de permisos\n"
    "• SSO / login real, base de datos, despliegue\n• Tablero de métricas avanzado",
    w=420, bg=SIM, fs=14, align="left", style="dashed")
box(None, 860, Y6 + 70,
    "SUPUESTOS (validar con Legales)\n• Las 4 personas se reparten entre plantillas, redacción y revisión (proporción a validar)\n• Cada persona toma pedidos de la cola de su tarea; nadie asigna centralmente\n"
    "• ~60% de pedidos encajan en plantilla (NDA, proveedor estándar)\n"
    "• El solicitante NO necesita ver el borrador por esta API (se le comparte por otro flujo)\n"
    "• Los pedidos llegan al buzón dedicado legales@ o al canal de chat de Legales\n"
    "• El proveedor de correo permite dar lectura sobre un solo buzón (validar con IT)\n"
    "• Autorizados al contenido = persona de Legales que tomó el pedido (validar)\n"
    "• Documentos solo en infraestructura aprobada; nada a servicios externos\n"
    "• Si el % plantilla es bajo, la palanca principal pasa a ser triage + escalamiento temprano",
    w=820, bg=NOTE, fs=14, align="left")
box(None, 1720, Y6 + 70, "Persona / rol", w=200, bg=PERSON, fs=14)
box(None, 1720, Y6 + 130, "Sistema de v1 (pendiente)", w=200, bg=SYS, fs=14)
box(None, 1720, Y6 + 190, "Construido: API permisos", w=200, bg=BUILT, fs=14, stroke="#2b8a3e")
box(None, 1720, Y6 + 250, "Pieza elegida (2): Intake", w=200, bg=PIECE, fs=14, stroke="#e67700")
box(None, 1720, Y6 + 310, "Simulado / externo", w=200, bg=SIM, fs=14, style="dashed")
box(None, 1720, Y6 + 370, "Problema / riesgo", w=200, bg=PROB, fs=14)
box(None, 1960, Y6 + 70,
    "CONTROLES DE PRIVACIDAD\n✔ construido  ○ pendiente\n\n✔ autorización por pedido (API)\n✔ 404 indistinguible\n"
    "✔ estado ≠ contenido\n○ auditoría append-only real\n○ cifrado en repositorio\n○ links internos con sesión\n"
    "○ logs/notifs sin contenido (lint)\n○ lectura acotada a legales@ y al canal\n○ DLP hacia servicios externos",
    w=500, bg="#ffffff", fs=14, align="left")

doc = {"type": "excalidraw", "version": 2, "source": "https://excalidraw.com", "elements": els,
       "appState": {"gridSize": None, "viewBackgroundColor": "#ffffff"}, "files": {}}
json.dump(doc, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
print(len(els), "elements")
