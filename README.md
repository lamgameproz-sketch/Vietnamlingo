# Vietnamlingo – bản web thật (Google + Neon + EdgeOne Makers/Pages)

Cấu trúc:
- `index.html` – giao diện (Duolingo style, chuỗi lửa, bài tập, bạn bè, chat)
- `cloud-functions/api/index.js` – API cho **EdgeOne Makers / pages.edgeone.ai** (Node.js Cloud Function, route `/api`)
- `api/index.js` – API dự phòng cho Vercel Serverless (route `/api`)
- `schema.sql` – các bảng cho Neon
- `package.json` – khai báo thư viện (`@neondatabase/serverless`, `google-auth-library`)

## 1. Neon (database)
1. Vào https://neon.tech → tạo project.
2. Mở **SQL Editor**, dán toàn bộ `schema.sql` → Run.
3. Copy **Connection string** (dạng `postgresql://...`) → dùng làm `DATABASE_URL`.

## 2. Google đăng nhập
1. https://console.cloud.google.com → APIs & Services → **Credentials** → Create credentials → **OAuth client ID** → loại **Web application**.
2. **Authorized JavaScript origins**: thêm tên miền thật của web (ví dụ tên miền EdgeOne cấp sau khi deploy) và `http://localhost:3000` nếu chạy local.
3. Copy **Client ID** (dạng `1234567890-xxxx.apps.googleusercontent.com`). Không cần sửa `index.html` – trang web tự lấy Client ID từ biến môi trường `GOOGLE_CLIENT_ID` của server.
4. Nếu gặp lỗi **401: invalid_client** hoặc **origin_mismatch**: kiểm tra lại `GOOGLE_CLIENT_ID` đã dán đúng/chưa có khoảng trắng thừa, OAuth client đúng loại **Web application**, và tên miền đang chạy đã có trong **Authorized JavaScript origins**.

## 3. Deploy lên EdgeOne Makers (https://pages.edgeone.ai)

### Cách A – Import từ Git (khuyến nghị)
1. Đẩy thư mục này lên GitHub / GitLab / Gitee / Bitbucket.
2. Vào https://pages.edgeone.ai → đăng nhập → **Create Project** → chọn **Import Git Repository** → chọn repo.
3. Cấu hình build:
   - **Framework preset**: Other / None
   - **Root directory**: `./`
   - **Output directory**: `.` (hoặc để mặc định `/`)
   - **Install command**: `npm install`
   - **Build command**: để trống
   - **Node.js version**: `20.x` (hoặc `22.x`)
4. Thêm **Environment Variables** (áp dụng cho cả Production và Preview):
   - `DATABASE_URL` = chuỗi kết nối Neon
   - `GOOGLE_CLIENT_ID` = Client ID ở bước 2
   - `JWT_SECRET` = một chuỗi ngẫu nhiên dài (vd. chạy `openssl rand -hex 32`)
5. Bấm **Start Deployment**. Sau khi xong, lấy tên miền trong **Domain Management** của project.
6. Quay lại Google Cloud Console → **Authorized JavaScript origins** → thêm tên miền EdgeOne vừa cấp (đợi vài phút để Google cập nhật), rồi mở web và đăng nhập.

### Cách B – Makers CLI
```bash
npm install -g @edgeone/makers
makers login
cd vietnamlingo-neon
makers deploy -n vietnamlingo-neon
```
Sau khi deploy, vẫn cần vào console của project để thêm 3 biến môi trường ở bước 4 và deploy lại.

### Cách C – Direct Upload
Trong console chọn **Create Project → Direct Upload** rồi kéo thả file zip này. Yêu cầu: `index.html` phải nằm ở thư mục gốc của zip (đúng như cấu trúc hiện tại).
Lưu ý: Direct Upload **không chạy `npm install`**, nên với Cloud Function dùng thư viện ngoài, ưu tiên Cách A hoặc B để EdgeOne tự cài dependency.

### Cấu hình quan trọng trên EdgeOne
- Frontend gọi `fetch('/api')`; Cloud Function nằm ở `cloud-functions/api/index.js` nên EdgeOne tự sinh route `/api`.
- Handler EdgeOne dùng dạng `export default async function onRequest(context)` và trả về `Response` (khác với Vercel `(req, res)`).
- Biến môi trường được đọc qua `context.env` (có fallback `process.env`).
- Có thể tăng thời gian chạy tối đa trong `edgeone.json` nếu cần:
  ```json
  { "cloudFunctions": { "nodejs": { "maxDuration": 30 } } }
  ```

## Deploy lên Vercel (dự phòng)
1. Đẩy thư mục này lên GitHub, hoặc chạy `npm i -g vercel && vercel` trong thư mục.
2. Vào Project → Settings → **Environment Variables**, thêm `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `JWT_SECRET`.
3. Deploy lại. Thêm tên miền Vercel vào "Authorized JavaScript origins" của Google nếu chưa.

## Admin
Người **đăng nhập Google đầu tiên** vào hệ thống tự động là Admin 👑 (hãy tự đăng nhập trước khi chia sẻ link). Admin có tab "Admin" để theo dõi mọi học sinh (email, lớp, XP, chuỗi, tiến độ từng môn).

## Lưu ý
- Chat dùng polling 1,5 giây (gần thời gian thực). Muốn đẩy tức thì có thể thêm Pusher/Ably.
- Tiến trình học do trình duyệt gửi lên nên người rành kỹ thuật có thể tự sửa XP của mình. Muốn chống gian lận cần tính XP ở server.
- Tin nhắn chỉ gửi được giữa hai người đã là bạn; chưa có chặn / báo cáo / xóa tin.
