import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AuthGate } from './components/AuthGate';
import { AuthProvider } from './lib/auth-context';
import './styles.css';
import './account.css';
import './evidence.css';
import './workspace.css';
import './settings.css';
import './route-map.css';
import './mobile.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <AuthGate>
        <App />
      </AuthGate>
    </AuthProvider>
  </StrictMode>,
);
