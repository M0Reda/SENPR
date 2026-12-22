import { useEffect, useState } from 'react';
import { subscribeToasts } from '../services/toast';

const ICONS = { success: '✓', error: '!', info: 'i' };

const ToastContainer = () => {
  const [items, setItems] = useState([]);

  useEffect(() => subscribeToasts((item) => {
    setItems((prev) => [...prev.slice(-3), item]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== item.id)), item.duration);
  }), []);

  const dismiss = (id) => setItems((prev) => prev.filter((t) => t.id !== id));

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          <span className="toast-icon">{ICONS[t.type]}</span>
          <span className="toast-message">{t.message}</span>
          <button type="button" className="toast-close" onClick={() => dismiss(t.id)} aria-label="Dismiss">×</button>
        </div>
      ))}
    </div>
  );
};

export default ToastContainer;
