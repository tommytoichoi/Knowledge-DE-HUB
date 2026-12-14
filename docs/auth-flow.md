# Đăng nhập thật: BE-06 → BE-10

## Mô hình

Mật khẩu được hash bằng bcrypt, cost 12. Khi đăng nhập đúng, API sinh 32 byte ngẫu
nhiên, mã hóa thành cookie `dehub_session`. Database chỉ lưu SHA-256 của các byte
token, không lưu raw token hay mật khẩu gốc.

Session có hạn 14 ngày, không tự kéo dài mỗi request. Cookie dùng `HttpOnly`,
`SameSite=Lax`, `Path=/`; `APP_ENV=prod` bật `Secure` và cần HTTPS. FE không đọc token
và không dùng localStorage làm nguồn xác thực.

```mermaid
sequenceDiagram
    participant FE as React
    participant API as Auth controller/service
    participant Users as Users service
    participant PG as PostgreSQL
    FE->>API: POST /auth/login {email,password}
    API->>Users: GetByEmail
    Users->>PG: Đọc tài khoản
    API->>API: So sánh bcrypt
    API->>PG: Transaction: khóa user, kiểm tra lại, tạo session, last_login_at, audit
    PG-->>API: Commit
    API-->>FE: {id,name,role} + cookie HttpOnly
    FE->>API: GET /auth/me + cookie tự gửi bởi browser
    API->>PG: Tìm hash session + user active + thời hạn
    API-->>FE: {id,name,role} hiện tại
```

## Code nằm đâu?

| Trách nhiệm | File/package |
|---|---|
| CLI tạo tài khoản | `backend/cmd/admin`, `internal/app/admin.go` |
| Validate tài khoản, hash mật khẩu | `modules/users/service/impl/user_service_impl.go`, `platform/password` |
| Interface auth | `modules/auth/service/auth_service.go` |
| Logic login, random token, hash token | `modules/auth/service/impl/auth_service_impl.go` |
| Interface session repository | `modules/auth/repository/session_repository.go` |
| Transaction và query session/audit | `modules/auth/repository/impl/session_repository.go`, `queries/auth.sql` |
| Request/response fields | `modules/auth/dto/auth.go` |
| Cookie, form JSON, rate limit | `modules/auth/controller/auth_controller.go`, `login_limiter.go` |
| Session context và role middleware | `modules/auth/controller/session_middleware.go` |
| Constructor/route wiring, cleanup lifecycle | `internal/app/auth.go`, `router.go`, `cmd/api/main.go` |
| FE session và HTTP client | `frontend/src/auth/auth-provider.tsx`, `api.ts` |
| Login form và logout UI | `frontend/src/pages/login-page.tsx`, `components/account-menu.tsx` |

Auth gọi Users qua service interface. Auth repository khóa user và cập nhật
`last_login_at` trong transaction đăng nhập để tránh tạo session bằng mật khẩu đã
thay đổi hoặc tài khoản đã bị khóa trong lúc bcrypt đang chạy. Các metadata này
thuộc luồng auth; thao tác quản trị tài khoản vẫn thuộc Users/BE-15.

## Contract HTTP

Prefix: `/api/v1`.

| Method/path | Thành công | Các lỗi chính |
|---|---|---|
| `POST /auth/login` với JSON `{email,password}` | `200 {id,name,role}` và session cookie | `400` JSON sai, `415` sai Content-Type, `401` sai credentials/inactive/external-only, `429` bị giới hạn |
| `POST /auth/logout` | `204`, xóa session và clear cookie | `500` nếu không revoke được; FE giữ trạng thái để thử lại |
| `GET /auth/me` | `200 {id,name,role}` | `401` chưa đăng nhập/token hết hạn hoặc không hợp lệ; `500` khi lỗi database |

Response không có password hash hoặc token. Unknown email, sai mật khẩu và user
inactive có cùng response 401. Account không có mật khẩu dùng dummy bcrypt tương
tự unknown account. Login và logout được audit; token/mật khẩu không vào audit.

Middleware load session lấy role/name/is_active từ DB mỗi request. `RequireUser`
chỉ chấp nhận role `user` cho vùng private; `RequireAdmin` chỉ chấp nhận `admin`.
API đọc sách nhận optional session và áp dụng guest/member/plan policy, vẫn từ chối admin
(xem [reading access](adr/0007-published-reading-access.md)). Admin content đã có;
admin overview vẫn chờ BE-16. Middleware
được kiểm tra trên các route test, không tạo API giả chỉ để thể hiện phân quyền.

API cleanup session hết hạn lúc khởi động và mỗi giờ; context bị hủy khi API tắt.
Session hết hạn đã bị từ chối ngay lúc đọc, không cần đợi cleanup chạy.

## Chạy và tạo tài khoản đầu tiên

Từ repo root, build image mới rồi chạy:

```bash
docker compose --profile api up -d --build
docker compose --profile api run --rm --entrypoint /admin api create-user --email admin@example.com --name "Admin" --role admin
```

CLI hỏi mật khẩu và nhập lại để xác nhận, không hiển thị ký tự. Mật khẩu cần ít
nhất 10 ký tự và tối đa 72 byte UTF-8 vì giới hạn bcrypt. CLI không nhận mật khẩu
qua flag/environment variable. Dùng terminal tương tác; không thêm `-T`.

Tạo learner để đọc sách (admin chỉ có khu quản trị):

```bash
docker compose --profile api run --rm --entrypoint /admin api create-user --email reader@example.com --name "Reader" --role user
```

Tên/email ở ví dụ là dữ liệu minh họa; chọn tài khoản của bạn và tự nhập mật khẩu
ở prompt. Các bài test chỉ tạo tài khoản trong PostgreSQL tạm.

Chạy FE bằng Node 24:

```bash
cd frontend
nvm use 24
npm ci
npm run dev -- --host 127.0.0.1 --strictPort
```

Mở `http://127.0.0.1:5173/login`, nhập email/mật khẩu. Khi refresh, FE tải `/auth/me`
trước khi mở private routes. Khi quay lại tab, FE kiểm tra lại session. Lỗi server
hiển thị màn hình retry; 401 mới được hiểu là signed out. Logout chỉ xóa trạng thái
FE sau khi server xác nhận revoke thành công.

Vite mặc định proxy API đến `localhost:8080`. Khi test bằng cổng khác, có thể đặt
`API_PROXY_TARGET=http://127.0.0.1:<port>` cho tiến trình Vite; biến này chỉ dùng ở
dev server, không chứa secret hay được đưa vào client bundle.

## Giới hạn login và cùng origin

- Mỗi IP peer: burst 20, thêm một lượt mỗi 10 giây.
- Mỗi email đã normalize: burst 5, thêm một lượt mỗi phút; limiter không lưu email
  nguyên văn. Map có giới hạn 10.000 bucket và dọn bucket không dùng sau một giờ.
- Limiter nằm trong RAM của một API instance; restart sẽ reset. Chưa có limiter
  phân tán cho nhiều replica.
- Không tin `X-Forwarded-For`/`X-Real-IP` do client gửi. Qua Vite/reverse proxy,
  nhiều user có thể chung một peer IP. Production cần chính sách trusted proxy
  riêng trước khi sử dụng IP gốc để limit.
- `http.CrossOriginProtection` chặn mutation khác origin bằng Fetch Metadata/Origin;
  reverse proxy phải giữ đúng Host. Login yêu cầu `application/json`. Cookie auth
  endpoints dùng same-origin, không bật wildcard CORS.
- Cookie chỉ gửi cho host nơi đăng nhập: dùng thống nhất `localhost` hoặc
  `127.0.0.1` khi chạy thử.

## Kiểm chứng

Automated tests được giữ trong repo:

- `backend/internal/app/auth_test.go`: bcrypt cost, validate tạo user, HTTP login/me/
  logout, token hash, cookie flags, inactive, expiry/cleanup, current role, audit và
  rollback khi audit lỗi, cross-origin, rate limit, credential thay đổi trước commit.
- `modules/auth/controller/login_limiter_test.go`: giới hạn IP/email và concurrency.
- `internal/architecture/layers_test.go`: dependency vẫn theo structure đã chốt.
- `frontend/tests/auth.test.mjs`: client transport, phân biệt 401 với server error,
  session response, logout failure và local redirect. Chạy `cd frontend && npm test`.
- CI chạy Go race tests với PostgreSQL riêng và FE test/lint/build. Trạng thái
  GitHub CI chỉ được xác nhận sau khi push/PR; không suy từ test local.

Browser smoke đã pass trên Chromium với tài khoản do CLI tạo trong PostgreSQL tạm
và cổng ngẫu nhiên: deep link `/admin` khi signed out, localStorage demo bị bỏ qua,
login sai/đúng, refresh giữ session, role redirects, logout lỗi/thành công, session
hết hạn và retry khi API 503. Đã xem screenshot desktop/mobile, kiểm tra dark mode,
thứ tự Tab giữa input và không tràn ngang ở viewport 375px. Các kiểm tra browser
là smoke local, không phải kiểm chứng deployment/remote CI.

## Lỗi bootstrap phát hiện lúc chạy browser

Khi mở thẳng `/admin`, effect invalidate router cũ có thể chạy lúc FE vẫn đang
chờ `/auth/me`, trước khi RouterProvider cung cấp auth context. Guard đọc
`auth.user` từ context chưa có và trang báo lỗi.

Sửa tại `frontend/src/app.tsx`: chỉ invalidate sau khi session bootstrap hoàn tất
và không có lỗi kiểm tra session. Màn hình loading/retry giữ private routes chưa
được mount trong thời gian đó. Browser smoke kiểm tra lại deep link và refresh;
build/typecheck đơn thuần không chứng minh được trường hợp này.

Nguồn: [bcrypt](https://pkg.go.dev/golang.org/x/crypto/bcrypt),
[nhập mật khẩu ẩn](https://pkg.go.dev/golang.org/x/term),
[CrossOriginProtection](https://pkg.go.dev/net/http#CrossOriginProtection).
