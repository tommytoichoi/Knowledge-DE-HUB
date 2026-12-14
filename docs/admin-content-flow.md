# Admin content: flow và API contract

> Latest: 2026-12-12 — [published reading access](adr/0007-published-reading-access.md), building on the [draft/publication decision](adr/0005-drafts-and-publications.md).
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
2. Book & cover: sửa title/subtitle/label, màu, image URL hoặc kích thước; sách 3D bên cạnh đổi ngay. Guest preview (%) đặt tỷ lệ đọc thử của sách; 0..100 trên UI tương ứng previewRatio 0..1 trong API.
3. Save draft lưu riêng phía admin; bìa/title/URL learner vẫn giữ bản đã published.
4. Publish phát hành đúng bản vừa lưu. Khi còn nội dung chưa lưu, Publish bị khóa.
5. Write chapters → chọn/thêm chương, soạn bằng CodeMirror và toolbar Markdown. Reading access chọn Preview / Member / Plan cho từng chương; thay đổi này cũng thuộc draft.
6. Reader preview dùng chung render/chia trang với reader: Pages/Scroll, một/hai trang, phóng lớn. Lật xong trang sẽ highlight phần Markdown tương ứng trong editor; đoạn dài chia trang chỉ tô phần đang thấy. Hover hé trang không đổi highlight.
7. Save draft → có thể reload viết tiếp; learner vẫn đọc bản cũ. Publish chương mới thay bản learner.
8. Unpublish là thao tác riêng để ẩn sách/chương. Xuất bản chương không tự phát hành nháp bìa sách.

Mobile chuyển giữa Edit và Preview; desktop hiển thị hai vùng cạnh nhau. Preview
cập nhật sau nhịp ngắn 180ms. Autosave gửi PATCH bản nháp sau 1.8s ngừng sửa; preview vẫn render hoàn toàn cục bộ. Khổ
preview cố định cho từng chế độ và thu nhỏ để vừa vùng xem; không thay cách ngắt
dòng khi chỉ thu/phóng. Phép đo chia trang quy đổi về tọa độ trang trước khi thu nhỏ; nền giấy kín ở cả light/dark và nút điều hướng nằm trên vùng hover của sách. Settings preview không ghi đè setting cá nhân của reader.

Highlight là annotation riêng của CodeMirror, không đổi selection, không ghi lịch sử undo
và không gửi API. Editor có vùng cuộn riêng; chuyển trang đưa đoạn tương ứng vào vùng
nhìn khi editor không được focus. Sửa Markdown xóa highlight cũ ngay, rồi cập nhật lại
khi preview hoàn tất chia trang. Scroll mode không có highlight theo trang.

Admin có thể kéo thả chương trên desktop hoặc dùng nút lên/xuống. Khi tìm kiếm sách, cần clear search
để sắp xếp toàn bộ kệ. Xóa sách/chương yêu cầu nhập đúng slug; xóa sách xóa kèm
mọi chương. Không có hard delete account trong chức năng này.

Form có nhãn, lỗi field, loading/error/retry, thông báo lưu thành công và cảnh báo
unsaved changes khi đổi tab/chương/route hoặc đóng tab trình duyệt. Một request
lỗi hoặc background refetch lỗi không làm mất form đang nhập. Reload latest là
thao tác chủ động thay bản đang soạn bằng bản hiện tại trên server. Trong lúc reload, form và thao tác đổi tab/chương/reorder bị khóa để response không ghi đè phần mới gõ. Reload lỗi giữ draft và trạng thái chưa lưu.

## 3. Contract cơ bản

Tất cả đường dẫn dưới `/api/v1/admin`. JSON camelCase, lỗi theo httpx hiện có.
Response list là mảng (rỗng là `[]`); success có private/no-store. Book summaries
có cover fields, status/position/updatedAt và counts gồm draft; book detail có
chapter summaries, không tải toàn bộ body. Admin book có previewRatio; chapter summary/detail có accessLevel. Chapter GET trả bodyMd/tags/level.

| Method | Path | Body / hành vi |
|---|---|---|
| GET | `/books?q=...` | Tìm theo title/slug, gồm draft, theo position |
| POST | `/books` | slug/title, optional subtitle/eyebrow/previewRatio; luôn tạo draft, nối cuối |
| GET | `/books/{slug}` | Chi tiết sách + mục lục gồm draft |
| PATCH | `/books/{slug}` | updatedAt + các field cần đổi: slug/title/subtitle/eyebrow/coverColor/coverTextColor/coverImageUrl/spineWidth/height/tilt/previewRatio; **draft only** |
| DELETE | `/books/{slug}?confirm=true` | `{updatedAt}`; cascade chương; thiếu confirm → 422 |
| PUT | `/books/reorder` | `{items:[{slug,updatedAt},...]}` đủ toàn bộ sách |
| POST | `/books/{slug}/chapters` | updatedAt của **sách**, slug/title, optional level/tags/bodyMd/accessLevel; luôn draft |
| GET | `/books/{slug}/chapters/{chapterSlug}` | Chương đúng cuốn, gồm draft |
| PATCH | `/books/{slug}/chapters/{chapterSlug}` | updatedAt của **chương** + slug/title/level/tags/bodyMd/accessLevel; **draft only** |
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
đã cascade; audit không chứa toàn bộ body Markdown. Snapshot nội dung nằm riêng ở chapter_revisions (CNT-05).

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

## 5. Phạm vi và nghiệm thu (latest 2026-12-12)

CNT-01 core/CNT-02 đã có. Full CNT-01 còn chờ access fields + enforcement trong ACC/PLN.
CNT-03 đã có shared live 3D cover, màu/contrast, dimensions/tilt/image URL; upload MinIO còn chờ.
CNT-04 đã có CodeMirror + toolbar, reader preview, word count và save draft/publish riêng;
draft autosave, chèn link/image qua URL và kéo thả đã có. CNT-05 đã có history/diff/restore bản nháp. File upload hoãn theo yêu cầu; access controls cần ACC/PLN. Quản lý users (BE-15) và monitoring (BE-16) chưa có.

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


## 6. Autosave và lịch sử (2026-12-12)

[ADR-0006](adr/0006-draft-autosave-and-revisions.md) là quyết định hiện hành cho autosave/revisions.
Sách/chương đã tạo tự lưu sau 1.8s ngừng sửa; tạo mới và đổi slug vẫn lưu bằng nút.
UI có trạng thái chờ lưu, đang lưu, đã lưu và tạm dừng vì lỗi. Có thể tiếp tục gõ khi
đang lưu; response cũ không thay phần mới gõ. Chỉ một request save chạy tại một thời điểm.
Lỗi mạng/422/401/403/409 giữ draft và dừng autosave, không retry liên tục; Save draft
thử lại, Reload latest có xác nhận để lấy bản server. Chưa lưu thành công thì cảnh báo
rời trang vẫn hoạt động. Không có bản backup nháp trong localStorage.

Version history mở từ Write chapters: chọn một snapshot để so sánh title/difficulty/tags/access level
và Markdown với draft hiện tại; Restore to draft → Confirm restore. Restore khôi phục cả accessLevel vào draft nhưng không đổi
slug, thứ tự hay trạng thái hiển thị, và không tự publish. Lịch sử ghi tên người thao tác,
thời điểm và loại published/restored/baseline/imported. Autosave không tạo revision.

| Method | Admin path (sau `/api/v1/admin`) | Contract |
|---|---|---|
| GET | `/books/{slug}/chapters/{chapterSlug}/revisions?offset=0` | `{items, nextOffset}`, mỗi trang 20 summary, không kèm body; offset 0..10000000 |
| GET | `/books/{slug}/chapters/{chapterSlug}/revisions/{revisionID}` | Snapshot metadata và toàn bộ Markdown |
| POST | `/books/{slug}/chapters/{chapterSlug}/revisions/{revisionID}/restore` | `{updatedAt}` của chương; trả AdminChapter mới; 409 nếu stale, 404 nếu sai scope |

Migration 00004 backfill snapshot publication hiện có, không giả lập lịch sử trước đó.
Trigger publication ghi snapshot cho cả publish admin và import; restore tạo snapshot
riêng và audit chung transaction. UI diff giới hạn công việc và số dòng hiển thị, còn
restore luôn dùng toàn bộ body. Upload file/MinIO và trường quyền đọc vẫn chưa bật.


Validation 2026-12-12 (local, isolated fixtures):

- Go `-race`: `TestAdminContentMainFlow` covers publication history/actor, scoped
  reads/restores, stale restore 409, draft privacy, restore audit and rollback of
  both snapshots and content when audit fails. Existing CRUD/reorder checks remain.
- Go `-race`: `TestChapterRevisionBaselineMigration` verifies upgrade backfill
  preserves the previous publication/timestamp and import updates enter history.
- Go build for API/migrate/admin and scoped vet for content/app passed.
- Chromium with the actual Go API, PostgreSQL 17 and CLI-created fixture accounts:
  autosave → learner unchanged; edits during an in-flight save survive and save next;
  network errors pause without retry loops; manual retry works; concurrent admin 409
  keeps local text; history/diff → restore → learner unchanged → explicit publish;
  drag sorting and up/down alternative persist; URL insertion uses normal autosave.
- History layout checked on desktop, dark theme and 390px mobile; the mobile version
  selector works without horizontal overflow. No browser page errors were reported.
- Frontend tests, lint and production build passed. The build retains the existing
  chunk-size warning. Remote CI was not run. Persistent project databases were not
  used or migrated; only the disposable test database received migration 00004.


## 7. Quyền đọc được xuất bản cùng nội dung

[ADR-0007](adr/0007-published-reading-access.md) mở rộng phạm vi F1 để admin có thể
chỉnh quyền đọc có hiệu lực thật, không dừng ở một dropdown phía frontend.

- `previewRatio`: số hữu hạn trong 0..1, mặc định 1/3; UI nhập theo phần trăm.
- `accessLevel`: `preview`, `member`, `plan`; mặc định `member` để giữ quyền đọc
  của tài khoản hiện có khi nâng cấp.
- Book Publish mới phát hành tỷ lệ đọc thử; Chapter Publish mới phát hành quyền
  của chương. Autosave/Save draft/Restore không thay policy đang phục vụ learner.
- Chapter revision lưu accessLevel. Chọn snapshot trong history cho thấy diff quyền
  đọc; restore chỉ đưa quyền cũ về draft, vẫn cần Publish riêng.
- API đọc áp dụng policy từ publication. Guest, member Free và learner có plan hợp
  lệ được cấp nội dung khác nhau; admin vẫn không có khu vực đọc learner.
- Nền plans/entitlement cục bộ chỉ phục vụ enforcement. Giao diện quản trị đầy đủ
  các gói, tự đăng ký, Google sign-in, nâng gói và thanh toán không nằm trong đợt này.
- Upload file/MinIO vẫn hoãn theo yêu cầu. Editor chỉ chèn URL ảnh đã có.

Guest cutoff và contract `access` nằm ở [content-flow](content-flow.md); quyền route
nằm ở [roles](roles.md). Quyền đọc phía reader và API admin đã nghiệm thu ngày 2026-12-14
(xem [feature tickets](feature-tickets.md)); riêng các nút chọn quyền trong editor chưa được
kiểm tra trên trình duyệt, nên CNT-04 vẫn mở.
