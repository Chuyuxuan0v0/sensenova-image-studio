import React from 'react';
import { createRoot } from 'react-dom/client';

import '@fontsource-variable/lexend';
import '@fontsource-variable/noto-sans-sc';
import '@fontsource-variable/jetbrains-mono';
import '@xyflow/react/dist/style.css';
import './theme.css';

import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
