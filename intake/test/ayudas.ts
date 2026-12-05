import type { MensajeEntrante } from '../src/tipos.ts';

let contador = 0;

export function mensaje(parcial: Partial<MensajeEntrante> = {}): MensajeEntrante {
  contador += 1;
  return {
    canal: 'correo',
    idOrigen: `msg-${contador}@empresa.test`,
    hiloOrigen: [],
    remitente: 'laura.gomez@empresa.test',
    recibidoEn: '2026-11-16T13:00:00.000Z',
    cuerpo: '',
    adjuntos: [],
    ...parcial,
  };
}
