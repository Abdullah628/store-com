import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App.jsx';
import { AuthProvider } from './hooks/useAuth.jsx';
import { CommandPaletteProvider } from './hooks/useCommandPalette.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { DialogProvider } from './components/Dialog.jsx';
import FaviconSwapper from './components/FaviconSwapper.jsx';
import { queryClient } from './api/queryClient.js';
import './index.css';

// PWA service-worker registration. Fire after window load so it doesn't
// compete with the initial bundle download. Failures are non-fatal —
// the app works fine without the SW; we just lose offline + push.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .catch((err) => console.warn('[sw] registration failed:', err));
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <DialogProvider>
            <AuthProvider>
              <FaviconSwapper />
              <CommandPaletteProvider>
                <App />
                <CommandPalette />
              </CommandPaletteProvider>
            </AuthProvider>
          </DialogProvider>
        </ToastProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
