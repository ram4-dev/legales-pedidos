import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { setNonce } from 'get-nonce';
import '@/styles.css';
import { App } from '@/app.tsx';

// The styles dialogs inject carry the nonce the server put in this page's CSP.
const nonce = document.querySelector('meta[name="csp-nonce"]')?.getAttribute('content');
if (nonce !== null && nonce !== undefined && nonce !== '' && nonce !== '__NONCE__') setNonce(nonce);

const root = document.getElementById('root');
if (root !== null) createRoot(root).render(<StrictMode><App /></StrictMode>);
