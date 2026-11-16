import React from 'react';
import { createRoot } from 'react-dom/client';

import { AuthGate } from '@/auth/auth-gate';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Não foi encontrado o elemento raiz da aplicação.');
}

createRoot(rootElement).render(
  <React.StrictMode>
    <AuthGate />
  </React.StrictMode>,
);
