import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { pushRealtimeNotification } from '../store/slices/notificationSlice';
import { fetchWallet } from '../store/slices/walletSlice';
import { getTabAccessToken } from '../services/api';
import { resolveSocketUrl } from '../utils/runtimeUrls';
import { playPaymentSuccessSound } from '../utils/paymentSound';

const SOCKET_URL = resolveSocketUrl();

export function useSocketNotifications() {
  const dispatch = useDispatch();
  const { accessToken, user } = useSelector((s) => s.auth);
  const userId = user?.id || user?._id || null;
  const hasToken = Boolean(accessToken);

  useEffect(() => {
    if (!hasToken || !userId) return undefined;

    const socket = io(SOCKET_URL, {
      auth: (cb) => cb({ token: getTabAccessToken() || accessToken }),
      transports: ['polling', 'websocket'],
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 15000,
    });

    socket.on('notification:new', ({ notification }) => {
      if (!notification) return;
      dispatch(pushRealtimeNotification(notification));

      const isDanger =
        notification.category === 'SECURITY' ||
        notification.type?.includes('FAILED') ||
        notification.type?.includes('HIGH_RISK');

      if (isDanger) {
        toast.error(`${notification.title}: ${notification.message}`, { duration: 5500 });
      } else {
        toast.success(`${notification.title}: ${notification.message}`, { duration: 4000 });
        if (notification.type === 'PAYMENT_RECEIVED') {
          playPaymentSuccessSound(`notif:${notification._id || Date.now()}`);
        }
      }

      if (
        notification.category === 'PAYMENT' ||
        notification.category === 'RECHARGE_BILL' ||
        notification.category === 'SUBSCRIPTION'
      ) {
        dispatch(fetchWallet());
      }

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted' &&
        notification.deliveryChannels?.browserPush
      ) {
        try {
          new window.Notification(notification.title, {
            body: notification.message,
          });
        } catch {
          // Ignore browser push errors in restricted contexts
        }
      }
    });

    socket.on('qr:invalidated', (payload) => {
      if (typeof window !== 'undefined' && payload) {
        window.dispatchEvent(new CustomEvent('smartpay:qr-invalidated', { detail: payload }));
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [accessToken, user, dispatch]);
}
