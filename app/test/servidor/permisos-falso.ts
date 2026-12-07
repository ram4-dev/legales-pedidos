import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CAMPOS_VISIBLES, RUTA_ACCESO, RUTA_VISIBLES } from '../../src/contrato/index.ts';

export type ModoPermisos = 'vacio' | 'clave_de_mas' | 'id_ajeno' | 'basura' | 'error500';
export interface PermisosFalso { readonly url: string; readonly recibidos: readonly unknown[]; cerrar(): Promise<void> }

const responder = (res: ServerResponse, status: number, texto: string): void => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(texto);
};

function fichasPedidas(c: unknown): string[] {
  const fichas = (c as { fichas?: unknown } | null)?.fichas;
  return Array.isArray(fichas) ? fichas.map((f) => String((f as { id?: unknown }).id)) : [];
}

// Una API de permisos falsa, sin firma: guarda el JSON de cada cuerpo y responde según el modo.
export async function levantarPermisosFalso(modo: ModoPermisos): Promise<PermisosFalso> {
  const recibidos: unknown[] = [];
  const server = createServer((req, res) => {
    const trozos: Buffer[] = [];
    req.on('data', (t: Buffer) => trozos.push(t));
    req.on('end', () => {
      let cuerpo: unknown;
      try { cuerpo = JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch { cuerpo = undefined; }
      recibidos.push(cuerpo);
      if (modo === 'error500') { responder(res, 500, '{}'); return; }
      if (modo === 'basura') { responder(res, 200, 'no es json'); return; }
      if (req.url === RUTA_VISIBLES) {
        const ids = fichasPedidas(cuerpo);
        // Con un solicitante la respuesta es la de un solicitante: si app la aceptara, «mis pedidos» no daría [].
        const rol = (cuerpo as { usuario?: unknown } | null)?.usuario === 'laura' ? 'solicitante' : 'legales_responsable';
        const decision = (id: string): Record<string, unknown> => ({ id, rol, campos: [...CAMPOS_VISIBLES] });
        const visibles = modo === 'vacio' ? []
          : modo === 'clave_de_mas' ? ids.map((id) => ({ ...decision(id), estado: 'x' }))
            : [...ids.map(decision), decision('P-9999')];
        responder(res, 200, JSON.stringify({ clase: 'ok', visibles }));
        return;
      }
      if (req.url === RUTA_ACCESO) {
        responder(res, 200, modo === 'vacio' ? '{"clase":"denegado"}' : modo === 'clave_de_mas' ? '{"clase":"permitido","extra":1}' : '{"clase":"si"}');
        return;
      }
      responder(res, 404, '{}');
    });
  });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    recibidos,
    cerrar: () => new Promise<void>((r) => { server.close(() => { r(); }); server.closeAllConnections(); }),
  };
}
