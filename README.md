# SmartPay — Digital Payments, Financial Management & Security Platform

SmartPay is a full-stack educational and portfolio fintech web application built with **React, Vite, Tailwind CSS, Redux Toolkit, Node.js, Express, MongoDB, Mongoose, and Socket.IO**.

> **Important Simulation Disclaimer:** SmartPay uses simulated wallet balances, double-entry simulated ledger accounting, mock telecom/DTH/utility billers, and simulated payment mandates. It does **not** connect to real UPI rails, banks, or live payment gateways.

---

## Key Features

### Core Payments & Financial Engineering
- **Double-Entry Ledger & Atomic Transfers:** Server-authoritative wallet updates with MongoDB ACID transactions (when replica set is available), atomic conditional balance checks, immutable `LedgerEntry` records, idempotency-key duplicate payment prevention, reversal/refund accounting, and downloadable **PDF receipts**.
- **Complete Recharge & Bill Payment Hub:** Simulated Mobile Prepaid, DTH, Electricity, Water, Broadband/Wi-Fi, LPG & Piped Gas, FASTag, Education Fees, Insurance, and Loan EMI repayment with searchable mock providers, plans, bill fetch, saved billers, and due reminders.

### Three Signature Features
1. **Smart AutoPay & Subscription Control:** Separates payment mandate control (`AUTHORIZED`, `PAUSED`, `REVOKED`) from merchant service status (`ACTIVE`, `PAUSE_PENDING`, `PAUSED`, `CANCEL_PENDING`, `CANCELLED`). Never shows `PAUSED` or `CANCELLED` until simulated provider confirmation arrives.
2. **Recipient Trust & Fraud Detection:** Pre-payment risk scoring (`LOW_RISK`, `MEDIUM_RISK`, `HIGH_RISK`), fraud report submission, moderator review & appeal process, and mandatory high-risk blocking that user trust selection cannot override.
3. **QR Shield:** Camera scanning, QR image upload decoding, and payload verification (`VERIFIED_MERCHANT`, `UNKNOWN_DESTINATION`, `DESTINATION_MISMATCH`, `REPORTED_SUSPICIOUS`, `INVALID_QR`) to detect swapped merchant QR stickers.

### Alerts, AI Assistant & Portals
- **Real-Time Notification Centre:** MongoDB-persisted notifications delivered via authenticated private Socket.IO rooms, optional email delivery, browser push support, and non-disableable critical security alerts.
- **SmartPay AI Financial Assistant:** Backend-only AI integration with automatic rule-based fallback, strictly scoped to the authenticated user's financial data, and blocked from executing transactions or asking for PINs/OTPs.
- **Analytics, Refunds, Disputes, Support, Merchant & Admin Portals:** Recharts spending visualizations, monthly/category budgets, refund & dispute workflows, support tickets, merchant QR portal, and RBAC-protected Admin/Moderator/Support dashboards with audit logging.

---

## Setup & Installation Instructions

### 1. Install Dependencies
```bash
cd backend
npm install

cd ../frontend
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` in both `backend/` and `frontend/`:
```bash
# In backend/
cp .env.example .env

# In frontend/
cp .env.example .env
```
If you do not have a local MongoDB server running, you can either:
- Run MongoDB & Redis via Docker: `docker compose up -d` (from project root), **or**
- Set `USE_MEMORY_DB=true` in `backend/.env` to use an in-memory MongoDB replica set with auto-seeding for local development.

### 3. Seed the Database (when using persistent MongoDB)
```bash
cd backend
npm run seed
```

### 4. Start the Backend & Frontend
```bash
# Terminal 1 (Backend on http://localhost:5000)
cd backend
npm run dev

# Terminal 2 (Frontend on http://localhost:5173)
cd frontend
npm run dev
```

### 5. Run Automated Tests
```bash
cd backend
npm test
```

---

## Local Development Demo Accounts

Password for all seeded demo accounts: **`SmartPay@2026!`**

| Role | Email | SmartPay ID |
| --- | --- | --- |
| Customer | `aarav@smartpay.demo` | `aarav3210@smartpay` |
| Customer | `priya@smartpay.demo` | `priya3211@smartpay` |
| Customer | `rahul@smartpay.demo` | `rahul3212@smartpay` |
| Flagged Risk Demo | `scamalert@smartpay.demo` | `scamalert0001@smartpay` |
| Merchant (Verified) | `merchant@smartpay.demo` | `freshmart@smartpay` |
| Support Agent | `support@smartpay.demo` | `support@smartpay` |
| Moderator | `moderator@smartpay.demo` | `moderator@smartpay` |
| Administrator | `admin@smartpay.demo` | `admin@smartpay` |
