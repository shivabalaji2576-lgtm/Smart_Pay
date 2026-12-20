import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Home,
  Send,
  QrCode,
  Zap,
  Receipt,
  Repeat,
  ShieldAlert,
  Bot,
  Bell,
  UserCircle,
  BarChart3,
  RotateCcw,
  LifeBuoy,
  Store,
  Shield,
  LogOut,
  Menu,
  X,
  Wallet,
  Landmark,
} from 'lucide-react';
import { SmartPayLogo } from '../components/common/UI';
import { MotionButton, PageTransition } from '../components/common/MotionPrimitives';
import {
  InlineMobileThemeBar,
  ThemeSwitcher,
} from '../components/common/ThemeSwitcher';
import { useSmartPayTheme } from '../hooks/useSmartPayTheme';
import FloatingAssistant from '../components/common/FloatingAssistant';
import { logoutUser } from '../store/slices/authSlice';
import { fetchWallet } from '../store/slices/walletSlice';
import { fetchNotifications } from '../store/slices/notificationSlice';
import { useSocketNotifications } from '../hooks/useSocketNotifications';

const PRIMARY_NAV = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/send-money', label: 'Send Money', icon: Send },
  { to: '/bank-balance', label: 'Check Bank Balance', icon: Landmark },
  { to: '/scan-pay', label: 'Scan and Pay', icon: QrCode },
  { to: '/recharge-bills', label: 'Recharge & Bills', icon: Zap },
  { to: '/transactions', label: 'Transactions', icon: Receipt },
  { to: '/autopay', label: 'Smart AutoPay', icon: Repeat },
  { to: '/security', label: 'Security Centre', icon: ShieldAlert },
  { to: '/assistant', label: 'AI Assistant', icon: Bot },
  { to: '/notifications', label: 'Notifications', icon: Bell, showBadge: true },
  { to: '/profile', label: 'Profile & Settings', icon: UserCircle },
];

const SECONDARY_NAV = [
  { to: '/analytics', label: 'Spending Analytics', icon: BarChart3 },
  { to: '/refunds-disputes', label: 'Refunds & Disputes', icon: RotateCcw },
  { to: '/support', label: 'Help & Support', icon: LifeBuoy },
];

export default function DashboardLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();
  const { isPhoneUI } = useSmartPayTheme();

  const { user } = useSelector((s) => s.auth);
  const { unreadCount } = useSelector((s) => s.notifications);

  useSocketNotifications();

  const userId = user?.id || user?._id;
  useEffect(() => {
    if (!userId) return;
    dispatch(fetchWallet());
    dispatch(fetchNotifications({ limit: 15 }));
  }, [dispatch, userId]);

  async function handleLogout() {
    await dispatch(logoutUser());
    navigate('/login');
  }

  const isMerchant = user?.role === 'MERCHANT' || user?.role === 'ADMIN';
  const isStaff = ['ADMIN', 'MODERATOR', 'SUPPORT_AGENT'].includes(user?.role);

  const renderLinks = (onClickItem) => (
    <div className="space-y-1">
      <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--sp-muted)]">
        Core Navigation
      </p>
      {PRIMARY_NAV.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onClickItem}
            style={({ isActive }) =>
              isActive
                ? {
                    background: 'var(--sp-nav-active-bg, var(--sp-btn-gradient))',
                    color: 'var(--sp-nav-active-ink, #FFFFFF)',
                    boxShadow: '0 8px 18px -6px var(--sp-glow)',
                  }
                : undefined
            }
            className={({ isActive }) =>
              `sp-pill flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium ${
                isActive
                  ? 'font-semibold'
                  : 'text-[var(--sp-text)] hover:bg-[var(--sp-surface-muted)]'
              }`
            }
          >
            <span className="flex items-center gap-3">
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </span>
            {item.showBadge && unreadCount > 0 && (
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{
                  backgroundColor: 'var(--sp-accent)',
                  color: 'var(--sp-on-accent)',
                }}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </NavLink>
        );
      })}

      <p className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-wider text-[var(--sp-muted)]">
        Insights & Services
      </p>
      {SECONDARY_NAV.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onClickItem}
            style={({ isActive }) =>
              isActive
                ? {
                    background: 'var(--sp-nav-active-bg, var(--sp-btn-gradient))',
                    color: 'var(--sp-nav-active-ink, #FFFFFF)',
                    boxShadow: '0 8px 18px -6px var(--sp-glow)',
                  }
                : undefined
            }
            className={({ isActive }) =>
              `sp-pill flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                isActive
                  ? 'font-semibold'
                  : 'text-[var(--sp-text)] hover:bg-[var(--sp-surface-muted)]'
              }`
            }
          >
            <Icon className="h-4 w-4" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}

      {(isMerchant || isStaff) && (
        <>
          <p className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-wider text-[var(--sp-muted)]">
            Portals
          </p>
          {isMerchant && (
            <NavLink
              to="/merchant"
              onClick={onClickItem}
              style={({ isActive }) =>
                isActive
                  ? {
                      background: 'var(--sp-nav-active-bg, var(--sp-btn-gradient))',
                      color: 'var(--sp-nav-active-ink, #FFFFFF)',
                    }
                  : undefined
              }
              className={({ isActive }) =>
                `sp-pill flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                  isActive
                    ? 'font-semibold'
                    : 'text-[var(--sp-text)] hover:bg-[var(--sp-surface-muted)]'
                }`
              }
            >
              <Store className="h-4 w-4" />
              <span>Merchant Portal</span>
            </NavLink>
          )}
          {isStaff && (
            <NavLink
              to="/admin"
              onClick={onClickItem}
              style={({ isActive }) =>
                isActive
                  ? {
                      background: 'var(--sp-nav-active-bg, var(--sp-btn-gradient))',
                      color: 'var(--sp-nav-active-ink, #FFFFFF)',
                    }
                  : undefined
              }
              className={({ isActive }) =>
                `sp-pill flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                  isActive
                    ? 'font-semibold'
                    : 'text-[var(--sp-text)] hover:bg-[var(--sp-surface-muted)]'
                }`
              }
            >
              <Shield className="h-4 w-4" />
              <span>Admin & Ops</span>
            </NavLink>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="relative min-h-screen w-full max-w-full overflow-x-clip text-[var(--sp-text)]">

      {/* Desktop Sidebar (hidden on mobile screens) */}
      <aside
        className="sp-sidebar fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-[var(--sp-border)] lg:flex"
      >
        <div className="sp-header-accent-bar h-0.5 w-full" />
        <div className="flex h-16 items-center border-b border-[var(--sp-border)] px-5">
          <SmartPayLogo animateLogo />
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">{renderLinks(() => {})}</div>
        <div className="border-t border-[var(--sp-border)] p-3">
          <MotionButton
            variant="ghost"
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-red-500/10"
            style={{ color: 'var(--sp-error-ink)' }}
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </MotionButton>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0.05 : 0.2 }}
              className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={reduced ? { opacity: 0 } : { x: '-100%' }}
              animate={reduced ? { opacity: 1 } : { x: 0 }}
              exit={reduced ? { opacity: 0 } : { x: '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="sp-sidebar sp-popover relative z-10 flex w-72 max-w-[85vw] flex-col"
            >
              <div className="sp-header-accent-bar h-1 w-full" />
              <div className="flex h-14 items-center justify-between border-b border-[var(--sp-border)] px-4">
                <SmartPayLogo compact />
                <span className="text-sm font-extrabold">
                  Smart<span style={{ color: 'var(--sp-primary-ink)' }}>Pay</span>
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-1.5 text-[var(--sp-muted)] hover:bg-[var(--sp-surface-muted)]"
                  aria-label="Close navigation menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="border-b border-[var(--sp-border)] px-3 py-2.5">
                <InlineMobileThemeBar compact />
              </div>
              <div className="flex-1 overflow-y-auto px-3 py-3">
                {renderLinks(() => setMobileMenuOpen(false))}
              </div>
              <div className="border-t border-[var(--sp-border)] p-3">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-red-500/10"
                  style={{ color: 'var(--sp-error-ink)' }}
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-h-screen min-w-0 flex-col lg:pl-64">
        <header className="sp-header-gradient sticky top-0 z-20 border-b backdrop-blur-md">
          <div className="sp-header-accent-bar h-0.5 w-full" />
          <div className={`flex items-center justify-between gap-1.5 ${isPhoneUI ? 'h-14 px-2.5 sm:px-4' : 'h-16 px-4 sm:px-6'}`}>
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="shrink-0 rounded-xl p-1 text-[var(--sp-text)] hover:bg-[var(--sp-surface-muted)] lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2 lg:hidden">
                <SmartPayLogo compact />
                <span className="hidden whitespace-nowrap text-[14px] font-extrabold tracking-tight text-[var(--sp-text)] min-[340px]:inline sm:text-base">
                  Smart<span style={{ color: 'var(--sp-primary-ink)' }}>Pay</span>
                </span>
              </div>
              <div className="hidden lg:block">
                <p className="text-[11px] font-medium text-[var(--sp-muted)]">SmartPay ID</p>
                <p className="text-xs font-bold" style={{ color: 'var(--sp-primary-ink)' }}>
                  {user?.smartPayId}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <MotionButton
                variant="ghost"
                onClick={() => navigate('/bank-balance')}
                title="Click to check balance after PIN verification"
                className="sp-surface flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-1.5 py-1 text-[11px] font-semibold text-[var(--sp-text)] hover:border-[var(--sp-primary)] sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs"
              >
                <Wallet className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sp-accent-ink)' }} />
                <span className="hidden sm:inline">Balance: ₹ •••••</span>
                <span className="sm:hidden">₹•••</span>
              </MotionButton>

              <MotionButton
                variant="ghost"
                onClick={() => navigate('/notifications')}
                className="sp-surface relative shrink-0 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] p-1.5 text-[var(--sp-text)] hover:border-[var(--sp-primary)] sm:p-2"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span
                    className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
                    style={{ backgroundColor: 'var(--sp-error)' }}
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </MotionButton>

              <ThemeSwitcher compact={isPhoneUI} />

              <MotionButton
                variant="ghost"
                onClick={() => navigate('/profile')}
                className="sp-surface flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] p-1 text-xs font-semibold text-[var(--sp-text)] hover:border-[var(--sp-primary)] sm:px-2 sm:py-1.5"
                aria-label="Profile and settings"
              >
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white"
                  style={{ background: 'var(--sp-btn-gradient)' }}
                >
                  {user?.fullName?.[0]?.toUpperCase() || 'U'}
                </span>
                {!isPhoneUI && <span className="hidden md:inline">{user?.fullName?.split(' ')[0]}</span>}
              </MotionButton>
            </div>
          </div>
        </header>

        <main
          className={`mx-auto w-full max-w-7xl min-w-0 flex-1 overflow-x-clip space-y-4 ${
            isPhoneUI ? 'px-3 py-3.5 pb-24' : 'p-4 pb-24 sm:p-6 sm:pb-24'
          }`}
        >
          <PageTransition routeKey={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>

      {/* Mobile App Bottom Navigation Bar */}
      {isPhoneUI && (
        <nav
          aria-label="Phone bottom navigation"
          className="sp-header-gradient fixed inset-x-0 bottom-0 z-30 border-t border-[var(--sp-border)] px-2 py-1.5 backdrop-blur-lg"
        >
          <div className="mx-auto grid max-w-md grid-cols-5 items-center gap-1">
            {[
              { to: '/', label: 'Home', Icon: Home, end: true },
              { to: '/scan-pay', label: 'Scan', Icon: QrCode },
              { to: '/send-money', label: 'Send', Icon: Send, primary: true },
              { to: '/bank-balance', label: 'Balance', Icon: Landmark },
              { to: '/transactions', label: 'History', Icon: Receipt },
            ].map((item) => {
              const Icon = item.Icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-semibold transition ${
                      item.primary
                        ? ''
                        : isActive
                        ? 'font-bold'
                        : 'text-[var(--sp-muted)]'
                    }`
                  }
                  style={({ isActive }) =>
                    !item.primary && isActive ? { color: 'var(--sp-primary-ink)' } : undefined
                  }
                >
                  {({ isActive }) =>
                    item.primary ? (
                      <span
                        className="sp-btn-primary -mt-4 flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-lg"
                        aria-label={item.label}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                    ) : (
                      <>
                        <span
                          className="flex h-7 w-10 items-center justify-center rounded-xl transition"
                          style={
                            isActive
                              ? { backgroundColor: 'var(--sp-primary-soft)', color: 'var(--sp-primary-ink)' }
                              : undefined
                          }
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <span>{item.label}</span>
                      </>
                    )
                  }
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}

      <FloatingAssistant />
    </div>
  );
}
