import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Info,
  Landmark,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import api from '../services/api';
import { Card, Badge, EmptyState, SkeletonCard } from '../components/common/UI';
import { MotionButton, StaggerContainer, StaggerItem } from '../components/common/MotionPrimitives';

/**
 * Step 1-4: Select a linked bank account (masked only) and initiate
 * an authorised UPI balance enquiry hand-off without collecting any UPI PIN in SmartPay.
 */
export default function BankBalancePage() {
  const [searchParams] = useSearchParams();
  const preselectedBankId = searchParams.get('bank') || '';
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [accounts, setAccounts] = useState([]);
  const [selectedId, setSelectedId] = useState(preselectedBankId);
  const [providerMeta, setProviderMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [initiating, setInitiating] = useState(false);

  useEffect(() => {
    api
      .get('/bank-balance/accounts')
      .then((res) => {
        const list = res.data.data.accounts || [];
        setAccounts(list);
        setProviderMeta(res.data.data.provider || null);
        if (preselectedBankId && list.some((a) => a.id === preselectedBankId)) {
          setSelectedId(preselectedBankId);
        } else if (list.length > 0) {
          setSelectedId(list[0].id);
        }
      })
      .catch(() => {
        toast.error('Unable to load linked bank accounts');
      })
      .finally(() => setLoading(false));
  }, [preselectedBankId]);

  async function handleCheckBalance() {
    if (!selectedId || initiating) return;
    setInitiating(true);
    try {
      const res = await api.post('/bank-balance/enquiries', {
        linkedBankAccountId: selectedId,
      });
      const { enquiry, providerAuthSession } = res.data.data;
      sessionStorage.setItem(`sp_bal_token_${enquiry.id}`, providerAuthSession.providerSessionToken);
      navigate(providerAuthSession.authRoute);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to initiate bank balance enquiry');
    } finally {
      setInitiating(false);
    }
  }

  return (
    <StaggerContainer className="mx-auto max-w-2xl space-y-5">
      <StaggerItem>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-[var(--sp-text)]">
              Check Bank Balance
            </h1>
            <p className="text-xs text-[var(--sp-muted)]">
              Select a linked bank account to authenticate with the UPI provider and fetch balance
            </p>
          </div>
          {providerMeta && (
            <Badge tone={providerMeta.isLiveIntegration ? 'success' : 'warning'}>
              {providerMeta.isLiveIntegration ? 'Live UPI PSP' : 'Simulated Demo Mode'}
            </Badge>
          )}
        </div>
      </StaggerItem>

      {/* Mode Transparency & SmartPay Wallet Separation Notice */}
      <StaggerItem>
        <div
          className="sp-surface flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs text-[var(--sp-text)]"
          style={{
            backgroundColor: 'var(--sp-primary-soft)',
            borderColor: 'color-mix(in srgb, var(--sp-primary) 26%, transparent)',
          }}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--sp-primary-ink)' }} />
          <div className="space-y-1">
            <p className="font-bold">
              {providerMeta?.providerName || 'Simulated Authorised UPI Gateway (Demo)'}
            </p>
            <p className="text-[var(--sp-muted)]">
              {providerMeta?.notice ||
                'Demonstration mode is active because no live NPCI/UPI PSP license is connected. SmartPay never collects, stores, or transmits actual bank UPI PINs.'}
            </p>
          </div>
        </div>
      </StaggerItem>

      {/* Separate Internal Wallet Pill */}
      <StaggerItem>
        <Card padding="p-4" className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--sp-accent-soft)', color: 'var(--sp-accent-ink)' }}
            >
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold">SmartPay Internal Wallet (Separate)</p>
              <p className="text-[11px] text-[var(--sp-muted)]">
                Wallet balance is managed separately from external linked bank balances
              </p>
            </div>
          </div>
          <span className="text-sm font-extrabold" style={{ color: 'var(--sp-accent-ink)' }}>
            ₹ ••••• (Shown after PIN)
          </span>
        </Card>
      </StaggerItem>

      <StaggerItem>
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <Landmark className="h-4 w-4" style={{ color: 'var(--sp-primary-ink)' }} />
              Select Linked Bank Account
            </h2>
            <span className="text-[11px] font-medium text-[var(--sp-muted)]">
              Balance shown only after authentication
            </span>
          </div>

          {loading ? (
            <SkeletonCard lines={4} />
          ) : accounts.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No Linked Bank Accounts Found"
              description="Link a simulated bank account from your dashboard first to check its balance."
              action={
                <MotionButton
                  onClick={() => navigate('/')}
                  className="rounded-xl px-4 py-2 text-xs font-bold"
                >
                  Go to Dashboard to Link Bank
                </MotionButton>
              }
            />
          ) : (
            <div className="space-y-3">
              {accounts.map((acc) => {
                const selected = acc.id === selectedId;
                return (
                  <motion.button
                    key={acc.id}
                    type="button"
                    whileHover={reduced ? undefined : { scale: 1.01 }}
                    whileTap={reduced ? undefined : { scale: 0.99 }}
                    onClick={() => setSelectedId(acc.id)}
                    style={
                      selected
                        ? {
                            borderColor: 'var(--sp-primary)',
                            backgroundColor: 'var(--sp-primary-soft)',
                          }
                        : undefined
                    }
                    className={`sp-surface flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left ${
                      selected
                        ? 'shadow-xs'
                        : 'border-[var(--sp-border)] bg-[var(--sp-surface-muted)] hover:border-[var(--sp-primary)]/50'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <div
                        className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--sp-surface)] shadow-xs"
                        style={{ color: 'var(--sp-primary-ink)' }}
                      >
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-[var(--sp-text)]">
                            {acc.bankName}
                          </p>
                          {acc.isPrimary && <Badge tone="teal">Primary</Badge>}
                        </div>
                        <p className="mt-0.5 font-mono text-xs font-semibold text-[var(--sp-muted)]">
                          A/C {acc.maskedAccountNumber} • IFSC {acc.ifscCode}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {selected && <CheckCircle2 className="h-5 w-5" style={{ color: 'var(--sp-primary-ink)' }} />}
                    </div>
                  </motion.button>
                );
              })}

              <div className="pt-2">
                <MotionButton
                  disabled={!selectedId || initiating}
                  onClick={handleCheckBalance}
                  className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>
                    {initiating ? 'Starting Balance Check...' : 'Check Balance'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </MotionButton>
              </div>
            </div>
          )}
        </Card>
      </StaggerItem>
    </StaggerContainer>
  );
}
