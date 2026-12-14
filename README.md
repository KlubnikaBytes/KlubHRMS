# TeamOffice Z900 – Wireless Biometric Attendance Integration

A full-stack, real-time wireless biometric attendance integration module built for HRTech software using **React + Vite**, **Node.js + Express.js**, **MongoDB + Mongoose**, and **Socket.IO**.

---

## 1. Project Overview

This system bridges a **TeamOffice Z900** multi-biometric terminal (Face, Fingerprint, RFID Card, Password) over office Wi-Fi / cloud connectivity to a Node.js backend, MongoDB database, and a live React HRMS dashboard:

```text
TeamOffice Z900 (Wi-Fi) ──► Node.js / Express Backend ──► MongoDB (Mongoose)
                                      │
                                      ▼
                            Socket.IO (JWT + Branch Rooms)
                                      │
                                      ▼
                             React + Vite HRTech UI
```

Key architectural principles:
- **Zero fabricated hardware claims:** Because the exact wire protocol of your specific Z900 firmware build is not publicly documented in full without inspecting the terminal menu or obtaining the vendor SDK/API docs, the backend defaults to `DEVICE_PROTOCOL=unconfigured` and keeps raw hardware push parsing disabled (`501 PROTOCOL_UNCONFIGURED`) until verified.
- **No silent punch fabrication:** Missing fields (`punchType`, `employeeName`, `serialNumber`) are never invented. Unknown punches stay `UNKNOWN` unless explicit shift-based auto-classification is opted in per employee. Unmapped Device User IDs are preserved as `Unmapped Device User ID` rather than discarded.
- **Strict TEST DATA separation:** The development punch simulator marks every simulated record with `isTestData: true`, `source: "test_simulator"`, and `TEST DATA` labels so test data is never silently mixed with real biometric punches.

---

## 2. Technology Stack

- **Frontend:** React 18, Vite 6, React Router 7, Socket.IO Client 4, Lucide Icons
- **Backend:** Node.js (ESM), Express 4, Mongoose 8, Socket.IO 4, Zod, JWT (`jsonwebtoken`), `bcryptjs`, Helmet, `express-rate-limit`, Day.js (timezone-aware)
- **Database:** MongoDB
- **Testing:** Vitest, Supertest, `mongodb-memory-server`, `socket.io-client`

---

## 3. Folder Structure

```text
teamoffice-attendance/
├── backend/
│   ├── src/
│   │   ├── config/          # Environment validation & MongoDB connection
│   │   ├── controllers/     # Auth, Device, Employee, Mapping, Attendance, System
│   │   ├── integrations/
│   │   │   └── teamoffice/  # Pluggable Z900 protocol adapters & capability registry
│   │   ├── middleware/      # JWT auth, RBAC, Device auth, rate limiting, validation
│   │   ├── models/          # Mongoose schemas & indexes
│   │   ├── routes/          # Express REST API routers
│   │   ├── services/        # Ingestion pipeline, classification, dashboard, monitor
│   │   ├── sockets/         # Authenticated branch-scoped Socket.IO server
│   │   ├── utils/           # Logger, hashing, timezone, sanitization, seed script
│   │   ├── app.js
│   │   └── server.js
│   ├── tests/               # Automated integration tests
│   ├── .env.example
│   ├── .gitignore
│   └── package.json
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/      # Layout, Modal, StatusBadge
│   │   ├── context/         # AuthContext, SocketContext, ToastContext
│   │   ├── pages/           # Dashboard, LiveAttendance, Employees, Devices, History, Login
│   │   ├── services/        # API client (public env only)
│   │   ├── styles/          # Enterprise HRMS CSS
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   ├── .gitignore
│   ├── package.json
│   └── vite.config.js
├── .gitignore
└── README.md
```

---

## 4. Installation & Setup

### Prerequisites
- **Node.js** >= 20
- **MongoDB** >= 6 (local `mongod`, Docker container, or MongoDB Atlas)

### MongoDB Setup
Start MongoDB locally on default port `27017`, or use Docker:
```bash
docker run -d --name teamoffice-mongo -p 27017:27017 mongo:7
```
Or configure a MongoDB Atlas connection string in `backend/.env` (`MONGODB_URI`).

### Backend Setup
```bash
cd teamoffice-attendance/backend
cp .env.example .env
# Edit backend/.env with strong secrets and your MONGODB_URI
npm install
npm run seed   # Optional: seeds initial super_admin from ADMIN_EMAIL / ADMIN_PASSWORD
npm run dev
```

### Frontend Setup
```bash
cd teamoffice-attendance/frontend
cp .env.example .env
npm install
npm run dev
```
Open `http://localhost:5173`. If no user exists in MongoDB yet, the app presents an **Initial HR Administrator Setup** form (`POST /api/auth/register`) to create the first `super_admin`.

---

## 5. Environment Variable Configuration

### Backend (`backend/.env`)
| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | Yes | `5000` | HTTP + Socket.IO server port |
| `NODE_ENV` | Yes | `development` | `development`, `test`, or `production` |
| `MONGODB_URI` | Yes | `mongodb://127.0.0.1:27017/teamoffice_hrtech` | MongoDB connection string |
| `JWT_SECRET` | Yes | — | Min 16 chars (use 32+ random bytes in prod) |
| `JWT_EXPIRES_IN` | No | `12h` | JWT lifetime |
| `DEVICE_API_SECRET` | Yes | — | Min 16 chars secret for HMAC/shared device auth |
| `FRONTEND_URL` | Yes | `http://localhost:5173` | Allowed CORS origin(s), comma-separated |
| `DEVICE_PROTOCOL` | Yes | `unconfigured` | `unconfigured`, `http_push`, `adms_push`, `etimeoffice_cloud`, or `lan_sync_agent` |
| `DEVICE_PROTOCOL_VERIFIED` | No | `false` | Must be `true` after verifying Z900 firmware output |
| `DEVICE_PUSH_PATH` | No | `/api/attendance/device-push` | Custom push route path if required by device |
| `TIMEZONE` | Yes | `Asia/Kolkata` | IANA timezone for punchDate/punchTime derivation |
| `LOG_LEVEL` | No | `debug` | `error`, `warn`, `info`, `debug` |
| `SIMULATOR_ENABLED` | No | `true` | Enables `/api/attendance/simulate` in non-production only |
| `DEVICE_OFFLINE_THRESHOLD_SEC` | No | `300` | Seconds before an online device is marked offline |
| `RATE_LIMIT_WINDOW_MS` | No | `900000` | Rate-limit window in ms (default 15 minutes) |
| `RATE_LIMIT_MAX` | No | `2000` | Max API requests per window (skips `/api/health` & `/device-push`) |

### Frontend (`frontend/.env`)
By default, leave `VITE_API_BASE_URL` and `VITE_SOCKET_URL` unset so Vite dev proxy (`/api` & `/socket.io`) and production reverse proxies route via same-origin automatically (avoiding `localhost` failures over LAN/tunnels). Only set explicit URLs when frontend and backend are hosted on different origins:
```env
# VITE_API_BASE_URL=https://api.yourdomain.com/api
# VITE_SOCKET_URL=https://api.yourdomain.com
```

---

## 6. REST API Documentation

### Auth & System APIs
- `GET /api/health` — Server, MongoDB, and protocol verification status
- `GET /api/auth/bootstrap-status` — Checks whether an initial admin exists
- `POST /api/auth/register` — Initial `super_admin` setup (open only when 0 users exist; `super_admin` required afterward)
- `POST /api/auth/login` — Returns JWT and user profile
- `GET /api/auth/me` — Current authenticated user
- `GET /api/dashboard/stats?includeTestData=false` — KPIs, devices, hourly timeline, recent punches
- `GET /api/integration/protocol-status` — Z900 adapter capabilities & verification checklist

### Device APIs (JWT Protected)
- `POST /api/devices/register` — Registers device and returns one-time `deviceAuthToken`
- `GET /api/devices` — Lists branch-scoped devices
- `GET /api/devices/:id` — Device details (by `_id` or `deviceId`)
- `PUT /api/devices/:id` — Update configuration / protocol / status
- `GET /api/devices/:id/status` — Device status & adapter capabilities
- `GET /api/devices/:id/logs` — Paginated device communication logs
- `POST /api/devices/:id/test-connection` — Adapter connection check
- `POST /api/devices/:id/sync` — Adapter attendance sync (returns `501 PROTOCOL_UNCONFIGURED` until verified)
- `POST /api/devices/:id/rotate-token` — Rotates per-device auth token

### Employee & Mapping APIs (JWT Protected)
- `POST /api/employees` / `GET /api/employees` / `GET /api/employees/:id` / `PUT /api/employees/:id` / `DELETE /api/employees/:id`
- `POST /api/mappings` / `GET /api/mappings` / `PUT /api/mappings/:id` / `DELETE /api/mappings/:id`

### Attendance APIs
- `POST /api/attendance/device-push` — **Device-authenticated** (`x-device-token`, `x-device-signature` + `x-device-timestamp`, or `x-device-secret`). Rejects with `501 PROTOCOL_UNCONFIGURED` while `DEVICE_PROTOCOL=unconfigured` or `DEVICE_PROTOCOL_VERIFIED=false`.
- `GET /api/attendance` — Paginated, filterable attendance feed (`includeTestData=false` default)
- `GET /api/attendance/today` — Today's transactions
- `GET /api/attendance/employee/:employeeId` — Employee-wise history
- `GET /api/attendance/date-range?fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD` — Date-range query
- `GET /api/attendance/export/csv` — CSV export with formula-injection escaping
- `GET /api/attendance/:id` — Single transaction detail
- `POST /api/attendance/manual` — Admin manual punch override (audit logged)
- `POST /api/attendance/simulate` — Development-only simulator (`isTestData: true`, `TEST DATA`)

---

## 7. Core HRMS Modules & Socket.IO Events

### Implemented Modules
- **Biometric Attendance & Z900 Sync:** Mon–Fri `10:00–18:00` default shift (`15` min grace, `weeklyOffs: [0, 6]`), rapid double-punch bounce suppression (`<= 120s`), and missed-punch / outside-office alert emails (excluding `13:00–13:30` IST lunch).
- **Leave & Comp-Off:** Monthly accrual (`1.17/mo`, `14/yr`), working-day leave counting excluding weekly offs and `CalendarEvent` holidays, date-overlap blocking, withdraw support (`PENDING` and upcoming `APPROVED`), plus Comp-Off earning on off-days/holidays or `> 8h` days with strict same-month IST expiry.
- **Reimbursement & Payroll:** Receipt-enforced expense claims (duplicate warnings, month-of-approval payroll inclusion, `Separate Payment Required` for finalized months, `Overdue` tracking), LOP calculation and per-day salary deduction in Payroll & PDF Payslips, strict Zod input validation, and HR salary self-service/report isolation.
- **PIP, Resignation, Documents, Policies, Helpdesk & Reports:** Holiday-aware PIP working-day schedules & Monday/5-working-day reminders, Resignation exit workflow, Department & Employee-folder Document Repository, Company Policies, IT/HR Helpdesks, Birthday Highlights (today & next 15 days), and Team/Employee Working Timing Analytics with monthly reset and CSV export.

### Socket.IO Events
Connections require a valid JWT via `auth: { token }`. Only HR & Management roles join `branch:<branchId>` / `branch:all` live attendance feeds; regular employees join only `user:<id>`, `role:<role>`, and `employee:<employeeId>` rooms for privacy.

- `attendance:new-punch` — Emitted to privileged branch rooms and privately to `employee:<employeeId>`
- `device:status` — Emitted when a device registers, comes online, goes offline, or updates configuration
- `attendance:sync` — Emitted when transactions sync
- `attendance:error` — Emitted on device authentication failure or communication errors

---

## 8. TeamOffice Z900 Device Integration & Missing Verification Requirements

### Verified Hardware Capabilities
- **Model:** TeamOffice Z900
- **Authentication Modes:** Face recognition, Fingerprint, RFID Card, Password
- **Connectivity:** Wi-Fi, TCP/IP, USB
- **Offline Buffering:** Stores local attendance logs internally during network outages
- **Cloud Ecosystem:** Built for Data Push / eTimeOffice cloud workflows

### What Must Be Verified on Your Physical Z900 Before Activating Live Push
Direct wireless cloud communication **cannot be claimed active** until you verify these items on the physical terminal or with TeamOffice support (`https://downloadpage.etimeoffice.com/` / `info@teamoffice.in`):
1. **Firmware Push Mode:** Check `Menu -> Comm. Settings -> Cloud Server / ADMS` on the Z900 to confirm whether custom domain/IP push URLs are unlocked or firmware-locked to `etimeoffice.com`.
2. **Wire Payload Format:** Capture or confirm from the Z900 SDK/protocol manual whether the terminal sends JSON webhooks, form-encoded data, or ZKTeco-style tab-delimited ADMS payloads (`/iclock/cdata?SN=...&table=ATTLOG`).
3. **Callback Authentication:** Confirm whether the firmware can send a custom header/token (`x-device-token`) or query parameter/secret over HTTPS.
4. **Alternative Architectures Supported by the Adapter Layer:**
   - **Direct Wi-Fi HTTPS Push (`DEVICE_PROTOCOL=http_push` or `adms_push`):** Z900 pushes over office Wi-Fi directly to your cloud VPS over HTTPS.
   - **eTimeOffice Cloud API (`DEVICE_PROTOCOL=etimeoffice_cloud`):** If the Z900 firmware is locked to eTimeOffice, configure `ETIMEOFFICE_*` env vars and implement the tenant response mapper (`DownloadPunchDataMCID`).
   - **Office Wireless LAN Sync Agent (`DEVICE_PROTOCOL=lan_sync_agent`):** If the Z900 only exposes a local TCP/SDK port on the office Wi-Fi LAN, run a lightweight local sync agent on an office PC/Raspberry Pi that pulls from the Z900 locally and forwards HMAC-signed batches over HTTPS to `POST /api/attendance/device-push`.

### Z900 Wi-Fi Setup Steps (Device Menu Reference)
1. On the Z900 terminal, enter the **Admin Menu** -> **Comm. Settings** -> **Wi-Fi**.
2. Enable Wi-Fi, select your office SSID, enter the WPA2 password, and verify the terminal obtains an IP address (or assign a static LAN IP).
3. If using **Direct Cloud Push**: open **Cloud Server Settings / ADMS** in **Comm. Settings**, enter your VPS HTTPS domain (`https://attendance.yourdomain.com`), port (`443`), and verify the push path matches `DEVICE_PUSH_PATH` once protocol verification is complete.

---

## 9. Testing Instructions

Run the automated backend integration suite (uses `mongodb-memory-server`, testing startup, MongoDB, auth, employees, devices, mappings, `501` unconfigured guard, verified HTTP push, HMAC/token auth, duplicate hash suppression, unmapped users, Socket.IO real-time delivery, CSV export, and stale-device monitoring):
```bash
cd teamoffice-attendance/backend
npm test
```

Verify frontend production build:
```bash
cd teamoffice-attendance/frontend
npm run build
```

### Manual End-to-End Test with Simulated Punch (`TEST DATA`)
1. Start MongoDB, `backend` (`npm run dev`), and `frontend` (`npm run dev`).
2. Complete Initial HR Admin Setup on `http://localhost:5173`.
3. Go to **Biometric Devices** -> Register a Z900 device (e.g. `Z900-BLR-01`, branch `HQ-BLR`).
4. Go to **Employees & Mapping** -> Add an employee with `deviceUserId: 101` mapped to `Z900-BLR-01`.
5. Go to **Live Attendance** -> Use the **Development Punch Simulator**:
   - Send `deviceUserId: 101` -> Toast `"New attendance punch received – <Name> – <Time> [TEST DATA]"` appears and row prepends immediately via Socket.IO.
   - Send `deviceUserId: 999` -> Row appears as `Unmapped Device User ID` (not discarded).
6. Go to **Attendance History** -> Filter records and click **Export CSV**.

---

## 10. Production Deployment Checklist

### Required Environment Hardening
1. Set `NODE_ENV=production` and `SIMULATOR_ENABLED=false` in backend environment variables.
2. Generate strong 32+ byte random values for `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `DEVICE_API_SECRET`.
3. Configure MongoDB Atlas / TLS (`mongodb+srv://...`) and whitelist your server's egress IP(s) in MongoDB Atlas Network Access.
4. Set `FRONTEND_URL` and `APP_PUBLIC_URL` to your exact HTTPS domain (e.g. `https://hrms.klubnikabytes.com`).
5. For single-origin deployments, set `SERVE_FRONTEND=true` (`COOKIE_SAMESITE=lax`); for split-origin deployments (e.g. Vercel frontend + Render/VPS backend), set `COOKIE_SAMESITE=none` and set `VITE_API_BASE_URL` / `VITE_SOCKET_URL` on the frontend.

### Option A: Single-Service Deployment (Render / Railway / VPS)
Includes `render.yaml` and root `package.json`:
```bash
npm run install:all
npm run build
NODE_ENV=production SERVE_FRONTEND=true npm start
```
Express serves both `/api`, `/socket.io`, and the built React SPA (`frontend/dist`) on `PORT` (default `5000`), with healthcheck at `/api/health`.

### Option B: Docker
```bash
docker build -t klubhrms:latest .
docker run -d -p 5000:5000 --env-file backend/.env -e NODE_ENV=production -e SERVE_FRONTEND=true klubhrms:latest
```

### Option C: Split Deployment (Vercel Frontend + Node Backend)
- Deploy `frontend/` to Vercel (`frontend/vercel.json` handles SPA routing) with `VITE_API_BASE_URL=https://api.yourdomain.com/api` and `VITE_SOCKET_URL=https://api.yourdomain.com`.
- Deploy `backend/` behind Nginx/Caddy/Render with HTTPS, `FRONTEND_URL=https://your-vercel-app.vercel.app`, and `COOKIE_SAMESITE=none`.

### Office Z900 Relay Agent
If your Z900 terminal is on an office Wi-Fi LAN (`192.168.1.x:5005`), run `start-office-z900-agent.bat` (or `npm run agent:z900`) on an always-on office Windows PC while the web dashboard is hosted in the cloud—punches sync directly into MongoDB Atlas in real time.
