"""Arma un visor HTML editable (Excalidraw) a partir del archivo .excalidraw.

Uso:
    python3 construir_visor.py legales-circuito.excalidraw legales-circuito.html

El visor corre local en el navegador; solo descarga la librería de Excalidraw
desde un CDN. Los cambios se guardan en el navegador (localStorage) y se
descartan solos cuando se regenera el diagrama.
"""
import hashlib
import sys

PLANTILLA = r"""<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>Legales · Circuito de pedidos</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body,#app{margin:0;height:100%;width:100%}</style>
<script>window.EXCALIDRAW_ASSET_PATH="https://cdn.jsdelivr.net/npm/@excalidraw/excalidraw@0.17.6/dist/";</script>
<script src="https://cdn.jsdelivr.net/npm/react@18.2.0/umd/react.production.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/react-dom@18.2.0/umd/react-dom.production.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@excalidraw/excalidraw@0.17.6/dist/excalidraw.production.min.js"></script>
</head><body><div id="app"></div><script>
const SCENE=__SCENE__;
const KEY="legales-circuito-__HASH__";
let saved=null;try{saved=JSON.parse(localStorage.getItem(KEY)||"null")}catch(e){}
const init=saved||SCENE;
let t;
function onChange(elements,appState,files){clearTimeout(t);t=setTimeout(()=>{try{localStorage.setItem(KEY,JSON.stringify({elements,appState:{viewBackgroundColor:appState.viewBackgroundColor},files}))}catch(e){}},500)}
const App=()=>React.createElement(ExcalidrawLib.Excalidraw,{
  initialData:{elements:init.elements,appState:{...init.appState,viewBackgroundColor:"#ffffff"},files:init.files||{}},
  langCode:"es-ES",onChange,
  excalidrawAPI:(api)=>{setTimeout(()=>api.scrollToContent(undefined,{fitToViewport:true,viewportZoomFactor:0.95}),300)}});
ReactDOM.createRoot(document.getElementById("app")).render(React.createElement(App));
</script></body></html>"""

escena = open(sys.argv[1], encoding="utf-8").read()
huella = hashlib.sha1(escena.encode()).hexdigest()[:10]
html = PLANTILLA.replace("__SCENE__", escena).replace("__HASH__", huella)
open(sys.argv[2], "w", encoding="utf-8").write(html)
print("visor generado:", sys.argv[2])
