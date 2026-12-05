import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../services/api';

export const fetchNotifications = createAsyncThunk(
  'notifications/fetch',
  async (params = {}, { rejectWithValue }) => {
    try {
      const res = await api.get('/notifications', { params });
      return res.data.data;
    } catch (err) {
      return rejectWithValue(err.response?.data?.message || 'Failed to load notifications');
    }
  }
);

const INITIAL_NOTIFICATION_STATE = {
  items: [],
  unreadCount: 0,
  loading: false,
};

const notificationSlice = createSlice({
  name: 'notifications',
  initialState: INITIAL_NOTIFICATION_STATE,
  reducers: {
    pushRealtimeNotification(state, action) {
      const notif = action.payload;
      if (!state.items.some((n) => n._id === notif._id)) {
        state.items.unshift(notif);
        if (!notif.isRead) state.unreadCount += 1;
      }
    },
    setUnreadCount(state, action) {
      state.unreadCount = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNotifications.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchNotifications.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload.notifications || [];
        state.unreadCount = action.payload.unreadCount ?? 0;
      })
      .addCase(fetchNotifications.rejected, (state) => {
        state.loading = false;
      })
      .addMatcher(
        (action) =>
          [
            'auth/logout/fulfilled',
            'auth/me/rejected',
            'auth/setAuthSession',
            'auth/login/fulfilled',
            'auth/register/fulfilled',
          ].includes(action.type),
        () => INITIAL_NOTIFICATION_STATE
      );
  },
});

export const { pushRealtimeNotification, setUnreadCount } = notificationSlice.actions;
export default notificationSlice.reducer;
