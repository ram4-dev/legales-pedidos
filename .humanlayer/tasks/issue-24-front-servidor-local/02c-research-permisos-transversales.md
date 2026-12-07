# 02c · API de permisos y módulos transversales (preguntas 5 y 6)

Solo estado actual. Rutas relativas a la raíz del repo.

## P5 · La API de permisos es un `node:http` sin dependencias, con una sola ruta y negación por defecto

- Servidor: `createServer` de `node:http`, sin librería (`api-permisos/src/http.ts:1,51`). `package.json`: solo devDependencies (`typescript`, `@types/node`), node >=26, scripts `test`, `start`, `typecheck` (`api-permisos/package.json`).
- Escucha SOLO en `127.0.0.1` (`http.ts:54`). Puerto por env `PUERTO`, default `8022`; inválido -> stderr `api-permisos: PUERTO inválido`, exitCode 1 (`main.ts:154-157`). Al arrancar imprime `api-permisos escuchando en http://127.0.0.1:<puerto>` (`main.ts:162`).
- No hay CORS, ni manejo de OPTIONS, ni cabeceras `access-control-*` (grep: no encontrado). Un navegador en otro origen no podría leerla sin proxy; OPTIONS cae en 404.
- Rutas: única `GET /pedidos/{id}/estado` con `RUTA_ESTADO = /^\/pedidos\/(P-\d{4,})\/estado$/` (`http.ts:7`). Se ignora la query (`http.ts:25`). Cualquier otra ruta, método (incl. HEAD) o ID mal formado -> 404 igual, sin registrar hecho (`http.ts:27-30`; test CA-P10).
- Identidad simulada: header `X-User` con el id exacto de `USUARIOS` (`http.ts:31`; `consulta.ts:77` `usuarioPorId`). Sin header, header repetido (no string), `Ana` (mayúscula) o desconocido -> `u === undefined` -> 404. Sin login ni sesión (README: "Fuera de la v1").
- Usuarios (`app/src/contrato/ficticios.ts:8-19`): solicitantes laura, ana, sofia (compras), martin, diego (comercial); legales carla, pablo (plantilla), julia (redaccion), tomas (revision_especializada); empleado beto (otra).
- Firmas (`api-permisos/src/consulta.ts`):
  - `consultarEstado(pedidoId: string, xUser: string | undefined, deps: Dependencias): Promise<Respuesta>`
  - `Dependencias { lectura: LecturaEstado; registro: Pick<RegistroAccesos,'registrar'>; avisar?: (linea: string) => void }`
  - `Respuesta = {clase:'ok'; cuerpo: EstadoVisible} | {clase:'no_encontrado'}`; `EstadoVisible = {id: string} & Partial<Pick<FichaEstado,'estado'|'responsable'|'falta'>>`
  - `http.ts`: `crearManejador(deps): RequestListener`, `escuchar(deps, puerto): Promise<Server>`.
- Respuestas de `GET /pedidos/{id}/estado` (cabeceras en ambos casos: `content-type: application/json; charset=utf-8`, `content-length`, `cache-control: no-store`, más `Date`; `http.ts:11-15`):
  - Autorizado (solicitante, responsable o legales): `200 {"id","estado","responsable","falta"}` (claves según rol; hoy los tres roles que ven algo reciben las mismas 4 claves). Observado: `ana` P-0003 -> `{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}`; `carla` P-0004 -> `{"id":"P-0004","estado":"en_plantilla","responsable":"carla","falta":[]}`.
  - Ajeno (p. ej. `beto` P-0003): `404 {"error":"no encontrado"}` (25 bytes).
  - Inexistente (P-9999): idéntico 404 mismo cuerpo/cabeceras (salvo Date). También 404: sin X-User, usuario desconocido, fallo de lectura, fallo de registro de auditoría, error inesperado (`consulta.ts:80-94`, `http.ts:40-43`).
  - Nunca devuelve contenido ni adjuntos, ni al responsable (README; `consulta.ts:97-105` solo estado/responsable/falta).
- Regla de permisos (`app/src/contrato/permisos.ts:26-37`): `rolSobre(u,f)`: legales y `f.responsable===u.id` -> `legales_responsable`; legales -> `legales_otro`; email de `u` (minúsculas) en `f.solicitantes` -> `solicitante` (cualquier rol); si no `otro_empleado`. `camposVisibles(u|undefined, f|undefined)` -> `[]` si falta alguno. `QUE_VE` en `permisos.ts:15-20`.
- Lectura: `LecturaEstado { ficha(pedidoId): Promise<FichaEstado|undefined> }` (`permisos.ts:8`). `FichaEstado { id; estado: EstadoPedido; responsable: UsuarioId|null; falta: readonly Faltante[]; solicitantes: readonly string[] }` (emails, `permisos.ts:4-7`).
- De dónde lee pedidos: `lecturaEnMemoria(fichas: readonly FichaEstado[]): LecturaEstado` (Map por id, `lectura-memoria.ts:3-6`). `main.ts:161` la alimenta con `Object.values(FICHAS)` (8 fichas ficticias P-0001..P-0008, una por estado; `ficticios.ts:28-41`). NO lee del Intake (store) ni del Gestor real: solo datos ficticios fijos. Existe otra `LecturaEstado` ficticia: `crearGestor().ficha` (busca en `FICHAS`, `app/src/gestor/gestor.ts:56-58`), no conectada a la API en `main.ts`.
- Registro de accesos: `class RegistroAccesos implements FuenteHechos<HechoPermisos>` (`registro.ts:113`); `constructor(reloj = () => new Date().toISOString())`; `registrar(d: Pick<HechoPermisos,'pedidoId'|'usuario'|'accion'>): Promise<HechoPermisos>` (id `permisos:<n>`, congelado, solo en memoria); `leerDesde(desde: Cursor|null)` -> `{clase:'ok',hechos,cursor}` | `{clase:'cursor_invalido'}`. Se registra un hecho por cada GET con ID bien formado (`acceso_permitido` si ficha existe y campos>0, si no `acceso_denegado`; `usuario` = id o `null`). No hay endpoint para leer el registro (README "Fuera de la v1"); `main.ts` no expone la instancia a nadie más: los hechos solo viven dentro del proceso de la API.
- Cómo se arranca: `cd api-permisos && npm start` (= `node src/main.ts`). Ejemplo: `curl -i -H 'X-User: ana' http://127.0.0.1:8022/pedidos/P-0003/estado` (README). Probado en local: responde como arriba.
- Cómo se testea: `cd api-permisos && npm test` (`node --test 'test/**/*.test.ts'`): 39 tests, todos pasan. Archivos: `consulta.test.ts` (unit), `http.e2e.test.ts` (HTTP real; incluye `npm start` como proceso hijo, CA-P4), `registro.test.ts`, `privacidad.test.ts`, `docs.test.ts`, `paquete.test.ts`.

## P6 · Los módulos transversales leen hechos por `FuenteHechos`, en memoria y sin HTTP

- Ninguno de `app/src/{lectura,notificaciones,auditoria,metricas}` expone HTTP ni CLI: son librerías con fábricas, usadas solo en tests (grep `http|fetch` en `app/src`: sin resultados salvo un comentario de tipo en `contrato/documentos.ts:3`). `app/package.json` solo tiene `test` y `typecheck`, sin `start`.
- Contrato de hechos (`app/src/contrato/hechos.ts`): `Origen = 'intake'|'gestor'|'permisos'`; `Cursor = string` (`<origen>:<n>`, n>=1); `FuenteHechos<H> { leerDesde(desde: Cursor|null): Promise<LecturaHechos<H>> }`; `LecturaHechos<H> = {clase:'ok'; hechos: readonly H[]; cursor: Cursor|null} | {clase:'cursor_invalido'}` (`:78-81`). `Hecho = HechoIntake | HechoGestor | HechoPermisos` (`:133`). Los hechos NO llevan contenido: `SinContenido` prohíbe `asunto,cuerpo,campos,adjuntos,texto,idOrigen` (`:83-86`).
- Productores de hechos: Intake `Store implements FuenteHechos<HechoIntake>` (`intake/src/store.ts:108,173`, `abrirStore(ruta)`); Gestor `crearGestor()` devuelve `Gestor & LecturaEstado` y su `leerDesde` entrega los hechos gestor de `HECHOS_EJEMPLO` (fixture) (`app/src/gestor/gestor.ts:44,59-62`); Permisos `RegistroAccesos` (arriba). Nada cablea hoy los tres a un mismo proceso fuera de tests.

### lectura (`app/src/lectura/index.ts`)
- Base común. `leerNuevos<O>(f: Fuentes<O>, origenes: readonly O[], desde: Cursores<O>): Promise<Lectura<O>>` -> `{clase:'ok',hechos,cursores}` | `{clase:'cursor_invalido'|'hecho_invalido', origen}` (`:14-17,45-58`). Valida solo origen, id, fecha ISO y acción (`:34-43`). Si una fuente lanza, la promesa rechaza.
- Helpers: `claveDeHecho(h)` (gestor: `gestor|pedidoId|requestId`, resto `h.id`), `compararHechos(a,b)` (por `en`, luego origen, luego n), `unaALaVez(f)` (sincronizaciones concurrentes comparten promesa). Tipos `Fuentes<O>`, `Cursores<O>`, `Leidos<O>`, `ResultadoSync = {clase:'ok';nuevos:number} | {clase:'cursor_invalido'|'hecho_invalido'; origen}`.

### notificaciones (`app/src/notificaciones/index.ts`)
- `crearNotificaciones(fuentes: Fuentes<'intake'|'gestor'>): Notificaciones`; `Notificaciones { sincronizar(): Promise<ResultadoNotificaciones>; bandeja(): readonly Notificacion[] }`; `ResultadoNotificaciones = ResultadoSync & {sinDestinatario?: number}`.
- Toma: intake `pedido_creado`/`solicitante_agregado` (altas de destinatarios = email del solicitante), `pedido_incompleto`; gestor `tomado`/`completado`.
- Forma: `{hechoId, pedidoId, para: <email>, en} &` (`{motivo:'faltan_datos', estado:'incompleto', faltan: NombreCampo[]}` | `{motivo:'tomado', estado: EstadoGestor}` | `{motivo:'completado', estado:'completado'}`). Ejemplo en `app/test/modulos/e2e.test.ts:20-24`. Ordenada por `en`/cursor, luego `para`. Congelada, deduplicada.
- Excluye: asunto, cuerpo, campos, adjuntos, `requestId`, `candidato`, `confianza`, y quién tomó (`carla`) (test e2e verifica ausencia). No envía nada: solo mantiene la bandeja en memoria.

### auditoria (`app/src/auditoria/index.ts`)
- `crearAuditoria(fuentes: Fuentes<Origen>): Auditoria`; `Auditoria { sincronizar(): Promise<ResultadoSync>; entradas(filtro?: {pedidoId?: string}): readonly EntradaAuditoria[] }`.
- `EntradaAuditoria = {id, origen, en, pedidoId, quien, accion} & (origen gestor: {de: EstadoGestor|null; a: EstadoGestor} | intake/permisos: sin extras)`. `Quien = {clase:'usuario',id} | {clase:'modulo',modulo:'intake'|'gestor'|'triage'} | {clase:'sin_identificar'}` (permisos con `usuario:null`). Se copia campo por campo (`:221-234`); ordenada por `compararHechos`. Lee los tres orígenes.
- Excluye todo contenido y los demás campos del hecho (faltan, solicitante, candidato, requestId...).

### metricas (`app/src/metricas/index.ts`)
- `crearMetricas(fuentes: Fuentes<Origen>): Metricas`; `Metricas { sincronizar(); calcular(): Indicadores }`.
- `Indicadores`: `completadosPorPersonaSemana: {usuario, semana(lunes UTC YYYY-MM-DD), completados}[]`; `cicloPorRuta`/`colaPorRuta: Record<Ruta, {n, medianaMs|null, p90Ms|null}>`; `resueltosPorPlantilla`, `incompletosAlIngresar`, `escalamientos`, `accesosDenegados`: `{numerador, denominador, porcentaje|null}`; `duplicadosDetectados: number` (`:270-281`).
- `PENDIENTES` (`:285`): 9 indicadores que los hechos no permiten calcular (consultas_en_que_quedo, pedidos_fuera_de_legales, trabajo_duplicado_real, retrabajo, revision_por_muestreo, desvios_de_plantillas, incidentes_de_acceso_indebido, accesos_denegados_correctamente, linea_de_base). Doc: `metricas/README.md` (carpeta solo con README). Ningún indicador usa asunto, cuerpo, valores de campos ni adjuntos.

## Tabla «Qué ve cada uno» (`docs/decisiones.md:17-24`)

| Rol (sobre el pedido P) | Estado | Quién lo tomó | Qué falta | Contenido | Adjuntos |
|---|---|---|---|---|---|
| Solicitante de P | ✔ | ✔ | ✔ | ✘ | ✘ |
| Otro empleado | ✘ | ✘ | ✘ | ✘ | ✘ (404) |
| Persona de Legales que tomó P | ✔ | ✔ | ✔ | ✔ | ✔ |
| Otra persona de Legales (supuesto) | ✔ | ✔ | ✔ | ✘ | ✘ |

Coincide con `QUE_VE` (`permisos.ts:15-20`). La API de permisos solo sirve las tres primeras columnas de campos (estado, responsable, falta); contenido/adjuntos nunca salen por HTTP hoy.

## Testing patterns
- Runner: `node --test 'test/**/*.test.ts'` con `node:test` + `node:assert/strict`, TS ejecutado directo por node (>=26), sin framework. Resultados observados: api-permisos 39/39, app 172/172.
- api-permisos: `test/ayudas.ts` exporta `RELOJ_FIJO`, `registroFijo()`, `depsFicticias(extra)` -> `{deps, registro, avisos}`, `TRAMPAS`, `lecturaTrampa()` (fichas con claves extra que no deben filtrarse); helper `request` de `node:http` contra `escuchar(deps, 0)`. Test de arranque real lanza `npm start` como hijo.
- app: `test/ayudas/fuente.ts` -> `fuenteFicticia<H>(origen, hechos)` con `agregar`, `vaciar`, `llamadas`, `falla`; `fuentesFicticias(hechos)` (por origen); `test/ayudas/escena.ts` -> `escenaMixta`, `escenaMetricas`, `escenaTrampa`, `enMin`, `numerar`, `conRepetidos`, `conTrampa`. E2E de módulos: `app/test/modulos/e2e.test.ts` sobre `HECHOS_EJEMPLO` (11 hechos P-0004).
- Tests de privacidad/docs (`privacidad.test.ts`, `docs.test.ts`, `readme.test.ts`) verifican claves exactas y ausencia de contenido; hay tests que leen los README, así que cambios de doc pueden afectarlos.

## Open Questions
- No encontrado: cualquier servidor/endpoint HTTP para notificaciones, auditoría o métricas; ni forma de leer el `RegistroAccesos` desde fuera del proceso de la API.
- No encontrado: CORS u otro soporte de navegador en la API de permisos.
- No encontrado: cableado de la API a Intake/Gestor reales; `main.ts` usa `FICHAS` fijas (no cambian con el Intake).
- No encontrado: `package.json` raíz ni script que arranque varios componentes juntos (solo `README.md`, `api-permisos`, `app`, `docs`, `intake`, `metricas` en la raíz).
- `crearGestor().leerDesde` devuelve siempre los mismos hechos de ejemplo (cursor no avanza); no persiste los comandos ejecutados (`ejecutar` solo calcula un `pedido` y `hecho` de respuesta).
