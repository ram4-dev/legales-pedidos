import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('#33: app/README.md documenta el servicio app: rutas internas, variables, líneas fijas y dónde corre recibir', () => {
  const md = leer('../../README.md');
  for (const s of [
    '## Servicio app (`src/servidor/`)', 'enSerie', '/interno/pedidos/{id}/ficha', '/interno/pedidos/{id}/detalle', '{"clase":"no_existe"}', 'x-firma-servicio',
    'fuenteHechosHttp', 'FuenteHechos<HechoPermisos>', 'PUERTO', '8023', 'URL_PERMISOS', 'http://127.0.0.1:8022', 'SECRETO_SERVICIOS',
    'app: PUERTO inválido', 'app: URL_PERMISOS inválida', 'app: falta SECRETO_SERVICIOS', 'app: SECRETO_SERVICIOS inválido', 'app: error inesperado',
    'app escuchando en http://127.0.0.1:<puerto>', '127.0.0.1', 'camposVisibles', 'rolSobre', 'npm run recibir', 'un solo escritor',
  ]) assert.ok(md.includes(s), `falta «${s}»`);
});

test('#33: el README del Intake y decisiones.md dicen que recibir y app nunca escriben la misma base', () => {
  const intake = leer('../../src/intake/README.md');
  for (const s of ['app/src/servidor/', ':memory:', '--base', 'único escritor']) assert.ok(intake.includes(s), `Intake: falta «${s}»`);
  const decisiones = leer('../../../docs/decisiones.md');
  for (const s of ['**Un solo escritor por base del Intake.**', '**El front es solo interfaz y proxy.**', 'Ya no va embebida en el front', 'app/src/servidor/']) {
    assert.ok(decisiones.includes(s), `decisiones: falta «${s}»`);
  }
});

test('#33: las D3 y D7 de #24 quedan marcadas como reemplazadas', () => {
  const md = leer('../../../.humanlayer/tasks/issue-24-front-servidor-local/03-design-discussion-front-servidor-local.md');
  for (const d of ['D3', 'D7']) {
    const linea = md.split('\n').find((l) => l.startsWith(`- **${d} ·`));
    assert.ok(linea?.includes('*Reemplazada por #33'), `${d} no está marcada`);
  }
});
