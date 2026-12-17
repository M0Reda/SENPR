import { useState } from 'react';
import Cookies from 'js-cookie';
import authService from '../services/authService';

const CHATBOT_URL = import.meta.env.VITE_CHATBOT_URL || 'http://localhost:7860';
const ADVISOR_URL = import.meta.env.VITE_ADVISOR_URL || 'http://localhost:7861';

/**
 * Floating advisor inbox: advisors get the schedule-ticket inbox (students use
 * Pixie on their dashboard, which is powered by EduBot). The logged-in JWT is
 * passed to the Gradio app, which verifies it -- identity never comes from user input.
 */
export default function AssistantWidget() {
  const [open, setOpen] = useState(false);
  if (!authService.isAuthenticated()) return null;

  const user = authService.getUser();
  const isStudent = false; // students use Pixie (StudentDashboard)
  const isAdvisor = user?.role === 'Advisor';
  if (!isStudent && !isAdvisor) return null;

  const base = isStudent ? CHATBOT_URL : ADVISOR_URL;
  const title = isStudent ? 'EduBot Advisor' : 'Schedule Tickets';
  const src = `${base}/?token=${encodeURIComponent(Cookies.get('token'))}`;

  return (
    <>
      {open && (
        <div style={{
          position: 'fixed', right: 24, bottom: 92, width: 420, height: 640, maxHeight: '80vh',
          background: '#0d0d0d', border: '1px solid #2a2a4a', borderRadius: 14, overflow: 'hidden',
          boxShadow: '0 12px 48px rgba(0,0,0,.45)', zIndex: 2000, display: 'flex', flexDirection: 'column',
        }}>
          <div style={{ padding: '10px 14px', color: '#fff', background: '#1a237e', fontWeight: 600,
                        display: 'flex', justifyContent: 'space-between' }}>
            <span>{title}</span>
            <button onClick={() => setOpen(false)} aria-label="Close"
                    style={{ background: 'none', border: 0, color: '#fff', cursor: 'pointer', fontSize: 18 }}>×</button>
          </div>
          <iframe title={title} src={src} style={{ flex: 1, border: 0, width: '100%' }} />
        </div>
      )}
      <button onClick={() => setOpen(!open)} aria-label={title} title={title}
              style={{ position: 'fixed', right: 24, bottom: 24, width: 58, height: 58, borderRadius: '50%',
                       border: 0, cursor: 'pointer', fontSize: 26, color: '#fff', zIndex: 2001,
                       background: 'linear-gradient(135deg,#1a237e,#006064)',
                       boxShadow: '0 6px 20px rgba(0,0,0,.4)' }}>
        {isStudent ? '🎓' : '📋'}
      </button>
    </>
  );
}
