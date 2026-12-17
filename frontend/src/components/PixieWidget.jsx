import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import authService from '../services/authService';
import pixieService from '../services/pixieService';

const INITIAL_GREETING = {
  sender: 'bot',
  text: 'Hello! I am Pixie, your academic advising assistant. Ask me about your GPA, standing, remaining credits, schedule, current marks, next term plan, or advisor.'
};

export default function PixieWidget() {
  const location = useLocation();
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [messages, setMessages] = useState([INITIAL_GREETING]);
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (chatOpen && chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, chatOpen]);

  const isAuthPage = location.pathname === '/login' || location.pathname === '/register';
  if (isAuthPage || !authService.isAuthenticated()) return null;

  const user = authService.getUser();
  if (user?.role !== 'Student') return null;

  const sendMessage = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || chatBusy) return;
    setChatInput('');
    setChatBusy(true);
    setMessages((prev) => [
      ...prev,
      { sender: 'user', text: trimmed },
      { sender: 'bot', text: 'Pixie is thinking…', pending: true }
    ]);
    let reply;
    try {
      reply = await pixieService.ask(trimmed);
    } catch (err) {
      reply = err.message;
    }
    setMessages((prev) => [...prev.filter((m) => !m.pending), { sender: 'bot', text: reply }]);
    setChatBusy(false);
  };

  const clearChat = async () => {
    if (chatBusy) return;
    await pixieService.clear();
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
            <div ref={chatEndRef} />
          </div>

          <div className="educhat-chips">
            {[
              'What is my GPA?',
              'Credits left?',
              'Plan next term schedule',
              'Current marks',
              'My advisor'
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
