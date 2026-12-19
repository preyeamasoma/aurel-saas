import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import App from './App.jsx';
import { UIProvider } from './components/ui.jsx';
import './styles/tokens.css';
import './styles/base.css';

try { document.documentElement.dataset.theme = localStorage.getItem('theme') || 'dark'; } catch { /* storage blocked */ }
createRoot(document.getElementById('root')).render(<BrowserRouter><UIProvider><App /></UIProvider></BrowserRouter>);
