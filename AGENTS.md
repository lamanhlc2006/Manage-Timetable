# Quy tắc cho agent code — Manage-Timetable

Áp dụng cho mọi AI agent (Claude Code, Codex, Cursor…) viết code trong repo này.

Quy trình: **mỗi lần chạy làm đúng 1 task → kiểm tra → commit trên máy (không push) → báo lại người dùng và dừng**.
Hết một đợt task, Claude review cả nhánh một lượt rồi push + mở PR.

## 1. Nguồn việc

- Hàng đợi task: [TASKS.md](TASKS.md). Làm task **đầu tiên còn `[ ]`**, từ trên xuống. Không nhảy cóc, không gộp 2 task.
- Chi tiết mã lỗi: `docs/analysis/NN_*.md`. Mở đúng `file:line` ghi trong tài liệu và **xác minh lỗi còn tồn tại** trước khi sửa (số dòng có thể đã lệch). Lỗi đã hết thì ghi lại trong báo cáo, không sửa bừa.
- Không mở rộng phạm vi. Thấy lỗi khác ngoài task → ghi vào báo cáo, không sửa luôn.
- Task là dòng cuối của một đợt (ngay trước tiêu đề đợt kế tiếp) → sau khi xong, **không** làm sang đợt sau; báo người dùng gọi Claude review.

## 2. Nhánh & git

- Làm trên **nhánh đợt hiện tại** ghi ở đầu `TASKS.md`. Chưa ở nhánh đó thì `git switch <nhánh>`; chưa có thì tạo từ `main`. Không làm trên `main`.
- Trước khi bắt đầu: `git status` phải sạch (trừ thư mục `docs/` bị ignore). Có thay đổi lạ không thuộc task → dừng, báo người dùng (ngoại lệ: task ghi rõ "chỉ còn commit" thay đổi có sẵn, như T01).
- Mỗi task = **1 commit** trên máy, gồm code + test + dòng đánh dấu trong `TASKS.md`.
- **KHÔNG `git push`**, không `git reset --hard`, không `rebase`, không `commit --amend` commit cũ, không force push, không merge vào `main`.
- Commit message: Conventional Commits, tiếng Việt, có mã task và mã lỗi. Ví dụ:
  ```
  fix(i18n): FullCalendar và antd đổi ngôn ngữ theo cài đặt

  T01 · I18N-02, I18N-03, I18N-04
  - <thay đổi chính 1>
  - <thay đổi chính 2>
  - Chưa test trên trình duyệt: <nếu có>
  ```
- **Không** thêm `Co-Authored-By`, "Generated with …" hay bất kỳ ghi công AI nào vào commit, comment code, tài liệu.

## 3. Quy ước code

- Backend: Express + TypeScript + Mongoose, validate bằng zod (`backend/src/validations`). Controller → service → model, giữ cấu trúc `backend/src`.
- Frontend: React 18 + Vite + antd 5 + i18next. Mọi chuỗi hiển thị qua `t('...')`, có key ở **cả** `vi` và `en` (có test chặn key thiếu). Không dùng `t('x') || 'fallback'`.
- Thời gian: theo `User.timezone` / `APP_TIMEZONE`, không trộn `setHours` local với `getUTC*`. Dùng dayjs + plugin tz.
- Đổi data model: field mới phải tuỳ chọn, hoặc kèm script migration trong `backend/src/scripts` + lệnh npm.
- Không commit `.env`, không hard-code secret / tài khoản mặc định / dữ liệu cá nhân thật. Biến môi trường mới → thêm vào `backend/.env.example` với giá trị giả.
- Không comment kiểu "fixed bug X" trong code; chỉ giải thích *vì sao* khi cần.
- Mỗi lỗi đã sửa phải có test (BE: jest trong `backend/tests`; FE: vitest trong `frontend/src/__tests__`). Lỗi thuần giao diện không test được thì ghi rõ.

## 4. Kiểm tra bắt buộc trước khi commit

```
cd backend  && npx tsc --noEmit && npx jest
cd frontend && npx tsc --noEmit && npx vitest run && npm run build
```

- Lỗi liên quan thời gian: chạy jest với **cả** `TZ=UTC` và `TZ=Asia/Ho_Chi_Minh`.
- Lỗi giao diện: nếu chạy được `npm run dev` (FE :5173, BE :5000) thì kiểm tra trên trình duyệt; không được thì ghi "chưa test trên trình duyệt".
- Mọi lệnh phải xanh. **Không** xoá / skip / sửa test cho qua. Không làm xanh được → không commit, đánh `[~]` trong `TASKS.md`, ghi lý do và báo người dùng.

## 5. Cập nhật tài liệu (trước khi commit)

- `docs/analysis/NN_*.md`: thêm `✅ DD/MM/YYYY` vào cột Mô tả của mã lỗi và `[x]` checklist tương ứng. Sửa một phần → `🟡 DD/MM/YYYY một phần — <còn thiếu gì>`. (Thư mục `docs/` không được commit, chỉ cập nhật trên máy.)
- `TASKS.md`: đổi `[ ]` của task thành `[x]` (hoặc `[~]` + lý do).
- Không ghi "đã sửa" khi chưa chạy kiểm tra ở mục 4.

## 6. Báo lại người dùng rồi dừng

Sau khi commit, trả lời người dùng **ngắn gọn** theo mẫu dưới rồi **dừng hẳn**, không tự làm task tiếp:

```
✅ Xong T0x — <tên ngắn>  (commit <hash 7 ký tự> trên nhánh <nhánh>)
- Mã lỗi: ... (đã sửa / một phần / không còn tồn tại)
- Kiểm tra: BE tsc ✓ jest N/N · FE tsc ✓ vitest N/N · build ✓
- Chưa kiểm tra được: ...
- Lỗi phát hiện thêm (chưa sửa): ...
Task tiếp theo: T0y — <tên ngắn>   |   hoặc: "Hết đợt N — gọi Claude review nhánh <nhánh>"
```

## 7. Việc của reviewer (Claude), sau mỗi đợt

- Xem `git log main..<nhánh>` và `git diff main...<nhánh>`, chạy lại toàn bộ kiểm tra ở mục 4 một lần.
- Lỗi nhỏ → reviewer sửa luôn trong commit riêng. Lỗi lớn → thêm task sửa vào đầu `TASKS.md` để agent code làm lại.
- Đạt → push nhánh, mở PR vào `main`, merge khi người dùng đồng ý. Sau đó cập nhật "Nhánh đợt hiện tại" trong `TASKS.md` cho đợt kế tiếp.
