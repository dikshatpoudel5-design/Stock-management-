import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import AuthGate from './AuthGate.jsx';
import { DataProvider } from './state/data.jsx';
import { ToastProvider } from './state/toast.jsx';
import { ConfirmProvider } from './components/ui.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ToastProvider>
      <DataProvider>
        <ConfirmProvider>
          <AuthGate />
        </ConfirmProvider>
      </DataProvider>
    </ToastProvider>
  </StrictMode>
);
