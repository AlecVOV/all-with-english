# Kế hoạch tính năng đợt 2 — chạy ở phiên Claude Code sau

> Trong Claude Code, ở thư mục gốc repo, gõ:
> `Đọc prompts/feature-plan.md và làm theo, từng đợt một.`
>
> Trả lời bằng tiếng Việt. Đọc `CLAUDE.md` gốc + `word-rain/CLAUDE.md` + `reading-iellts/CLAUDE.md`
> trước khi sửa. Chỗ nào chưa rõ thì **hỏi trước, không tự ý làm**.
>
> Bối cảnh: đợt 1 (`feat/pixel-ui`, đã merge vào `main` ngày 2026-12-09) đã sửa lỗi ngầm,
> pixel hoá word-rain (full 8-bit) và reading-iellts (pixel nhẹ). Kế hoạch này là bảng đề
> xuất ở cuối đợt 1, người dùng đã chọn **làm tất cả**.

---

## Cập nhật sau khi viết plan (PR #2, merge 2026-12-09)

Đã làm thêm, theo yêu cầu người dùng, **sau** khi viết kế hoạch này — đọc trước khi bắt đầu:

- **Tốc độ chậm lại** (`SPEED_PRESETS` trong `useGameState.ts`): Nhanh = 3.5 %/s (Chậm cũ),
  Vừa = 2.4, Chậm = 1.6; spawn 3200 / 3800 / 4600 ms. Test kiểm thứ tự slow < medium < fast.
- **Ô trống trên từ đang nhắm:** `maskTerm(term, typed)` → khối target hiện `ap___` dưới nghĩa
  (class `.mask`). Đã thay nhãn chữ-đang-gõ cũ.
- **Súng:** khẩu pháo pixel giữa mặt đất (`.gun` / `.barrel` / `.turret`), nòng xoay theo target
  mỗi frame (`aimGun()`); gõ đúng → `fireAt(hit)`: đo khối trước khi Vue xoá, để "ghost" tại chỗ,
  bắn tia `.beam` (góc dùng thuộc tính `rotate`, KHÔNG dùng `transform`, vì có `scale` animation),
  150 ms sau nổ + "+1"; tiếng `sound.shoot()`. Màn kết quả chờ ~0.5 s (`finishHoldUntil`).

Hệ quả cho các mục bên dưới:
- **A2 (combo):** cộng điểm vẫn đi qua `fireAt` — hiệu ứng combo đặt cạnh "+1", đừng tách đường bắn.
- **A5 (gợi ý chữ cái đầu):** dùng lại `.mask` — khi từ quá 70% thì khối đó hiện sẵn `a____`
  (chữ cái đầu + ô trống) kể cả khi chưa gõ, thay vì làm nhãn mới.
- **A7 (chế độ đảo):** chọn đúng nghĩa → vẫn gọi `fireAt` cho khối tương ứng, giữ cảm giác bắn.
- **A3 (3 mạng):** trượt vẫn nháy đất/rung như cũ; súng không đổi.
- Kỷ lục (A4) tách theo tốc độ: tốc độ đã đổi giá trị, nên **không** so với số liệu trước PR #2.

---

## 0. Luật an toàn (đọc trước tiên)

1. `git switch main && git pull --ff-only`, rồi tạo branch `feat/round-2` từ `main` mới nhất.
   Commit đầu tiên của branch gồm luôn bản cập nhật `prompts/feature-plan.md` này nếu nó còn đang sửa dở
   ở máy (chưa commit). **Không commit thẳng vào `main`** — push `main` = Amplify tự deploy
   word-rain tới học sinh.
   PR / merge dùng `gh` (đã cài ở `C:\Program Files\GitHub CLI`; trong Git Bash:
   `export PATH="$PATH:/c/Program Files/GitHub CLI"`). Gọi GitHub API bằng token lấy từ git
   bị chặn quyền — đừng thử.
2. **Mỗi việc một commit.** Xong mỗi đợt (mục 2–5) thì dừng lại, báo kết quả, chờ duyệt.
   Không push / mở PR / merge khi người dùng chưa đồng ý ở phiên đó.
3. Người dùng đã đồng ý **về nguyên tắc** cho việc đổi backend (đợt 4: `amplify/`). Dù vậy:
   - đổi `amplify/` chỉ có hiệu lực khi deploy (push `main`) — trước khi merge phải nói rõ
     tài nguyên nào sẽ đổi và hỏi lại;
   - **không** đọc/ghi DynamoDB thật để test; ghi dữ liệu thì test bằng Vitest + client mock,
     hoặc hỏi trước rồi mới chạy `npx ampx sandbox`;
   - không xoá nhánh `main` hay app `d2eu1mn2ux8xtn` (xoá = mất backend + dữ liệu học sinh).
4. Lệnh bị bộ phân loại quyền chặn (AWS, xoá file…) → **không lách**, đưa đúng lệnh để người
   dùng tự chạy bằng `! <lệnh>`.
5. Không commit `word-rain/amplify_outputs.json`, `word-rain/.amplify/`, `*.tmp.mjs`, `.playwright-mcp/`.

## 1. Những điều đã biết từ đợt 1 (đừng phát hiện lại)

- **Node:** máy dùng Node 23.3 mặc định, Nuxt 4 cần 22.19+. Chạy mọi lệnh bằng
  `fnm exec --using=22 -- npm.cmd …` (`npx.cmd` cho npx). Amplify build dùng Node 22.
- **Lock file word-rain có 2 bẫy npm:**
  1. `@aws-cdk/toolkit-lib` bundled cần `semver ^7.7.4` nhưng bundle 7.7.1 → npm lấy semver mới
     nhất từ registry. Khi semver ra bản mới, `npm ci` hỏng ("lock file's semver@X does not
     satisfy semver@Y"). Sửa: đổi entry `node_modules/semver` trong lock lên bản mới nhất
     (version/resolved/integrity lấy từ `https://registry.npmjs.org/semver/<ver>`).
  2. Mọi `npm install` trong word-rain **xoá 4 entry bundled**
     `node_modules/@aws-amplify/{data,graphql-api}-construct/node_modules/@opentelemetry/{resources,sdk-trace-base}/node_modules/@opentelemetry/core`,
     rồi `npm ci` báo thiếu. Sửa: chép lại 4 entry đó từ lock cũ (`git show HEAD:word-rain/package-lock.json`)
     vào đúng vị trí cũ.
  → Sau mọi thay đổi dependency của word-rain: chạy `npm ci` dưới Node 22 trước khi commit (~5 phút).
- **`word-rain/amplify_outputs.json` local đã cũ**: trỏ vào Identity Pool không còn tồn tại
  (app cũ đã xoá) → `npm run dev` không chạm backend nào. Muốn xem giao diện có dữ liệu thì
  trong Playwright route `**/graphql` (trả dữ liệu giả, `abort` mọi `mutation`) và route
  `cognito-identity` (`GetId` / `GetCredentialsForIdentity` trả credential giả). Mục C3 dưới đây xử lý gốc.
- **Design system word-rain:** `word-rain/app/assets/css/pixel.css` — component chỉ dùng biến,
  không `#hex`. Font: VT323 cho mọi chữ tiếng Việt; Press Start 2P **chỉ** số + ASCII (không có
  dấu tiếng Việt). Component dùng chung: `PixelButton`, `PixelPanel`, `PixelInput`, `StageResult`.
  Âm thanh: `useSound` (Web Audio). Cài đặt: `useSettings` (localStorage `wordrain:sound`, `wordrain:fx`).
- **Chuyển động:** chỉ bật trong `@media (prefers-reduced-motion: no-preference)` và khi
  `html:not(.fx-off)`; nháy sáng ≤ 3 lần/giây (WCAG 2.3.1).
- **Game state:** `word-rain/app/composables/useGameState.ts` — `submit()` trả về từ trúng,
  `normalizeAnswer`, `isPrefixMatch`, `pause/resume`, `finish(completed)`, `MIN_X_GAP`.
  Ghi dữ liệu: `useWordSets.ts` + `app/utils/mutationBatch.ts` (lô 10, retry, id tạo sẵn ở client).
- **reading-iellts:** luật UI ở `reading-iellts/CLAUDE.md` §13 thắng mọi thứ khác (token trước,
  không hiệu ứng tự chạy, không đụng khung thi). Kiểm: `typecheck`, `test`, `validate`,
  `npx playwright test` (e2e 10 case). Ảnh trước/sau: script mẫu ở `docs/screenshots/pixel/`.

---

## 2. Đợt 1 — An toàn dữ liệu, rẻ (làm trước)

**B2. Xoá phải gõ lại tên bài** (word-rain, không đổi backend)
- Thay `confirm()` ở `app/pages/index.vue` bằng `<dialog>` mở bằng `showModal()` (bẫy focus, Esc đóng),
  khung pixel; nút Xoá chỉ bật khi ô nhập trùng tên bài (so sánh sau `trim()`, phân biệt hoa thường
  không cần). Có `aria-describedby` giải thích.
- Test: component hoặc unit test cho hàm so khớp tên.

**B1. Point-in-time recovery cho 2 bảng DynamoDB** (đổi `amplify/backend.ts`)
- Bật PITR cho bảng `WordSet` và `Word` qua CDK override của Amplify Gen 2
  (`backend.data.resources.cfnResources.amazonDynamoDbTables[...]` — kiểm tên API đúng với
  phiên bản `@aws-amplify/backend` trong `package.json` trước khi viết).
- Chi phí: tính theo GB dữ liệu, bảng chỉ vài KB → gần 0. Ghi vào `word-rain/DEPLOY.md` cách
  khôi phục (restore ra bảng mới rồi chép lại — làm tay, có hướng dẫn từng bước).
- Chỉ có hiệu lực sau khi merge `main`. Báo người dùng trước.

**C1. Chặn lock file hỏng âm thầm**
- Thêm GitHub Action (`.github/workflows/ci.yml`) chạy trên PR và push `main`: Node 22,
  `npm ci` + `npm test` + `NITRO_PRESET=static npm run generate` cho word-rain; `npm ci` +
  `npm run typecheck` + `npm test` + `npm run validate` cho reading-iellts. Không cần secret.
- Ghi trong `word-rain/DEPLOY.md` cách vá khi semver ra bản mới (mục 1 ở trên).

**C2. Bảng "Theo dạng câu hỏi" tràn ngang trên điện thoại** (reading-iellts `ReviewScreen` → `ByType`)
- Lỗi có sẵn: ở 375px màn kết quả cuộn ngang (xem `docs/screenshots/pixel/*/m-09-review-result.png`).
  Cho hàng xuống dòng / ẩn thanh bar ở màn hẹp, giữ token. Chạy lại đủ 4 bộ kiểm + e2e, chụp trước/sau.

**C3. Môi trường local dùng được**
- Hướng dẫn người dùng tự chạy (cần credential AWS của họ):
  `! cd word-rain && npx ampx generate outputs --app-id d2eu1mn2ux8xtn --branch main`
  — sau đó local trỏ **dữ liệu thật**: chỉ xem, không bấm lưu/xoá.
- Đề xuất (hỏi trước vì tốn ít phí, cần credential): `npx ampx sandbox` để có backend riêng
  thử các thao tác ghi và để kiểm đợt 4.

→ Dừng, báo cáo, chờ duyệt.

## 3. Đợt 2 — Game nhỏ, không tốn AWS (word-rain)

Mỗi mục một commit, có test cho logic trong `useGameState` (Vitest, fake timers).

- **A8. Esc + nút ⏸:** Esc khi đang chơi → `pauseGame()`; nút ⏸ trong HUD cạnh "Kết thúc".
  Esc trong màn PAUSED → chơi tiếp. Không bắt Esc khi đang mở `<dialog>` khác.
- **A1. Ôn lại từ vừa trượt:** `useGameState` ghi lại tập từ đã trượt trong lượt (theo `id`);
  `StageResult` có nút "Ôn các từ vừa trượt" (ẩn nếu 0) → mở `/review/[id]?only=<ids>` hoặc truyền
  qua state; `FlashcardDeck` lọc theo danh sách. Không đọc thêm DynamoDB nếu đã có từ trong state.
- **A2. Combo / streak:** đúng liên tiếp tăng combo, trượt hoặc gõ sai thì reset; điểm cộng
  `1 × hệ số` (đề xuất: x2 từ combo 5, x3 từ combo 10). HUD hiện `COMBO x3`. Màn kết quả hiện
  combo cao nhất. **Lưu ý:** `score` hiện cũng là số từ đúng (thanh tiến độ, điều kiện kết thúc dùng
  nó) — tách `points` (điểm) khỏi `cleared` (số từ đã gõ đúng) trước khi làm, sửa test theo.
- **A4. Kỷ lục từng bài:** localStorage `wordrain:best:<wordSetId>` lưu điểm cao nhất theo tốc độ;
  màn kết quả hiện "NEW HIGH SCORE!" khi phá kỷ lục. Kỷ lục chỉ trên từng máy — ghi rõ trên UI.
- **A5. Gợi ý chữ cái đầu:** khi từ rơi quá 70% chiều cao, hiện chữ cái đầu của `term` dưới khối
  (Press Start 2P, ASCII). Không tính điểm khác.
- **A6. Phát âm khi gõ đúng:** `speechSynthesis` với giọng `en-*` nếu có (không có thì im lặng);
  theo nút âm thanh; thêm tuỳ chọn tắt riêng trong `useSettings`. Không phát khi tab ẩn.
- **A10. Thanh âm lượng:** `useSettings.volume` (0–1, localStorage), gắn vào master gain của
  `useSound`; slider nằm cạnh nút tắt tiếng (popover nhỏ, dùng được bằng bàn phím).
- **A9. Sao chép link + mã QR:** nút trên mỗi slot ở trang danh sách và ở màn PRESS START:
  copy `location.origin + /play/<id>` (Clipboard API, có fallback chọn text). Mã QR: **hỏi người dùng
  trước khi thêm thư viện** (gợi ý `qrcode`, nhỏ, không phụ thuộc); nếu không muốn thêm thư viện
  thì chỉ làm nút copy.
  Kiểm rewrite SPA của Amplify cho `/play/<id>` (mở link trực tiếp không bị 404).

→ Chạy `npm test`, `npm run generate`, chụp màn hình desktop + 375px (dùng mock ở mục 1). Dừng, chờ duyệt.

## 4. Đợt 3 — Chế độ chơi mới (word-rain)

- **A3. Chế độ 3 mạng:** ở màn PRESS START chọn "Luyện tập" (như hiện tại, vô hạn) hoặc
  "3 mạng" (trượt lần thứ 3 → GAME OVER, `completed = false`). HUD hiện ♥♥♥ bằng khối pixel.
  Kỷ lục (A4) tách theo chế độ. Test cho điều kiện kết thúc.
- **A7. Chế độ đảo:** khối rơi hiện **từ tiếng Anh**, dưới sân chơi là 4 nút nghĩa (1 đúng + 3 nghĩa
  khác lấy ngẫu nhiên trong cùng bài; bài < 4 từ thì ít nút hơn). Bấm đúng = bắn khối thấp nhất có
  nghĩa đó. Phím 1–4 chọn nhanh. Không gõ tiếng Việt (gõ dấu trên điện thoại chậm).
  Nghĩa dài → nút xuống dòng, chữ VT323 ≥ 20px.

→ Test + build + chụp màn hình. Dừng, chờ duyệt.

## 5. Đợt 4 — Giáo viên: quyền và tiến độ (ĐỔI BACKEND)

Yêu cầu của người dùng: **học sinh tự tạo bài; giáo viên xem và sửa được, và xem được tiến độ;
học sinh không xem được tiến độ.**

Trước khi code đợt này: trình bày lại schema + quyền dự kiến cho người dùng duyệt (một bảng).

- **B3. Giáo viên đăng nhập**
  - `amplify/auth/resource.ts`: thêm `groups: ['teachers']` (đã có `loginWith.email`).
  - `amplify/data/resource.ts`: `WordSet` / `Word` →
    `allow.guest().to(['create', 'read', 'update'])` + `allow.group('teachers')` (toàn quyền).
    Khách **không còn xoá được** (kể cả gọi thẳng API).
  - Kiểm `authorizationModes`: giữ `defaultAuthorizationMode: 'identityPool'`; client gọi với
    `authMode: 'userPool'` khi giáo viên đã đăng nhập (cho các thao tác cần quyền nhóm).
  - UI: trang `/teacher` (đăng nhập email + mật khẩu bằng `aws-amplify/auth`, không thêm thư viện UI);
    nút Xoá chỉ hiện khi đã đăng nhập giáo viên; học sinh thấy như cũ trừ nút Xoá.
  - Tạo tài khoản giáo viên + thêm vào nhóm: **người dùng tự làm** trong Cognito Console hoặc
    `aws cognito-idp admin-add-user-to-group …` — viết hướng dẫn vào `word-rain/DEPLOY.md`.
  - Chi phí: Cognito User Pool free tier rộng cho vài tài khoản giáo viên.
- **B4. Lưu kết quả mỗi lượt chơi**
  - Model mới `GameResult`: `wordSetId`, `studentName`, `mode`, `speed`, `score`, `misses`,
    `seconds`, `completed`, `missedWordIds` (string[]), `createdAt` tự sinh.
    Quyền: `allow.guest().to(['create'])` + `allow.group('teachers').to(['read', 'delete'])`.
    → học sinh ghi được nhưng **không đọc được** của ai, kể cả của mình.
  - Tên học sinh: ô nhập ở màn PRESS START, nhớ trong localStorage; **tự khai, không xác thực** —
    ghi rõ trong UI giáo viên. (Muốn chính xác cần tài khoản học sinh — ngoài phạm vi, hỏi nếu cần.)
  - Ghi **1 lần mỗi lượt** khi ra màn kết quả, qua `runOne` (retry, id tạo sẵn). Lỗi ghi không được
    chặn màn kết quả — chỉ hiện dòng nhỏ "chưa lưu được kết quả".
  - Chi phí: 1 lần ghi DynamoDB on-demand mỗi lượt chơi — nằm trong free tier với một lớp.
  - Test với client mock: ghi đúng 1 lần, lỗi không làm hỏng màn kết quả.
- **B5. Trang tiến độ cho giáo viên** (`/teacher/progress`, chỉ khi đã đăng nhập)
  - Đọc `GameResult` (phân trang theo `nextToken`), lọc theo bài và khoảng ngày.
  - Bảng học sinh × bài: số lượt, điểm cao nhất, tỉ lệ trượt, lần chơi gần nhất; bấm vào ô → danh
    sách từ hay trượt nhất. Nút xuất CSV (tạo ở trình duyệt).
  - Nếu cần lọc theo `wordSetId` thường xuyên: cân nhắc `secondaryIndexes` trên `wordSetId` — **hỏi
    trước** (tốn phí ghi, xem lưu ý GSI trong `CLAUDE.md` gốc).
  - Theo design system pixel, đọc được trên điện thoại.

→ Thử toàn bộ trên `npx ampx sandbox` (hỏi trước) trước khi merge. Trước khi push `main`: liệt kê
cho người dùng tài nguyên AWS sẽ thay đổi (User Pool group, bảng `GameResult`, rule auth mới),
nhắc rằng **học sinh sẽ mất quyền xoá** ngay khi deploy. Chờ đồng ý.

## 6. Khi xong hết

Tóm tắt: commit trên `feat/round-2`, tính năng đã làm, việc người dùng phải tự làm (tạo tài khoản
giáo viên, PITR restore guide), ảnh chụp màn hình. Hỏi có push / mở PR / merge không, và nhắc thử
trên điện thoại thật (bàn phím ảo, âm thanh, phát âm) trước khi merge.
