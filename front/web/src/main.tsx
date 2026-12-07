import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { setNonce } from 'get-nonce';
import '@/styles.css';
import { App } from '@/app.tsx';

// Los estilos que inyectan los diálogos llevan el nonce que el servidor puso en la CSP de esta página.
const nonce = document.querySelector('meta[name="csp-nonce"]')?.getAttribute('content');
if (nonce !== null && nonce !== undefined && nonce !== '' && nonce !== '__NONCE__') setNonce(nonce);

const raiz = document.getElementById('raiz');
if (raiz !== null) createRoot(raiz).render(<StrictMode><App /></StrictMode>);
