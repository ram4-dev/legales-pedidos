import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigAvisosInvalida, decodificarAviso, leerConfigAvisos, topicCompleto } from '../src/fuentes/gmail-avisos.ts';

const CUATRO = {
  GMAIL_PUBSUB_PROYECTO: 'proyecto-de-prueba',
  GMAIL_PUBSUB_TOPIC: 'topic-de-prueba',
  GMAIL_PUBSUB_SUSCRIPCION: 'suscripcion-de-prueba',
  GMAIL_PUBSUB_CREDENCIALES: '/x/pubsub.json',
};

function rechaza(env: NodeJS.ProcessEnv, mensaje: string): string {
  let texto = '';
  assert.throws(() => leerConfigAvisos(env), (err: unknown) => {
    assert.ok(err instanceof ConfigAvisosInvalida);
    texto = err.message;
    assert.equal(texto, mensaje);
    return true;
  });
  return texto;
}

test('CA-P13: leerConfigAvisos devuelve null sin variables, la config con las cuatro y lanza nombrando las que faltan o las inválidas', () => {
  assert.equal(leerConfigAvisos({}), null);
  assert.equal(leerConfigAvisos({
    GMAIL_PUBSUB_PROYECTO: '', GMAIL_PUBSUB_TOPIC: '', GMAIL_PUBSUB_SUSCRIPCION: '', GMAIL_PUBSUB_CREDENCIALES: '',
  }), null);

  const config = leerConfigAvisos(CUATRO);
  assert.deepEqual(config, {
    proyecto: 'proyecto-de-prueba', topic: 'topic-de-prueba', suscripcion: 'suscripcion-de-prueba', credenciales: '/x/pubsub.json',
  });
  assert.equal(topicCompleto(config!), 'projects/proyecto-de-prueba/topics/topic-de-prueba');

  rechaza({ GMAIL_PUBSUB_TOPIC: 'topic-de-prueba' },
    'Faltan variables de los avisos de Gmail (GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_SUSCRIPCION, GMAIL_PUBSUB_CREDENCIALES): definí las cuatro o ninguna.');
  rechaza({ ...CUATRO, GMAIL_PUBSUB_SUSCRIPCION: '' },
    'Faltan variables de los avisos de Gmail (GMAIL_PUBSUB_SUSCRIPCION): definí las cuatro o ninguna.');

  const invalida = 'La variable GMAIL_PUBSUB_TOPIC no es un nombre válido de Google Cloud.';
  assert.ok(!rechaza({ ...CUATRO, GMAIL_PUBSUB_TOPIC: 'a/b' }, invalida).includes('a/b'));
  rechaza({ ...CUATRO, GMAIL_PUBSUB_TOPIC: 'x'.repeat(256) }, invalida);
  assert.equal(leerConfigAvisos({ ...CUATRO, GMAIL_PUBSUB_TOPIC: 'x'.repeat(255) })?.topic, 'x'.repeat(255));

  // El proyecto inválido se informa antes que el topic inválido.
  rechaza({ ...CUATRO, GMAIL_PUBSUB_PROYECTO: 'mal proyecto', GMAIL_PUBSUB_TOPIC: 'a/b' },
    'La variable GMAIL_PUBSUB_PROYECTO no es un nombre válido de Google Cloud.');
  rechaza({ ...CUATRO, GMAIL_PUBSUB_SUSCRIPCION: 'a?b' },
    'La variable GMAIL_PUBSUB_SUSCRIPCION no es un nombre válido de Google Cloud.');
});

test('CA-P9: decodificarAviso lee base64 estándar y URL, acepta historyId texto o numérico y rechaza lo ilegible', () => {
  const codificar = (o: unknown, formato: 'base64' | 'base64url' = 'base64') => Buffer.from(JSON.stringify(o)).toString(formato);
  const base = { emailAddress: 'legales@empresa.test', historyId: '1013' };
  const esperado = { emailAddress: 'legales@empresa.test', historyId: '1013' };

  assert.deepEqual(decodificarAviso(codificar(base)), esperado);
  assert.deepEqual(decodificarAviso(codificar(base, 'base64url')), esperado);

  // Con relleno que fuerza los caracteres '+' y '/' del alfabeto estándar (y '-' y '_' del de URL).
  const relleno = { ...base, extra: '>>>???~~~' };
  assert.match(codificar(relleno), /[+/]/);
  assert.match(codificar(relleno, 'base64url'), /[-_]/);
  assert.deepEqual(decodificarAviso(codificar(relleno)), esperado);
  assert.deepEqual(decodificarAviso(codificar(relleno, 'base64url')), esperado);

  assert.deepEqual(decodificarAviso(codificar({ ...base, historyId: 1013 })), esperado);
  assert.deepEqual(decodificarAviso(codificar({ ...base, historyId: 0 })), { emailAddress: 'legales@empresa.test', historyId: '0' });

  const ilegibles: [string, string][] = [
    ['vacío', ''],
    ['no es base64 ni JSON', '!!!no-base64!!!'],
    ['arreglo', codificar([])],
    ['objeto vacío', codificar({})],
    ['sin historyId', codificar({ emailAddress: 'legales@empresa.test' })],
    ['sin emailAddress', codificar({ historyId: '1013' })],
    ['historyId no numérico', codificar({ ...base, historyId: 'abc' })],
    ['historyId negativo', codificar({ ...base, historyId: -1 })],
    ['historyId decimal', codificar({ ...base, historyId: 1.5 })],
    ['historyId demasiado largo', codificar({ ...base, historyId: '1'.repeat(21) })],
    ['emailAddress vacío', codificar({ ...base, emailAddress: '' })],
    ['emailAddress no es texto', codificar({ ...base, emailAddress: 7 })],
    ['JSON que no es objeto', codificar('hola')],
    ['null', codificar(null)],
  ];
  for (const [caso, data] of ilegibles) assert.equal(decodificarAviso(data), null, caso);
});
