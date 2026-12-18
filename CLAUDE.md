# all-with-english — monorepo

> Dành cho Claude Code chạy ở thư mục cha `English and Everything/`. Trả lời người dùng bằng **tiếng Việt**.
> Người dùng dặn: **chỗ nào chưa rõ thì hỏi trước, không tự ý làm** — nhất là git, push, AWS, ghi dữ liệu thật.
> Mỗi project con có `CLAUDE.md` riêng (`word-rain/CLAUDE.md`, `reading-iellts/CLAUDE.md`) — đọc khi sửa code bên trong.
> **Yêu cầu từng đợt việc nằm trong `prompts/`** (mục 5). Người dùng nói "đọc <tên file> và làm theo" mà không ghi đường dẫn thì tìm trong `prompts/` trước.

## 1. Bối cảnh

| | |
|---|---|
| Repo GitHub | https://github.com/AlecVOV/all-with-english (public), nhánh `main`. Thư mục này chính là bản clone của repo |
| `word-rain/` | Nuxt 4 (SPA static) + Amplify Gen 2 backend (Cognito guest, AppSync, DynamoDB) |
| `reading-iellts/` | Vite static, không backend. Tên thư mục viết đúng như vậy (`iellts`), đừng "sửa chính tả" — `amplify.yml` trỏ theo tên này |
| `amplify.yml` (gốc repo) | Build spec monorepo cho cả 2 app; mỗi app Amplify chọn phần của mình qua env var `AMPLIFY_MONOREPO_APP_ROOT` |
| AWS | account `677276113002`, region **`ap-southeast-1`** (luôn truyền `--region ap-southeast-1`) |
| Amplify app word-rain (**đang dùng**) | ID `d2eu1mn2ux8xtn` (`word-rain-v2`), nhánh `main`, URL https://word-rain.chilonthon.com (round 9; địa chỉ cũ https://main.d2eu1mn2ux8xtn.amplifyapp.com vẫn chạy, có banner chuyển nhà) — nối repo, **push `main` là tự deploy** |
| DNS `chilonthon.com` | Route 53 cùng account (zone `Z0587891YUXNJL0MMKU8`). `chilonthon.com`/`www` thuộc app portfolio `d21kdgth3ccglp`, `photo.` thuộc `d9tbb9ql4bwpu` — không đụng. Không có wildcard |
| Backend stack word-rain | `amplify-d2eu1mn2ux8xtn-main-branch-a76328653a` — bảng `WordSet/Word-igy63z6akfdvnp565snosapwue-NONE`, dữ liệu thật của học sinh |
| Service role | `AmplifyWordRainServiceRole` (policy `AmplifyBackendDeployFullAccess`), gắn vào app word-rain |

App cũ `d32yqkh16ilzqk` (deploy tay, không nối repo được) đã chuyển dữ liệu sang app mới và bị xoá cùng stack của nó ngày 2026-09-27.

Lịch sử chuyển app và các lỗi build đã gặp: xem `word-rain/DEPLOY.md`.

## 2. Quy tắc an toàn (bắt buộc)

- **Không xoá nhánh `main` hay app `d2eu1mn2ux8xtn`.** Với Gen 2, xoá nhánh = xoá backend stack + bảng DynamoDB.
- Lệnh xoá file/thư mục, đọc/ghi DynamoDB thật, hay đổi tài nguyên AWS có thể bị bộ phân loại quyền của Claude Code chặn. Nếu bị chặn: **không lách**, đưa người dùng đúng lệnh để họ tự chạy.
- Không commit `word-rain/amplify_outputs.json`, `word-rain/.amplify/`, `*.tmp.mjs` (đã có trong `.gitignore`).
- Không bao giờ in/ghi token GitHub của người dùng vào file hay commit.

## 3. Việc còn lại

- `wordCount` của Unit 1 (60, thực tế 64) và Unit 2 (15, thực tế 40) sẽ tự đúng khi người dùng lưu lại bài đó qua web — không cần sửa tay.
- ~~Round 9 (tên miền)~~: đã gán, `word-rain.chilonthon.com` đang chạy.
- **Thư mục lớp chỉ lọc ở giao diện** (khách vẫn đọc được mọi bài qua API). Đề xuất khoá thật ở `word-rain/CLAUDE.md` (round 9), chờ người dùng quyết.
- **Deploy reading-iellts** (khi người dùng yêu cầu): Amplify Console → Create new app → GitHub → `all-with-english`, nhánh `main` → tick **"My app is a monorepo"**, root `reading-iellts`. Nếu có route phía client thì thêm rewrite SPA giống word-rain.

## 4. Ghi chú kỹ thuật cần nhớ

- **Đọc danh sách từ của một bài:** phải đi qua quan hệ `WordSet.words` bằng GraphQL (`getWordSet { words(limit, nextToken) }`, xem `listWordsOfSet` trong `word-rain/app/composables/useWordSets.ts`) — đây là Query trên GSI `gsi-WordSet.words`. **Không dùng** `Word.list({ filter: { wordSetId } })` hay lazy loader `wordSet.words()` của SDK: cả hai là Scan toàn bảng, trả về thiếu trang → từng gây bug "sửa bài xong mất từ". Không thêm GSI mới trên `wordSetId` (trùng, tốn phí ghi).
- **Tạo app Amplify qua Console không gắn service role** → build lỗi `ssm:GetParameter ... cdk-bootstrap`. Luôn kiểm tra `iamServiceRoleArn` sau khi tạo app.
- **Nitro tự đổi preset trên Amplify** (`aws-amplify`, xuất ra `.amplify-hosting/`) → `amplify.yml` ép `NITRO_PRESET=static` để giữ `.output/public`. Đừng bỏ.
- Node trên máy build Amplify: 22 (Nuxt 4 cần ≥ 22.19) — đã khai báo trong `amplify.yml`.
- DynamoDB `PAY_PER_REQUEST`; các Lambda/S3 `amplify-…` thuộc stack, chỉ chạy lúc deploy — không xoá tay. Tài nguyên khác trong account (portfolio, focus-mode, kinhmatgiao…) thuộc project khác — không đụng.
- Repo public: `word-rain/DEPLOY.md` có account ID và app ID (không phải bí mật, người dùng đã được báo).

## 5. Thư mục `prompts/` (yêu cầu cho Claude Code)

- Mỗi đợt việc (round, audit, deploy, chạy sandbox) là một file trong `prompts/`; mục lục và trạng thái ở `prompts/README.md`. Khi người dùng giao một đợt ("Đọc round-12-prompt.md và làm hết"), đọc file đó trong `prompts/` rồi làm theo. Không thấy file thì hỏi, đừng đoán nội dung.
- **Luật cứng chung là mục 0 của `prompts/audit-prompt.md`**: đọc lại trước mỗi đợt, kể cả khi prompt mới không nhắc tới. Luật trong prompt và trong file này cùng áp dụng; chỗ nào mâu thuẫn thì hỏi.
- Viết prompt mới cho người dùng (khi được nhờ) thì lưu vào `prompts/` và thêm một dòng vào bảng trong `prompts/README.md`. Xong một đợt thì cập nhật cột "Trạng thái".
- **Không commit các file trong `prompts/`** (đã loại bằng `/prompts/*` trong `.git/info/exclude`, chỉ trên máy này): có thông tin riêng (email sandbox ở `sandbox-run-prompt.md`), repo lại public. Ngoại lệ: `prompts/feature-plan.md` đã có trong repo từ trước. Muốn đưa file nào lên thì hỏi người dùng và xoá thông tin riêng trước.
- `reading-iellts/prompts/` là chuyện khác: prompt sinh đề cho app đó, nằm trong repo.
