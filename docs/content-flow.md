# Content: import, API và reader

## 1. Nguyên lý

PostgreSQL sở hữu nội dung sau khi import (ADR-0003). Markdown/YAML là seed để
khởi tạo; FE không đóng gói bản sao Markdown. Lưu bản nháp ở admin giữ nguyên bản learner đang đọc; chỉ Publish mới cập nhật
publication mà read API phục vụ. Xem [ADR-0005](adr/0005-drafts-and-publications.md). Admin CRUD thuộc CNT-01…CNT-05, chưa nằm trong cụm BE-11…BE-13.

```text
content/books.yaml + content/<chapter-slug>.md
  → cmd/ingest → content/service/impl (parse + validate toàn bộ)
  → content/repository/impl (plan + transaction) → sqlc → PostgreSQL

GET /api/v1/books… → session + RequireUser → controller → service
  → repository → sqlc → PostgreSQL → response DTO → TanStack Query → shelf/reader
```

## 2. Catalog và quy tắc import

`content/books.yaml` chứa 11 cuốn, cover và thứ tự 46 chương của UI cũ. Slug
chương là duy nhất toàn hệ thống. Mỗi file Markdown cần frontmatter `title`,
`status` (`draft`/`published`); `tags`, `level`, `updated` là tùy chọn. `level`
chấp nhận beginner/intermediate/advanced; `updated` nếu có dùng YYYY-MM-DD.
Body lưu nguyên Markdown sau frontmatter; `updated_at` DB là thời điểm thay đổi
nội dung trong hệ thống, không lấy ngày cũ từ frontmatter.

Chương có trong catalog nhưng chưa có file được seed thành placeholder published,
body rỗng, `written: false`, hiện “soon”. Chương có file đặt `status: draft` bị
ẩn cả mục lục lẫn body. Sách draft ẩn mọi chương bên trong. File Markdown chưa
được gán vào sách, slug trùng, field YAML lạ hay metadata sai đều báo lỗi trước
khi ghi. `README.md` không phải chương.

| Chế độ | Hành vi |
|---|---|
| Mặc định | Chỉ thêm sách/chương còn thiếu; giữ toàn bộ field, trạng thái và thứ tự của bản ghi đang có |
| `--dry-run` | In JSON plan insert/skip/update/reorder, không INSERT/UPDATE/DELETE nội dung |
| `--overwrite` | Thay field của các mục trong catalog, xếp lại theo catalog; giữ mục chỉ có trong DB phía sau, đúng thứ tự tương đối |
| Chạy lại với nội dung giống nhau | Không thay ID hoặc timestamp, kể cả khi dùng overwrite |

Mục mới trong import mặc định được nối sau thứ tự đang có để không đụng vị trí
admin đã chỉnh. Slug chương đang thuộc cuốn khác báo conflict, không tự chuyển
cuốn. Toàn bộ ghi nằm trong một transaction; lỗi bất kỳ rollback cả đợt.
Import khóa các bảng nội dung trong lúc lập plan/ghi để tránh race với import
khác hoặc admin write. Tránh chạy import dài vào giờ cao điểm khi dữ liệu lớn.

### Docker: từ repo root

Build image mới trước nếu vừa pull code:

```sh
docker compose --profile api up -d --build
docker compose --profile api run --rm --no-deps -T -v "./content:/content:ro" --entrypoint /ingest api --content-dir /content --dry-run
docker compose --profile api run --rm --no-deps -T -v "./content:/content:ro" --entrypoint /ingest api --content-dir /content
```

Chỉ dùng `--overwrite` khi chủ động muốn thay nội dung đang có bằng seed.
Import không tự chạy khi API khởi động.

### Go: từ backend/, với DATABASE_URL đã trỏ đúng DB

```sh
go run ./cmd/migrate up
go run ./cmd/ingest --dry-run
go run ./cmd/ingest
go run ./cmd/ingest --overwrite --dry-run
```

`--content-dir` mặc định `../content`. CLI cần schema đã migrate.

## 3. Read API và FE

| API GET | Response |
|---|---|
| `/api/v1/books` | Mảng sách published theo position; cover, chapterCount/writtenCount chỉ đếm chương published |
| `/api/v1/books/{slug}` | Sách + chapters theo position: slug/title/written; không có body |
| `/api/v1/books/{slug}/chapters/{chapterSlug}` | slug/title/level/tags/bodyMd/updatedAt |

Chỉ role user; anonymous 401, admin 403. Kiểm tra role/is_active từ DB mỗi
request. Unknown/draft hoặc chương thuộc cuốn khác trả JSON 404. Response
thành công có `Cache-Control: private, no-store`. Guest preview thuộc ACC-02.

FE nằm ở `frontend/src/features/content/`: types, API adapter, query client,
query hooks và UI state. `useBooks` lấy kệ; `useBook` lấy mục lục khi mở sách;
`useChapter` lấy body chế độ scroll. Pages mode lấy các chương written của
cuốn đang mở qua `useBookChapters` để chia trang toàn bộ cuốn. Không tải body
của cả thư viện tại kệ. Adapter map cover DTO sang props carousel, bỏ H1 đầu
body để không trùng ChapterOpener.

Query cache có staleTime 30 giây, key theo user ID/role, xóa khi logout/đổi
identity. Refresh trình duyệt lấy dữ liệu mới. Request bị hủy truyền AbortSignal;
lỗi 401/403/404 không retry tự động. Lỗi fetch body hiện cảnh báo/nút thử lại,
không hiện nhầm “soon”. 401/403 có Check session để xác nhận lại session trước
khi route guard điều hướng. Loading có skeleton; danh sách rỗng không mount
carousel. Hai chỉnh sửa UI trước đó (counter nhỏ và settings đóng bằng Done/Esc)
được giữ nguyên.

## 4. Nghiệm thu cục bộ (2026-12-06)

- Go: unit/parser, architecture imports và integration dùng PostgreSQL 17 riêng;
  `go test -race ./...`, `go vet ./...`, build đủ api/migrate/admin/ingest.
- Test DB kiểm tra dry-run trước import, 11 sách/46 chương, chạy lại không đổi
  timestamp, giữ DB edit mặc định, overwrite, giữ DB-only entries, collision,
  rollback khi SQL fail, input sai không ghi; published/count/404 và quyền.
- FE: test API adapter/error/cancellation, auth regression, lint và production build.
- Chromium dùng account tạo bởi CLI và API/DB thật: login → loading → 11 sách,
  mở mục lục → reader, lật trang/counter, scroll/soon, popup settings giữ mở,
  DB edit xuất hiện sau refresh; không có browser page error.
- Docker runtime image build thành công, có đủ api/migrate/admin/ingest.
- Browser smoke chỉ tập trung luồng chính; không chạy ma trận thiết bị hay các case phụ.

GitHub CI đã thêm build ingest; kết quả CI remote chưa được chạy trong phiên này.

## Read source after migration 00003

Learner queries read `published_books` / `published_chapters`, backed by explicit
publication snapshots. Admin/import still use canonical editable tables. A manual
SQL update to books/chapters is a draft change; it will not alter a reader response
until the admin publishes that saved version. New seed rows marked published and
explicit import overwrite release their inputs in the same transaction.
