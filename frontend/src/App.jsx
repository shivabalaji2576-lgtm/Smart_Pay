import React, { useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import toast, { Toaster } from 'react-hot-toast';
import {
  clearSessionLocally,
  fetchCurrentUser,
  syncRefreshedTokens,
} from './store/slices/authSlice';
import api, {
  clearTabTokens,
  decodeJwtPayload,
  getTabAccessToken,
  getTabRefreshToken,
  registerAuthClearedListener,
  registerAuthTokensListener,
} from './services/api';
import { useSystemThemeSync } from './hooks/useSmartPayTheme';
import { installPaymentAudioUnlockListeners } from './utils/paymentSound';
import {
  AmbientBackground,
  MotionRoot,
  PageTransition,
  SplashScreen,
} from './components/common/MotionPrimitives';
import DashboardLayout from './layouts/DashboardLayout';
import { LoginPage, RegisterPage, ForgotPasswordPage } from './pages/AuthPages';
import HomeDashboardPage from './pages/HomeDashboardPage';
import SendMoneyPage from './pages/SendMoneyPage';
import SendMoneyReviewPage from './pages/SendMoneyReviewPage';
import SendMoneyPinPage from './pages/SendMoneyPinPage';
import SendMoneyTrustPage from './pages/SendMoneyTrustPage';
import SendMoneyConfirmPage from './pages/SendMoneyConfirmPage';
import SendMoneyResultPage from './pages/SendMoneyResultPage';
import ReceiveMoneyPage from './pages/ReceiveMoneyPage';
import BankBalancePage from './pages/BankBalancePage';
import BankBalanceProviderAuthPage from './pages/BankBalanceProviderAuthPage';
import BankBalanceResultPage from './pages/BankBalanceResultPage';
import ScanPayPage from './pages/ScanPayPage';
import QrPaymentDetailsPage from './pages/QrPaymentDetailsPage';
import QrPaymentPinPage from './pages/QrPaymentPinPage';
import QrPaymentConfirmPage from './pages/QrPaymentConfirmPage';
import QrPaymentResultPage from './pages/QrPaymentResultPage';
import RechargeBillsPage from './pages/RechargeBillsPage';
import TransactionsPage from './pages/TransactionsPage';
import AutoPayPage from './pages/AutoPayPage';
import SecurityCentrePage from './pages/SecurityCentrePage';
import AssistantPage from './pages/AssistantPage';
import NotificationsPage from './pages/NotificationsPage';
import ProfilePage from './pages/ProfilePage';
import AnalyticsPage from './pages/AnalyticsPage';
import GlassWorkspacePage from './pages/GlassWorkspacePage';
import RefundsDisputesPage from './pages/RefundsDisputesPage';
import SupportPage from './pages/SupportPage';
import { MerchantPortalPage, AdminDashboardPage } from './pages/MerchantAndAdminPages';

function ProtectedRoute({ children, roles }) {
  const { user, initializing } = useSelector((s) => s.auth);
  if (initializing) {
    return <SplashScreen visible subtitle="Restoring SmartPay Session..." />;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

function PublicOnlyRoute({ children }) {
  const { user, initializing } = useSelector((s) => s.auth);
  if (initializing) {
    return <SplashScreen visible subtitle="Restoring SmartPay Session..." />;
  }
  if (user) return <Navigate to="/" replace />;
  return children;
}

function AnimatedRoutes() {
  const location = useLocation();
  const { user } = useSelector((s) => s.auth);
  const isAuthRoute = ['/login', '/register', '/forgot-password'].includes(location.pathname);

  const routesNode = (
    <Routes location={location}>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnlyRoute>
            <RegisterPage />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <PublicOnlyRoute>
            <ForgotPasswordPage />
          </PublicOnlyRoute>
        }
      />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <DashboardLayout key={user?.id || user?._id || 'anon'} />
          </ProtectedRoute>
        }
      >
        <Route index element={<HomeDashboardPage />} />
        <Route path="send-money" element={<SendMoneyPage />} />
        <Route path="send-money/review" element={<SendMoneyReviewPage />} />
        <Route path="send-money/pin" element={<SendMoneyPinPage />} />
        <Route path="send-money/trust" element={<SendMoneyTrustPage />} />
        <Route path="send-money/confirm" element={<SendMoneyConfirmPage />} />
        <Route path="send-money/result/:transactionId" element={<SendMoneyResultPage />} />
        <Route path="receive-money" element={<ReceiveMoneyPage />} />
        <Route path="bank-balance" element={<BankBalancePage />} />
        <Route path="bank-balance/provider-auth/:enquiryId" element={<BankBalanceProviderAuthPage />} />
        <Route path="bank-balance/result/:enquiryId" element={<BankBalanceResultPage />} />
        <Route path="scan-pay" element={<ScanPayPage />} />
        <Route path="scan-qr" element={<ScanPayPage />} />
        <Route path="qr-payment/:paymentIntentId" element={<QrPaymentDetailsPage />} />
        <Route path="qr-payment/:paymentIntentId/pin" element={<QrPaymentPinPage />} />
        <Route path="qr-payment/:paymentIntentId/confirm" element={<QrPaymentConfirmPage />} />
        <Route path="qr-payment/:paymentIntentId/result" element={<QrPaymentResultPage />} />
        <Route path="recharge-bills" element={<RechargeBillsPage />} />
        <Route path="transactions" element={<TransactionsPage />} />
        <Route path="autopay" element={<AutoPayPage />} />
        <Route path="security" element={<SecurityCentrePage />} />
        <Route path="assistant" element={<AssistantPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="glassmorphism" element={<GlassWorkspacePage />} />
        <Route path="glass-workspace" element={<Navigate to="/glassmorphism" replace />} />
        <Route path="glassy-dashboard" element={<Navigate to="/glassmorphism" replace />} />
        <Route path="refunds-disputes" element={<RefundsDisputesPage />} />
        <Route path="support" element={<SupportPage />} />
        <Route
          path="merchant"
          element={
            <ProtectedRoute roles={['MERCHANT', 'ADMIN']}>
              <MerchantPortalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin"
          element={
            <ProtectedRoute roles={['ADMIN', 'MODERATOR', 'SUPPORT_AGENT']}>
              <AdminDashboardPage />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );

  return isAuthRoute ? (
    <PageTransition routeKey={location.pathname}>{routesNode}</PageTransition>
  ) : (
    routesNode
  );
}

export default function App() {
  const dispatch = useDispatch();
  const { accessToken, user } = useSelector((s) => s.auth);
  const hasVerifiedSessionRef = useRef(false);
  useSystemThemeSync();

  const [showSplash, setShowSplash] = useState(() => {
    try {
      return !sessionStorage.getItem('sp_splash_seen');
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!showSplash) return undefined;
    const timer = setTimeout(() => {
      setShowSplash(false);
      try {
        sessionStorage.setItem('sp_splash_seen', '1');
      } catch {
        // ignore
      }
    }, 750);
    return () => clearTimeout(timer);
  }, [showSplash]);

  useEffect(() => {
    const unsubSync = registerAuthTokensListener(({ accessToken: nextToken, user: nextUser }) => {
      dispatch(syncRefreshedTokens({ accessToken: nextToken, user: nextUser }));
    });
    const unsubClear = registerAuthClearedListener(() => {
      dispatch(clearSessionLocally());
    });
    return () => {
      unsubSync();
      unsubClear();
    };
  }, [dispatch]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onWaking = () => {
      toast.loading('Connecting to SmartPay server (waking up)...', {
        id: 'sp-server-wakeup',
        duration: 20000,
      });
    };
    const onAwake = () => {
      toast.dismiss('sp-server-wakeup');
    };
    window.addEventListener('smartpay:server-waking', onWaking);
    window.addEventListener('smartpay:server-awake', onAwake);

    // Pre-warm backend on first page load and keep active open sessions responsive
    const warmHealth = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      api.get('/health', { skipAuthRefresh: true, disableWakeupRetry: true, timeout: 65000 }).catch(() => {});
    };
    warmHealth();
    const keepAliveTimer = window.setInterval(warmHealth, 10 * 60 * 1000);

    return () => {
      window.removeEventListener('smartpay:server-waking', onWaking);
      window.removeEventListener('smartpay:server-awake', onAwake);
      window.clearInterval(keepAliveTimer);
    };
  }, []);

  useEffect(() => installPaymentAudioUnlockListeners(), []);

  useEffect(() => {
    const hasTokens = Boolean(getTabRefreshToken() || accessToken);
    if (!hasTokens) {
      hasVerifiedSessionRef.current = false;
      return;
    }
    if (!hasVerifiedSessionRef.current) {
      hasVerifiedSessionRef.current = true;
      dispatch(fetchCurrentUser());
    }
  }, [accessToken, dispatch]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleStorageChange = (event) => {
      if (event.key !== 'smartpay_access_token' || event.newValue) return;
      const oldSid = decodeJwtPayload(event.oldValue)?.sid;
      const activeSid = decodeJwtPayload(getTabAccessToken() || getTabRefreshToken())?.sid;
      if (!activeSid || !oldSid || activeSid === oldSid) {
        clearTabTokens();
        dispatch(clearSessionLocally());
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [dispatch]);

  return (
    <MotionRoot>
      <BrowserRouter>
        <AmbientBackground />
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: 'var(--sp-surface)',
              color: 'var(--sp-text)',
              border: '1px solid var(--sp-border)',
              borderRadius: '14px',
              fontSize: '12px',
              fontWeight: 600,
            },
          }}
        />
        <SplashScreen visible={showSplash} />
        <div className="relative z-10 min-h-screen">
          <AnimatedRoutes />
        </div>
      </BrowserRouter>
    </MotionRoot>
  );
}
