# Backend: modular monolith và cách đọc code Go

## 1. Mô hình và thuật ngữ

Backend là một modular monolith: một API process, một PostgreSQL, nghiệp vụ chia
thành các module. Các chương trình API và migration dùng chung một `go.mod`.

Mỗi thư mục chứa Go source là một package. Vì vậy `auth/service` và
`auth/service/impl` là hai package khác nhau. File thuộc cùng thư mục dùng chung
package; tên thư mục `impl` không tạo cơ chế implementation tự động.

Quy ước của dự án:

```text
HTTP request
    → controller
    → service interface
    → service/impl
    → repository interface
    → repository/impl
    → code SQL do sqlc sinh
    → pgx connection pool / transaction
    → PostgreSQL
```

Entity, enum và DTO là kiểu dữ liệu được các lớp sử dụng, không phải bước chạy
nối tiếp trong luồng trên. Luồng đầy đủ được triển khai khi ticket nghiệp vụ cần nó.

| Java/Spring quen thuộc | Trong dự án Go này |
|---|---|
| Controller | Struct và HTTP method trong `controller/` |
| Service interface | Interface trong `service/` |
| ServiceImpl | Struct trong `service/impl/` |
| Repository interface | Interface trong `repository/` |
| Repository implementation | `repository/impl/`, gọi sqlc/pgx |
| Entity | Struct trong `entity/`, không có JPA persistence tự động |
| Enum | Kiểu riêng và các `const` trong `enum/` |
| Request/response DTO | Struct và JSON tags trong `dto/` |
| Dependency injection | Constructor được gọi rõ ràng trong `internal/app/` |

## 2. Structure đang dùng

```text
backend/
├── cmd/
│   ├── api/main.go
│   ├── migrate/main.go
│   ├── admin/main.go               # Account CLI
│   └── ingest/main.go              # Content import CLI
├── internal/
│   ├── app/router.go                 # Nối implementation và HTTP routes
│   ├── modules/
│   │   ├── auth/                     # Login/session: BE-06…BE-10
│   │   │   ├── config/session.go      # Cookie name, TTL, cleanup interval
│   │   │   ├── controller/
│   │   │   ├── dto/
│   │   │   ├── entity/
│   │   │   ├── repository/impl/
│   │   │   └── service/impl/
│   │   ├── users/
│   │   │   ├── controller/           # Khung cho BE-15
│   │   │   ├── dto/                  # Khung cho BE-15
│   │   │   ├── entity/user.go
│   │   │   ├── enum/role.go
│   │   │   ├── repository/
│   │   │   │   ├── user_repository.go
│   │   │   │   └── impl/user_repository.go
│   │   │   └── service/impl/         # Tạo tài khoản và account lookup
│   │   ├── content/
│   │   │   ├── controller/           # Published read + admin content endpoints
│   │   │   ├── dto/                  # Published read + admin content endpoints
│   │   │   ├── entity/               # Book, Chapter, Catalog, summaries
│   │   │   ├── enum/                 # PublicationStatus, Level
│   │   │   ├── repository/impl/      # Query implementation và mapper
│   │   │   └── service/impl/         # Parse/import và published read use cases
│   │   └── system/
│   │       ├── controller/health_controller.go
│   │       ├── dto/health_response.go
│   │       ├── entity/health.go
│   │       ├── repository/health_repository.go
│   │       └── service/
│   │           ├── health_service.go
│   │           └── impl/health_service_impl.go
│   ├── platform/
│   │   ├── config/                   # Env config chung
│   │   ├── postgres/                 # Pool, migrations, transaction, DB errors
│   │   ├── httpx/                    # JSON và middleware chung
│   │   └── dbgen/                    # Code sinh tự động, không sửa tay
│   ├── apperr/                       # Lỗi ứng dụng dùng chung
│   ├── architecture/                 # Test ranh giới import giữa các lớp
│   └── testutil/
├── queries/                          # SQL nguồn: users.sql, content.sql
├── migrations/                       # Schema PostgreSQL có phiên bản
├── sqlc.yaml
└── go.mod
```

Thư mục chưa có chức năng chỉ chứa `doc.go` ghi rõ ticket phụ trách. Đây là khung
có chủ đích để giữ bố cục; không có service giả trả thành công hay route auth giả.
Config riêng của module được thêm vào `<module>/config/` khi có cấu hình thực tế.

## 3. Muốn biết object có field gì thì đọc đâu?

| Cần biết | Nơi đọc | Ví dụ hiện có |
|---|---|---|
| Field của object nghiệp vụ | `modules/<module>/entity/` | [User](../backend/internal/modules/users/entity/user.go), [Book](../backend/internal/modules/content/entity/book.go), [Chapter](../backend/internal/modules/content/entity/chapter.go) |
| Giá trị enum được đặt tên | `modules/<module>/enum/` | [Role](../backend/internal/modules/users/enum/role.go), [PublicationStatus/Level](../backend/internal/modules/content/enum/publication_status.go) |
| Field nhận/trả HTTP | `modules/<module>/dto/` | [HealthResponse](../backend/internal/modules/system/dto/health_response.go) |
| Input của thao tác repository | File interface trong `repository/` | [CreateUserParams](../backend/internal/modules/users/repository/user_repository.go), [CreateBookParams/CreateChapterParams](../backend/internal/modules/content/repository/content_repository.go) |
| Cột, kiểu dữ liệu, constraint của DB | `migrations/*.sql` | [Schema v1](../backend/migrations/00001_init.sql) |
| Struct để scan kết quả SQL | `platform/dbgen/models.go` | [Generated models](../backend/internal/platform/dbgen/models.go) |

Entity dùng `string` cho UUID, `time.Time` hoặc `*time.Time` cho thời gian, enum
riêng cho role/status. Các kiểu `pgtype` nằm ở phía persistence và được chuyển đổi
trong repository implementation. Service và controller không cần biết các kiểu đó.

Ví dụ `User.PasswordHash` có trong entity để phục vụ xác thực, nhưng được gắn
`json:"-"`. HTTP vẫn phải có DTO riêng để chỉ công khai các field cần thiết.
Các hằng enum không tự validate mọi giá trị cast từ string; service phải kiểm tra
input, và constraint PostgreSQL vẫn là lớp kiểm tra cuối cùng.

Sửa struct entity không tự đổi schema DB. Khi thêm một field lưu trong database:

1. Thêm migration, giữ nguyên các migration đã được sử dụng.
2. Cập nhật SQL trong `queries/`.
3. Chạy `sqlc generate` để cập nhật `platform/dbgen/`.
4. Cập nhật entity và mapper tại repository implementation.
5. Nếu field đi qua HTTP, cập nhật DTO/controller/service tương ứng.

## 4. sqlc và pgx làm việc gì?

- **sqlc** đọc schema và các câu SQL có tên, sinh Go struct và các hàm chạy SQL có
  kiểu dữ liệu cụ thể. Nó chạy lúc phát triển/CI; API không cần chạy một server sqlc.
- **pgx** là driver PostgreSQL. Nó gửi query, đọc kết quả, quản lý connection và
  transaction. Connection pool là nhóm kết nối được mở và tái sử dụng.
- **Repository implementation** gọi hàm sqlc, chuyển row sang entity và chuyển
  lỗi PostgreSQL sang lỗi ứng dụng. Repository interface không import sqlc/pgx.

Ví dụ luồng đọc user đang có:

```text
UserRepository.GetByEmail(ctx, email)
    → UserRepositoryImpl.GetByEmail
    → dbgen.Queries.GetUserByEmail
    → pgx chạy SELECT trong queries/users.sql
    → dbgen.User
    → mapper
    → entity.User
```

Đây là truy cập SQL tường minh, không có lazy loading, dirty checking hay auto-save
entity. Hướng dẫn generate: [how-to-run.md](how-to-run.md#changing-sql-queries-be-05).

## 5. Interface trong service/, implementation trong service/impl/

Ví dụ thực tế là health check:

- [service/health_service.go](../backend/internal/modules/system/service/health_service.go)
  khai báo interface `HealthService`.
- [service/impl/health_service_impl.go](../backend/internal/modules/system/service/impl/health_service_impl.go)
  định nghĩa `HealthServiceImpl`, import interface và kiểm tra việc implement lúc compile.
- [controller/health_controller.go](../backend/internal/modules/system/controller/health_controller.go)
  chỉ nhận `service.HealthService`.
- [app/router.go](../backend/internal/app/router.go) khởi tạo implementation và truyền
  nó vào controller. Service package không import ngược package impl.

```text
app → controller → service (interface)
app → service/impl → service (interface), repository (interface)
```

Go không cho phép import vòng. Không viết constructor trong `service/` mà lại
import `service/impl/`; đặt constructor tại implementation và gọi từ `app/`.
Quy tắc tương tự áp dụng cho repository. Các module khác gọi hợp đồng nghiệp vụ,
không tự khởi tạo hoặc gọi repository implementation của module sở hữu dữ liệu.

Test tại `internal/architecture/` kiểm tra ranh giới import: controller không gọi
repository/impl, service không gọi repository implementation, và chỉ repository
implementation trong module được import pgx/dbgen/Postgres, `database/sql` và
`platform/duckdb`.

## 6. Trạng thái sau đợt chuyển structure

| Module/phần | Đã có | Còn chờ ticket |
|---|---|---|
| System | Health controller, service interface + impl, repository contract, entity và DTO; đã nối API | Các chức năng monitoring nghiệp vụ ở BE-16 |
| Users | Entity/enum, repository và service interface + impl; tạo tài khoản từ CLI, lookup cho Auth | HTTP quản trị user ở BE-15 |
| Content | Import + published read + admin core CRUD/reorder/status/audit/409; FE quản lý sách/chương | Access fields, cover upload/editor/revisions ở ACC/PLN, CNT-03…CNT-05 |
| Reading | Tiến độ đọc theo sách (`/me/progress`), bookmark mỗi sách (`/me/books/{slug}/bookmark`), cài đặt đọc theo tài khoản (`/me/settings`) và sự kiện đọc (`/events`): controller, DTO/entity/enum, service + impl, repository + impl; FE lưu/đọc tiếp, ribbon bookmark, đồng bộ cài đặt và gửi sự kiện; highlight và ghi chú (`/me/annotations`) kèm FE bôi màu, popover và bảng Notes | Hiển thị highlight ở `/me` (LIB-01) |
| Analytics | Đồng bộ PostgreSQL → DuckDB theo star schema, chạy bằng `cmd/sync`: entity (báo cáo đồng bộ), repository + impl (SQL chạy trong DuckDB), service + impl; nối ở `internal/app/analyticswire` (gói riêng để `cmd/admin`, `cmd/ingest`, `cmd/migrate` không phải link DuckDB/cgo). Dashboard API cho admin (`GET /admin/insights`, `POST /admin/insights/sync`): controller, DTO, service + impl, SQL tổng hợp trong `repository/impl/insights.go`; FE `/admin/insights` | Sách được đánh giá cao/thấp và `fact_review` sau RVW-01 |
| Auth | Controller, DTO/entity/config, service + impl, session repository + impl, cookie, middleware, limiter; FE login thật | Self sign-up/Google login ở ACCT-01…02 |
| Platform | Hạ tầng và generated code đã chuyển vào thư mục riêng | Thêm theo nhu cầu thực tế |

API giữ health endpoints và có thêm `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`,
`GET /api/v1/auth/me`. BE-06…BE-10 đã triển khai sau đợt chuyển structure; xem
[auth-flow.md](auth-flow.md). BE-11…BE-13 đã nối content API/import với FE; xem [content-flow.md](content-flow.md).

## 7. Đổi vị trí code và kiểm tra lỗi thường gặp

| Vị trí trước đây | Vị trí hiện tại |
|---|---|
| `internal/httpapi` | Router → `internal/app`; JSON/middleware → `platform/httpx`; health → `modules/system` |
| `internal/config` | `internal/platform/config` |
| `internal/database` | `internal/platform/postgres` |
| `internal/db` | `internal/platform/dbgen` |
| `internal/users/store.go` | `modules/users/repository/impl/user_repository.go` |
| `internal/content/store.go` | `modules/content/repository/impl/content_repository.go` |

- `import cycle not allowed`: kiểm tra chiều import giữa interface và implementation.
- Không tìm thấy field generated: đọc SQL và chạy generate; không sửa tay dbgen.
- Entity có field nhưng không lưu được: kiểm tra migration, query và mapper.
- Thấy test DB bị skip: đặt `TEST_DATABASE_URL` tới database tạm có tên kết thúc
  `_test`; role test cần `CREATEDB`. Không dùng database dev/production.

Nguồn tham khảo: [Go packages và layout](https://go.dev/doc/modules/layout),
[sqlc](https://docs.sqlc.dev/en/latest/overview/what-is-sqlc.html),
[pgx](https://pkg.go.dev/github.com/jackc/pgx/v5).

## Content flow (BE-11…BE-13)

Contract JSON nằm ở `content/dto/content.go`; field domain ở `content/entity/`.
Interface đọc/import ở `content/service/`, implementations ở `content/service/impl/`.
Repository đọc và import có contract riêng trong `content/repository/`; transaction
chỉ ở `repository/impl/import_repository.go`. Wiring ở `app/content.go`.
Catalog seed ở `content/books.yaml` tại repo root. Xem [content-flow.md](content-flow.md)
để biết quy tắc bảo vệ DB edit và đường đi dữ liệu tới FE.

Admin core đã có service/repository contract + impl riêng trong module content; xem [admin-content-flow.md](admin-content-flow.md).

## Author drafts and publications (2026-12-09)

Book/Chapter entities now expose PublishedAt/HasUnpublishedChanges for admin DTOs.
Canonical tables hold editable drafts; publication tables and read views hold the
learner version. SQL remains under queries/; no DB drivers entered controllers or
services. Explicit publication commands use existing repository transaction/audit/
version locks. See [ADR-0005](adr/0005-drafts-and-publications.md).

FE authoring components live in features/admin-content/authoring/. The shelf and
author preview share components/ui/book-cover; preview pages reuse reader/PagedReader
and ChapterFlow. CodeMirror loads with the admin detail route, separately from the
learner bundle.
