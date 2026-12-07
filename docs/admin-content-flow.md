# Admin content: flow và API contract

## 1. Nguyên lý

Admin quản lý sách/chương ở cùng module `content` với reader. Request đi qua
session + RequireAdmin → controller → service interface/impl → repository
interface/impl → sqlc/pgx → PostgreSQL. Actor audit luôn lấy từ session, không
nhận actor ID từ client. Guest 401, learner 403. API đọc learner tiếp tục chỉ trả
nội dung khi cả sách và chương là published.

Một resource có `updatedAt` như phiên bản. Client gửi nguyên chuỗi timestamp đã
nhận khi sửa/xóa; server kiểm tra dưới lock trong transaction. Hai lần lưu cùng
phiên bản chỉ có một thành công, lần còn lại trả 409. FE giữ draft để người dùng
quyết định reload. Slug trùng cũng trả 409; có thể chọn slug khác.

Audit và thay đổi nội dung commit cùng nhau. Audit lỗi thì nội dung/version đều
rollback. Sửa/thêm/xóa/reorder chương cũng tăng version sách: form xóa sách hoặc
sắp xếp mục lục cũ không được âm thầm bỏ qua một chương vừa xuất hiện.
Migration `00002_content_versions.sql` dùng clock_timestamp với bước tăng tối
thiểu 1 microsecond cho sách/chương; không sửa migration v1 hay version user.

## 2. Flow dùng trong dự án

1. Tạo admin bằng CLI (hidden password prompt), đăng nhập → `/admin` → Books.
2. New book → nhập title/slug → Create draft.
3. Chapters → Add chapter → metadata và Markdown cơ bản → Create chapter draft.
4. Mở chương vừa tạo, đổi Chapter status thành Published → Save chapter.
5. Details → đổi Book status thành Published → Save book.
6. Learner đăng nhập bằng account role user → sách xuất hiện trên kệ → đọc.
7. Đổi chương/sách về Draft rồi lưu → learner không còn đọc được phần đó sau refresh.

Admin có thể đổi thứ tự bằng nút lên/xuống. Khi tìm kiếm sách, cần clear search
để sắp xếp toàn bộ kệ. Xóa sách/chương yêu cầu nhập đúng slug; xóa sách xóa kèm
mọi chương. Không có hard delete account trong chức năng này.

Form có nhãn, lỗi field, loading/error/retry, thông báo lưu thành công và cảnh báo
unsaved changes khi đổi tab/chương/route hoặc đóng tab trình duyệt. Một request
lỗi hoặc background refetch lỗi không làm mất form đang nhập. Reload latest là
thao tác chủ động thay bản đang soạn bằng bản hiện tại trên server.

## 3. Contract cơ bản

Tất cả đường dẫn dưới `/api/v1/admin`. JSON camelCase, lỗi theo httpx hiện có.
Response list là mảng (rỗng là `[]`); success có private/no-store. Book summaries
có cover fields, status/position/updatedAt và counts gồm draft; book detail có
chapter summaries, không tải toàn bộ body. Chapter GET trả bodyMd/tags/level.

| Method | Path | Body / hành vi |
|---|---|---|
| GET | `/books?q=...` | Tìm theo title/slug, gồm draft, theo position |
| POST | `/books` | slug/title, optional subtitle/eyebrow; luôn tạo draft, nối cuối |
| GET | `/books/{slug}` | Chi tiết sách + mục lục gồm draft |
| PATCH | `/books/{slug}` | updatedAt + các field cần đổi: slug/title/subtitle/eyebrow/status |
| DELETE | `/books/{slug}?confirm=true` | `{updatedAt}`; cascade chương; thiếu confirm → 422 |
| PUT | `/books/reorder` | `{items:[{slug,updatedAt},...]}` đủ toàn bộ sách |
| POST | `/books/{slug}/chapters` | updatedAt của **sách**, slug/title, optional level/tags/bodyMd; luôn draft |
| GET | `/books/{slug}/chapters/{chapterSlug}` | Chương đúng cuốn, gồm draft |
| PATCH | `/books/{slug}/chapters/{chapterSlug}` | updatedAt của **chương** + slug/title/level/tags/bodyMd/status |
| DELETE | `/books/{slug}/chapters/{chapterSlug}?confirm=true` | `{updatedAt}` của chương |
| PUT | `/books/{slug}/chapters/reorder` | `{updatedAt,items:[{slug,updatedAt},...]}`; phiên bản sách + đủ toàn bộ chương |

PATCH: field bỏ qua được giữ nguyên; JSON null chỉ được phép xóa subtitle,
eyebrow và level. Không nhận null cho slug/title/status/bodyMd/tags. Slug
lowercase-kebab tối đa 120 ký tự và duy nhất (chapter slug duy nhất toàn hệ
thống); title sách tối đa 120/chương 160 ký tự. Body tối đa 500000 byte UTF-8;
tối đa 20 tag duy nhất, mỗi tag 40 ký tự. Chương sai cuốn trả 404. Request chứa
field ngoài phạm vi hiện tại, ví dụ accessLevel, bị từ chối.

Reorder dùng danh sách đầy đủ với phiên bản từng mục; thiếu/thêm mục hoặc phiên
bản cũ trả 409, duplicate slug/input sai trả 422. Deferrable unique positions cho
phép hoán đổi trong một transaction. Các ghi admin dùng cùng advisory lock với
ingest để bảo vệ thứ tự kể cả khi catalog chưa có dòng nào. Khóa này serialize
các lần ghi nội dung; reader SELECT không bị chặn bởi advisory lock.

Audit actions: book.create/update/delete/reorder và chapter.create/update/delete/reorder.
Đổi status qua PATCH ghi update với fromStatus/toStatus. Xóa sách ghi số chương
đã cascade; audit không chứa toàn bộ body Markdown (revisions là CNT-05).

## 4. Đường dẫn source

| Phần | Source |
|---|---|
| HTTP/DTO | `backend/internal/modules/content/controller/admin_content_controller.go`, `dto/admin_content.go` |
| Business rules | `content/service/admin_content_service.go`, `service/impl/admin_content_service_impl.go` |
| Persistence/transaction | `content/repository/admin_content_repository.go`, `repository/impl/admin_content_repository.go` |
| SQL | `backend/queries/admin_content.sql`; generated code trong platform/dbgen |
| Composition | `backend/internal/app/content.go`, `router.go`, `cmd/api/main.go` |
| FE | `frontend/src/features/admin-content/` và `pages/admin/admin-books-page.tsx`, `admin-book-page.tsx` |
| Main integration test | `backend/internal/app/admin_content_test.go` |

## 5. Phạm vi và nghiệm thu (2026-12-07)

CNT-01 core và CNT-02 quản lý cơ bản đã có. Full CNT-01 còn chờ
access_level/preview_ratio và API enforce access trong ACC/PLN. Cover hiện là
preview của dữ liệu đang có; đổi màu/upload thuộc CNT-03. Textarea Markdown
hiện tại có Save rõ ràng, không có CodeMirror/live preview/autosave (CNT-04).
Revisions/restore (CNT-05), quản lý users (BE-15) và monitoring (BE-16) chưa có.

Đã chạy Go build/vet và race suite với PostgreSQL 17 tạm, migration up/down/up.
Case mới tập trung CRUD/publish/ẩn draft, 401/403, sai scope, trùng slug, PATCH
null/omitted, hai writer cùng phiên bản, reorder, audit rollback và delete cascade.
Chromium dùng API/DB thật: tạo/publish → learner đọc, unpublish → biến mất,
409 giữ draft + hủy navigation + reload chủ động, typed delete; kiểm tra màn
Details 390px không tràn ngang, không có browser page error. FE lint/build và
client tests chạy cục bộ; không chạy ma trận browser/device hoặc remote CI.

## Chạy local

Từ repo root, build image và áp migration trước API:

```sh
docker compose --profile api up -d --build
```

Nếu chưa có admin:

```sh
docker compose --profile api run --rm --entrypoint /admin api create-user --email admin@example.com --name "Admin" --role admin
```

Nhập mật khẩu tại terminal, không gửi vào chat. Mở FE `/login` → Books.
Không cần import lại catalog sau khi sửa nội dung ở admin. Import mặc định vẫn
giữ các bản ghi đã có; chỉ dùng overwrite khi chủ động muốn thay bằng seed.
