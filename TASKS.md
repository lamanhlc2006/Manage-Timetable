# Hàng đợi task — Manage-Timetable

Agent code làm **đúng 1 task mỗi lần chạy**: task đầu tiên còn `[ ]` từ trên xuống. Quy trình chi tiết: [AGENTS.md](AGENTS.md).
Chi tiết từng mã lỗi: `docs/analysis/NN_*.md` (cột số `NN` ghi bên cạnh).

**Nhánh đợt hiện tại:** `fix/i18n-medium` (tách từ `main`).

Ký hiệu: `[ ]` chưa làm · `[x]` đã commit trên máy · `[~]` làm một phần / bị chặn (ghi lý do ngay dưới).

## Đợt 1 — xong thì dừng, chờ Claude review

- [ ] **T01** · 10 · `I18N-02`, `I18N-03`, `I18N-04` — chuỗi hardcode, locale FullCalendar/dayjs/antd.
  Code đã xong và đã kiểm tra (xem `docs/handoff/Handoff_I18N-02-03-04_20261208.md`), **chỉ còn commit**: chạy lại kiểm tra mục 4, rồi commit toàn bộ thay đổi hiện có.
- [ ] **T02** · 12 · `OPS-03` — bổ sung phần test còn thiếu ghi trong tài liệu.
- [ ] **T03** · 01 · `AUTH-09`, `AUTH-10`, `AUTH-11`, `AUTH-12` — profile, ưu tiên cookie/Bearer, rate limit, 403 tài khoản khoá.
- [ ] **T04** · 01/04/06/07 · `USR-01`, `CAT-05`, `SHR-05`, `INT-09` — chuỗi hardcode còn sót, bảng user cuộn ngang, bỏ `alert()`.
- [ ] **T05** · 08/09/10 · `TPL-06`, `ANL-06`, `SET-04`, `I18N-05`, `I18N-06` — chuỗi hardcode + màu nền cố định (dark mode), `lang` của trang, key thừa/chưa dịch.

## Đợt 2 — xong thì dừng, chờ Claude review

- [ ] **T06** · 02 · `CAL-28`, `CAL-29`, `CAL-30`, `CAL-31` — validate giới hạn, xung đột đồng thời, dọn dữ liệu khi xoá, pagination/range.
- [ ] **T07** · 02/09 · `CAL-11`, `CAL-12`, `CAL-13`, `CAL-14`, `POM-06` — toolbar mobile, Pomodoro trùng, mode week, trang legacy.
- [ ] **T08** · 03 · `REC-10`, `REC-11` — `instanceDate` qua zod, type `custom`, so exceptions.
- [ ] **T09** · 04 · `CAT-03`, `CAT-04`, `FLT-02`, `FLT-03` — seed race, quyền category, debounce, text index.
- [ ] **T10** · 05/12 · `NOT-07`, `NOT-08`, `NOT-09`, `NOT-10`, `NOT-12`, `OPS-16` — trạng thái push, modal sắp tới, bỏ polling, TTL/index, env.

## Đợt 3 — xong thì dừng, chờ Claude review

- [ ] **T11** · 06/07 · `GRP-07`, `SHR-04`, `INT-10`, `INT-11` — số thành viên, share 410/TTL, webcal token, dependency thừa.
- [ ] **T12** · 08 · `TPL-04`, `TPL-05`, `TPL-07` — template rỗng, import thừa, sinh sự kiện lặp.
- [ ] **T13** · 09/10 · `SET-05`, `SET-06`, `UI-04`, `POM-07` — tách Settings, API antd deprecated, ErrorBoundary, AudioContext.
- [ ] **T14** · 11 · `PWA-09`, `PWA-10` — dead code offlineMode, icon PNG / manifest.
- [ ] **T15** · 12 · `OPS-04`, `OPS-05`, `OPS-13`, `OPS-14`, `OPS-17`, `OPS-18` — eslint, plugin-react, CORS 500, helmet/404/logging, index, dọn dependency.

## Sau đợt 3

Sprint 4 (thời khoá biểu học tập, template builder, Google sync 2 chiều…) — chỉ làm khi người dùng thêm task mới vào đây.
