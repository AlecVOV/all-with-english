import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// Font pixel tự host (@fontsource, không gọi CDN). VT323 tách latin / latin-ext /
// vietnamese theo unicode-range nên trình duyệt chỉ tải phần cần dùng; Press Start 2P
// chỉ nạp latin vì nó chỉ được dùng cho số và chữ ASCII (tokens.css).
import '@fontsource/vt323/400.css';
import '@fontsource/press-start-2p/latin-400.css';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
