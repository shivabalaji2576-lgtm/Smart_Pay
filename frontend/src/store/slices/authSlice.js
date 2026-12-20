import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api, {
  clearTabTokens,
  getOrCreateDeviceMetadata,
  getTabAccessToken,
  getTabRefreshToken,
  getTabStoredUser,
  isJwtExpired,
  refreshAuthSession,
  setTabStoredUser,
  setTabTokens,
} from '../../services/api';

function isTransientError(err) {
  const status = err?.response?.status;
  return !err?.response || status >= 500 || err?.code === 'ECONNABORTED';
}

export const fetchCurrentUser = createAsyncThunk('auth/me', async (_, { rejectWithValue }) => {
  try {
    let token = getTabAccessToken();
    const refreshToken = getTabRefreshToken();

    // If access token is missing or expired locally but refresh token exists, rotate proactively first
    if ((!token || isJwtExpired(token)) && refreshToken) {
      try {
        const refreshed = await refreshAuthSession();
        token = refreshed.accessToken;
      } catch (refreshErr) {
        const refreshStatus = refreshErr?.response?.status;
        if (refreshStatus === 401 || refreshStatus === 403) {
          return rejectWithValue({
            message: refreshErr?.response?.data?.message || 'Session expired',
            status: refreshStatus,
            isAuthError: true,
          });
        }
        return rejectWithValue({
          message: refreshErr?.response?.data?.message || 'Temporary connection error',
          status: refreshStatus || 0,
          isAuthError: false,
        });
      }
    }

    let res;
    try {
      res = await api.get('/auth/me');
    } catch (firstErr) {
      if (!isTransientError(firstErr)) throw firstErr;
      await new Promise((r) => setTimeout(r, 1500));
      res = await api.get('/auth/me');
    }

    const user = res.data.data.user;
    const latestAccessToken = getTabAccessToken() || token;
    setTabStoredUser(user);
    return { user, accessToken: latestAccessToken };
  } catch (err) {
    const status = err?.response?.status;
    return rejectWithValue({
      message: err.response?.data?.message || 'Session expired',
      status: status || 0,
      isAuthError: status === 401 || status === 403,
    });
  }
});

export const loginUser = createAsyncThunk('auth/login', async (credentials, { rejectWithValue }) => {
  try {
    const deviceMeta = getOrCreateDeviceMetadata();
    const res = await api.post('/auth/login', { ...deviceMeta, ...credentials });
    const { user, accessToken, refreshToken, isUnfamiliarDevice } = res.data.data;
    setTabTokens(accessToken, refreshToken, user);
    return { user, accessToken, isUnfamiliarDevice };
  } catch (err) {
    return rejectWithValue(err.response?.data?.message || 'Login failed');
  }
});

export const registerUser = createAsyncThunk('auth/register', async (payload, { rejectWithValue }) => {
  try {
    const deviceMeta = getOrCreateDeviceMetadata();
    const res = await api.post('/auth/register', { ...deviceMeta, ...payload });
    const { user, accessToken, refreshToken, devSimulatedOtp } = res.data.data;
    setTabTokens(accessToken, refreshToken, user);
    return { user, accessToken, devSimulatedOtp };
  } catch (err) {
    return rejectWithValue(err.response?.data?.message || 'Registration failed');
  }
});

export const logoutUser = createAsyncThunk('auth/logout', async () => {
  try {
    const refreshToken = getTabRefreshToken();
    await api.post('/auth/logout', { refreshToken });
  } catch {
    // Ignore logout transport errors
  } finally {
    clearTabTokens();
  }
});

const initialToken = getTabAccessToken();
const initialRefresh = getTabRefreshToken();
const initialUser = initialToken || initialRefresh ? getTabStoredUser() : null;
const hasStoredTokens = Boolean(initialToken || initialRefresh);

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    user: initialUser,
    accessToken: initialToken,
    loading: false,
    initializing: Boolean(hasStoredTokens && !initialUser),
    error: null,
    devSimulatedOtp: null,
  },
  reducers: {
    setUser(state, action) {
      state.user = action.payload;
      setTabStoredUser(action.payload);
    },
    setAuthSession(state, action) {
      const { user, accessToken, refreshToken } = action.payload;
      state.user = user;
      state.accessToken = accessToken;
      state.initializing = false;
      setTabTokens(accessToken, refreshToken, user);
    },
    syncRefreshedTokens(state, action) {
      const { accessToken, user } = action.payload || {};
      if (accessToken) {
        state.accessToken = accessToken;
      }
      if (user) {
        state.user = user;
      }
    },
    clearSessionLocally(state) {
      state.user = null;
      state.accessToken = null;
      state.initializing = false;
      state.devSimulatedOtp = null;
    },
    clearAuthError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCurrentUser.pending, (state) => {
        if (!state.user) {
          state.initializing = true;
        }
      })
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.user = action.payload.user;
        if (action.payload.accessToken) {
          state.accessToken = action.payload.accessToken;
        }
        state.initializing = false;
      })
      .addCase(fetchCurrentUser.rejected, (state, action) => {
        const isAuthError = Boolean(action.payload?.isAuthError);
        if (isAuthError) {
          state.user = null;
          state.accessToken = null;
          clearTabTokens({ notify: false });
        }
        state.initializing = false;
      })
      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload.user;
        state.accessToken = action.payload.accessToken;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(registerUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload.user;
        state.accessToken = action.payload.accessToken;
        state.devSimulatedOtp = action.payload.devSimulatedOtp || null;
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
        state.accessToken = null;
        state.initializing = false;
        state.devSimulatedOtp = null;
      });
  },
});

export const {
  setUser,
  setAuthSession,
  syncRefreshedTokens,
  clearSessionLocally,
  clearAuthError,
} = authSlice.actions;
export default authSlice.reducer;
