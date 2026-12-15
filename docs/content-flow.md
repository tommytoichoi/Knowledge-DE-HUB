# Content: import, API và reader

## 1. Nguyên lý

PostgreSQL sở hữu nội dung sau khi import (ADR-0003). Markdown/YAML là seed để
khởi tạo; FE không đóng gói bản sao Markdown. Lưu bản nháp ở admin giữ nguyên bản learner đang đọc; chỉ Publish mới cập nhật
publication mà read API phục vụ. Xem [ADR-0005](adr/0005-drafts-and-publications.md). Admin CRUD thuộc CNT-01…CNT-05, chưa nằm trong cụm BE-11…BE-13.

```text
content/books.yaml + content/<chapter-slug>.md
  → cmd/ingest → content/service/impl (parse + validate toàn bộ)
  → content/repository/impl (plan + transaction) → sqlc → PostgreSQL

GET /api/v1/books… → optional session + reader isolation → controller → service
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
| `/api/v1/books/{slug}` | Sách + previewRatio + chapters theo position: slug/title/written/accessLevel/access; không có body |
| `/api/v1/books/{slug}/chapters/{chapterSlug}` | slug/title/level/tags/bodyMd/updatedAt/accessLevel/access; body chỉ gồm phần caller được phép đọc |

API đọc nhận guest hoặc role user; admin vẫn 403. Session hợp lệ phải có account active,
role và entitlement hiện hành từ DB. Guest chỉ nhận preview được phép; Free member đọc
preview/member, plan hợp lệ đọc thêm plan chapters. Unknown/draft hoặc chương thuộc
cuốn khác trả JSON 404. Response thành công có `Cache-Control: private, no-store`.
Nội dung bị khóa không được gửi đầy đủ rồi ẩn bằng CSS ở frontend.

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


## Published reading policy (F1 access rollout)

[ADR-0007](adr/0007-published-reading-access.md) gắn quyền đọc vào publication snapshot.
`books.previewRatio` có giá trị 0..1, mặc định 1/3; `chapters.accessLevel` mặc định
`member`, hoặc `preview` / `plan`. Thay đổi ở admin và autosave chỉ sửa bản nháp.
Book Publish mới áp dụng preview ratio; Chapter Publish mới áp dụng access level.
Restore revision khôi phục accessLevel về draft, không tự đổi quyền đang đọc.

Chapter summaries và chapter detail có metadata:

```json
{"accessLevel":"member","access":{"locked":true,"reason":"sign_in","preview":true}}
```

- `locked=false`: toàn bộ body của chương được phép đọc.
- `locked=true`, `reason=sign_in`: guest cần đăng nhập để đọc tiếp. `preview=true`
  khi body trả về là một đoạn preview được phép; body hoàn toàn khóa là chuỗi rỗng.
- `locked=true`, `reason=upgrade`, `plan=pro`: learner cần entitlement cho plan content;
  body không kèm nội dung bị khóa. Đây không phải xác nhận đã mua hay thanh toán.

FE chỉ render body mà API cung cấp, thêm gate ở cuối excerpt hoặc thay body khóa bằng
thông báo phù hợp. Mục lục vẫn cho biết chapter có tồn tại và quyền cần thiết; `written`
không phải một cờ cho phép đọc. Admin preview tiếp tục dùng draft của chính admin,
không dùng guest API để quyết định nội dung preview trong authoring workspace.

Nền plans cục bộ gồm Free/Pro và entitlement hiện hành; account vẫn được tạo qua CLI.
Self sign-up, Google sign-in, màn hình quản trị danh mục gói và mock/public upgrade
không được coi là hoàn thành chỉ vì API đã có quyền đọc.

**Guest cutoff (đã chốt theo implementation, 2026-12-14).** Ngân sách preview của một cuốn
sách = `floor(tổng số từ của các chương member đã publish × previewRatio)`. API đi qua các
chương `member` theo thứ tự và nhận từng block Markdown cấp cao nhất còn nguyên vẹn (đoạn văn,
list, code block, bảng) cho đến block đầu tiên không còn vừa ngân sách; từ đó trở đi mọi chương
`member` bị khóa hoàn toàn. Vì chỉ cắt ở ranh giới block nên guest nhận *tối đa* previewRatio,
thường ít hơn một chút. Chương `preview` luôn trả đủ và không tính vào ngân sách; chương `plan`
không bao giờ trả body cho guest.

**Gán plan.** Hiện chỉ gán bằng CLI: `admin set-plan --email EMAIL --plan free|pro`. Tài khoản
mới tự nhận Free qua trigger. API/màn hình quản trị plan thuộc PLN-01.

**Nghiệm thu 2026-12-14.** Test tích hợp với Postgres thật và kiểm tra trên trình duyệt cho
guest / member / Pro / admin đều đạt; chi tiết ở [feature tickets](feature-tickets.md). Mục
nghiệm thu 2026-12-06 ở trên là bằng chứng lịch sử của read API trước khi có guest preview.

## Reading progress and reading events (RDR-06, ANA-01 — 2026-12-14)

Migration `00006` thêm hai bảng; module backend là `internal/modules/reading`, client ở
`frontend/src/features/progress`.

| Endpoint | Ai gọi được | Ý nghĩa |
|---|---|---|
| `GET /api/v1/me/progress` | learner (guest 401, admin 403) | Danh sách sách đang đọc, mới nhất trước; chỉ gồm sách/chương đang published |
| `PUT /api/v1/me/books/{slug}/progress` | learner | Lưu vị trí: `{chapterSlug, blockId, offset, percent}`; một dòng cho mỗi (user, sách) |
| `POST /api/v1/events` | guest và learner (admin 403) | Lô 1–50 sự kiện `{bookSlug, chapterSlug?, kind, seconds?}` kèm `anonId`; trả `204` |

- **Vị trí là content anchor** (chương + block + offset ký tự), không phải số trang, nên vẫn đúng khi
  đổi cỡ chữ, cửa sổ hay chế độ Pages ⇄ Scroll. `offset` và `seconds` phải là số nguyên; field lạ bị `400`.
- **Lưu:** chỉ learner. Reader chờ 2 giây sau lần đổi vị trí cuối rồi mới `PUT`, bỏ qua vị trí trùng,
  và gửi nốt khi tab bị ẩn/đóng. Chỉ mở sách mà chưa lật trang thì chưa lưu gì.
- **Chương chưa viết ("coming soon") không được ghi nhận:** không lưu vị trí (nên "Continue reading"
  luôn mở lại đoạn có chữ cuối cùng), không tính vào percent, không phát sự kiện và không cộng giây đọc.
  Áp dụng như nhau cho Pages và Scroll.
- **Đọc tiếp:** lần tải đầu của `/books/{slug}` mở đúng đoạn đã lưu nếu URL không có `?chapter=`
  hoặc `?chapter=` trùng chương đã lưu; `?chapter=` khác thì mở đầu chương đó.
- **Percent:** một công thức cho cả hai chế độ — mỗi chương *đã viết* tính ngang nhau, chương chưa viết
  không tính, cộng phần đã đọc của chương hiện tại. Đọc hết chương đã viết cuối cùng là 100%.
- **Sự kiện:** `open` khi một chương trở thành chương đang đọc; `page` mang số giây đọc thật (tab đang
  hiển thị, tối đa 60 giây mỗi lần cộng); `complete` khi tới cuối một chương đọc được trọn vẹn (không
  phát cho chương bị khóa/preview hay chưa viết). Gửi tối đa 30 giây một lần và bằng `sendBeacon` khi
  rời trang. `user_id` lấy từ session, guest chỉ có `anon_id` ngẫu nhiên lưu ở `localStorage`
  (`dehub.anon`). Sự kiện không chứa nội dung sách hay thông tin cá nhân.

Việc còn mở trước khi mở công khai: `POST /events` chưa có giới hạn tần suất và chưa có chính sách
xóa dữ liệu cũ; chưa phát hiện người đọc "treo máy" (tab mở nhưng không thao tác vẫn cộng giây).

## Bookmark ribbon (RDR-03 — 2026-12-14)

Migration `00007` thêm bảng `bookmarks` (một dòng cho mỗi (user, sách)); code backend nằm chung module
`internal/modules/reading`, client ở `frontend/src/features/bookmark`.

| Endpoint | Ý nghĩa |
|---|---|
| `GET /api/v1/me/books/{slug}/bookmark` | `200` kèm bookmark; `204` khi chưa có, hoặc chương được đánh dấu đang không published; `404` khi sách không tồn tại/chưa published |
| `PUT /api/v1/me/books/{slug}/bookmark` | Đặt hoặc dời: `{chapterSlug, blockId, offset}`; `404` nếu chương không thuộc sách hoặc chưa published |
| `DELETE /api/v1/me/books/{slug}/bookmark` | Gỡ; `204` dù trước đó có bookmark hay không |

Cả ba chỉ dành cho learner (guest `401`, admin `403`) và trả `Cache-Control: private, no-store`.
Item trả về: `{bookSlug, chapterSlug, chapterTitle, blockId, offset, updatedAt}`.

- **Bookmark khác tiến độ đọc.** Tiến độ tự chạy theo người đọc; bookmark chỉ đổi khi người đọc tự đặt,
  dời hoặc gỡ. Mở lại sách vẫn về vị trí đang đọc, còn ribbon dẫn về đoạn đã đánh dấu.
- **Cũng là content anchor**, nên đặt ở Scroll rồi sang Pages (hay đổi cỡ chữ, cửa sổ) vẫn mở đúng block.
  `PUT` kiểm tra giống tiến độ: `offset` nguyên ≥ 0, `blockId` 1–200 ký tự, field lạ (kể cả `percent`) bị `400`.
- **Ribbon ở Pages** treo ở gáy sách: nhạt và ngắn khi chưa có bookmark (bấm hoặc kéo xuống để đặt
  vào trang đang mở); dài khi trang đang mở là trang được đánh dấu (bấm để mở bảng "Remove bookmark",
  hoặc kéo lên để gỡ); ngắn và đậm khi bookmark ở trang khác (bấm thì sách lật tới đó theo thứ tự trang,
  nút nhỏ bên dưới để dời bookmark về trang đang mở).
- **Ở Scroll** cùng ribbon đó nằm cạnh cột chữ và đánh dấu block đầu tiên dưới thanh trên cùng; block
  được đánh dấu có dấu nhỏ bên lề.
- **Chương chưa viết không đánh dấu được.** Trang đôi gồm một trang có chữ và một trang "coming soon"
  thì đánh dấu trang có chữ; trang chỉ có "coming soon" thì ribbon báo "this chapter is not written yet".
- **Guest** vẫn thấy ribbon; bấm vào hiện "Sign in to keep your place" với link `/login?redirect=…` về
  đúng chương đang đọc, và không gọi API bookmark. **Admin** không có ribbon trong bản xem thử.
- Lưu là optimistic: ribbon đổi ngay, nếu server từ chối thì trả về trạng thái cũ kèm một thông báo ngắn.
- Bỏ published một chương thì bookmark trên chương đó bị ẩn (`204`) chứ không bị xóa; xóa chương, sách
  hoặc tài khoản thì bookmark bị xóa theo.

Việc còn mở: server không đối chiếu `blockId` với block thật của chương (nếu admin sửa bài làm mất
block, reader lùi về block gần nhất phía trước, giống tiến độ đọc; trường hợp này chưa được thử trên
trình duyệt); bookmark chưa hiện ở kệ sách hay `/me`; ở Scroll, dấu bên lề bị thanh trên cùng che khi
block bắt đầu phía trên nó.

## Reading settings per account (RDR-05 — 2026-12-14)

Migration `00008` thêm bảng `reading_settings` (một dòng cho mỗi user); code backend nằm chung module
`internal/modules/reading`, client ở `frontend/src/features/settings`.

| Endpoint | Ý nghĩa |
|---|---|
| `GET /api/v1/me/settings` | `200` kèm bộ cài đặt; `204` khi tài khoản chưa từng lưu |
| `PUT /api/v1/me/settings` | Lưu cả bộ: `{theme, font, fontSize, lineHeight, margins, layout}`; trả bộ đã lưu kèm `updatedAt` |

Chỉ dành cho learner (guest `401`, admin `403`), trả `Cache-Control: private, no-store`.

- **Giá trị hợp lệ** (kiểm ở service và bằng `CHECK` trong database, cùng giới hạn với giao diện):
  `theme` day/sepia/night/focus · `font` serif/sans/mono · `fontSize` nguyên 14–24 · `lineHeight` 1.4–2.0
  (giữ hai chữ số thập phân) · `margins` narrow/normal/wide · `layout` pages/scroll. Thiếu field hoặc sai
  giá trị → `422` kèm tên field; sai kiểu JSON hoặc field lạ → `400`.
- **Trình duyệt vẫn là nơi áp dụng đầu tiên:** đổi cài đặt là thấy ngay và ghi vào `localStorage`
  (`dehub.reader.settings`), kể cả khi chưa đăng nhập. Guest và admin không gọi API này.
- **Khi learner đăng nhập** (và mỗi lần tải app): app hỏi server một lần. Tài khoản đã có cài đặt thì
  bộ đó thắng và được áp vào trình duyệt này — đây là cách cài đặt "đi theo" sang máy khác. Tài khoản
  chưa có gì thì nhận bộ mà trình duyệt đang giữ; trình duyệt chỉ có mặc định thì không ghi gì.
- **Khi đổi cài đặt:** chờ 0,8 giây sau lần đổi cuối rồi mới `PUT` cả bộ, mỗi lúc một request, bộ trùng
  với server thì không gửi; gửi nốt khi tab bị ẩn/đóng. Lưu lỗi thì bỏ qua, lần đổi sau gửi lại cả bộ.
- **Hai máy cùng mở:** máy kia nhận thay đổi ở lần tải trang kế tiếp (không đẩy trực tiếp). Lần ghi
  sau cùng thắng.

Việc còn mở: đăng xuất không xóa cài đặt khỏi trình duyệt, nên người dùng kế tiếp trên cùng trình duyệt
thấy kiểu đọc đó, và nếu tài khoản của họ chưa có cài đặt thì nhận luôn bộ đó.

## Highlights and notes (RDR-04 — 2026-12-15)

Migration `00009` thêm bảng `annotations`; code backend nằm chung module `internal/modules/reading`,
client ở `frontend/src/features/annotations`.

| Endpoint | Ý nghĩa |
|---|---|
| `GET /api/v1/me/annotations?book={slug}` | Mọi highlight của learner trong một cuốn; thiếu `book` → `400`, sách không tồn tại → `404` |
| `POST /api/v1/me/annotations` | Tạo: `{bookSlug, chapterSlug, startBlockId, startOffset, endBlockId, endOffset, quote, color, note}` → `201` |
| `PATCH /api/v1/me/annotations/{id}` | Đổi `color` và/hoặc `note`; không gửi field nào → `422` |
| `DELETE /api/v1/me/annotations/{id}` | `204`; không phải của mình hoặc không tồn tại → `404` |

Chỉ dành cho learner (guest `401`, admin `403`).

- **Giá trị hợp lệ** (kiểm ở service và bằng `CHECK` trong database): `color` yellow/green/blue/pink ·
  `quote` 1–2000 ký tự và không chỉ toàn khoảng trắng · `note` tối đa 2000 ký tự (rỗng = chỉ bôi
  màu) · mỗi learner tối đa 1000 highlight trong một cuốn (vượt → `422` field `bookSlug`).
- **Vị trí là content anchor, không phải số trang:** hai đầu `{blockId, offset}`; `offset` đếm theo
  ký tự (đơn vị UTF-16) trong text của block. Vì vậy highlight vẫn đúng chỗ khi đổi cỡ chữ, đổi
  kích thước cửa sổ hoặc chuyển Pages ↔ Scroll. `quote` là đoạn text giữa hai đầu; nếu chọn qua
  nhiều block thì các phần nối nhau bằng xuống dòng.
- **Vẽ bằng CSS Custom Highlight API:** không chèn thẻ nào vào nội dung chương nên phân trang không
  bị xê dịch (đã đo: vị trí mọi block giống hệt trước và sau khi bôi). Trình duyệt không hỗ trợ API
  này thì không thấy màu, bảng Notes vẫn dùng được (chưa thử trên trình duyệt như vậy).
- **Thao tác:** bôi chọn text → thanh công cụ (4 màu, Note, Copy). Bấm vào highlight → popover đổi
  màu, sửa ghi chú, xóa. Nút **Notes** trên thanh trên cùng liệt kê theo chương, theo thứ tự đọc; bấm
  một mục thì sách lật tới đó. Bàn phím: Tab vào thanh công cụ, Enter trên highlight mở popover.
- **Lưu kiểu optimistic:** giao diện đổi ngay, request đi sau; lỗi thì hoàn tác và báo một dòng.
- **Khi admin sửa chương:** nếu text tại vị trí đã lưu không còn khớp `quote`, client tìm lại `quote`
  trong chương và vẽ ở chỗ mới (không ghi ngược lên server). Không tìm thấy thì không vẽ, và mục đó
  mang nhãn "text changed" trong bảng Notes, vẫn sửa/xóa được. Phần này mới kiểm với API giả lập,
  chưa kiểm trên backend thật.
- **Guest:** thanh công cụ chỉ có Copy và "Sign in to highlight"; không gọi API. Admin không có trang
  đọc nên không có gì để bôi.

Việc còn mở:

- Chọn text trong **bảng**: `quote` ghép text các ô liền nhau, không có dấu cách (ví dụ
  "Stands forOnline Transaction Pro"), nên trong bảng Notes đọc hơi khó.
- Highlight nằm trong vùng mép trang (vùng bấm để lật): bấm vào đó sẽ lật trang chứ không mở
  popover; vẫn mở được bằng bàn phím hoặc từ bảng Notes.
- Một cụm ngắn lặp lại nhiều lần trong chương có thể được gắn lại lệch một đoạn sau khi chương bị sửa.
- Ở Scroll mode, nhãn "text changed" chỉ biết cho các chương đã mở trong phiên đó.
- Chưa thử trên màn hình cảm ứng.

## Insights dashboard (ANA-03, ANA-04 — 2026-12-15)

Admin only. The numbers come from the DuckDB copy of the data (the warehouse), not from PostgreSQL,
so they are as fresh as the last sync.

| Request | Answer |
|---|---|
| `GET /api/v1/admin/insights?from=2026-11-01&to=2026-11-30` | Totals, one row per day, top 10 books, top 10 readers, learners by plan. Both days are included. Without `from` / `to`: the last 30 days. At most 366 days; a bad period is `422` with `from` / `to` field messages. |
| `POST /api/v1/admin/insights/sync` | Copies new rows from PostgreSQL (the same work as `cmd/sync`) and returns its report. `?mode=full` empties the facts and loads them again. |

- **Days** are calendar days in `ANALYTICS_TIMEZONE`; the answer names the zone in `timeZone`.
- **`syncedAt`** is when the last sync finished. **`inSync`** is false when a book, chapter or account
  was deleted after its reading was counted; such rows show as "(deleted book)" / "(deleted account)"
  until a full sync.
- The first `GET` on a machine with no warehouse file runs a sync itself. If that has to download
  DuckDB's postgres extension it can exceed the request timeout: run `cmd/sync` once first.
- `503` with `Retry-After: 5` means another process held the DuckDB file for more than 8 seconds.

| Number | Definition |
|---|---|
| Signed-in readers (`activeReaders`) | Different accounts with at least one reading event in the period (per day in `daily`) |
| Guest visitors (`guestVisitors`) | Different anonymous browser ids with at least one reading event |
| Time read (`secondsRead`) | Sum of the seconds reported by reading events, accounts and guests together |
| Chapters completed (`chaptersCompleted`) | Different (reader, chapter) pairs with a `complete` event; a guest browser counts as a reader |
| New sign-ups (`newSignups`) | Learner accounts (role `user`) created on that day |
| Top books | Ordered by seconds read; `readers` counts accounts and guest browsers |
| Top readers | Accounts only, ordered by seconds read |
| Plans | Active learner accounts at the time of the last sync, by plan (`none`: no plan); not limited to the period |

Best / worst rated books wait for reviews (RVW-01).

**Page `/admin/insights`**: period presets (7 / 30 / 90 days) and a custom range, five KPI tiles, time
read per day (line), signed-in readers, chapters completed and sign-ups per day (bars), the two top-10
tables and learners by plan. Charts are hand-written SVG in `frontend/src/features/insights/`; each has
a table view, and the arrow keys read it day by day. **Refresh data** calls the sync; **Rebuild** appears
when `inSync` is false.
