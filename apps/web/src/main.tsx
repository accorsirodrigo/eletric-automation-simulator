import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { HmiApp } from './hmi/HmiApp';
import { PlcWindowApp } from './plc/PlcWindowApp';
import './styles.css';
import './hmi/hmi.css';

// janelas auxiliares do mesmo app: #hmi (IHM) e #plc=<tag> (editor do CLP)
const hash = location.hash;
const plcTag = hash.startsWith('#plc=') ? decodeURIComponent(hash.slice(5)) : undefined;

createRoot(document.getElementById('root')!).render(
  <StrictMode>{hash === '#hmi' ? <HmiApp /> : plcTag ? <PlcWindowApp tag={plcTag} /> : <App />}</StrictMode>,
);
