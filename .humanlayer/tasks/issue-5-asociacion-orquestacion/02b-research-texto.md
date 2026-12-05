---
type: research-findings
questions: 2 y 3 de 01-research-questions-asociacion.md
---

# Q2: funciones de texto existentes (solo comportamiento actual)

## normalizar.ts (`intake/src/normalizar.ts`)
- `STOPWORDS: ReadonlySet<string>` (3-8): artículos, preposiciones, saludos y verbos de pedido ("necesito", "quiero", "hola", "gracias"...). Ni "nda" ni "contrato" son stopwords.
- `limpiarCuerpo(texto)` (20-28): corta en la primera línea que coincide con `CORTES` (`--`, "El ... escribió:", "On ... wrote:", "--- Mensaje original", 13-18) y descarta líneas que empiezan con `>` (12). Separa por `\r?\n`, une con `\n`.
- `normalizarTexto(texto)` (30-37): NFD, quita `\p{M}`, minúsculas, todo lo no `[a-z0-9]` pasa a un espacio, `trim`. Vacío -> `''`. Quita tildes pero también la `ñ` pasa a `n`.
- `palabras(texto): Set<string>` (39-45): split por espacio de `normalizarTexto`; conserva palabras de largo >= 3 y no stopword. Entonces descarta "sa", "srl", "12", "p" pero conserva números de 3+ cifras ("0005", "0001") y "nda". Para `''` devuelve set vacío (el split da `['']`, largo 0).
- `textoDe(m)` (47-49): `` `${m.asunto ?? ''}\n${limpiarCuerpo(m.cuerpo)}` `` (asunto + cuerpo limpio, no incluye remitente ni adjuntos).
- `tokensContraparte(nombre)` (51-56): normaliza, descarta tokens de 1 carácter y sufijos `sa|srl|sas` (10), deduplica. Ojo: "S.A." normalizado es "s a", que ya cae por largo 1; "S.R.L." da "s r l", también.
- `mismaContraparte(a, b)` (58-67): `false` si algún set de tokens queda vacío; si no, true cuando el set más chico es subconjunto del más grande (inclusión, no igualdad). Simétrico. "Acme" coincidiría con "Acme Logística".

## clasificar.ts (`intake/src/clasificar.ts`)
- `SEÑALES` (5-12): regex sobre texto normalizado. nda: `\bnda\b`, `confidencialidad`; proveedor: `\bproveedor`, `contrato de (servicio|suministro)`; revision_documento: `\brevis(ar|ion|en)\b`, `\bnos (mando|mandaron|envio|enviaron|paso|pasaron)\b`.
- `clasificar(texto): TipoPedido` (17-32): normaliza, cuenta señales por tipo; devuelve el de mayor puntaje, `'desconocido'` si el máximo es 0 o hay empate en el máximo. Orden de desempate: no existe, el empate da desconocido.
- Nota: "Contrato con proveedor X" clasifica proveedor por `\bproveedor`; "Contrato de servicio" por la segunda. "Les paso de nuevo" no coincide con `nos paso`, pero "Revisar" sí.

## extraer.ts (`intake/src/extraer.ts`)
- `extraerCampos(texto): Campos` (98-114): para cada campo de `[contraparte, proposito, objeto_servicio, plazo]` toma primero el valor etiquetado (`Etiqueta: valor`, `porEtiqueta` 27-42, etiqueta normalizada contra `ETIQUETAS` 3-8, valor <= 200 chars) y si no hay, un patrón. Omite claves sin valor.
- Patrones (14-18): propósito `\bpara\s+(...{8,160})` hasta `. \n ? !` (se descarta si < 8); objeto `(servicio|suministro) de ...` hasta `. , \n`; plazo `\d{1,3} (días|semanas|meses|años)`.
- Contraparte por patrón (`contraparteDePatron` 71-96): (1) primera corrida de tokens con mayúscula que contiene sufijo `S.A.|S.R.L.|S.A.S.`, desde el primer token hasta el sufijo; (2) si no, la corrida que sigue a "con " + mayúscula, sin puntos finales. Usa texto crudo (con mayúsculas y tildes).
- Efecto: la contraparte conserva el sufijo tal cual ("Acme Logística S.A." vs "Acme Logística").

## validar.ts (`intake/src/validar.ts`)
- `CAMPOS_MINIMOS` (4-9): nda [contraparte, proposito]; proveedor [contraparte, proposito, objeto_servicio, plazo]; revision_documento [contraparte, proposito, documento_adjunto]; desconocido [tipo].
- `camposFaltantes(tipo, campos, cantidadAdjuntos)` (11-24): en el orden anterior; `tipo` siempre falta si desconocido; `documento_adjunto` falta si 0 adjuntos; resto faltan si ausente o `trim()===''`.

# Q3: medición sobre la bandeja de demo

Fuente: tabla "Bandeja de demo" en `.humanlayer/tasks/intake-recepcion/04-spec-funcional-intake.md:188-215`. No existe `fixtures/bandeja-demo` en el repo (no encontrado), así que los textos de la tabla son resúmenes. Usé las frases entre comillas de la tabla literales (c01, c03, c04, c05, c06) y reconstruí el resto desde el resumen (m01, m02, m03, m04, m07, m08, c02, c07, m09, m11, etc.). Ver el script. Los valores dependen de esa redacción (la spec lo admite: 04:217). No existe `jaccard` en `src` (no hay `similitud.ts`); la función está definida en el script: |A∩B| / |A∪B|, 0 si ambos vacíos (misma definición que 05-spec-tecnica:443). El asunto de m06 es "P-0005 datos del NDA" y el de m12 "Consulta P-0001"; el resto sin asunto. No se midieron adjuntos ni hashes.

Script: `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-5-intake-as-48c9be3c31fa7266/0c04cf1f-be90-4d3c-b4ef-2d3e44f20edb/scratchpad/medir.ts`; salida: `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-5-intake-as-48c9be3c31fa7266/0c04cf1f-be90-4d3c-b4ef-2d3e44f20edb/scratchpad/salida.txt` (corrida con `cd /tmp && node medir.ts`).

## Pares pedidos (Jaccard de `palabras(textoDe(m))`)
- 1-2 (m01, c01): 0,667 (misma contraparte true).
- 3-4 (m02, c02): 0,700 (true).
- 5-6 (m03, c03): 0,500 (true).
- 13 vs 1 (m07, m01): 0,300 (true).
- 14 vs 1 (m08, m01): 0,556 (`mismaContraparte` false).
- 15 vs 1 (c07, m01): 0,143 (true; clasificar da `proveedor` vs `nda`).
- 18 vs 3 (m11, m02): 1,000 (true; mismo texto).
- Otros: m12 vs m01 0,000; m04-m05 0,200; c04-m06 0,100; c05-c06 0,111; m03-m09 0,222 (false); m07-m08 0,083 (false); c01-m08 0,364 (false); c01-m07 0,273 (true).
- Contraste con 05-spec-tecnica:460 (prototipo previo: correo+chat 0,50, entre solicitantes 0,55, otro propósito 0,27, otra contraparte 0,56): sólo m08 (0,556) y m07 (0,300 aprox. 0,27) se parecen; m01-c01 y m02-c02 dan más con estos textos.

## Salida cruda
```
m01 {"tipo":"nda","campos":{"contraparte":"Acme Logística S.A.","proposito":"evaluar la integración del sistema de envíos"},"palabras":["nda","acme","logistica","evaluar","integracion","sistema","envios"]}
c01 {"tipo":"nda","campos":{"contraparte":"Acme Logística","proposito":"evaluar la integración de envíos, también lo mandé por mail"},"palabras":["nda","acme","logistica","evaluar","integracion","envios","mande","mail"]}
m02 {"tipo":"proveedor","campos":{"contraparte":"Limpiezas Sur S.R.L.","proposito":"tener las oficinas limpias","objeto_servicio":"limpieza de oficinas","plazo":"12 meses"},"palabras":["contrato","servicio","limpiezas","sur","limpieza","oficinas","plazo","meses","tener","limpias"]}
c02 {"tipo":"proveedor","campos":{"contraparte":"Limpiezas Sur","plazo":"12 meses"},"palabras":["contrato","servicio","limpiezas","sur","limpieza","oficinas","meses"]}
m03 {"tipo":"revision_documento","campos":{"contraparte":"Gamma Software S.A."},"palabras":["revisar","contrato","mando","gamma","software","licencias"]}
c03 {"tipo":"revision_documento","campos":{"contraparte":"Gamma Software S.A."},"palabras":["paso","nuevo","contrato","gamma","software","revisar"]}
m04 {"tipo":"proveedor","campos":{"contraparte":"Epsilon Catering S.R.L.","proposito":"ofrecer catering en eventos internos"},"palabras":["contrato","proveedor","epsilon","catering","ofrecer","eventos","internos"]}
m05 {"tipo":"desconocido","campos":{"objeto_servicio":"catering para eventos","plazo":"6 meses"},"palabras":["objeto","catering","eventos","plazo","meses"]}
c04 {"tipo":"nda","campos":{},"palabras":["nda","ayudan"]}
m06 {"tipo":"nda","campos":{"contraparte":"Zeta Seguridad S.A.","proposito":"compartir planos de seguridad"},"palabras":["0005","datos","nda","contraparte","zeta","seguridad","proposito","compartir","planos"]}
c05 {"tipo":"desconocido","campos":{"contraparte":"Omega Datos S.A."},"palabras":["tengo","firmar","algo","omega","datos","ayudan"]}
c06 {"tipo":"nda","campos":{"proposito":"compartir el modelo de datos"},"palabras":["nda","compartir","modelo","datos"]}
m07 {"tipo":"nda","campos":{"contraparte":"Acme Logística S.A.","proposito":"compartir el pronóstico de ventas"},"palabras":["nda","acme","logistica","compartir","pronostico","ventas"]}
m08 {"tipo":"nda","campos":{"contraparte":"Beta Transportes S.A.","proposito":"evaluar la integración del sistema de envíos"},"palabras":["nda","beta","transportes","evaluar","integracion","sistema","envios"]}
c07 {"tipo":"proveedor","campos":{"contraparte":"Acme Logística","proposito":"abastecer el laboratorio"},"palabras":["contrato","servicio","acme","logistica","objeto","transporte","muestras","abastecer","laboratorio"]}
m09 {"tipo":"revision_documento","campos":{"contraparte":"Delta Consultores S.A."},"palabras":["revisar","acuerdo","mando","delta","consultores"]}
m11 {"tipo":"proveedor","campos":{"contraparte":"Limpiezas Sur S.R.L.","proposito":"tener las oficinas limpias","objeto_servicio":"limpieza de oficinas","plazo":"12 meses"},"palabras":["contrato","servicio","limpiezas","sur","limpieza","oficinas","plazo","meses","tener","limpias"]}
m12 {"tipo":"desconocido","campos":{},"palabras":["consulta","0001","quedo","pedido"]}
m01 c01 J=0.667 contrapartes ["Acme Logística S.A.","Acme Logística"] mismaContraparte=true
m02 c02 J=0.700 contrapartes ["Limpiezas Sur S.R.L.","Limpiezas Sur"] mismaContraparte=true
m03 c03 J=0.500 contrapartes ["Gamma Software S.A.","Gamma Software S.A."] mismaContraparte=true
m01 m07 J=0.300 contrapartes ["Acme Logística S.A.","Acme Logística S.A."] mismaContraparte=true
m01 m08 J=0.556 contrapartes ["Acme Logística S.A.","Beta Transportes S.A."] mismaContraparte=false
m01 c07 J=0.143 contrapartes ["Acme Logística S.A.","Acme Logística"] mismaContraparte=true
m02 m11 J=1.000 contrapartes ["Limpiezas Sur S.R.L.","Limpiezas Sur S.R.L."] mismaContraparte=true
m01 m12 J=0.000 contrapartes ["Acme Logística S.A.",null] mismaContraparte=n/a
m04 m05 J=0.200 contrapartes ["Epsilon Catering S.R.L.",null] mismaContraparte=n/a
c04 m06 J=0.100 contrapartes [null,"Zeta Seguridad S.A."] mismaContraparte=n/a
c05 c06 J=0.111 contrapartes ["Omega Datos S.A.",null] mismaContraparte=n/a
m03 m09 J=0.222 contrapartes ["Gamma Software S.A.","Delta Consultores S.A."] mismaContraparte=false
m01 c04 J=0.125 contrapartes ["Acme Logística S.A.",null] mismaContraparte=n/a
m07 m08 J=0.083 contrapartes ["Acme Logística S.A.","Beta Transportes S.A."] mismaContraparte=false
c01 m08 J=0.364 contrapartes ["Acme Logística","Beta Transportes S.A."] mismaContraparte=false
c01 m07 J=0.273 contrapartes ["Acme Logística","Acme Logística S.A."] mismaContraparte=true
```

# Testing patterns
- `node:test` + `node:assert/strict` por módulo: `intake/test/normalizar.test.ts`, `clasificar.test.ts`, `extraer.test.ts`, `validar.test.ts`, `regex-seguras.test.ts` (señales sin flags `g`/`y`). Ejemplos con los textos de la demo en `extraer.test.ts:30-56` (p. ej. "Necesito un NDA con Acme Logística para evaluar la integración de envíos." -> `{contraparte:'Acme Logística', proposito:'evaluar la integración de envíos'}`, 41-42).
- Helper `mensaje(parcial)` en `intake/test/ayudas.ts:5-19`: contador global para `idOrigen`, canal `correo`, remitente `laura.gomez@empresa.test`, `recibidoEn` 2026-11-16T13:00:00.000Z, ignora `undefined` en el parcial.
- Comando: `npm test` -> `node --test 'test/**/*.test.ts'` (`intake/package.json`); `tsc --noEmit` con `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions` (imports con `.ts` y `import type`; sin enums ni parameter properties).
- No hay tests de similitud/Jaccard hoy (no encontrado).
