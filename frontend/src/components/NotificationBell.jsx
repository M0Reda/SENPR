import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../services/api';

const timeAgo = (iso) => {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

const NotificationBell = () => {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ unreadCount: 0, items: [] });
  const ref = useRef(null);

  const load = useCallback(() => {
    api.get('/notifications', { params: { take: 15 } })
      .then((res) => setData(res.data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60000); // poll once a minute
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const markRead = async (n) => {
    if (n.isRead) return;
    await api.put(`/notifications/${n.id}/read`).catch(() => {});
    load();
  };

  const markAll = async () => {
    await api.put('/notifications/read-all').catch(() => {});
    load();
  };

  return (
    <div className="notif-wrapper" ref={ref}>
      <button
        type="button"
        className="notif-bell-btn"
        onClick={() => { setOpen((v) => !v); if (!open) load(); }}
        aria-label={`Notifications (${data.unreadCount} unread)`}
        title="Notifications"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {data.unreadCount > 0 && <span className="notif-badge">{data.unreadCount > 9 ? '9+' : data.unreadCount}</span>}
      </button>

      {open && (
        <div className="notif-dropdown">
          <div className="notif-header">
            <span>Notifications</span>
            {data.unreadCount > 0 && (
              <button type="button" className="notif-link" onClick={markAll}>Mark all as read</button>
            )}
          </div>
          {data.items.length === 0 ? (
            <div className="notif-empty">You're all caught up.</div>
          ) : (
            <ul className="notif-list">
              {data.items.map((n) => (
                <li key={n.id} className={n.isRead ? '' : 'unread'} onClick={() => markRead(n)}>
                  <div className="notif-title">
                    <span className={`notif-cat notif-cat-${(n.category || 'general').toLowerCase()}`}>{n.category}</span>
                    {n.title}
                  </div>
                  <div className="notif-msg">{n.message}</div>
                  <div className="notif-time">{timeAgo(n.createdAt)}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
