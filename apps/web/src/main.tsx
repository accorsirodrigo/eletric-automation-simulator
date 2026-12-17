import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { HmiApp } from './hmi/HmiApp';
import './styles.css';
import './hmi/hmi.css';

// #hmi abre a janela de IHM (mesmo app, outra janela)
const isHmi = location.hash === '#hmi';

createRoot(document.getElementById('root')!).render(<StrictMode>{isHmi ? <HmiApp /> : <App />}</StrictMode>);
