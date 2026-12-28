import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Bot, X, Send, Sparkles, Maximize2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { useSmartPayTheme } from '../../hooks/useSmartPayTheme';

const QUICK_PROMPTS = [
  'How much did I spend this month?',
  'Show my last five transactions',
  'Which bills are due soon?',
  'Why did my last recharge fail?',
];

export default function FloatingAssistant() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        'Hi! I am SmartPay Assistant. Ask me about your simulated spending, recent transactions, due bills, or subscription renewals. (I never execute payments or ask for PINs/OTPs.)',
    },
  ]);
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();
  const { isPhoneUI } = useSmartPayTheme();

  if (location.pathname === '/assistant') {
    return null;
  }

  async function handleSend(text) {
    const query = (text ?? input).trim();
    if (!query || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: query }]);
    setLoading(true);
    try {
      const res = await api.post('/ai/chat', { message: query, conversationId });
      const { reply, conversationId: cid, mode } = res.data.data;
      setConversationId(cid);
      setMessages((prev) => [...prev, { role: 'assistant', content: reply, mode }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: err.response?.data?.message || 'Unable to reach SmartPay Assistant right now.' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={`fixed z-40 ${isPhoneUI ? 'bottom-20 right-3' : 'bottom-5 right-5'}`}>
      <AnimatePresence mode="wait">
        {open ? (
          <motion.div
            key="assistant-panel"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.94 }}
            transition={{ duration: reduced ? 0.08 : 0.2, ease: 'easeOut' }}
            className="sp-surface sp-popover flex h-[min(460px,calc(100dvh-7.5rem))] w-[min(350px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-[var(--sp-border)] shadow-2xl"
          >
            <div
              className="flex items-center justify-between px-4 py-3 text-white"
              style={{ background: 'var(--sp-hero-gradient)' }}
            >
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5" />
                <div>
                  <p className="text-sm font-bold">SmartPay Assistant</p>
                  <p className="text-[10px] opacity-90">AI Financial Insights (Read-Only)</p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate('/assistant');
                  }}
                  className="rounded-lg p-1.5 hover:bg-white/20"
                  title="Open full AI Assistant page"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg p-1.5 hover:bg-white/20"
                  aria-label="Close assistant"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    style={
                      m.role === 'user'
                        ? { background: 'var(--sp-btn-gradient)', color: '#FFFFFF' }
                        : undefined
                    }
                    className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                      m.role === 'user'
                        ? ''
                        : 'bg-[var(--sp-surface-muted)] text-[var(--sp-text)]'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {loading && (
                <div className="text-xs italic text-[var(--sp-muted)]">Analyzing your financial records...</div>
              )}
            </div>

            <div className="flex flex-wrap gap-1 border-t border-[var(--sp-border)] px-3 py-2">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleSend(q)}
                  className="rounded-full px-2.5 py-1 text-[10px] font-medium transition hover:opacity-85"
                  style={{ backgroundColor: 'var(--sp-primary-soft)', color: 'var(--sp-primary-ink)' }}
                >
                  {q}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-center gap-2 border-t border-[var(--sp-border)] p-2.5"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about spending, bills, transactions..."
                className="sp-input flex-1 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-xs text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="sp-btn-primary flex h-8 w-8 items-center justify-center rounded-xl disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </motion.div>
        ) : (
          <motion.button
            key="assistant-fab"
            type="button"
            onClick={() => setOpen(true)}
            whileHover={reduced ? undefined : { scale: 1.06 }}
            whileTap={reduced ? undefined : { scale: 0.94 }}
            className="sp-btn-primary flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold shadow-lg"
          >
            <Sparkles className="h-4 w-4" />
            <span className="hidden sm:inline">SmartPay AI</span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
