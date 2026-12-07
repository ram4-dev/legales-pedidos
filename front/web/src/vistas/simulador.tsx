import * as React from 'react';
import { Inbox, MessageSquare, Send } from 'lucide-react';
import { pedir } from '@/api.ts';
import { BotonAccion, Campo, Encabezado, Fecha, SelectNativo, esObjeto } from '@/components/comunes.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { mostrarMensaje } from '@/mensaje.ts';
import { CANALES, textoError, textoStatus } from '@/textos.ts';

interface Enviado { readonly mensaje: string; readonly canal: string; readonly pedidoId: string; readonly en: string }
interface ArchivoDemo { readonly archivo: string; readonly canal: string }

// Formulario del simulador: canal, asunto (correo), cuerpo y «Responder a» solo con mensajes propios.
export function VistaSimulador(): React.ReactElement {
  const [canal, setCanal] = React.useState('chat');
  const [asunto, setAsunto] = React.useState('');
  const [cuerpo, setCuerpo] = React.useState('');
  const [responde, setResponde] = React.useState('');
  const [resultado, setResultado] = React.useState('');
  const [enviados, setEnviados] = React.useState<readonly Enviado[]>([]);
  const [archivos, setArchivos] = React.useState<readonly ArchivoDemo[]>([]);
  const [archivo, setArchivo] = React.useState('');
  const [demoResultado, setDemoResultado] = React.useState('');

  const cargarEnviados = React.useCallback(async (): Promise<void> => {
    const r = await pedir('GET', '/api/simulador/enviados');
    if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    const lista = r.cuerpo as Enviado[];
    setEnviados(lista);
    setResponde((elegido) => (lista.some((e) => e.mensaje === elegido) ? elegido : ''));
  }, []);

  React.useEffect(() => {
    void cargarEnviados();
    void (async () => {
      const r = await pedir('GET', '/api/simulador/demo');
      if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
      const lista = r.cuerpo as ArchivoDemo[];
      setArchivos(lista);
      setArchivo(lista[0]?.archivo ?? '');
    })();
  }, [cargarEnviados]);

  async function enviar(): Promise<void> {
    mostrarMensaje('');
    const datos: Record<string, string> = { canal, cuerpo };
    if (canal === 'correo' && asunto !== '') datos['asunto'] = asunto;
    if (responde !== '') datos['respondeA'] = responde;
    const r = await pedir('POST', '/api/simulador/mensajes', datos);
    if (r.status === 200 && esObjeto(r.cuerpo)) {
      setResultado(`Pedido ${String(r.cuerpo['pedidoId'])} (mensaje ${String(r.cuerpo['mensaje'])})`);
      setCuerpo('');
      await cargarEnviados();
      return;
    }
    const clave = esObjeto(r.cuerpo) ? r.cuerpo['error'] : undefined;
    setResultado('');
    mostrarMensaje(r.status === 400 && typeof clave === 'string' ? textoError(clave) : textoStatus(r.status), true);
  }

  // Bandeja de demo: los mensajes conservan su remitente original, no la identidad elegida.
  async function enviarDemo(nombre?: string): Promise<void> {
    mostrarMensaje('');
    const r = await pedir('POST', '/api/simulador/demo', nombre === undefined ? {} : { archivo: nombre });
    if (r.status !== 200 || !esObjeto(r.cuerpo)) { setDemoResultado(''); mostrarMensaje(textoStatus(r.status), true); return; }
    const { procesados, repetidos, errores } = r.cuerpo as { procesados: number; repetidos: number; errores: number };
    setDemoResultado(nombre !== undefined && procesados === 0 && repetidos === 1 && errores === 0
      ? 'Ya procesado'
      : `${procesados} procesados, ${repetidos} repetidos, ${errores} ${errores === 1 ? 'error de lectura' : 'errores de lectura'}`);
    await cargarEnviados();
  }

  return (
    <section data-testid="vista-simulador" className="grid gap-6">
      <Encabezado titulo="Simulador" descripcion="Mandá un mensaje como si llegara por correo o por chat a Legales." />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Send className="text-muted-foreground size-4" aria-hidden="true" />Nuevo mensaje</CardTitle>
            <CardDescription>Llega al Intake real: lo clasifica, valida y le asigna un ID.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="sim-canal" etiqueta="Canal">
                <SelectNativo id="sim-canal" data-testid="sim-canal" value={canal} onChange={(e) => { setCanal(e.target.value); }}>
                  <option value="chat">Chat</option>
                  <option value="correo">Correo</option>
                </SelectNativo>
              </Campo>
              <Campo id="sim-responde-a" etiqueta="Responder a" ayuda="Para sumar datos a un pedido que ya mandaste.">
                <SelectNativo id="sim-responde-a" data-testid="sim-responde-a" value={responde} onChange={(e) => { setResponde(e.target.value); }}>
                  <option value="">Mensaje nuevo</option>
                  {enviados.map((e) => <option key={e.mensaje} value={e.mensaje}>{`${e.mensaje} · ${e.pedidoId}`}</option>)}
                </SelectNativo>
              </Campo>
            </div>
            <Campo id="sim-asunto" etiqueta="Asunto (solo correo)" className={canal === 'correo' ? '' : 'hidden'}>
              <Input id="sim-asunto" data-testid="sim-asunto" maxLength={200} value={asunto} onChange={(e) => { setAsunto(e.target.value); }} />
            </Campo>
            <Campo id="sim-cuerpo" etiqueta="Mensaje" ayuda="⌘ o Ctrl + Enter para enviar.">
              <Textarea id="sim-cuerpo" data-testid="sim-cuerpo" rows={4} placeholder="Ej.: necesito un NDA con Empresa SA para un proyecto nuevo…" value={cuerpo} onChange={(e) => { setCuerpo(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); document.querySelector<HTMLButtonElement>('[data-testid="sim-enviar"]')?.click(); } }} />
            </Campo>
            <div className="flex flex-wrap items-center gap-3">
              <BotonAccion data-testid="sim-enviar" alClic={enviar}><Send aria-hidden="true" />Enviar mensaje</BotonAccion>
              <p data-testid="sim-resultado" className="text-sm font-medium">{resultado}</p>
            </div>
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><MessageSquare className="text-muted-foreground size-4" aria-hidden="true" />Enviados</CardTitle>
              <CardDescription>Tus mensajes y el pedido al que quedaron asociados.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul data-testid="sim-enviados" className="grid gap-2">
                {enviados.length === 0 ? <li className="text-muted-foreground text-sm">Todavía no mandaste mensajes</li> : null}
                {enviados.map((e) => (
                  <li key={e.mensaje} data-testid="enviado" className="bg-muted/50 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl px-3 py-2 text-sm">
                    <span className="font-mono font-medium">{e.pedidoId}</span>
                    <span className="text-muted-foreground">{`${e.mensaje} · ${CANALES[e.canal] ?? e.canal} · `}<Fecha iso={e.en} /></span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Inbox className="text-muted-foreground size-4" aria-hidden="true" />Bandeja de demo</CardTitle>
              <CardDescription>Cada mensaje conserva su remitente original.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <Campo id="demo-archivo" etiqueta="Archivo">
                <SelectNativo id="demo-archivo" data-testid="demo-archivo" value={archivo} onChange={(e) => { setArchivo(e.target.value); }}>
                  {archivos.map((a) => <option key={a.archivo} value={a.archivo}>{`${a.archivo} · ${CANALES[a.canal] ?? a.canal}`}</option>)}
                </SelectNativo>
              </Campo>
              <div className="flex flex-wrap gap-2">
                <BotonAccion variant="secondary" data-testid="demo-enviar" alClic={() => enviarDemo(archivo)}>Mandar archivo</BotonAccion>
                <BotonAccion variant="outline" data-testid="demo-cargar-todo" alClic={() => enviarDemo()}>Cargar todo</BotonAccion>
              </div>
              <p data-testid="demo-resultado" className="text-muted-foreground text-sm">{demoResultado}</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </section>
  );
}
