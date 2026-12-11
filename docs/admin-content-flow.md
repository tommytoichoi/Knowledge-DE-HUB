# Admin content: flow và API contract

> Latest: 2026-12-09 — [draft/publication decision](adr/0005-drafts-and-publications.md).
> Admin UI now has **Book & cover** and **Write chapters**, with live previews.

## 1. Nguyên lý

Admin quản lý sách/chương ở cùng module `content` với reader. Request đi qua
session + RequireAdmin → controller → service interface/impl → repository
interface/impl → sqlc/pgx → PostgreSQL. Actor audit luôn lấy từ session, không
nhận actor ID từ client. Guest 401, learner 403. API đọc learner tiếp tục chỉ trả
nội dung khi cả sách và chương là published. Bản learner đọc nằm ở publication
snapshot; bản admin đang soạn nằm ở books/chapters. Save draft không thay snapshot
và không tự unpublish. Chỉ Publish đưa bản nháp đã lưu ra learner.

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

1. Đăng nhập admin → Books → tạo sách nháp hoặc mở sách đang có.
2. Book & cover: sửa title/subtitle/label, màu, image URL hoặc kích thước; sách 3D bên cạnh đổi ngay.
3. Save draft lưu riêng phía admin; bìa/title/URL learner vẫn giữ bản đã published.
4. Publish phát hành đúng bản vừa lưu. Khi còn nội dung chưa lưu, Publish bị khóa.
5. Write chapters → chọn/thêm chương, soạn bằng CodeMirror và toolbar Markdown.
6. Reader preview dùng chung render/chia trang với reader: Pages/Scroll, một/hai trang, phóng lớn. Lật xong trang sẽ highlight phần Markdown tương ứng trong editor; đoạn dài chia trang chỉ tô phần đang thấy. Hover hé trang không đổi highlight.
7. Save draft → có thể reload viết tiếp; learner vẫn đọc bản cũ. Publish chương mới thay bản learner.
8. Unpublish là thao tác riêng để ẩn sách/chương. Xuất bản chương không tự phát hành nháp bìa sách.

Mobile chuyển giữa Edit và Preview; desktop hiển thị hai vùng cạnh nhau. Preview
cập nhật sau nhịp ngắn 180ms; không gửi PATCH trong lúc gõ hoặc đổi màu. Khổ
preview cố định cho từng chế độ và thu nhỏ để vừa vùng xem; không thay cách ngắt
dòng khi chỉ thu/phóng. Phép đo chia trang quy đổi về tọa độ trang trước khi thu nhỏ; nền giấy kín ở cả light/dark và nút điều hướng nằm trên vùng hover của sách. Settings preview không ghi đè setting cá nhân của reader.

Highlight là annotation riêng của CodeMirror, không đổi selection, không ghi lịch sử undo
và không gửi API. Editor có vùng cuộn riêng; chuyển trang đưa đoạn tương ứng vào vùng
nhìn khi editor không được focus. Sửa Markdown xóa highlight cũ ngay, rồi cập nhật lại
khi preview hoàn tất chia trang. Scroll mode không có highlight theo trang.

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
| PATCH | `/books/{slug}` | updatedAt + các field cần đổi: slug/title/subtitle/eyebrow/coverColor/coverTextColor/coverImageUrl/spineWidth/height/tilt; **draft only** |
| DELETE | `/books/{slug}?confirm=true` | `{updatedAt}`; cascade chương; thiếu confirm → 422 |
| PUT | `/books/reorder` | `{items:[{slug,updatedAt},...]}` đủ toàn bộ sách |
| POST | `/books/{slug}/chapters` | updatedAt của **sách**, slug/title, optional level/tags/bodyMd; luôn draft |
| GET | `/books/{slug}/chapters/{chapterSlug}` | Chương đúng cuốn, gồm draft |
| PATCH | `/books/{slug}/chapters/{chapterSlug}` | updatedAt của **chương** + slug/title/level/tags/bodyMd; **draft only** |
| DELETE | `/books/{slug}/chapters/{chapterSlug}?confirm=true` | `{updatedAt}` của chương |
| PUT | `/books/{slug}/chapters/reorder` | `{updatedAt,items:[{slug,updatedAt},...]}`; phiên bản sách + đủ toàn bộ chương |
| POST | `/books/{slug}/publish` hoặc `/unpublish` | `{updatedAt}` của sách; publish snapshot bản nháp đã lưu hoặc ẩn sách |
| POST | `/books/{slug}/chapters/{chapterSlug}/publish` hoặc `/unpublish` | `{updatedAt}` của chương; phát hành riêng chương hoặc ẩn chương |

PATCH: field bỏ qua được giữ nguyên; JSON null chỉ được phép xóa subtitle,
eyebrow, coverImageUrl và level. Không nhận null cho field bắt buộc. PATCH status trả 422; dùng action publish/unpublish riêng. Slug
lowercase-kebab tối đa 120 ký tự và duy nhất (chapter slug duy nhất toàn hệ
thống); title sách tối đa 120/chương 160 ký tự. Body tối đa 500000 byte UTF-8;
tối đa 20 tag duy nhất, mỗi tag 40 ký tự. Chương sai cuốn trả 404. Request chứa
field ngoài phạm vi hiện tại, ví dụ accessLevel, bị từ chối.

Reorder dùng danh sách đầy đủ với phiên bản từng mục; thiếu/thêm mục hoặc phiên
bản cũ trả 409, duplicate slug/input sai trả 422. Deferrable unique positions cho
phép hoán đổi trong một transaction. Các ghi admin dùng cùng advisory lock với
ingest để bảo vệ thứ tự kể cả khi catalog chưa có dòng nào. Khóa này serialize
các lần ghi nội dung; reader SELECT không bị chặn bởi advisory lock.

Audit actions: book.create/update/delete/reorder/publish/unpublish và chapter.create/update/delete/reorder/publish/unpublish. Update chỉ sửa draft; publish/unpublish có audit riêng. Xóa sách ghi số chương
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

## 5. Phạm vi và nghiệm thu (latest 2026-12-09)

CNT-01 core/CNT-02 đã có. Full CNT-01 còn chờ access fields + enforcement trong ACC/PLN.
CNT-03 đã có shared live 3D cover, màu/contrast, dimensions/tilt/image URL; upload MinIO còn chờ.
CNT-04 đã có CodeMirror + toolbar, reader preview, word count và save draft/publish riêng;
autosave, image insertion/upload, drag sort và access controls còn chờ. CNT-05 chưa có
revision history/restore. Quản lý users (BE-15) và monitoring (BE-16) chưa có.

Verification 2026-12-09: Go race suite kiểm tra lưu draft giữ nguyên title/body/cover/
publication timestamp learner, publish độc lập sách/chương, stale publish 409; regression
import/CRUD/audit/role và migration up/down/up. Chromium dùng API/DB thật: live cover,
CodeMirror → reader preview không ghi server/mất focus, save draft/reload vẫn private,
publish → learner reader thấy bản mới, 409 giữ draft, mobile Edit/Preview + fullscreen.
FE test/lint/build và Go build/vet chạy cục bộ; remote CI chưa chạy.

Previous core acceptance (2026-12-07): Go build/vet và race suite với PostgreSQL 17 tạm, migration up/down/up.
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
