# Quy tắc cho agent code — Manage-Timetable

Áp dụng cho mọi AI agent (Claude Code, Codex, Cursor…) viết code trong repo này.
Quy trình: **agent code → reviewer (Claude) review → reviewer commit**. Agent code **không tự commit**.

## 1. Nguồn việc

- Danh sách lỗi / tính năng nằm ở `docs/analysis/` (bắt đầu từ `00_ProjectOverview_v1.0.md`). Đây là nguồn duy nhất.
- Mỗi task = 1 hoặc vài mã lỗi (vd `I18N-03`, `OPS-03`). Trước khi sửa, mở đúng `file:line` ghi trong tài liệu và **xác minh lỗi còn tồn tại** (số dòng có thể đã lệch).
- Thứ tự ưu tiên hiện tại (cập nhật 08/12/2026):
  1. Medium còn mở: `I18N-02` (phần còn lại), `I18N-03`, `I18N-04`, `OPS-03` (phần test còn thiếu).
  2. Low còn mở (~53 mục) theo thứ tự file 01 → 12.
  3. Sprint 4 — mở rộng (mục 10 trong `00_ProjectOverview`): thời khoá biểu học tập, template builder, RRULE nâng cao… Chỉ làm khi người dùng giao.
- Không tự mở rộng phạm vi. Thấy lỗi khác ngoài task → ghi vào báo cáo bàn giao, không sửa luôn.

## 2. Nhánh & commit

- Làm trên nhánh riêng tách từ `main`: `fix/<ma-loi>` hoặc `feat/<ten-ngan>`. Không làm thẳng trên `main`.
- **KHÔNG `git commit`, KHÔNG `git push`, KHÔNG `git reset --hard` / `git rebase` / force push.** Để thay đổi ở working tree cho reviewer.
- Không thêm dòng `Co-Authored-By`, "Generated with Claude Code" hay bất kỳ ghi công AI nào vào commit message, PR, comment code.

## 3. Quy ước code

- Backend: Express + TypeScript + Mongoose, validate bằng zod (`backend/src/validations`). Controller → service → model, giữ đúng cấu trúc thư mục `backend/src`.
- Frontend: React 18 + Vite + antd 5 + i18next. Mọi chuỗi hiển thị phải qua `t('...')` và có key ở **cả** `vi` và `en` (có test chặn key thiếu). Không dùng pattern `t('x') || 'fallback'`.
- Thời gian: tính theo `User.timezone` / `APP_TIMEZONE`, không dùng `setHours` local trộn với `getUTC*`. Dùng dayjs có plugin tz.
- Đổi data model: field mới phải tuỳ chọn hoặc kèm script migration trong `backend/src/scripts` + lệnh npm.
- Không commit `.env`, không hard-code secret / tài khoản mặc định / dữ liệu cá nhân thật. Secret mới → thêm vào `backend/.env.example` với giá trị giả.
- Không comment kiểu "fixed bug X" trong code; giải thích *vì sao* nếu cần.
- Viết test cho mọi lỗi đã sửa (BE: jest trong `backend/tests`; FE: vitest trong `frontend/src/__tests__`).

## 4. Kiểm tra bắt buộc trước khi bàn giao

```
cd backend  && npx tsc --noEmit && npx jest
cd frontend && npx tsc --noEmit && npx vitest run && npm run build
```

- Lỗi liên quan thời gian: chạy jest với **cả** `TZ=UTC` và `TZ=Asia/Ho_Chi_Minh`.
- Lỗi giao diện: chạy `npm run dev` (FE :5173, BE :5000) và kiểm tra trên trình duyệt. Nếu không kiểm tra được thì ghi rõ "chưa test trên trình duyệt".
- Mọi lệnh phải xanh. Không xoá / skip test để cho qua.

## 5. Cập nhật tài liệu

- Sau khi kiểm tra ở mục 4 pass: thêm `✅ DD/MM/YYYY` vào cột Mô tả của mã lỗi, đánh dấu `[x]` checklist tương ứng trong file `docs/analysis/NN_*.md`.
- Sửa một phần → dùng `🟡 DD/MM/YYYY một phần — <còn thiếu gì>`.
- Không ghi "đã sửa" khi chưa chạy kiểm tra.

## 6. Bàn giao cho reviewer

Khi xong, tạo file `docs/handoff/Handoff_<MaLoi>_<YYYYMMDD>.md` (thư mục `docs/` không được commit) gồm:

1. Nhánh đang làm, danh sách mã lỗi đã xử lý.
2. Danh sách file đã sửa + tóm tắt thay đổi từng file.
3. Kết quả từng lệnh ở mục 4 (số test pass / fail).
4. Những gì **chưa** kiểm tra được, rủi ro, lỗi phát hiện thêm.
5. Đề xuất commit message theo Conventional Commits, tiếng Việt, ví dụ:
   `fix(i18n): FullCalendar và antd đổi ngôn ngữ theo cài đặt`

Sau đó dừng lại và báo người dùng: "Đã xong, chờ review".

## 7. Việc của reviewer (Claude)

- Đọc file handoff, `git diff`, chạy lại toàn bộ kiểm tra ở mục 4.
- Lỗi → ghi nhận xét vào cuối file handoff, trả lại agent code sửa.
- Đạt → reviewer commit (không ghi công AI), push nhánh khi người dùng đồng ý, rồi merge / mở PR theo yêu cầu.
