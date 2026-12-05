import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api, {
  clearTabTokens,
  getTabAccessToken,
  getTabRefreshToken,
  setTabTokens,
} from '../../services/api';

export const fetchCurrentUser = createAsyncThunk('auth/me', async (_, { rejectWithValue }) => {
  try {
    const res = await api.get('/auth/me');
    return res.data.data.user;
  } catch (err) {
    return rejectWithValue(err.response?.data?.message || 'Session expired');
  }
});

export const loginUser = createAsyncThunk('auth/login', async (credentials, { rejectWithValue }) => {
  try {
    const res = await api.post('/auth/login', credentials);
    const { user, accessToken, refreshToken, isUnfamiliarDevice } = res.data.data;
    setTabTokens(accessToken, refreshToken);
    return { user, accessToken, isUnfamiliarDevice };
  } catch (err) {
    return rejectWithValue(err.response?.data?.message || 'Login failed');
  }
});

export const registerUser = createAsyncThunk('auth/register', async (payload, { rejectWithValue }) => {
  try {
    const res = await api.post('/auth/register', payload);
    const { user, accessToken, refreshToken, devSimulatedOtp } = res.data.data;
    setTabTokens(accessToken, refreshToken);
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

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    user: null,
    accessToken: initialToken,
    loading: false,
    initializing: Boolean(initialToken),
    error: null,
    devSimulatedOtp: null,
  },
  reducers: {
    setUser(state, action) {
      state.user = action.payload;
    },
    setAuthSession(state, action) {
      const { user, accessToken, refreshToken } = action.payload;
      state.user = user;
      state.accessToken = accessToken;
      state.initializing = false;
      setTabTokens(accessToken, refreshToken);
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
        state.user = action.payload;
        state.initializing = false;
      })
      .addCase(fetchCurrentUser.rejected, (state) => {
        state.user = null;
        state.accessToken = null;
        state.initializing = false;
        clearTabTokens();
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
        state.devSimulatedOtp = null;
      });
  },
});

export const { setUser, setAuthSession, clearAuthError } = authSlice.actions;
export default authSlice.reducer;
