# Hàng đợi task — Manage-Timetable

Agent code làm **đúng 1 task mỗi lần chạy**: task đầu tiên còn `[ ]` từ trên xuống. Quy trình chi tiết: [AGENTS.md](AGENTS.md).
Chi tiết từng mã lỗi: `docs/analysis/NN_*.md` (cột số `NN` ghi bên cạnh).

**Nhánh đợt hiện tại:** `fix/batch-04` (tách từ `main`, đợt 4). Đợt 1 (PR #2), đợt 2 (PR #3) và đợt 3 (PR #4) đã merge vào `main`.

Ký hiệu: `[ ]` chưa làm · `[x]` đã commit trên máy · `[~]` làm một phần / bị chặn (ghi lý do ngay dưới).

## Đợt 1 — xong thì dừng, chờ Claude review

- [x] **T01** · 10 · `I18N-02`, `I18N-03`, `I18N-04` — chuỗi hardcode, locale FullCalendar/dayjs/antd.
  Code đã xong và đã kiểm tra (xem `docs/handoff/Handoff_I18N-02-03-04_20261208.md`), **chỉ còn commit**: chạy lại kiểm tra mục 4, rồi commit toàn bộ thay đổi hiện có.
- [x] **T02** · 12 · `OPS-03` — bổ sung phần test còn thiếu ghi trong tài liệu.
- [x] **T03** · 01 · `AUTH-09`, `AUTH-10`, `AUTH-11`, `AUTH-12` — profile, ưu tiên cookie/Bearer, rate limit, 403 tài khoản khoá.
- [x] **T04** · 01/04/06/07 · `USR-01`, `CAT-05`, `SHR-05`, `INT-09` — chuỗi hardcode còn sót, bảng user cuộn ngang, bỏ `alert()`.
- [x] **T05** · 08/09/10 · `TPL-06`, `ANL-06`, `SET-04`, `I18N-05`, `I18N-06` — chuỗi hardcode + màu nền cố định (dark mode), `lang` của trang, key thừa/chưa dịch.

## Đợt 2 — xong thì dừng, chờ Claude review

- [x] **T06** · 02 · `CAL-28`, `CAL-29`, `CAL-30`, `CAL-31` — validate giới hạn, xung đột đồng thời, dọn dữ liệu khi xoá, pagination/range.
- [x] **T07** · 02/09 · `CAL-11`, `CAL-12`, `CAL-13`, `CAL-14`, `POM-06` — toolbar mobile, Pomodoro trùng, mode week, trang legacy.
- [x] **T08** · 03 · `REC-10`, `REC-11` — `instanceDate` qua zod, type `custom`, so exceptions.
- [x] **T09** · 04 · `CAT-03`, `CAT-04`, `FLT-02`, `FLT-03` — seed race, quyền category, debounce, text index.
- [x] **T10** · 05/12 · `NOT-07`, `NOT-08`, `NOT-09`, `NOT-10`, `NOT-12`, `OPS-16` — trạng thái push, modal sắp tới, bỏ polling, TTL/index, env.

## Đợt 3 — xong thì dừng, chờ Claude review

- [x] **T11** · 06/07 · `GRP-07`, `SHR-04`, `INT-10`, `INT-11` — số thành viên, share 410/TTL, webcal token, dependency thừa.
- [x] **T12** · 08 · `TPL-04`, `TPL-05`, `TPL-07` — template rỗng, import thừa, sinh sự kiện lặp.
- [x] **T13** · 09/10 · `SET-05`, `SET-06`, `UI-04`, `POM-07` — tách Settings, API antd deprecated, ErrorBoundary, AudioContext.
- [x] **T14** · 11 · `PWA-09`, `PWA-10` — dead code offlineMode, icon PNG / manifest.
- [x] **T15** · 12 · `OPS-04`, `OPS-05`, `OPS-13`, `OPS-14`, `OPS-17`, `OPS-18` — eslint, plugin-react, CORS 500, helmet/404/logging, index, dọn dependency.

## Đợt 4 — App điện thoại + dữ liệu dùng chung PC/điện thoại — xong thì dừng, chờ Claude review

Hướng đã chọn: 1 server (backend + frontend cùng domain) + MongoDB Atlas; điện thoại dùng PWA (cài lên màn hình chính), Android có thể đóng gói thêm bằng Capacitor.
Việc tạo tài khoản Atlas / hosting do người dùng tự làm, agent chỉ chuẩn bị code + hướng dẫn.

- [x] **T16** · Chuẩn bị deploy cùng origin — backend phục vụ luôn `frontend/dist` (cookie httpOnly chạy được trên điện thoại, không cần CORS), `app.set('trust proxy', 1)`, cookie `secure` + `sameSite` đúng khi production, script build/start gộp ở root, chỉnh CSP của `helmet` cho frontend (Google Fonts, socket.io, `sw.js`), `.env.example` đủ biến, mục "Triển khai" trong `README.md` (Atlas + hosting, chuyển dữ liệu bằng `mongodump`/`mongorestore`).
- [ ] **T16b** · (thêm khi review T16) Link xác minh email — `GET /api/auth/verify-email` đang trả JSON thô cho người bấm link trong email. Đổi sang redirect về trang frontend (vd `/settings?email_verified=success|invalid|taken`), frontend đọc query hiện thông báo (i18n vi/en) rồi xoá query. Giữ JSON khi request có `Accept: application/json`. Có test BE + FE.
- [ ] **T17** · Nhắc lịch khi server ngủ — thêm endpoint `POST /api/cron/reminders` bảo vệ bằng secret header (`CRON_SECRET`) chạy đúng logic `reminderCron`; cron nội bộ bật/tắt bằng env. Có test.
- [ ] **T18** · PWA trên điện thoại — (icon PNG, maskable, `apple-touch-icon`, bỏ khoá `portrait` đã xong ở T14) meta iOS (`apple-mobile-web-app-*`), nút/hướng dẫn "Cài ứng dụng" (Android `beforeinstallprompt`, iOS hướng dẫn Share → Thêm vào MH chính). Phần trùng `PWA-10` (T14) đã làm thì bỏ qua.
- [ ] **T19** · Giao diện mobile — rà các màn chính ở 375 px (lịch, form sự kiện, chi tiết, cài đặt, nhóm, thống kê): không tràn ngang, nút đủ lớn, safe-area, điều hướng dưới cho mobile. Phần trùng `CAL-11` (T07) đã làm thì bỏ qua.
- [ ] **T20** · (Tuỳ chọn) App Android bằng Capacitor — thư mục `mobile/`, `server.url` trỏ domain đã deploy (giữ cookie cùng origin), hướng dẫn build APK cài tay trong `README.md`. Chỉ làm khi đã có domain thật.

## Sau đợt 4

Sprint 4 (thời khoá biểu học tập, template builder, Google sync 2 chiều…) — chỉ làm khi người dùng thêm task mới vào đây.
