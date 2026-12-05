import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../services/api';

export const fetchWallet = createAsyncThunk('wallet/fetch', async (_, { rejectWithValue }) => {
  try {
    const res = await api.get('/wallet');
    return res.data.data;
  } catch (err) {
    return rejectWithValue(err.response?.data?.message || 'Failed to load wallet');
  }
});

const INITIAL_WALLET_STATE = {
  wallet: null,
  smartPayId: '',
  upiStyleId: '',
  linkedBanks: [],
  ledgerEntries: [],
  loading: false,
};

const walletSlice = createSlice({
  name: 'wallet',
  initialState: INITIAL_WALLET_STATE,
  reducers: {
    updateWalletBalance(state, action) {
      if (state.wallet) {
        state.wallet.balance = action.payload;
      }
    },
    resetWalletState() {
      return INITIAL_WALLET_STATE;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchWallet.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchWallet.fulfilled, (state, action) => {
        state.loading = false;
        state.wallet = action.payload.wallet;
        state.smartPayId = action.payload.smartPayId;
        state.upiStyleId = action.payload.upiStyleId;
        state.linkedBanks = action.payload.linkedBanks || [];
        state.ledgerEntries = action.payload.ledgerEntries || [];
      })
      .addCase(fetchWallet.rejected, (state) => {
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
        () => INITIAL_WALLET_STATE
      );
  },
});

export const { updateWalletBalance, resetWalletState } = walletSlice.actions;
export default walletSlice.reducer;
