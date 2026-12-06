import type { ClienteGmail, MensajeRaw, PaginaHistorial } from '../src/fuentes/gmail.ts';
import { HistorialVencido } from '../src/fuentes/gmail.ts';

interface Guardado { id: string; labelIds: string[]; raw: string; borrado: boolean }

// Buzón en memoria con la semántica de Gmail que usa sincronizar (05 §9.1).
export class BuzonFalso implements ClienteGmail {
  porPagina = 100;
  minimoValido = 0;                              // historial(desde) con Number(desde) < minimoValido lanza HistorialVencido
  fallarEn: string | null = null;                // mensajeRaw(fallarEn) lanza this.error()
  error: () => Error = () => new Error('fallo de prueba');
  llamadas: string[] = [];                       // 'profile' | `history ${desde} ${pagina ?? '-'}` | `list ${cota}` | `get ${id}`
  #historyId = 1000;
  #registros: { hid: number; id: string }[] = [];
  #mensajes = new Map<string, Guardado>();       // en orden de llegada

  agregar(id: string, contenido: Uint8Array | string, labelIds: string[] = ['INBOX'], o: { padding?: boolean } = {}): void {
    if (this.#mensajes.has(id)) throw new Error(`id repetido en el buzón: ${id}`);
    const bytes = Buffer.from(contenido);
    const raw = o.padding === true
      ? bytes.toString('base64').replaceAll('+', '-').replaceAll('/', '_')
      : bytes.toString('base64url');
    this.#mensajes.set(id, { id, labelIds: [...labelIds], raw, borrado: false });
    this.#registrar(id);
  }

  etiquetar(id: string, labelIds: string[]): void {
    const m = this.#mensajes.get(id);
    if (m === undefined) throw new Error(`id inexistente en el buzón: ${id}`);
    m.labelIds = [...labelIds];
    this.#registrar(id);
  }

  borrar(id: string): void {
    const m = this.#mensajes.get(id);
    if (m === undefined) throw new Error(`id inexistente en el buzón: ${id}`);
    m.borrado = true;
  }

  #registrar(id: string): void {
    this.#historyId += 1;
    this.#registros.push({ hid: this.#historyId, id });
  }

  async historyIdActual(): Promise<string> {
    this.llamadas.push('profile');
    return String(this.#historyId);
  }

  async historial(desde: string, pagina?: string): Promise<PaginaHistorial> {
    this.llamadas.push(`history ${desde} ${pagina ?? '-'}`);
    if (Number(desde) < this.minimoValido) throw new HistorialVencido();
    const nuevos = this.#registros.filter((r) => r.hid > Number(desde));
    const i = Number(pagina ?? 0);
    const fin = i + this.porPagina;
    return {
      ids: nuevos.slice(i, fin).map((r) => r.id),
      historyId: String(this.#historyId),
      ...(fin < nuevos.length ? { siguiente: String(fin) } : {}),
    };
  }

  async recientes(cota: number): Promise<{ ids: string[]; hayMas: boolean }> {
    this.llamadas.push(`list ${cota}`);
    const todos = [...this.#mensajes.values()].filter((m) => !m.borrado && m.labelIds.includes('INBOX')).reverse();
    return { ids: todos.slice(0, cota).map((m) => m.id), hayMas: todos.length > cota };
  }

  async mensajeRaw(id: string): Promise<MensajeRaw | null> {
    this.llamadas.push(`get ${id}`);
    if (id === this.fallarEn) throw this.error();
    const m = this.#mensajes.get(id);
    return m === undefined || m.borrado ? null : { id: m.id, labelIds: [...m.labelIds], raw: m.raw };
  }
}
