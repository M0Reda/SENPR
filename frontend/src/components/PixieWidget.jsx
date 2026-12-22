import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import authService from '../services/authService';
import pixieService from '../services/pixieService';
import api from '../services/api';

const INITIAL_GREETING = {
  sender: 'bot',
  text: 'Hello! I am Pixie, your academic advising assistant. Ask me about your GPA, standing, remaining credits, schedule, current marks, next term plan, or advisor — or escalate special requests directly to your advisor.'
};

const detectEscalation = (question) => {
  const q = question.toLowerCase();
  if (q.includes('medical') || q.includes('excuse') || q.includes('forced withdrawal') || q.includes('dismiss')) {
    return { intentCategory: 'Medical / Urgent Excuse', message: question, priority: 'Urgent' };
  }
  if (
    q.includes('overload') ||
    q.includes('appeal') ||
    q.includes('grade change') ||
    q.includes('re-check') ||
    q.includes('recheck') ||
    q.includes('credit transfer') ||
    q.includes('withdraw') ||
    q.includes('exception')
  ) {
    const cat = q.includes('overload')
      ? 'Overload Permission'
      : q.includes('transfer')
      ? 'Credit Transfer'
      : q.includes('withdraw')
      ? 'Course Withdrawal'
      : 'Mark Review / Grade Appeal';
    return { intentCategory: cat, message: question, priority: 'High' };
  }
  return null;
};

export default function PixieWidget() {
  const location = useLocation();
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [messages, setMessages] = useState([INITIAL_GREETING]);
  const [pendingEscalation, setPendingEscalation] = useState(null);
  const [escalating, setEscalating] = useState(false);
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (chatOpen && chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, chatOpen, pendingEscalation]);

  const isAuthPage = location.pathname === '/login' || location.pathname === '/register';
  if (isAuthPage || !authService.isAuthenticated()) return null;

  const user = authService.getUser();
  if (user?.role !== 'Student') return null;

  const sendMessage = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || chatBusy) return;
    setChatInput('');

    if (trimmed.toLowerCase() === 'my tickets' || trimmed.toLowerCase() === 'my advising tickets') {
      setMessages((prev) => [...prev, { sender: 'user', text: trimmed }]);
      setChatBusy(true);
      try {
        const res = await api.get('/advisor/tickets');
        const list = res.data || [];
        if (list.length === 0) {
          setMessages((prev) => [...prev, { sender: 'bot', text: 'You have no submitted advising tickets yet.' }]);
        } else {
          const lines = list.slice(0, 5).map((t) => {
            const st = t.status === 'Resolved' ? 'Approved' : t.status === 'Closed' ? 'Disagreed' : 'Pending Review';
            return `• [${t.ticketId}] ${t.intentCategory} (${t.priority}) — ${st}${t.decisionNote ? `\n  Advisor: ${t.decisionNote}` : ''}`;
          });
          setMessages((prev) => [...prev, { sender: 'bot', text: `Your recent advising tickets:\n${lines.join('\n')}` }]);
        }
      } catch {
        setMessages((prev) => [...prev, { sender: 'bot', text: 'Could not load your advising tickets right now.' }]);
      } finally {
        setChatBusy(false);
      }
      return;
    }

    const escalationCandidate = detectEscalation(trimmed);
    setChatBusy(true);
    setMessages((prev) => [
      ...prev,
      { sender: 'user', text: trimmed },
      { sender: 'bot', text: 'Pixie is thinking…', pending: true }
    ]);
    let reply;
    let allowFallbackEscalation = false;
    try {
      reply = await pixieService.ask(trimmed);
    } catch (err) {
      reply = err.message;
      allowFallbackEscalation = true;
    }
    setPendingEscalation(
      escalationCandidate ||
        (allowFallbackEscalation ? { intentCategory: 'General Advising Request', message: trimmed, priority: 'Normal' } : null)
    );
    setMessages((prev) => [...prev.filter((m) => !m.pending), { sender: 'bot', text: reply }]);
    setChatBusy(false);
  };

  const handleEscalateToAdvisor = async () => {
    if (!pendingEscalation) return;
    try {
      setEscalating(true);
      const res = await api.post('/advisor/tickets', pendingEscalation);
      const t = res.data;
      setPendingEscalation(null);
      setMessages((prev) => [
        ...prev,
        {
          sender: 'bot',
          text: `Ticket ${t.ticketId} (${t.priority}) has been sent to your academic advisor! Click "My tickets" anytime to check their decision.`
        }
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { sender: 'bot', text: err.response?.data?.message || 'Failed to submit ticket to advisor.' }
      ]);
    } finally {
      setEscalating(false);
    }
  };

  const clearChat = async () => {
    if (chatBusy) return;
    await pixieService.clear();
    setPendingEscalation(null);
    setMessages([INITIAL_GREETING]);
  };

  const handleChatSubmit = (e) => {
    e.preventDefault();
    sendMessage(chatInput);
  };

  return (
    <>
      {chatOpen && (
        <div className="educhat-floating-panel">
          <div className="educhat-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <img src="/pixi.jpg" alt="Pixie" className="pixi-header-avatar" />
              <div>
                <div style={{ fontWeight: '700', fontSize: '1.05rem' }}>Pixie</div>
                <div style={{ fontSize: '0.78rem', opacity: 0.85 }}>
                  Academic Advisor · {user.id}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <button
                type="button"
                onClick={clearChat}
                disabled={chatBusy}
                style={{
                  background: 'rgba(255,255,255,0.16)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '999px',
                  padding: '0.25rem 0.6rem',
                  cursor: 'pointer',
                  fontWeight: '600',
                  fontSize: '0.76rem'
                }}
                aria-label="Clear chat"
                title="Clear conversation"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                style={{
                  background: 'rgba(255,255,255,0.16)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '50%',
                  width: '30px',
                  height: '30px',
                  cursor: 'pointer',
                  fontWeight: '700',
                  fontSize: '1rem'
                }}
                aria-label="Close Pixie"
              >
                ×
              </button>
            </div>
          </div>

          <div className="educhat-messages">
            {messages.map((msg, idx) => (
              <div key={idx} className={`educhat-bubble ${msg.sender}`} style={{ whiteSpace: 'pre-wrap' }}>
                {msg.text}
              </div>
            ))}
            {pendingEscalation && (
              <div style={{ alignSelf: 'flex-start', marginTop: '0.25rem' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: '0.45rem 0.95rem', fontSize: '0.84rem', background: '#d97706' }}
                  disabled={escalating}
                  onClick={handleEscalateToAdvisor}
                >
                  {escalating ? 'Sending Ticket...' : `Escalate to Advisor (${pendingEscalation.priority})`}
                </button>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="educhat-chips">
            {[
              'What is my GPA?',
              'Credits left?',
              'Plan next term schedule',
              'Current marks',
              'Request overload permission',
              'My tickets'
            ].map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="educhat-chip"
                onClick={() => sendMessage(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>

          <form className="educhat-input-bar" onSubmit={handleChatSubmit}>
            <input
              type="text"
              className="form-control"
              placeholder="Ask Pixie..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              style={{ padding: '0.55rem 0.8rem', fontSize: '0.92rem' }}
            />
            <button type="submit" className="btn btn-primary" style={{ padding: '0.55rem 1.1rem' }} disabled={chatBusy}>
              {chatBusy ? '…' : 'Send'}
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        className="educhat-fab"
        onClick={() => setChatOpen((prev) => !prev)}
        aria-label="Open Pixie"
        title="Chat with Pixie"
      >
        <img src="/pixi.jpg" alt="Pixie" className="pixi-fab-img" />
      </button>
    </>
  );
}
