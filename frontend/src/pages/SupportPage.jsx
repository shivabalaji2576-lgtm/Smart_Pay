import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { LifeBuoy, MessageSquare, HelpCircle, Send } from 'lucide-react';
import api from '../services/api';
import { Card, Badge } from '../components/common/UI';
import { formatDateTime } from '../utils/format';

export default function SupportPage() {
  const [faqs, setFaqs] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [activeTicket, setActiveTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [replyText, setReplyText] = useState('');
  const [form, setForm] = useState({
    category: 'GENERAL',
    subject: '',
    description: '',
    priority: 'MEDIUM',
  });

  async function loadAll() {
    try {
      const [fRes, tRes] = await Promise.all([api.get('/support/faqs'), api.get('/support/tickets')]);
      setFaqs(fRes.data.data.faqs || []);
      setTickets(tRes.data.data.tickets || []);
    } catch {
      toast.error('Failed to load support data');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function openTicket(ticketId) {
    const res = await api.get(`/support/tickets/${ticketId}`);
    setActiveTicket(res.data.data.ticket);
    setMessages(res.data.data.messages || []);
  }

  async function handleCreateTicket(e) {
    e.preventDefault();
    try {
      await api.post('/support/tickets', form);
      toast.success('Support ticket created!');
      setForm({ category: 'GENERAL', subject: '', description: '', priority: 'MEDIUM' });
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Ticket creation failed');
    }
  }

  async function handleReply(e) {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    await api.post(`/support/tickets/${activeTicket._id}/messages`, { message: replyText });
    setReplyText('');
    openTicket(activeTicket._id);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold">Help & Customer Support</h1>
        <p className="text-xs text-[var(--sp-muted)]">FAQs, support ticket creation, and live replies</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <LifeBuoy className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Create Support Ticket
          </h2>
          <form onSubmit={handleCreateTicket} className="space-y-3">
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="GENERAL">General Help</option>
              <option value="TRANSACTION">Transaction Issue</option>
              <option value="REFUND">Refund Support</option>
              <option value="ACCOUNT_SECURITY">Account Security</option>
              <option value="RECHARGE_BILL">Recharge & Bills</option>
              <option value="SUBSCRIPTION">Smart AutoPay</option>
            </select>
            <input
              type="text"
              required
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              placeholder="Subject"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <textarea
              rows={3}
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Describe your issue..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <button type="submit" className="w-full rounded-xl sp-btn-primary bg-[var(--sp-primary)] py-2.5 text-xs font-bold text-white">
              Submit Support Ticket
            </button>
          </form>
        </Card>

        <Card className="space-y-3 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <MessageSquare className="h-4 w-4 text-[var(--sp-accent-ink)]" /> My Support Tickets
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-2">
              {tickets.map((t) => (
                <button
                  key={t._id}
                  type="button"
                  onClick={() => openTicket(t._id)}
                  className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                    activeTicket?._id === t._id
                      ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] dark:bg-[var(--sp-primary-soft)]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold">{t.ticketRef}</span>
                    <Badge status={t.status}>{t.status}</Badge>
                  </div>
                  <p className="mt-1 font-semibold">{t.subject}</p>
                  <p className="text-[10px] text-[var(--sp-muted)]">{formatDateTime(t.createdAt)}</p>
                </button>
              ))}
            </div>

            {activeTicket ? (
              <div className="flex flex-col justify-between rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="max-h-56 space-y-2 overflow-y-auto text-xs">
                  <p className="font-bold">{activeTicket.subject}</p>
                  {messages.map((m) => (
                    <div key={m._id} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800">
                      <p className="text-[10px] font-bold text-[var(--sp-primary-ink)]">
                        {m.senderId?.fullName || 'User'} ({m.senderRole})
                      </p>
                      <p>{m.message}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleReply} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a reply..."
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button type="submit" className="shrink-0 rounded-lg bg-[var(--sp-secondary)] px-3 py-1.5 text-white">
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            ) : (
              <div className="flex items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-xs text-[var(--sp-muted)] dark:border-slate-700">
                Select a ticket to view messages
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold">
          <HelpCircle className="h-4 w-4 text-[var(--sp-primary-ink)]" /> Frequently Asked Questions
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {faqs.map((f) => (
            <div key={f.id} className="rounded-xl bg-slate-50 p-4 text-xs dark:bg-slate-800/60">
              <p className="font-bold">{f.question}</p>
              <p className="mt-1.5 text-[var(--sp-muted)] dark:text-slate-300">{f.answer}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
