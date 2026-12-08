# Manage-Timetable

Ứng dụng quản lý lịch trình & thời khóa biểu (React 18 + Vite + Ant Design + Express + TypeScript + MongoDB + Socket.IO + PWA).

## Cấu trúc dự án

- `backend/` — Express API, xác thực JWT qua cookie `httpOnly`, Socket.IO realtime, đồng bộ Google Calendar, Web Push & nhắc nhở qua SMTP.
- `frontend/` — React 18 SPA + PWA (`sw.js`, `manifest.json`). Khi build production, backend phục vụ trực tiếp `frontend/dist` trên cùng origin.

## Chạy ở máy local (Development)

```bash
npm run install:all
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Sau đó chạy 2 terminal:

```bash
cd backend && npm run dev
```

```bash
cd frontend && npm run dev
```

Build và chạy bản gộp giống production trên local:

```bash
npm run build
npm start
```

> Nếu chạy preview `NODE_ENV=production` qua `http://` thuần (không có HTTPS) và cần test đăng nhập trên điện thoại cùng mạng LAN, tạm đặt `COOKIE_SECURE=false` trong `backend/.env`.

---

## Triển khai (Production — Same-Origin)

Backend phục vụ luôn bundle tĩnh `frontend/dist` trên **cùng một origin** (`https://<domain>`), giúp:
- Cookie `httpOnly` (`accessToken`, `refreshToken`) hoạt động ổn định trên cả desktop và trình duyệt điện thoại (iOS Safari / Android Chrome / PWA) mà không bị chặn third-party cookie.
- Không cần cấu hình CORS cross-origin hay `VITE_API_BASE_URL`.

### 1. Tạo MongoDB Atlas

1. Tạo cluster (ví dụ M0 Free) trên [MongoDB Atlas](https://www.mongodb.com/atlas).
2. Trong **Database Access**, tạo user có quyền đọc/ghi vào database dự kiến (không dùng ký tự đặc biệt chưa URL-encode trong password).
3. Trong **Network Access**, cho phép IP của hosting (hoặc `0.0.0.0/0` nếu nền tảng hosting dùng IP động, kết hợp mật khẩu mạnh).
4. Lấy chuỗi kết nối dạng `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/manage-timetable?retryWrites=true&w=majority` cho biến `MONGO_URI`.

### 2. Chuyển dữ liệu từ MongoDB local lên Atlas (`mongodump` / `mongorestore`)

Cài đặt **MongoDB Database Tools** nếu máy chưa có `mongodump` / `mongorestore`, sau đó thực hiện:

```bash
# 1. Xuất toàn bộ collection từ database local
mongodump --uri="mongodb://127.0.0.1:27017/manage-timetable" --out=./mongo-backup

# 2. Nhập lên MongoDB Atlas (thay đúng user, password, cluster và tên DB đích)
mongorestore --uri="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/manage-timetable" ./mongo-backup/manage-timetable
```

Nếu chuyển dữ liệu từ phiên bản cũ trước đợt chuẩn hóa hash/index, chạy migration trỏ vào `MONGO_URI` của Atlas:

```bash
MONGO_URI="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/manage-timetable" npm --prefix backend run migrate:tags
MONGO_URI="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/manage-timetable" npm --prefix backend run migrate:batch2
```

> Sau khi hoàn tất, nhớ xóa thư mục `./mongo-backup` (không commit dữ liệu backup lên git).

### 3. Deploy lên hosting Node.js (Render / Railway / Fly.io / VPS)

Tạo một Web Service duy nhất từ root repo:

| Thiết lập | Giá trị |
| --- | --- |
| **Root Directory** | `.` (thư mục gốc repo) |
| **Build Command** | `npm run ci:install && npm run build` |
| **Start Command** | `npm start` |
| **Health Check Path** | `/api/health` |

Cấu hình biến môi trường trên dashboard của hosting (xem đầy đủ trong [backend/.env.example](backend/.env.example)):

- **Bắt buộc**:
  - `NODE_ENV=production`
  - `PORT` (thường hosting tự cấp, mặc định `5000`)
  - `MONGO_URI` (chuỗi `mongodb+srv://...` từ Atlas)
  - `JWT_SECRET`, `JWT_REFRESH_SECRET` (chuỗi ngẫu nhiên mạnh >= 16 ký tự, không bắt đầu bằng `CHANGE_ME`)
  - `APP_TIMEZONE=Asia/Ho_Chi_Minh`
- **Tùy chọn theo tính năng**:
  - Google Calendar Sync: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://<domain-thật>/api/auth/google/callback`, và bắt buộc `TOKEN_ENCRYPTION_KEY` (>= 32 ký tự). Nhớ thêm `GOOGLE_REDIRECT_URI` vào *Authorized redirect URIs* trong Google Cloud Console.
  - Web Push: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_MAILTO=mailto:<email>`.
  - Email nhắc lịch / xác minh đổi email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
  - Nhắc lịch khi server ngủ (hosting miễn phí): đặt `CRON_SECRET` và cấu hình dịch vụ cron ngoài (vd cron-job.org) gọi `POST https://<domain-thật>/api/cron/reminders` mỗi 1–5 phút kèm header `X-Cron-Secret: <CRON_SECRET>`. Có thể đặt `ENABLE_INTERNAL_CRON=false` để tắt cron nội bộ trong process.
  - Cookie: mặc định `secure: true` và `sameSite: 'lax'` khi `NODE_ENV=production`; backend đã bật `app.set('trust proxy', 1)` để nhận diện đúng HTTPS và IP thật qua reverse proxy.
  - Không cần đặt `ALLOWED_ORIGINS` khi deploy cùng origin.
