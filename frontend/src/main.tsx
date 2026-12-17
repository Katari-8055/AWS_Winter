import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App.jsx';
import { AuthProvider } from './auth/AuthContext.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { ToastProvider } from './components/ToastProvider.jsx';
import { makeQueryClient } from './api/queryClient.js';
import { initI18n, storedLanguage } from './i18n/index.js';
import './index.css';

const container = document.getElementById('root');
if (!container) throw new Error('#root not found');

const queryClient = makeQueryClient();

// Awaited before the first render: a flash of English before Hindi arrives
// would be worse than a few more milliseconds on a blank page.
await initI18n(storedLanguage());

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
