import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { loadHanmoFont } from './fonts.js';
import './style.css';

loadHanmoFont();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
