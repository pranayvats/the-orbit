import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const legacyLink = document.getElementById('legacy-link');
if (legacyLink) legacyLink.hidden = true;
createRoot(document.getElementById('root')!).render(<App />);
