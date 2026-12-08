import React, { useEffect, useState } from 'react';
import { Bot, Send, ShieldCheck, Sparkles } from 'lucide-react';
import api from '../services/api';
import { Card, Badge } from '../components/common/UI';

const SUGGESTED = [
  'How much did I spend this month?',
  'Show my last five transactions',
  'Which bills are due soon?',
  'Why did my last recharge fail?',
  'How much did I spend on food and shopping?',
  'Explain my subscription renewals',
  'What is my current wallet balance?',
];

export default function AssistantPage() {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        'Welcome to SmartPay Assistant! I can analyze your simulated transactions, monthly spending, upcoming bills, recharge failures, refunds, and subscriptions. Note: For security, I cannot execute payments or ask for passwords, OTPs, or PINs.',
      mode: 'RULE_BASED_FALLBACK',
    },
  ]);
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [historyList, setHistoryList] = useState([]);

  useEffect(() => {
    api.get('/ai/conversations').then((r) => setHistoryList(r.data.data.conversations || [])).catch(() => {});
  }, []);

  async function sendMessage(text) {
    const query = (text ?? input).trim();
    if (!query || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: query }]);
    setLoading(true);
    try {
      const res = await api.post('/ai/chat', { message: query, conversationId });
      const { conversationId: cid, reply, mode } = res.data.data;
      setConversationId(cid);
      setMessages((prev) => [...prev, { role: 'assistant', content: reply, mode }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: err.response?.data?.message || 'Error contacting AI service.' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
      <div className="min-w-0 space-y-4 lg:col-span-1">
        <Card>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--sp-accent-ink)]" />
            <h2 className="text-sm font-bold">AI Security Guardrails</h2>
          </div>
          <ul className="mt-2.5 space-y-1.5 text-xs text-[var(--sp-muted)]">
            <li>• Scoped strictly to your authenticated records</li>
            <li>• Never executes transfers or cancels mandates</li>
            <li>• Never requests passwords, OTPs, or PINs</li>
            <li>• Automatic rule-based fallback if AI API is offline</li>
          </ul>
        </Card>

        <Card>
          <h3 className="mb-2 text-xs font-bold uppercase text-[var(--sp-muted)]">Recent Conversations</h3>
          <div className="space-y-1.5">
            {historyList.slice(0, 6).map((c) => (
              <button
                key={c._id}
                type="button"
                onClick={() => {
                  setConversationId(c._id);
                  setMessages(c.messages || []);
                }}
                className="w-full truncate rounded-lg bg-slate-50 px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--sp-primary-soft)] dark:bg-slate-800"
              >
                {c.title}
              </button>
            ))}
          </div>
        </Card>
      </div>

      <Card className="flex h-[68dvh] min-h-[420px] flex-col lg:col-span-3 lg:h-[620px]" padding="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sp-border)] px-4 py-3 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
              style={{ background: 'var(--sp-hero-gradient)' }}
            >
              <Bot className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-extrabold">SmartPay AI Financial Assistant</h1>
              <p className="text-xs text-[var(--sp-muted)]">Ask natural questions about your simulated account</p>
            </div>
          </div>
          <Badge tone="indigo">Read-Only Insights</Badge>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-3.5 sm:p-5">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[88%] break-words whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[80%] sm:px-4 sm:py-3 ${
                  m.role === 'user'
                    ? 'sp-btn-primary bg-[var(--sp-primary)] text-white'
                    : 'bg-slate-100 text-[var(--sp-text)] dark:bg-slate-800 dark:text-slate-100'
                }`}
              >
                {m.content}
                {m.role === 'assistant' && m.mode && (
                  <div className="mt-2 text-[10px] opacity-70">
                    Engine: {m.mode === 'AI_PROVIDER' ? 'External AI API' : 'SmartPay Rule-Based Engine'}
                  </div>
                )}
              </div>
            </div>
          ))}
          {loading && <p className="text-xs italic text-[var(--sp-muted)]">Thinking...</p>}
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-slate-100 px-5 py-2.5 dark:border-slate-800">
          {SUGGESTED.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => sendMessage(q)}
              className="flex items-center gap-1 rounded-full bg-[var(--sp-primary-soft)] px-3 py-1 text-xs font-medium text-[var(--sp-primary-ink)] hover:bg-[var(--sp-primary-soft)] dark:bg-[var(--sp-primary-soft)] dark:text-indigo-200"
            >
              <Sparkles className="h-3 w-3" /> {q}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="flex items-center gap-2 border-t border-[var(--sp-border)] p-3 sm:gap-3 sm:p-4"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask SmartPay Assistant..."
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--sp-primary)] dark:border-slate-700 dark:bg-slate-900 sm:px-4"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="flex shrink-0 items-center gap-2 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-3.5 py-2.5 text-sm font-bold text-white disabled:opacity-50 sm:px-4"
          >
            <Send className="h-4 w-4" />
            <span>Send</span>
          </button>
        </form>
      </Card>
    </div>
  );
}
