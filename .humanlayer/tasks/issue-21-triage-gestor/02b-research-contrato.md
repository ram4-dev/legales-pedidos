# Research B · Contrato de la app, specs de #20 y docs de dominio (Q4, Q7)

Transcripción del informe del investigador. `gestor.ts` = `app/src/contrato/gestor.ts`; 03/04/05 = specs de `.humanlayer/tasks/issue-20-contrato-app-pedidos/`.

## Summary
#20 fija las reglas del Gestor en `decidir` (pura) y deja a #21 la persistencia, el `id` de los hechos y las implementaciones de `Gestor`, `LecturaEstado` y `RepositorioDocumentos`. Los docs describen Triage y Gestor solo en prosa y diagrama, sin reglas de ruteo concretas.

## Q4 · Contrato
- `decidir(actual, c, ctx)` (`gestor.ts:74-172`): pura, usa `ctx.ahora`, supone `actual.id === c.pedidoId`. Orden: (1) requestId aplicado → `repetido` o `request_id_reusado`; (2) `ingresar` solo crea (`ya_estaba` si existe), resto sin pedido → `pedido_inexistente`; (3) usuario (`usuario_desconocido`, `no_es_de_legales`), salvo `asignar_ruta`; (4) `ESTADOS_DONDE_VALE` → `transicion_invalida`; (5) `tomar`: `otra_tarea`, `ya_tomado`, `ya_estaba`; resto exige responsable → `no_es_responsable`; (6) `marcar_listo` con falta → `faltan_datos`, `pedir_datos` igual → `ya_estaba`; (7) aplica y devuelve `DatosHechoGestor` sin `id`.
- Idempotencia por pedido: `aplicados: {requestId, huella}`; `huellaDe` sin requestId (`:51-62`).
- `asignar_ruta`: actor `{modulo:'triage'}`, sin `por`. `escalar` solo desde `en_plantilla`, deja `responsable:null` (vuelve a la cola de revisión).
- `Gestor` (`:174-177`): `FuenteHechos<HechoGestor>` + `ejecutar` + `cola(ruta)` («en esa ruta y sin responsable, por orden de ingreso», solo comentario).
- `LecturaEstado.ficha(pedidoId)` (`permisos.ts:4-8`): `FichaEstado {id, estado: EstadoPedido (incluye recibido/incompleto), responsable, falta, solicitantes}`; `rolSobre` compara emails en minúsculas; `undefined` → `[]` (404).
- `RepositorioDocumentos` (`documentos.ts:17-22`): `subirVersion({requestId, pedidoId, por, contenido})` con errores `contenido_vacio`/`request_id_reusado`; `vigente`, `historial`, `contenido` (no autoriza). `linkInterno` → `interno:documentos/<id>/v<n>`.
- `HechoGestor = {id: Cursor} & DatosHechoGestor`, id `gestor:<n>` lo pone quien persiste (`hechos.ts:73`).
- `SinContenido`/`CLAVES_CONTENIDO` (`hechos.ts:29-32`): asunto, cuerpo, campos, adjuntos, texto, idOrigen = never.
- Ficticios: `USUARIOS` (Legales: carla y pablo plantilla, julia redacción, tomas revisión), `FICHAS`, `HECHOS_EJEMPLO` (vida de P-0004, `requestId: 'intake:5'` en `ingresado`), `contextoFicticio`.

## Specs de #20 sobre #21
- #21 implementa `Gestor`, `LecturaEstado`, `RepositorioDocumentos` (05:266, 305, 339) y pone el `id` del `HechoGestor` (05:201). Usa las reglas sin reescribirlas (03:23), persiste y publica (03:57).
- `requestId` = `id` del hecho del Intake; Triage hace `ingresar` con `requestId = hecho.id` (03:D9, 03:238).
- `subirVersion` sigue la misma regla de idempotencia (03:D16); repositorio ficticio en memoria (05:339). `decidir` no valida sha256/bytes (05:~293).
- Imports: el contrato solo `./*.ts` (05:21, CA-C4, `reglas.test.ts:14`). Sin regla escrita para módulos de `app/src/`. Spec lista `triage/` y `gestor/` (05:481-482).
- `solicitantes`: D7 = `pedido_creado.solicitante` + `solicitante_agregado` (03:235). D18: ficha con hechos del Intake hasta `derivado_a_triage`, luego con estado propio (03:246). `PedidoGestor` no tiene `solicitantes`.
- Mapeo `pedido_incompleto`/`datos_completados` → `recibido`/`incompleto` de la ficha: no especificado más allá de D18.
- `subir_version` (comando con sha256/bytes) vs `subirVersion` (contenido): no se define quién calcula el hash, orden ni enlace de requestId. `version_subida` no lleva versión; no hay link en el pedido.
- Fuera de #20 (04:204-209): Triage, Gestor persistente, API, notificaciones, auditoría, métricas, front; paginar `leerDesde`.
- El contrato no tiene reglas de ruteo: `asignar_ruta` recibe la ruta decidida.

## Q7 · Docs
- `docs/decisiones.md`: tipo lo da el Intake, ruta el Triage (`:11`); tres criterios (`:12`); reglas simples (`:43`), a validar (`:76`); sin asignación central (`:13`, `:29`); repositorio existente, una vigente, sin enlaces públicos (`:9`); escalamiento solo como palanca (`:36`).
- `README.md`: Triage decide ruta (`:108`); Gestor: estado, quién, qué falta, cola por ruta, link al vigente (`:109`); «escala» plantilla → revisión (`:100`); `src/triage/` y `src/gestor/` «(#21, pendiente)» (`:126-127`).
- `api-permisos/README.md`: `GET /pedidos/{id}/estado` → `{id, estado, responsable, falta}`, 404 indistinguible.
- `metricas/README.md`: tiempo de ciclo por ruta, tiempo en cola, % plantilla, % escalamientos, versiones por pedido; cálculo desde eventos pendiente.
- `docs/diagrama/generar_diagrama.py`: Triage = tipo + tres preguntas → ruta inicial (`:140-142`); transiciones triage→plantilla «hay plantilla», →revisión «complejo», →redacción «sin modelo»; plantilla→revisión «escala» («condiciones fuera de lo común», `:185`).

## Open Questions
- Origen de `solicitantes` después de derivar.
- Mapeo de hechos del Intake a `recibido`/`incompleto` en la ficha.
- Relación entre `subir_version` y `RepositorioDocumentos.subirVersion`; dónde vive la vigente.
- Qué datos indican plantilla, cambios de la contraparte o revisión especializada.
