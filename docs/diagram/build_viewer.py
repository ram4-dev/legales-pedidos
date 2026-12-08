"""Builds an editable HTML viewer (Excalidraw) from the .excalidraw file.

Usage:
    python3 build_viewer.py legal-requests-flow.excalidraw legal-requests-flow.html

The viewer runs locally in the browser; it only downloads the Excalidraw library
from a CDN. Changes are saved in the browser (localStorage) and are discarded
automatically when the diagram changes.
"""
import hashlib
import sys

TEMPLATE = r"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Legal · Request flow</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body,#app{margin:0;height:100%;width:100%}</style>
<script>window.EXCALIDRAW_ASSET_PATH="https://cdn.jsdelivr.net/npm/@excalidraw/excalidraw@0.17.6/dist/";</script>
<script src="https://cdn.jsdelivr.net/npm/react@18.2.0/umd/react.production.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/react-dom@18.2.0/umd/react-dom.production.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@excalidraw/excalidraw@0.17.6/dist/excalidraw.production.min.js"></script>
</head><body><div id="app"></div><script>
const SCENE=__SCENE__;
const KEY="legal-requests-flow-__HASH__";
let saved=null;try{saved=JSON.parse(localStorage.getItem(KEY)||"null")}catch(e){}
const init=saved||SCENE;
let t;
function onChange(elements,appState,files){clearTimeout(t);t=setTimeout(()=>{try{localStorage.setItem(KEY,JSON.stringify({elements,appState:{viewBackgroundColor:appState.viewBackgroundColor},files}))}catch(e){}},500)}
const App=()=>React.createElement(ExcalidrawLib.Excalidraw,{
  initialData:{elements:init.elements,appState:{...init.appState,viewBackgroundColor:"#ffffff"},files:init.files||{}},
  langCode:"en",onChange,
  excalidrawAPI:(api)=>{setTimeout(()=>api.scrollToContent(undefined,{fitToViewport:true,viewportZoomFactor:0.95}),300)}});
ReactDOM.createRoot(document.getElementById("app")).render(React.createElement(App));
</script></body></html>"""

scene = open(sys.argv[1], encoding="utf-8").read()
fingerprint = hashlib.sha1(scene.encode()).hexdigest()[:10]
html = TEMPLATE.replace("__SCENE__", scene).replace("__HASH__", fingerprint)
open(sys.argv[2], "w", encoding="utf-8").write(html)
print("viewer written:", sys.argv[2])
