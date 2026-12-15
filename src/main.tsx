import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Enforce non-zoomable UI across mobile WebView and desktop browsers
if (typeof window !== 'undefined') {
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    },
    { passive: false }
  );
  window.addEventListener('gesturestart', (e) => e.preventDefault());
  window.addEventListener('gesturechange', (e) => e.preventDefault());
  window.addEventListener('gestureend', (e) => e.preventDefault());
}

createRoot(document.getElementById('root')!).render(<App />);
