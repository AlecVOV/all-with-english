# Word Rain — Game học từ vựng (Nuxt + AWS Amplify + DynamoDB)

> File này dùng để Claude Code đọc khi bắt đầu làm việc trong project. Đặt file này ở **root thư mục project**, đặt tên là `CLAUDE.md`.

---

## 1. Tổng quan dự án

**Word Rain** là web app giúp học sinh học từ vựng theo kiểu "từ rơi" (giống Typing Attack / kiểu chữ rơi phải gõ trước khi chạm đáy màn hình).

Luồng sử dụng chính:
1. Học sinh **nhập danh sách từ vựng** cho một bài học (bài = "word set").
2. App **lưu toàn bộ danh sách từ theo bài** đó lại (DynamoDB).
3. Học sinh **chơi game "word rain"**: từ rơi từ trên xuống, học sinh gõ đúng từ để "bắn hạ" trước khi nó chạm đáy.
4. Sau khi chơi hết một lượt (hết danh sách từ), học sinh có thể **chơi lại bài đó** (reset lượt chơi, không cần nhập lại từ).
5. Học sinh có thể **ôn tập bằng flashcard** cho từng bài đã lưu (lật thẻ xem nghĩa/từ).

**Ưu tiên tuyệt đối: chi phí AWS thấp nhất có thể.** Mọi quyết định kỹ thuật bên dưới đều ưu tiên free tier / pay-per-use rẻ, tránh các service tính phí cố định.

---

## 2. Stack bắt buộc

- **Frontend/Fullstack framework:** Nuxt 3 (SSR hoặc static — ưu tiên **static/SSG** để giảm chi phí hosting, xem mục 4)
- **Hosting + CI/CD:** AWS Amplify Hosting
- **Database:** Amazon DynamoDB
- **Truy cập dữ liệu:** AWS Amplify Gen 2 (`amplify/data`) — dùng Amplify Data (AppSync + DynamoDB được Amplify quản lý), gọi thẳng từ client, **không viết Lambda function riêng**, **không dùng API Gateway riêng** để tránh phát sinh thêm service phải trả phí/quản lý.
- **Auth:** Amplify Auth ở chế độ **guest/unauthenticated access** (không bắt học sinh đăng nhập) → tránh chi phí và phức tạp của Cognito User Pool. Nếu sau này cần lưu theo tài khoản, có thể nâng cấp lên Cognito User Pool.

---

## 3. Tính năng chi tiết

### 3.1 Nhập từ vựng (Create Word Set)
- Form nhập: tên bài học (title), danh sách cặp **từ — nghĩa** (word, meaning).
- Cho phép nhập nhiều dòng cùng lúc (textarea, mỗi dòng `từ - nghĩa` hoặc `từ | nghĩa`) để nhập nhanh, kèm chế độ nhập từng cặp thủ công.
- Parse dòng nhập nhanh: chỉ coi `-`/`|` là dấu phân tách khi có khoảng trắng ở CẢ HAI bên (`"term - meaning"`), tách tại lần khớp đầu tiên. Nhờ vậy từ có gạch nối dính liền như `hand-craft`, `x-ray` không bị cắt nhầm giữa từ (dấu `-` bên trong không có khoảng trắng bao quanh thì giữ nguyên).
- Validate: không để trống từ, không trùng từ trong cùng 1 bài.
- Lưu thành 1 **WordSet** record + danh sách **Word** con (xem schema mục 5).

### 3.2 Chơi Word Rain
- Chọn 1 bài đã lưu → chọn **tốc độ rơi: Chậm / Vừa / Nhanh / Siêu tốc** (round 6) → bắt đầu chơi (tốc độ được ghi nhớ ở `localStorage` cho lần chơi sau, mặc định "Vừa").
  - Mỗi mức tốc độ chỉnh cả tốc độ rơi (%/giây) lẫn nhịp độ xuất hiện từ mới (spawn interval), không chỉ tốc độ rơi — "Chậm" vừa rơi chậm hơn vừa giãn cách giữa các từ ra lâu hơn, để học sinh gõ chậm vẫn theo kịp.
- Từ (hiển thị nghĩa hoặc từ, tuỳ chế độ) rơi từ trên xuống với tốc độ tăng dần theo điểm số, dựa trên mức tốc độ đã chọn.
- Học sinh gõ vào ô input; gõ đúng từ đang rơi gần đáy nhất (hoặc từ trùng khớp) → từ đó biến mất, cộng điểm.
- Từ rơi chạm đáy mà chưa gõ đúng → tính là "trượt" (miss), từ đó quay lại hàng chờ hoặc bị đánh dấu để ôn lại.
- Hết danh sách từ trong bài (mọi từ đã được gõ đúng ít nhất 1 lần trong lượt) → màn hình kết quả: số từ đúng, số lần trượt, thời gian.
- Nút **"Chơi lại"**: reset lượt chơi hiện tại với đúng bộ từ đó (không cần nhập lại), quay lại màn chọn tốc độ (có thể đổi mức khác).

> **Cập nhật round 3:**
> - **Boss cuối bài** (`useBoss.ts`): xoá hết từ (không tính bấm "Kết thúc" hay hết mạng) thì boss xuất hiện. Boss lấy 3–5 từ trong bài, ưu tiên từ vừa trượt. Mỗi từ bị đảo chữ, có nghĩa làm gợi ý, gõ đúng trong 10 giây/từ, ở cả chế độ "Chọn nghĩa". Hết giờ một từ thì boss trốn và mất thưởng, nhưng lượt chơi **vẫn tính hoàn thành**. Thắng boss được +5 điểm/từ, cộng thẳng vào `points` (kết quả có thêm trường `boss`, schema không đổi).
> - **Nhạc nền 8-bit** (`useMusic.ts`): tự tổng hợp bằng Web Audio, không có file nhạc. Có 3 bản: `menu`, `game`, `boss`. Nút bật/tắt riêng ở góc (`musicOn`); nút loa tắt cả nhạc lẫn hiệu ứng.
> - **Màn khởi động** (`BootScreen.vue`, mỗi lần tải trang): PRESS START (im lặng vì trình duyệt cấm phát tiếng trước lần chạm đầu), rồi loading có tiếng, rồi hỏi vai trò. Chỉ hỏi vai trò khi vào từ trang `/`, còn link bài học thì vào thẳng bài. Trang chủ không còn link "Dành cho giáo viên".

> **Cập nhật round 4, đợt 1 (trò chơi):**
> - Chế độ **Nghe chép** (`style: 'listen'`): khối chỉ hiện ô trống; máy đọc từ thấp nhất bằng `speechSynthesis` (`speak(…, { force: true })`, đọc cả khi đang tắt VOICE). Nghe lại bằng nút 🔊, bấm vào khối, hoặc Enter khi ô trống. Trong trận boss, nghĩa bị ẩn và từ được đọc lên.
> - **Vật phẩm** (`useGameState`, `powerUps: true`): khoảng 12% từ rơi (sau từ đầu tiên) là từ vàng: ICE đóng băng 5 giây, x2 điểm 10 giây, 1UP thêm mạng (chế độ luyện tập thì +5 điểm), BOMB đưa các từ trên màn về đầu hàng chờ (không tính là đã gõ).
> - **5 loại boss** (`BossSprite.vue`, `bossKindFor`): mỗi bài luôn gặp đúng một loại boss, chọn theo id các từ trong bài.
> - **Trò khác** (`/games/[id]`): Ghép cặp (`/match/[id]`, kỷ lục ít lượt nhất lưu ở `wordrain:match:<id>`) và Điền chữ (`/spell/[id]`, 10 câu, kỷ lục ở biến thể `spell`). Logic ở `utils/miniGames.ts`. Hai trò này không lưu kết quả lên AWS.

> **Cập nhật round 4, đợt 2 (học tập), tất cả lưu trên trình duyệt, không đụng AWS:**
> - **Chuỗi ngày, thống kê, huy hiệu** (`utils/achievements.ts`, trang `/badges`, `BadgeToast`): mỗi hoạt động hoàn thành (lượt Word Rain, Ghép cặp, Điền chữ, phiên "Ôn hôm nay") gọi `useAchievements().record()`. Có 15 huy hiệu.
> - **Ôn ngắt quãng** (`utils/srs.ts`): Leitner 5 hộp (0/1/3/7/14 ngày), theo từng bài, ở `/review/[id]?due=1`. `FlashcardDeck` có prop `grading`.
> - **Phát âm, IPA, ví dụ** (`utils/dictionary.ts`, `WordInfo.vue`): gọi `api.dictionaryapi.dev` (miễn phí, chỉ gửi từ tiếng Anh), cache kết quả trong localStorage.
> - **PWA**: `public/manifest.json` (không dùng `.webmanifest` vì rewrite SPA của Amplify chỉ chừa một số đuôi file), `public/sw.js`, `plugins/pwa.client.ts` (service worker chỉ đăng ký ở bản build), nút `InstallApp`. Bản lưu offline (`utils/lessonCache.ts`) chỉ dùng khi `navigator.onLine === false` và chỉ ở các trang chỉ đọc (`{ offlineCopy: true }`); **trang Sửa không bao giờ dùng bản lưu**, để không ghi đè bài bằng dữ liệu cũ. Khi đổi chiến lược cache trong `sw.js`, tăng `CACHE` (`wordrain-v2`…).

> **Cập nhật round 4, đợt 3 (lớp học, có đổi backend):**
> - Model mới **`Assignment`** (lớp, bài, tiêu đề, `dueDate`, ghi chú, owner): học sinh (guest) đọc; giáo viên đọc tất cả, quản lý bài giao của mình; admin quản lý tất cả. Học sinh có mã lớp thấy "Bài được giao" ở trang chủ (`StudentClassPanel`). Trạng thái "đã xong" phía học sinh lấy từ `wordrain:cleared` trên máy; phía giáo viên tính từ GameResult (`assignmentStatus`).
> - **Bảng xếp hạng**: `Classroom.showLeaderboard` (mặc định tắt), `leaderboard` (AWSJSON, top 10 theo tổng điểm 7 ngày), `leaderboardAt`. Trình duyệt **của giáo viên** tính và ghi bản top 10 này (khi bật công tắc, khi bấm "Cập nhật", hoặc khi mở `/teacher` mà dữ liệu đã đổi). Học sinh không bao giờ đọc GameResult.
> - **Biểu đồ** ở `/teacher/progress`: lượt chơi mỗi ngày, từ hay trượt, đường điểm từng lượt (`ColumnChart`, `HBarChart`, `PointsSparkline`). Biểu đồ một chuỗi dùng `--px-blue` trên nền `--color-surface-sunken` (đã qua kiểm tra của dataviz validator).
> - Mọi model mới gọi bằng GraphQL thô, giống `useClassrooms`.

> **Cập nhật round 4, đợt 4 (thi đấu trực tiếp, có đổi backend):**
> - Model **`Battle`** (owner = giáo viên; guest chỉ đọc và subscribe) và **`BattlePlayer`** (guest tạo, đọc, sửa; giáo viên đọc, xoá). Không bật PITR (phòng thi đấu dùng xong là bỏ).
> - `/battle/host` (giáo viên, chiếu lên bảng): tạo phòng từ một bài, có mã và QR, rồi chuyển trạng thái `lobby → question → reveal → … → ended`. Đáp án chỉ nằm ở `sessionStorage` của máy giáo viên. `Battle.questions` chỉ chứa nghĩa, chữ gợi ý và SHA-256 của đáp án (`utils/battle.ts`).
> - `/battle` (học sinh): nhập mã và tên; mỗi câu chỉ trả lời một lần; trả lời nhanh được nhiều điểm hơn (100–200). Boss chung có máu = 60% tổng số câu cả lớp có thể trả lời đúng.
> - Realtime: dùng subscription của AppSync, **mọi mutation phải select đủ trường** (subscriber chỉ nhận đúng các trường mutation chọn). Luôn có poll dự phòng 8 giây; nếu subscription lỗi (mạng trường chặn WebSocket) thì poll mỗi 2,5 giây. Bản giả lập để thử: `.playwright-mcp/mock4.js` (chặn WebSocket, nên chạy bằng poll).
> - Kết quả thi đấu không ghi vào GameResult.

> **Cập nhật round 5:**
> - **Theme**: component chỉ dùng biến vai trò `--color-*`. Mỗi vai trò trỏ tới token `--t-*` khai báo trong `assets/css/themes/<id>.css` (12 bộ: Arcade mặc định và 11 theme lễ). Trang trí của từng theme nằm ở `assets/css/theme-deco/<id>.css`; phần không phải CSS ở `app/themes/<id>.ts`.
>   - `.px-surface` / `.px-sunken` đổi bộ màu chữ cho cả cây con (thẻ ↔ nền). Thẻ/panel mới thì thêm class này.
>   - Màu `--px-*` chỉ còn ở sprite (boss, huy chương, khẩu pháo, nhân vật màn khởi động) và mã QR. `tests/themeContrast.test.ts` chặn mọi chỗ dùng mới.
>   - Bảng token được sinh từ một script kiểm tương phản (không nằm trong repo). Sửa tay file CSS cũng được, test sẽ kiểm lại mọi cặp màu.
>   - `useTheme()` lưu vào `wordrain:theme`. `SeasonBanner` gợi ý theme theo mùa, chỉ gợi ý chứ không tự đổi. Ngày Tết/Trung Thu 2027–2030 ghi cứng trong `themes/seasons.ts`, có nguồn kèm theo.
>   - `ThemeParticles` (một bộ chạy hạt dùng chung, có giới hạn số hạt) và `useThemeFx().celebrate()` (ăn mừng khi đúng hoặc khi xong bài).
> - **Battle**: tự qua câu (`createAutoAdvance`, 5 giây, có Tạm dừng/Qua luôn), Wake Lock, boss và thanh máu chung trên điện thoại, màn kết thúc có người thắng.
>   - 6 kiểu câu nằm trong JSON `questions` (không đổi schema), mỗi câu có `v` = `BATTLE_FORMAT`. App cũ gặp `v` lớn hơn thì báo "Cần cập nhật app".
>   - Đáp án vẫn chỉ ở dạng băm. Kiểu chọn nghĩa và Đúng/Sai băm kèm số thứ tự câu.
> - **Nối từ** (`/chain`, luật ở `utils/wordChain.ts`): danh sách từ `public/words/en-common.txt` lấy từ SCOWL (giấy phép ở `LICENSE-SCOWL.txt`), tải lúc cần. Chơi với máy có 3 mức. **PK online** dùng model `ChainMatch`: mọi lệnh ghi lượt kèm điều kiện `turnNo`; máy nhận tự kiểm nước đi của đối thủ (`reconcile`). Model này **đã deploy** cùng PR #10 (Amplify job 14, 2026-12-11).
> - **Huy hiệu**: 47 cái chia theo nhóm, mỗi cái có tiến độ. Không đổi id của 15 huy hiệu cũ (đã lưu trên máy học sinh).

> **Cập nhật round 6:**
> - **Ô gõ trên điện thoại**: `PixelInput` **không dùng `v-model` trên thẻ input** (Vue bỏ qua sự kiện input trong lúc IME "composition", mà bàn phím Samsung/Gboard soạn cả chữ Latin). Model cập nhật ở mọi sự kiện `input` (`utils/inputModel.ts`); trước khi gửi gọi `inputRef.commit()` để đọc thẳng ô. **Không bao giờ `disabled`/`readonly` ô gõ đang chơi** (Android đóng bàn phím): chặn gửi trong logic, nút gửi có `@pointerdown.prevent` để không lấy mất focus.
>   - `--vvh` (plugin `viewport.client.ts`, từ `visualViewport`): chiều cao nhìn thấy trừ bàn phím. Khung chơi (Từ rơi, nối từ) cao đúng `--vvh` và gắn `data-fit-viewport` (plugin tự cuộn lại khi bàn phím mở/đóng).
>   - Nghe chép: Enter khi ô trống chỉ "nghe lại" trên máy tính; trên màn cảm ứng không làm gì. `useSpeech` có `voiceStatus` / `speakFailed` / `prime()`.
>   - `?debug=keys` (`KeyDebug.vue`): nhật ký keydown/beforeinput/input/composition để chụp trên máy thật.
> - **Từ dài**: không bao giờ ngắt giữa từ. `utils/fitText.ts` (`fitFontSize`, `fitTileSize`, `blockLeft`), directive `v-fit-text` (plugin `fitText.client.ts`, đo font thật bằng canvas), component `LetterTiles` (ô chữ theo từng từ, tự thu nhỏ).
>   - **Bẫy (sửa 2026-12-18, `fix/long-words`):** `v-fit-text`/`LetterTiles` đo chiều rộng của **khối cha**. Nếu khối cha co theo nội dung (nằm trong flex `align-items: center`, hoặc là ô grid/nút không có `min-width: 0`) thì chữ to làm khối cha to theo, không bao giờ thu nhỏ → tràn. Khối cha phải rộng theo khung: `align-self: stretch; width: 100%; min-width: 0` (ô grid: `min-width: 0`; trong nút: bọc chữ bằng một `span` `flex: 1 1 auto; min-width: 0`).
>   - Từ dài hơn `ARCADE_MAX_LETTERS` (11 chữ) ở câu hỏi battle và đáp án "Chọn từ" chuyển sang font pixel (VT323, hẹp bằng nửa) thay vì thu nhỏ font arcade (`isLongTerm`). Cỡ tối thiểu: 28 px máy chiếu, 16 px điện thoại. Ô đáp án cao bằng nhau; có đáp án > 40 ký tự thì 1 cột, > 80 thì chữ nhỏ hơn (`optionsLayout`).
>   - Kiểm tự động: `scripts/overflow-check.mjs` (bài `set-long` toàn từ khó trong `scripts/lib/app-mock.mjs`, dùng chung với `landing-shots.mjs`): battle mọi kiểu câu ở máy chiếu 1280/1024 px và điện thoại 360 px, Word Form, Ghép cặp, Điền chữ, Flashcard. Chạy lại khi đổi giao diện chỗ có từ/nghĩa; câu hỏi ngẫu nhiên nên chạy 2 lần.
> - **Từ rơi**: sai là bị phạt ở mọi kiểu (`penalizeWrong`: mất 1 tim ở chế độ 3 mạng, trừ `WRONG_POINTS` ở luyện tập, đếm vào `wrong`; trả lời rỗng hoặc lúc không có từ nào đang rơi thì không tính). Kết quả có `wrong`; lượt lưu cho giáo viên ghi `misses + wrong`. Tốc độ mới slow 2.2 / medium 3.3 / fast 4.8 / **turbo 6.6** %/s ("Siêu tốc").
> - **Gõ theo** (`style: 'copy'`): khối hiện chữ tiếng Anh, `typedProgress` tô chữ đã gõ, chữ sai nháy đỏ, chỉ bắn khi đủ từ + Enter; vỡ khối hiện nghĩa + IPA + đọc to. Mở thẳng bằng `/play/<id>?style=copy`. "Đa tài" đếm loại hoạt động chứ không đếm kiểu chơi Từ rơi nên không đổi.
> - **Nối từ**: ô gõ luôn render, không disable; chuỗi tự cuộn trong khung. Cho phép **cụm 2–4 từ** (a–z, dấu cách, `-`, `'`); nối theo chữ a–z cuối; điểm theo số chữ cái.
>   - Từ đơn: kiểm bằng danh sách SCOWL. Cụm (hoặc từ có `-`/`'`): hợp lệ nếu có trong bài, hoặc khi dictionaryapi.dev tìm thấy. Không thấy/mất mạng → báo "chưa kiểm được cụm này", **không trừ tim**.
>   - **PK online, cách hai máy ra cùng kết quả**: chỉ máy gửi tra API. Nước đi được ghi kèm `checked: true` (trong JSON `chain`, không đổi schema). Máy nhận (`reconcile`) **tin dấu `checked`** cho riêng việc "cụm có tồn tại", còn mọi phần cấu trúc (ký tự, số từ, số chữ, chữ đầu, trùng, điểm, cờ `lesson`) vẫn tự kiểm. Cụm không có `checked` và không có trong bài thì máy nhận bác bỏ (`unknown`). Không máy nào tra API khi nhận nước đi, nên kết quả không phụ thuộc mạng của máy nhận.
>   - Sau ván (`ChainReview.vue`): bảng từ / loại từ / nghĩa / người nối / 🔊 / Tra; nghĩa tiếng Việt cho từ trong bài, định nghĩa tiếng Anh cho từ khác (tra 3 từ một lúc, có cache; cache cũ thiếu `partOfSpeech` thì tra lại một lần). "Tải xuống (.txt)": `chainToText` → `noi-tu-YYYY-MM-DD.txt`.
> - **Thư mục bài học** (model `Folder`, field tuỳ chọn `WordSet.folderId`, hasMany/belongsTo): một cấp. Gọi bằng GraphQL thô (`useFolders.ts`), luôn theo `nextToken`; bài trong một thư mục đọc qua GSI của quan hệ (`getFolder { wordSets }`). Xoá thư mục = gỡ `folderId` khỏi các bài trước rồi mới xoá; bài trỏ tới thư mục không còn thì coi như chưa xếp. Không đọc được thư mục thì trang chủ vẫn hiện mọi bài như cũ. Bản mock để xem: `.playwright-mcp/mock6.js` (chặn mọi mutation, giả dictionaryapi.dev).

> **Cập nhật round 7, bước 1 (không đổi schema):**
> - **Profile trên máy** (`utils/profile.ts`, `useProfile()`), khoá `wordrain:student`, có số phiên bản `v: 2`:
>   `{ v: 2, name, avatar: { kind, color }, classes: [{ code, classId, className, teacher, joinedAt }], activeClassId }`.
>   Bản v1 (một lớp: `{ name, code, classId, className, teacher }`) được đổi khi đọc, không cần ghi lại. Nhập mã mới thì **thêm** lớp; kết quả lượt chơi (`GameResult.classId/teacher`) lấy từ **lớp đang chọn** (`activeClass`). Khi lên tài khoản (bước 2), đẩy nguyên object này lên, dựa vào `v` để chuyển đổi.
> - Khoá `localStorage` mới: `wordrain:history` (50 lượt gần nhất, `utils/history.ts`). Avatar là sprite (`PixelAvatar.vue`, được phép dùng `--px-*`).
> - **Sao lưu** (`utils/backup.ts`): file JSON `{ format: 'word-rain-backup', version: 1, exportedAt, data: { <khoá wordrain:*>: <chuỗi> } }`, gồm mọi khoá `wordrain:*` trừ cache (`wordrain:offline:*`, `wordrain:dict`, `wordrain:folders`). Khôi phục kiểm format/version/khoá rồi mới ghi đè. Thêm khoá `localStorage` mới thì nó tự vào bản sao lưu (nếu là cache thì thêm vào `SKIP`).
> - **Landing `/gioi-thieu`**: trang Vue bình thường, nhưng được prerender (`nitro.prerender.routes`) và plugin `server/plugins/landing-meta.ts` chèn title/description/`og:*` (từ `utils/landing.ts`) vào HTML tĩnh lúc build. Không có màn PRESS START trên trang này. Mặc định hiện Arcade; nút "đổi theme thử" dùng `useTheme().preview()` (không lưu). Đầu trang là bản **chơi thử** (`WordRainGame` thật với 8 từ mẫu `DEMO_WORDS`, không lưu kết quả, theo theme đang hiển thị). Ảnh ở `public/landing/` chụp từ app với dữ liệu mock (`.playwright-mcp/r7-shots.js`, `r7-teacher.js`, `r7-og.js`; không commit). Cần rewrite rule riêng trên Amplify (xem `DEPLOY.md`). Địa chỉ site cho thẻ og: `runtimeConfig.public.siteUrl` (đổi bằng `NUXT_PUBLIC_SITE_URL`).

> **Cập nhật round 8 (round 7 bước 2): đổi schema + Cognito.**
> - **Bài học chỉ được ghi qua 5 custom mutation** (`amplify/data/lessons/*.js`, AppSync JS, không Lambda): `createLesson`, `saveLesson` (người đã đăng nhập), `reviewLesson`, `restoreLesson`, `setLessonFolder` (teachers/admins). Mỗi lần ghi = **1 giao dịch DynamoDB**: bài + một dòng `WordSetRevision` (ai, lúc nào, ảnh chụp trước/sau). Khách chỉ đọc `WordSet`/`Word`. File resolver được tải lên **nguyên văn, không bundle**: chỉ import `@aws-appsync/utils`, helper lặp lại trong từng file, cú pháp APPSYNC_JS: **không `for (;;)`, không `++`/`--`** (dùng `for…of`, `x = x + 1`), không try/catch/throw, không while/continue/break. `tests/lessonResolversSyntax.test.ts` chặn các lỗi này; kiểm đầy đủ bằng linter thật của AppSync (chỉ chạy thử, không ghi gì): `AWS_CLI_FILE_ENCODING=UTF-8 aws appsync evaluate-code --region ap-southeast-1 --runtime name=APPSYNC_JS,runtimeVersion=1.0.0 --code file://amplify/data/lessons/<file>.js --context file://<ctx>.json --function request`. Lần deploy đầu của round 8 (job 18) hỏng và tự rollback vì `for (;;)`/`++`. Tên bảng = `<Model>-<apiId>-NONE`, API id lấy từ `ctx.stash.awsAppsyncApiId` (Amplify đặt sẵn); đừng chuyển sang biến môi trường của API (vòng phụ thuộc stack). Test: `tests/lessonResolvers.test.ts` (giả lập `@aws-appsync/utils` qua alias trong `vitest.config.ts`).
> - Từ của bài nằm ở `WordSet.items` (JSON `[{id, term, meaning}]`) + `version` (ghi có điều kiện theo version; trùng thì báo "người khác vừa sửa"). Bài cũ còn dòng `Word` cho tới lần lưu đầu: `useWordSets` đọc cả hai. Khi sửa, từ giữ nguyên `id` nếu `term` không đổi (`assignItemIds`), để SRS và thống kê vẫn theo được.
> - `status`: `pending` | `approved` | `rejected`, **không có = approved** (mọi bài cũ). Danh sách chính, thư mục, battle, giao bài, nối từ chỉ lấy bài đã duyệt (`isApproved`). `/cho-duyet` ai cũng xem; `/teacher/duyet` duyệt/từ chối/sửa rồi duyệt; `/lich-su/<id>` lịch sử + khôi phục (giáo viên và admin).
> - **Đăng nhập email OTP** (`EmailCodeLogin.vue`, `useTeacher().startEmailSignIn/confirmEmailCode`): tạo và sửa bài đều cần đăng nhập (AppSync không cho khách dùng custom resolver). Đăng ký mở; tài khoản mới không thuộc group. `dataAuth()` chỉ dùng user pool cho teachers/admins; người sửa bài (không group) vẫn gọi các model game qua identity pool (role authenticated, cùng quyền khách: rule `allow.authenticated('identityPool')`); `lessonAuth()` cho các mutation bài học. Email gửi qua SES `chilonthon.com` (đặt thẳng trên CFN user pool trong `backend.ts`, vì `senders.email` của Amplify trỏ SES vào địa chỉ thay vì domain đã xác minh).
> - Vì mở đăng ký, rule chủ sở hữu **không còn cho tạo**: chỉ group `teachers` tạo được Classroom/Assignment/Battle; app tự gửi `owner`.
> - Profile trên tài khoản: `UserProfile` (chủ sở hữu, JSON profile v2) + `ClassMember` (giáo viên thấy học sinh nào có tài khoản). `useAccountProfile.ts`, mục ACCOUNT ở `/profile`.
> - Mock để chạy thử: `.playwright-mcp/mock7.js` (Cognito OTP + AppSync giả), kịch bản `r8.js`. Kiểm template bằng synth tại máy: `CDK_OUTDIR=.amplify/synth CDK_CONTEXT_JSON='{"amplify-backend-namespace":"d2eu1mn2ux8xtn","amplify-backend-name":"main","amplify-backend-type":"branch"}' npx tsx amplify/backend.ts` (không deploy).

> **Cập nhật round 9: thư mục theo lớp, nút về khu giáo viên, tên miền riêng (đổi schema).**
> - **Thư mục của lớp** (`Folder.classIds`, tuỳ chọn): trống/thiếu = **cộng đồng** (ai cũng thấy); có lớp = chỉ học sinh có lớp đó trong `classes` của profile trên máy, giáo viên của lớp đó và admin thấy. Bài không có thư mục (hoặc thư mục đã xoá) = cộng đồng. Rời lớp là thư mục biến mất.
>   - **Một bộ luật duy nhất** ở `utils/folderAccess.ts` (`viewerOf`, `canSeeFolder`, `visibleFolders`, `isLessonVisible`, `visibleLessons`, `homeSections`) + composable `useLessonViewer()` (lớp trên profile + lớp giáo viên sở hữu, đọc một lần mỗi phiên). Dùng ở: trang chủ, `/folder/[id]` (khoá + "nhập mã lớp"), battle host, nối từ, ô giao bài (theo **góc nhìn học sinh của lớp đó**), `/cho-duyet`, `/teacher/duyet`, ô chọn thư mục ở tạo/sửa bài, `TeacherFolders`. Bài mới ở chỗ nào liệt kê bài thì phải lọc qua các hàm này.
>   - Không đọc được danh sách thư mục (`listFolders` lỗi → `null`): **chỉ hiện bài không thư mục** (bài có thư mục có thể là của lớp). Khác round 6 (trước đây hiện hết).
>   - Bản lưu offline: danh sách bài lưu như cũ, cache `wordrain:folders` có `classIds`, lọc khi hiện.
>   - Ghi: chỉ qua **`setFolderClasses(folderId, classIds)`** (pipeline 3 hàm `amplify/data/folders/`, data source `FolderClassesDataSource` trên bảng Folder + đọc Classroom): đọc thư mục → `TransactGetItems` thư mục + các lớp (biết chủ lớp) → `UpdateItem` có điều kiện danh sách chưa đổi. Giáo viên chỉ thêm/bỏ lớp của mình, lớp của giáo viên khác giữ nguyên; admin gửi cả danh sách; lớp đã xoá bị bỏ. Luật trường trên `classIds` chặn `createFolder/updateFolder` ghi lớp; phải có `delete` cho teachers/admins vì Amplify **chặn luôn `deleteFolder`** nếu một trường không cho `delete` (kiểm bằng synth). Hệ quả: `updateFolder({classIds: null})` vẫn đưa được thư mục về cộng đồng.
>   - `Classroom.ownerEmail` (tuỳ chọn, chỉ teachers/admins đọc; khách bị chặn ở resolver trường) để admin biết lớp của ai. Tạo lớp thì ghi luôn; lớp cũ được giáo viên tự điền khi mở `/teacher`. Truy vấn lớp của khách **không được** chọn trường này (lỗi quyền) → `STAFF_FIELDS` chỉ dùng khi `dataAuth()` là userPool.
>   - Từ round 8, mọi user pool user đọc được mọi lớp (`allow.authenticated().to(['read'])`), nên `listClassrooms()` lọc theo `owner` cho giáo viên không phải admin.
> - **⚠️ Mức bảo mật: chỉ là lọc ở giao diện.** `Folder`, `WordSet`, `Word` vẫn cho khách đọc hết qua API, và khách còn `list` được mọi `Classroom` (kể cả mã lớp). Đủ để sắp xếp, tránh rối cho học sinh; **không phải bí mật**. Đề xuất khoá thật (chưa làm, chờ quyết):
>   1. *Vừa (2–3 ngày):* bỏ `list` của khách trên Folder/WordSet/Word/Classroom, chỉ giữ `get` (id là UUID, link chia sẻ `/play/<id>` vẫn chạy). Danh sách bài đi qua custom query `listVisibleLessons(classCodes)` (resolver kiểm từng mã → classId qua GSI mới trên `Classroom.code`, trả bài cộng đồng + bài của các lớp đó); tra mã lớp đổi sang query trả đúng 1 lớp. Phải chuyển hết bài cũ còn dòng `Word` sang `items` trước (quan hệ `words` là `list`). Battle không ảnh hưởng (giáo viên đọc bằng userPool, học sinh chỉ thấy câu hỏi băm); nối từ PK vẫn tải bài theo id; bản offline giữ những gì đã tải.
>   2. *Mạnh (4–5 ngày):* cả `get` bài trong thư mục lớp cũng qua resolver kiểm mã → link chia sẻ bài của lớp không mở được với người ngoài; nối từ PK với người ngoài lớp mất điểm thưởng bài; cần đổi `useWordSets`, `lessonCache`, chain/battle. Chi phí AWS không đáng kể ở cả hai cách.
> - **Nút khu giáo viên** (`StaffBar.vue`, trong `app.vue`): đã đăng nhập + thuộc `teachers`/`admins` thì đầu mọi trang có "🏫 Quản lý lớp" (admin thêm "✅ Duyệt bài" + số bài chờ); ở `/teacher*` có "👀 Xem như học sinh". Theo session nên đăng xuất là mất ngay. Vai trò chọn ở màn khởi động nhớ ở `wordrain:role` (`utils/role.ts`): giáo viên đã chọn "Giáo viên" và còn đăng nhập thì mở `/` vào thẳng `/teacher`.
> - **Tên miền** `https://word-rain.chilonthon.com` (`siteUrl`, sitemap, robots, test). Link mời lớp/battle/nối từ/QR lấy `location.origin` (mở ở domain nào ra domain đó); thẻ chia sẻ luôn dùng `siteUrl`. Gán domain: `DEPLOY.md`.
> - **Chuyển nhà** (`utils/moveHouse.ts`, `MoveBanner.vue`, `MoveImport.vue`): domain cũ (nhận bằng `location.hostname`, không bằng cờ build) có banner; gói `#wr-move=1.<base64url(gzip(backup))>` sang domain mới; domain mới hỏi rồi mới ghi (`startMoveImport`: `preview` không ghi, `confirm()` mới ghi), xoá `#` bằng `history.replaceState`. Gói > 60 000 ký tự hoặc thiếu `CompressionStream` → tải file sao lưu. Đổi định dạng gói thì tăng `MOVE_VERSION`.
> - Mock: `.playwright-mcp/mock9.js` (lớp, thư mục có `classIds`, `setFolderClasses`, admin `admin@x.vn`; tự reset dữ liệu mỗi lần cài), kịch bản `r9.js` (proxy domain cũ/mới về dev server; gỡ service worker của trang thật trước). Typecheck cả `.vue`: `npm run typecheck:vue` (xem mục "Typecheck `.vue`" bên dưới); `npx tsc -p .nuxt/tsconfig.app.json --noEmit` chỉ kiểm phần `.ts`.

> **Cập nhật audit 2026-12 (`docs/AUDIT-2026-12.md`, nhánh `fix/audit-*`):**
> - **Không đọc theo filter trên bảng lớn**: `list…(filter: …)` là Scan. Người chơi một trận: `playersByBattle`; phòng/lớp theo mã: `battlesByCode`, `chainMatchesByCode`, `classroomsByCode`; kết quả của giáo viên: `resultsByTeacher` (admin vẫn `listGameResults`). Thêm GSI vào bảng có dữ liệu: mỗi bảng một GSI mỗi lần deploy, so template synth trước/sau (khoá chính, tên bảng, logical ID không đổi).
> - **Phòng chơi hết hạn**: `Battle`, `BattlePlayer`, `ChainMatch` có `expiresAt` (giây epoch, `utils/rooms.ts`, +2 ngày) + DynamoDB TTL (`backend.ts`). Model phòng mới thì làm giống vậy.
> - **Watcher dừng khi `ended`**: `watchBattle`/`watchMatch` tự dừng; `watchPlayers(...).settle()` đọc lần cuối sau `SETTLE_MS` rồi dừng.
> - **Xoá bài = xoá mềm** (`deleteLesson`, `status: "deleted"`, revision "delete"); khôi phục bằng `restoreLesson`. `lessonStatus()` có `deleted`; danh sách chờ duyệt dùng `isInReview`, không dùng `!isApproved`. `getWordSetWithWords` coi bài đã xoá là không tìm thấy, trừ `{ withDeleted: true }` (lịch sử, tiến độ).
> - **Kích thước bài**: danh sách từ ≤ 150 KB (`LESSON_MAX_BYTES`, `itemsBytes` ở app ước lượng dư; `MAX_ITEMS_BYTES` lặp lại trong từng resolver, đo đúng byte UTF-8 bằng `util.urlEncode` từ round 10), revision ≤ 360 KB.
> - `readJson(store, key, fallback)` trả `fallback` khi giá trị lưu sai kiểu so với `fallback` (mảng/đối tượng/kiểu nguyên thuỷ); `fallback` null thì nhận mọi giá trị.

> **Cập nhật audit đợt 2 (2026-12):**
> - **Khách không gọi được custom resolver** (Amplify: "identityPool-based auth … is not supported with a.handler.custom"). Kiểm tra dữ liệu khách ghi nằm ở **guard** `amplify/data/guards/*.js`, chèn đầu pipeline resolver model trong `backend.ts` (`GUARDED`). Thêm field khách được ghi → thêm vào danh sách `only(...)` và kiểm khoảng giá trị trong `modelGuard.js`, nếu không guard sẽ từ chối. Guard không đổi dữ liệu, chỉ chặn.
> - Khách: không `list*` các bảng lớp/phòng/người chơi/kết quả/bài giao (chỉ truy vấn index theo mã/lớp/trận), không subscribe `onCreate*` phòng, chỉ subscribe một phòng (filter `id`/`battleId`).
> - Phòng sống 6 giờ (`utils/rooms.ts`, `isFreshRoom`), kết quả 90 ngày (`RESULT_DAYS`, `resultWindowStart`): app không trông vào việc TTL đã xoá.
> - Chủ sở hữu: `Folder.owner` (giáo viên tạo; thư mục cũ không owner = chỉ admin; admin "Giao cho"); xếp bài chỉ vào/ra thư mục của mình (`loadFolders.js`). Lớp/bài giao/trận: giáo viên chỉ thấy của mình (rule owner), admin lọc theo email.
> - Editor: ≤ 5 bài `pending` (GSI `wordSetsByCreatedBySub`, `countPending.js`), ≤ 30 lần lưu/giờ (dòng `quota#<sub>#<giờ>` trong bảng `UserProfile`, owner `__quota__`). Sửa bài không phải của mình đang chờ/bị từ chối → **đề xuất** (`suggestionId`, revision `suggest`; giáo viên `reviewSuggestion` apply/discard).
> - Polling đi qua `utils/poller.ts` (giãn gấp đôi khi lỗi, tối đa 60 s). `plugins/apiGuard.client.ts`: AppSync trả 401/403 liên tiếp (kill switch) → màn bảo trì, chặn request tại máy.

> **Cập nhật audit đợt 3 (2026-12):**
> - Cầu dao chỉ đếm request ký IAM (identity pool). userPool 401 / làm mới token hết phiên → `expireSession()` (useTeacher): về `/teacher` (giáo viên) hoặc `/profile` (editor), `sessionExpired` hiện trên form.
> - **Giờ server**: thời điểm server kiểm (`expiresAt`, `deadline`, `isFreshRoom`) lấy từ `serverNow()` (`utils/serverClock.ts`), không `Date.now()`. Dòng mới đọc/ghi thì gọi `noteRowTime(row, exact)`. Ghi có thời điểm thì bọc `withClockRetry(send, isClockSkewError)` và dựng input **bên trong** `send`. Khoảng guard chấp nhận: phòng now+30 phút…now+30 h, kết quả 90 ngày ±3, deadline ±10 phút.
> - Guard trả `errorType` có chủ đích: `ClockSkew` (kèm `errorInfo.serverNow`) và `AppOutdated` (bản cũ: thiếu `expiresAt`, khách `list*`). Câu chữ lặp lại ở `utils/apiGuard.ts` (`CLOCK_SKEW_TEXT`, `APP_OUTDATED_TEXT`), test so khớp. Plugin đọc câu trả lời AppSync nhỏ (≤ 32 KB) để bắt hai lỗi này; `ApiNotice.vue` hiện nút tải lại / ghi chú giờ. Đổi guard làm bản app cũ hỏng thì cho bản cũ nhận `AppOutdated`.
> - **Battle**: điện thoại học sinh không subscribe người chơi (guard chặn khách), chỉ đọc `listPlayers` 1 lần sau mỗi lần lật đáp án (`revealReadDelay`) và lúc kết thúc. Poll dự phòng theo `safetyPollMs`: 30 s khi WebSocket `Connected` (`utils/liveConnection.ts`), 8 s khi chưa rõ, 2,5 s khi subscription lỗi.
> - `DeletionProtection` user pool chỉ bật cho `branch` `main` (context CDK của Amplify); sandbox xoá được. Thử sandbox: `docs/SANDBOX-TEST.md`; kiểm resolver: `scripts/evaluate-resolvers.sh`.
> - **APPSYNC_JS, thêm sau sandbox:** không regex literal, không `String.charCodeAt`, thân `for` luôn có `{ }` (không ngoặc thì runtime chèn giá trị câu lệnh vào trước request → "Unable to parse the JSON document"); AppSync kiểm kiểu TS: không `concat` mảng các object khác dạng (dựng bằng `push`). Luôn chạy `bash scripts/evaluate-resolvers.sh` (+ `SHOW=<file>`) trước khi đổi resolver.
> - **Backend:** data source tự tạo trỏ bảng **theo tên** (`Table.fromTableName`, `<Model>-<apiId>-NONE`) nếu resolver dùng nó nằm trong stack con của bảng đó (tránh vòng phụ thuộc CloudFormation; synth không bắt, `tests/backendCycles.test.ts` bắt). Query index qua data source tự tạo phải cấp quyền `…/index/<tên>` (test cũng kiểm).

> **Cập nhật round 10 (feedback; đổi guard UserProfile, không đổi schema):**
> - **Nối từ, kiểm từ nhiều lớp** (`utils/wordChain.ts`, `utils/dictionary.ts`):
>   - Người chơi được kiểm bằng `public/words/en-full.txt` (SCOWL 60, US + GB, có dạng biến đổi, ~82k từ, ~218 KB gzip). Máy chỉ chơi từ danh sách nhỏ: `en-basic.txt` (SCOWL 10–20, mức Dễ), `en-common.txt` (SCOWL 35, Vừa/Khó), cạn thì lùi sang danh sách lớn hơn. Cả hai là tập con của `en-full` (test kiểm). Tham số: `LICENSE-SCOWL.txt`.
>   - Từ/cụm không có trong danh sách → `'unverified'` → `verifyWord`: dictionaryapi.dev → Wiktionary REST → Datamuse (đều `Access-Control-Allow-Origin: *`), mỗi nguồn ≤ 5 s. Có → chơi được, nước đi mang `checked: true`. Từ đơn mà cả 3 nguồn đều nói "không có" → `'unknown'`: **từ 2026-12-18 (`fix/chain-heart-rule`) không mất tim**, giữ lượt, đồng hồ vẫn chạy, báo "“<từ>” chưa có trong từ điển, thử từ khác nhé (không mất tim)." (`rejectText`); lượt mất tim chỉ còn: sai chữ đầu, dùng lại từ, lỗi định dạng (`letters`/`short`/`long`), hết giờ (`costsHeart`). PK online: `movePatch` trả `null` → máy gửi không ghi gì, máy nhận không thấy thay đổi. `reconcile` vẫn bác (và trừ tim) nước đi **đã ghi** mà không có `checked` và không có trong danh sách: máy đúng luật không bao giờ ghi nước đó. Mất mạng/lỗi, hoặc cụm không nguồn nào có → "chưa kiểm được từ này", **không trừ tim** (`afterLookup`, `skippedText`).
>   - Cache: `wordrain:dict:v2` (thông tin từ, 400 mục; key v1 `wordrain:dict` bị xoá vì "không có" của v1 chỉ là dictionaryapi.dev) và `wordrain:dict-check` (có/không, 3000 mục, xoá cũ trước). Lỗi mạng không cache.
>   - **PK online:** máy gửi tra, đánh dấu `checked`; máy nhận (`reconcile`) tin `checked` cho việc "từ có tồn tại" **cả với từ đơn** (trước chỉ cụm), mọi phần cấu trúc vẫn tự kiểm. Không đánh dấu mà không có trong danh sách của máy nhận → bác (`unknown`). App cũ (round 9) không tin `checked` cho từ đơn: trong lúc chuyển bản, một từ ngoài SCOWL 35 có thể bị máy cũ bác.
>   - Thời gian lượt 20/30/40 s, mặc định 30, nhớ ở `wordrain:chain-seconds` (`chainSeconds`: 10/15 cũ → 30). Guard vẫn 5–60.
>   - Máy **không bao giờ cố ý bỏ lượt**; `thinkMs` luôn < `seconds*1000 − THINK_MARGIN_MS` (2 s). Độ khó nằm ở từ được chọn.
>   - Bảng sau ván (`ChainReview.vue`): danh sách thẻ; nghĩa là câu đầu ≤ ~120 ký tự (`shortMeaning`, "Xem thêm"); `fillMeanings` (`utils/chainReview.ts`) cho mỗi từ ≤ 8 s nên bộ đếm không kẹt. Khi ở trong phòng PK, panel cài đặt bên ngoài thành `tone="plain"` (hết khung lồng khung). Điểm "+N" của lượt mình ở `scored`, không còn rơi xuống màn kết thúc.
> - **Gõ theo:** biến vai trò `--color-copy-{todo,done,wrong}-{bg,fg}` (token `--t-copy-*` trong mọi theme); ô đã gõ sáng + lún + gạch chân dày, ô kế tiếp có con trỏ nhấp nháy (`copyTileState`). `themeContrast.test.ts` kiểm chữ/nền ≥ 4.5 và ô đã gõ/chưa gõ ≥ 3.
> - **Thanh cuộn pixel** (`pixel.css`): `::-webkit-scrollbar` chỉ trên màn có chuột; Firefox chỉ đổi màu (`scrollbar-color` đặt trong `@supports not selector(::-webkit-scrollbar)`, vì Chrome bỏ qua kiểu webkit khi có `scrollbar-color`).
> - **Tiến độ theo tài khoản** (`utils/progressSync.ts`, `composables/useProgressSync.ts`, plugin `progressSync.client.ts`):
>   - `UserProfile.profile` = tài liệu v3 `{ v: 3, name, avatar, classes, activeClassId, savedAt, settingsAt, data: { <khoá wordrain:*>: <chuỗi> } }`: cùng khoá với file sao lưu (trừ cache và `wordrain:sync`, ghi chú đồng bộ của máy). Các trường profile lặp lại để app round 9 vẫn đọc đúng profile. Bản v2 (round 8, chỉ profile) vẫn đọc được. `v` lớn hơn 3 → không đụng, báo tải lại.
>   - `mergeProgress(a, b)` thuần: huy hiệu hợp (+ `wordrain:badge-dates`, giữ ngày sớm nhất), streak: khoảng ngày `[last − count + 1, last]` chồng/chạm nhau (cách ≤ 1 ngày) thì nối, không chạm thì bản ngày gần nhất (từ 2026-12-20, trước đó chỉ lấy bản ngày gần nhất → mất ngày), bộ đếm lấy max (không cộng), SRS theo từ lấy lần ôn gần nhất, lịch sử hợp theo `at|wordSetId` giữ 50, kỷ lục lấy tốt nhất, cài đặt/theme/tên/avatar theo bên đổi sau (`settingsAt`; hoà → bản trên tài khoản). Kết quả chuẩn hoá (sắp khoá/danh sách) để hai máy không ghi qua ghi lại.
>   - Đồng bộ: đăng nhập (hoặc mở app khi còn phiên) → kéo, gộp, ghi vào máy, đẩy nếu tài khoản thiếu gì. Sau đó `markProgressChanged()` (gọi trong `useAchievements.record`, và khi đổi cài đặt/theme/profile) → tối đa 1 lần / 2 phút, và khi trang bị ẩn. Lỗi → thử lại sau 30 s, 1, 2, 5, 10 phút. > 100 KB → bỏ bớt lịch sử cũ, vẫn quá thì dừng và báo.
>   - **Guard** (`modelGuard.js`, `GUARDED` có `createUserProfile`/`updateUserProfile`): người gọi user pool, `id` = `sub` của họ (không bao giờ là dòng `quota#…` của `__quota__`), chỉ `id/profile/owner`, profile ≤ 100 000 byte UTF-8, đo bằng `util.urlEncode` (độ dài − 2 × số `%`). **Không** đếm ký tự bằng `split("")` + so với `"\u007f"`: runtime APPSYNC_JS đếm thiếu (sandbox r10). App ước lượng lớn hơn (`progressBytes`), `PROGRESS_MAX_BYTES` = `PROFILE_MAX_BYTES`.
>   - Mock xem giao diện: `.playwright-mcp/mock10.js` (mock9 + 3 nguồn từ điển giả, có từ không bao giờ trả lời); script `r10-*.js`.

> **Cập nhật round 11 (đổi schema `Word` + resolver bài học):**
> - **Một định dạng dòng cho mọi nơi** (`utils/wordLine.ts`): `từ - loại từ - nghĩa` (cắt ở 2 dấu phân cách đầu ` - `/` – `/` — `/` | `/Tab; nghĩa được chứa ` - `). Dòng cũ `từ - nghĩa` vẫn đọc được, `(n) …`/`n. …` ở đầu nghĩa được tách ra. Phần giữa không phải loại từ (`well - known - nổi tiếng`) → coi là 2 phần (từ `well`); viết `well-known` liền. Thiếu loại từ viết `từ - - nghĩa` (form) hoặc `từ - - - nghĩa` (file .txt, như file nối từ cũ); cả hai đọc lại đúng. `normalizePos` gom về 12 tên chuẩn; `posShort` → `(n)`. Nối từ, form bài, file tải về/nhập (.txt/.csv) dùng chung.
> - **`pos` của từ**: `WordSet.items[].pos` (null hoặc ≤ 30 ký tự) + field tuỳ chọn `Word.pos`. `createLesson`/`saveLesson` (cả đề xuất) **bắt buộc có khoá `pos`** ở mỗi item: thiếu → `AppOutdated` (app cũ lưu sẽ xoá hết loại từ). App luôn gửi khoá (`assignItemIds`, `posOf`). Tóm tắt revision có "sửa N loại từ" (app và server giống nhau).
> - **"Tách loại từ"** ở trang sửa bài: chỉ xem trước, bấm lưu mới ghi (qua `saveLesson`, có revision). **Không bao giờ chạy hàng loạt tự động** trên dữ liệu thật.
> - **Battle:** 10/20/30 câu (mặc định 20); bài ít từ thì mỗi từ được hỏi tối đa 2 lần, lần 2 đổi kiểu câu (`planQuestions`, `maxQuestions`). `BATTLE_FORMAT = 3`. Kiểu câu mới `wordform` (chỉ từ có đúng 1 đáp án).
> - **Nghe gõ trên điện thoại:** câu `listen` có `say` (`phone`/`host`/`both`, mặc định `phone`) và `spoken` = từ XOR với `battleId#index` rồi base64 (`hideWord`/`showWord`). **Đây chỉ là làm rối để từ không nằm trơn trong JSON, không phải bảo mật**: ai có battleId đều giải được. Đáp án vẫn kiểm bằng hash như mọi kiểu. Điện thoại tự đọc 1 lần, "Nghe lại"/"Đọc chậm" tối đa 3 lần; `speech.prime()` trong cú bấm "Vào phòng".
> - **Đổi câu nhanh hơn:** nghỉ sau đáp án 3 s (giáo viên chọn 2/3/5, ghi vào `auto` của câu). Điện thoại tự đọc `getBattle` khi một thay đổi tới hạn mà chưa thấy (`expectedReads`: hạn + 1,5 s, hạn + nghỉ + 1,5 s; tối đa 3 lần/câu) và khi `visibilitychange`/`online`/`pageshow` (đăng ký lại subscription). Đồng hồ câu trên điện thoại theo giờ server (`updatedAt` của dòng + `serverClock`). Máy chiếu chỉ chờ người **đang chơi** (`activePlayers`: trả lời 1 trong 2 câu gần nhất, hoặc mới vào). `?debug=battle` ở cả hai màn (điện thoại: `window.__battleLog`).
> - **Battle nhiều bài (2026-12-18, không đổi schema):** `/battle/host` chọn 1–`MAX_BATTLE_LESSONS` (6) bài bằng ô tick, nhóm theo thư mục (`lessonOptionGroups`), có ô tìm khi > 8 bài (`filterOptionGroups`, không dấu); đủ 6 thì ô còn lại bị khoá. Thứ tự tick = thứ tự bài. Đừng đặt class `px-sunken`/`px-surface` lên khối không tô nền tương ứng (`--color-surface-sunken`/`--color-surface`): class đổi màu chữ theo nền đó, nên trên panel sáng chữ sẽ mất (lỗi bản chọn bài đầu tiên). Từ của các bài gộp bằng `mergeLessonWords` (trùng `term` giữa các bài chỉ giữ lần đầu); câu hỏi chia đều theo bài (`spreadAcrossLessons`: lần lượt từng bài, mỗi bài xáo trước). Dòng `Battle` vẫn một `wordSetId` = **bài đầu tiên** (quyết định boss), `title` = `battleTitle(...)` ("A + B + C", hơn 3 bài: "A + B + N bài khác", ≤ 120 ký tự). Điện thoại không cần biết có mấy bài (chỉ đọc `questions`).
> - **Word Form** (`utils/wordForm.ts`, `/wordform/[id]`): dữ liệu `public/words/word-families.json` (WordNet 3.0, lọc theo hậu tố quen thuộc + danh sách bất quy tắc + danh sách chặn; dựng lại bằng `scripts/build-word-families.py`; giấy phép `LICENSE-WORDNET.txt`). Mỗi câu hỏi một dạng của một từ; nhiều đáp án cùng loại thì gõ đúng cái nào cũng được, chọn thì chỉ hiện một. Huy hiệu `wordform-50`, `wordform-perfect`.

> **Sửa realtime battle + nối từ (2026-12-20, `fix/battle-chain-realtime`, chỉ frontend, không đổi `amplify/`):**
> - **Battle, trận thứ 2 trên cùng trang bị "Hết giờ!" ngay**: điện thoại giữ giờ bắt đầu câu và số lần đọc "tới hạn" trong Map theo **số thứ tự câu**, sống suốt trang; `leave()` không xoá → câu N của trận mới lấy giờ câu N trận cũ. Giờ mọi thứ theo trận nằm trong **một `BattleRun` mỗi trận** (`utils/battleRun.ts`, khoá `${battleId}:${index}`, bỏ dòng của trận khác), `follow()`/`leave()` gọi `resetBattleState()` (đồng hồ, đọc tới hạn, verdict, replays, debug log…). Lớp an toàn `questionStartFrom`: giờ bắt đầu < `createdAt` của trận, hoặc cũ hơn `seconds + 120 s` lúc nhận → dùng `updatedAt` của bản đang nhận. Câu nhận được khi đã quá hạn → vẫn hiện câu + "Câu này đã hết giờ trên máy thầy cô" (`answerView` = `late`). Biến mới theo trận thì cho vào `BattleRun` hoặc `resetBattleState`. `host.vue` không có lỗi này (đồng hồ máy chiếu theo `Date.now()`), chỉ dọn thêm khi bấm "Trận mới".
> - **Nối từ online, nhịp đọc theo ván** (`useChainMatch.watchMatch(id, onChange, { me, onArrive })`): chờ đối thủ → đọc mỗi `CHAIN_WAIT_POLL_MS` (2 s) + 1 lần ở hạn lượt đối thủ + 1 s; lượt mình / phòng chờ người vào → 8 s; Hub `api` báo mất kết nối (sau khi đã `Connected`) hoặc subscription lỗi → 2,5 s; nối lại → subscribe lại + đọc ngay (không subscribe lại nếu vừa subscribe < 10 s, tránh vòng lặp với chính mình). `visibilitychange`/`online`/`pageshow` → `watcher.wake()` (đọc ngay, subscribe lại, đặt lại nhịp). Ghi lượt thua cuộc đua (`isConditionFailure`) → đọc ngay. Poller của màn này giãn tối đa `CHAIN_MAX_POLL_MS` (10 s, `createPoller(read, { maxMs })`); chỗ khác vẫn 60 s. `?debug=chain`: bảng turnNo / nguồn (`sub`/`poll`/`wake`/`deadline`/`lost`/`live`) / mới hay trùng / giờ server ghi / giờ máy nhận / độ trễ, cả `window.__chainLog`.
> - `poller.ts`: `every()` gọi trong lúc đang đọc từng sinh **hai chuỗi poll song song**; giờ mỗi lần lên lịch xoá timer cũ trước.
> - `ChainOnline.penalising` (turnNo đang phạt) được đặt lại khi vào/rời phòng: turnNo ván mới lại từ 0, giá trị cũ làm máy bỏ qua một lần phạt hết giờ.
> - **Máy chiếu battle không đứng vì một lần ghi lỗi** (`utils/hostFlow.ts`, `host.vue` chỉ nối vào): `setStatus` trả đúng/sai; bắt đầu / lật đáp án / qua câu lỗi thì tự thử lại sau 1, 2, 4 s; vẫn lỗi → ô "↻ Thử lại" (bấm, có mạng lại `online`, tab hiện lại → làm lại đúng bước đó; nếu dòng đã đổi rồi, tức lần ghi đã tới server mà mất câu trả lời, thì đi tiếp từ trạng thái đó). Không gọi auto khi lật đáp án chưa ghi được; `busy`/`revealing` luôn về false; "Trận mới" huỷ bước đang chờ (`flow.cancel()`).
> - **Nối từ, ghi trừ tim lỗi mạng** (`utils/chainPenalty.ts`): mỗi lượt một lần ghi một lúc; lỗi mạng → cho thử lại lượt đó sau 3 s, tối đa 5 lần; ghi được hoặc thua cuộc đua → thôi (thua cuộc đua đã đọc lại ngay trong `writeTurn`). Đặt lại khi vào/rời phòng.
> - **Chi phí thêm, 1 ván nối từ 10 phút** (ước tính): mỗi máy ~nửa thời gian chờ đối thủ → 300 s / 2 s ≈ 150 lần đọc + nửa còn lại 300 s / 8 s ≈ 38 + vài lần đọc ở hạn lượt (chỉ khi đối thủ để hết giờ) ≈ **~190 lần đọc/máy, ~380/ván** (trước: 600 s / 8 s ≈ 75/máy, ~150/ván). Thêm ~230 lần đọc/ván; WebSocket mất kết nối cả ván thì tối đa ~270/máy. Mỗi lần đọc = 1 query AppSync (~4 USD / 1 triệu) + 1 GetItem DynamoDB (0,5–1 RRU, không đáng kể) → **≈ 0,001 USD/ván**, 1 000 ván/tháng ≈ 1 USD. Ghi (mutation) không đổi. Battle không thêm lần đọc nào.

> **Typecheck `.vue` (2026-12-20, `chore/vue-typecheck`):**
> - `vue-tsc` chưa chạy được với TypeScript 7 của project, nên trước đó **chưa file `.vue` nào được typecheck**. `npm run typecheck:vue` (`scripts/typecheck-vue.mjs`) cài `typescript@5.9.3` + `vue-tsc@3.4.3` vào `node_modules/.cache/vue-typecheck/` (package.json riêng, **không đổi lockfile, không đổi TypeScript của project**), rồi chạy `vue-tsc --noEmit` trên 4 config Nuxt `.nuxt/tsconfig.{app,server,shared,node}.json` (`app` gồm cả 71 file `.vue`, `strict` + `noUncheckedIndexedAccess`). Cần `.nuxt/` (`nuxt prepare` chạy lúc `npm ci`) và một `amplify_outputs.json` (thật hoặc bản giả của CI). Đổi phiên bản thì sửa hằng số trong script.
> - Lần chạy đầu: **0 lỗi** ở cả 4 config, trên `main` và nhánh `fix/battle-chain-realtime`. Đã thử cài lỗi vào script lẫn template: script báo đúng, exit 1.
> - **CI** (`.github/workflows/ci.yml`, job word-rain): bước `npm run typecheck:vue` sau bước tạo `amplify_outputs.json` giả, trước `generate` (người dùng đồng ý đổi workflow, 2026-12-20).
> - **Chưa kiểm:** `tests/` (105 lỗi, toàn lỗi khai báo kiểu ở phía test: thiếu kiểu Node vì config app không có `@types/node` (`node:fs`, `__dirname`, `Buffer`, `process`), giá trị "có thể undefined" do truy cập mảng trong test, tham số `any` ngầm; không lỗi nào nằm trong code app) và `amplify/` (không có tsconfig riêng; chỉ báo thiếu `node:fs` vì chưa cài `@types/node`). Muốn kiểm hai chỗ này: thêm `@types/node` (đổi lockfile, xem bẫy lockfile ở `DEPLOY.md`) + một tsconfig cho tests, rồi sửa các lỗi khai báo trong test.

### 3.3 Flashcard Review
- Chọn 1 bài đã lưu → vào chế độ flashcard.
- Hiển thị từng thẻ: mặt trước là từ, bấm/chạm để lật sang mặt sau là nghĩa (hoặc ngược lại).
- Điều hướng thẻ trước/sau, có thể xáo trộn thứ tự (shuffle).

### 3.4 Danh sách bài đã lưu
- Trang liệt kê các WordSet đã tạo, mỗi bài hiển thị: tên bài, số từ, ngày tạo, 4 nút hành động: Chơi, Sửa, Ôn flashcard, Xoá.

### 3.5 Sửa bài học (Edit Word Set)
- Từ danh sách, bấm "Sửa" → mở lại đúng form nhập từ (mục 3.1) với tên bài + danh sách từ hiện tại đã điền sẵn.
- Sửa xong bấm "Cập nhật bài học" → ghi đè title + toàn bộ danh sách Word của bài đó (xoá hết Word cũ, tạo lại theo danh sách mới — đơn giản và đủ dùng vì đây là thao tác không thường xuyên, không phải hot path lúc chơi game).
- Validate giống lúc tạo mới: không để trống từ, không trùng từ trong bài.
- **Ai cũng sửa được** (không giới hạn theo người tạo) — vì auth hiện tại là `allow.guest()` dùng chung 1 vùng dữ liệu cho mọi khách (xem mục 5), không có khái niệm "chủ bài học" để giới hạn quyền sửa/xoá theo từng người.

---

## 4. Kiến trúc & lý do tối ưu chi phí

```
┌─────────────────────────┐
│   Nuxt 3 (SSG - generate)│──── build tĩnh, không cần server Node chạy 24/7
└────────────┬─────────────┘
             │ deploy
             ▼
┌─────────────────────────┐
│   AWS Amplify Hosting    │──── static hosting + CDN, free tier: 1000 build min/tháng,
└────────────┬─────────────┘     15GB serve/tháng, 5GB storage — đủ cho project nhỏ
             │ SDK call (client-side, aws-amplify JS lib)
             ▼
┌─────────────────────────┐
│  Amplify Data (AppSync)  │──── GraphQL API tự sinh, KHÔNG viết resolver/Lambda thủ công
└────────────┬─────────────┘
             ▼
┌─────────────────────────┐
│      DynamoDB            │──── billing mode PAY_PER_REQUEST (on-demand)
└───────────────────────────┘     không trả phí khi không có traffic
```

**Vì sao chọn Nuxt SSG thay vì SSR:**
Nuxt SSR cần server Node chạy liên tục (Amplify sẽ dùng Lambda@Edge/SSR compute → tốn phí theo request + có thể có cold start). Vì app này không cần SEO động hay dữ liệu render phía server theo user, dùng `nuxt generate` (static) là đủ và **hoàn toàn nằm trong Amplify Hosting free tier**, không phát sinh compute cost.

**Vì sao dùng Amplify Data thay vì tự viết Lambda + API Gateway:**
Amplify Data tự sinh AppSync API gọi thẳng DynamoDB, không cần thêm Lambda/API Gateway riêng → giảm số service phải trả phí và giảm độ phức tạp. AppSync free tier: 250,000 query/mutation/tháng — dư sức cho vài trăm học sinh dùng.

**Vì sao dùng Auth ở chế độ guest (unauthenticated):**
Cognito Identity Pool cho unauthenticated access **miễn phí** (không tính theo MAU như User Pool có đăng nhập). Học sinh không cần tạo tài khoản, dữ liệu được gắn theo `identityId` ẩn danh của trình duyệt/thiết bị đó. Nếu về sau muốn học sinh đăng nhập để đồng bộ nhiều thiết bị, nâng cấp thêm Cognito User Pool sau (không bắt buộc ngay).

**DynamoDB billing mode:** luôn để `PAY_PER_REQUEST`, tuyệt đối không để `PROVISIONED` — vì app traffic thấp/không đều, on-demand sẽ rẻ hơn nhiều và không tốn phí lúc rảnh.

---

## 5. Data model (DynamoDB qua Amplify Data)

> **Cập nhật round 2 (giáo viên):** nguồn sự thật là bảng quyền ở đầu `amplify/data/resource.ts`. Tóm tắt:
> - Có thêm model `Classroom` (mã lớp, chủ lớp = `sub` của giáo viên) và `GameResult` (1 dòng/lượt chơi).
> - Nhóm Cognito `teachers` / `admins`, tắt tự đăng ký. Khách (học sinh) **không xoá được bài**, chỉ tạo `GameResult`, không đọc được nó.
> - Giáo viên đã đăng nhập phải gọi dữ liệu với `authMode: 'userPool'` qua `dataAuth()` trong `useTeacher.ts`.
> - Hai model mới gọi bằng GraphQL thô (không qua `client.models`).
> - Hướng dẫn tạo tài khoản: `DEPLOY.md`.
>
> Mô tả bên dưới là thiết kế ban đầu, giữ lại để tham khảo.

Định nghĩa trong `amplify/data/resource.ts`, dùng schema builder của Amplify Gen 2:

```
WordSet
- id: string (PK, tự sinh)
- title: string
- owner: string (identityId ẩn danh, tự gán qua auth rule)
- wordCount: int
- createdAt: datetime (tự sinh)
- words: có quan hệ 1-nhiều với Word

Word
- id: string (PK, tự sinh)
- wordSetId: string (FK -> WordSet.id)
- term: string        // từ cần học
- meaning: string      // nghĩa
- order: int           // thứ tự trong bài (để hiển thị ổn định)
```

Quyền truy cập (authorization rule): `allow.guest()` — chỉ owner (theo identityId ẩn danh của phiên) mới đọc/ghi được dữ liệu của mình. Việc này giúp mỗi thiết bị chỉ thấy bài của chính nó mà không cần đăng nhập.

> Trạng thái chơi (lượt chơi hiện tại, từ nào đã gõ đúng, điểm số) **không cần lưu DynamoDB** — giữ hoàn toàn ở state phía client (Pinia store hoặc composable), vì "chơi lại" chỉ cần load lại danh sách từ gốc từ DynamoDB rồi reset state local. Việc này giảm số lần ghi vào DynamoDB → giảm chi phí.

---

## 6. Cấu trúc thư mục đề xuất

```
word-rain/
├── amplify/
│   ├── data/
│   │   └── resource.ts          # schema WordSet, Word
│   ├── auth/
│   │   └── resource.ts          # guest access
│   └── backend.ts
├── app/  (hoặc thư mục gốc Nuxt tuỳ version)
├── components/
│   ├── WordSetForm.vue          # form nhập từ (tái dùng cho cả tạo mới + sửa)
│   ├── WordRainGame.vue         # màn chọn tốc độ + màn chơi game
│   ├── FlashcardDeck.vue        # màn hình flashcard
│   └── WordSetList.vue          # danh sách bài đã lưu
├── composables/
│   ├── useWordSets.ts           # CRUD WordSet/Word qua Amplify Data client
│   └── useGameState.ts          # state lượt chơi + SPEED_PRESETS (slow/medium/fast, client-only)
├── pages/
│   ├── index.vue                # danh sách bài
│   ├── create.vue               # nhập từ mới
│   ├── edit/[id].vue            # sửa bài đã lưu (dùng lại WordSetForm)
│   ├── play/[id].vue            # chơi word rain theo bài
│   └── review/[id].vue          # flashcard theo bài
├── amplify_outputs.json         # Amplify tự sinh sau khi deploy, KHÔNG sửa tay
├── nuxt.config.ts                # ssr: false, hoặc target static
├── CLAUDE.md                     # file này
└── package.json
```

---

## 7. Ước tính & kiểm soát chi phí

| Thành phần | Free tier / mức rẻ | Ghi chú |
|---|---|---|
| Amplify Hosting | 1000 build phút + 15GB băng thông/tháng miễn phí | App static nên gần như không vượt |
| AppSync (qua Amplify Data) | 250,000 request/tháng miễn phí | Đủ cho vài trăm học sinh dùng thường xuyên |
| DynamoDB on-demand | 25GB storage + 25 WCU/RCU dạng free tier (12 tháng đầu), sau đó tính theo request rất nhỏ (USD/triệu request) | Không tính phí giờ nhàn rỗi |
| Cognito Identity Pool (guest) | Miễn phí hoàn toàn cho unauthenticated identities | Không dùng User Pool |

**Nguyên tắc khi code:** hạn chế tối đa số lần gọi ghi (mutation) vào DynamoDB trong lúc chơi game — chỉ ghi khi cần (vd: lưu thống kê lượt chơi cuối, nếu có), không ghi theo từng từ gõ đúng.

---

## 8. Việc cần Claude Code làm theo (task breakdown)

Làm tuần tự, mỗi bước xong thì test trước khi qua bước sau:

1. **Khởi tạo Nuxt 3 project**, cấu hình `ssr: false` (hoặc dùng `nuxt generate`).
2. **Khởi tạo Amplify Gen 2** trong project (`npx create-amplify` hoặc tương đương), cấu hình region gần Việt Nam nhất có sẵn (vd `ap-southeast-1` Singapore) để giảm latency.
3. Định nghĩa **schema DynamoDB** (`WordSet`, `Word`) trong `amplify/data/resource.ts` như mục 5, auth rule `allow.guest()`.
4. Cấu hình **Amplify Auth guest access** trong `amplify/auth/resource.ts`.
5. Build **composable `useWordSets.ts`**: các hàm `createWordSet`, `listWordSets`, `getWordSetWithWords`, `updateWordSet`, `deleteWordSet`.
6. Build **trang nhập từ** (`create.vue` + `WordSetForm.vue`): form + parse textarea nhập nhanh + validate + gọi `createWordSet`.
7. Build **trang danh sách** (`index.vue` + `WordSetList.vue`), có nút Sửa dẫn tới `edit/[id].vue`.
7b. Build **trang sửa bài** (`edit/[id].vue`): load `getWordSetWithWords`, tái sử dụng `WordSetForm.vue` (điền sẵn title/words qua props), gọi `updateWordSet` khi lưu.
8. Build **composable `useGameState.ts`**: quản lý state lượt chơi (client-only) — danh sách từ còn lại, từ đang rơi, điểm số, trạng thái "hoàn thành lượt".
9. Build **game Word Rain** (`play/[id].vue` + `WordRainGame.vue`): animation từ rơi (CSS transition hoặc `requestAnimationFrame`), input gõ, xử lý đúng/sai, màn hình kết quả, nút chơi lại (reset `useGameState` với cùng bộ từ, không gọi lại DynamoDB nếu đã cache trong state).
10. Build **flashcard** (`review/[id].vue` + `FlashcardDeck.vue`): lật thẻ, next/prev, shuffle.
11. **Deploy lên Amplify Hosting**, kết nối repo Git, kiểm tra build static thành công và app chạy đúng với backend Amplify Data.
12. Kiểm tra lại toàn bộ: đảm bảo DynamoDB ở `PAY_PER_REQUEST`, không có Lambda/API Gateway thừa nào được tạo ra ngoài ý muốn (Amplify Gen 2 đôi khi tự tạo function phụ trợ — cần rà lại trong AWS Console).

---

## 9. Quy ước code

- Dùng **TypeScript** cho toàn bộ composables và schema Amplify.
- Component đặt tên PascalCase, file `.vue`.
- Không hardcode region/endpoint — luôn đọc từ `amplify_outputs.json` qua `Amplify.configure()`.
- Không commit `amplify_outputs.json` chứa thông tin nhạy cảm nếu repo public (thêm vào `.gitignore` nếu cần, tuỳ chính sách của bạn).
- Ưu tiên composable + Pinia (nếu cần state phức tạp) hơn là prop-drilling nhiều tầng.

---

## 10. Việc để sau – Word Form và Nối từ

> Ghi lại để làm sau (2026-12-18), **chưa sửa code**. Mỗi mục: vấn đề → hướng sửa.

**Word Form** (`utils/wordForm.ts`, `public/words/word-families.json`, `scripts/build-word-families.py`)

1. **Thiếu cặp hay ra đề**: theory → theoretical, surgery → surgical, physics → physicist không có, vì WordNet (derivationally related forms) và luật hậu tố hiện tại chưa nối được.
   Hướng: thử ghép hậu tố (‑al, ‑ical, ‑ist, ‑ic, ‑ian…, kèm luật bỏ/đổi đuôi như ‑y → ‑ical) rồi **chỉ giữ dạng có trong WordNet đúng loại từ** (vd. theoretical phải là adj trong WordNet).
2. **Ra dạng ít dùng/kỳ**: theorize, informant, pressure → press.
   Hướng: lọc theo tần suất WordNet (`cntlist`); đáp án nằm ngoài bài phải thuộc danh sách từ thông dụng (vd. SCOWL 35 như `en-common.txt`); dạng hiếm vẫn muốn giữ thì gắn nhãn "Mở rộng".
3. **Chấm sai khi có nhiều đáp án đúng**: inform → informative / informed (cùng là adj).
   Hướng: chế độ gõ nhận **mọi** đáp án đúng; chế độ chọn 4 đáp án chỉ cho **đúng 1** phương án đúng (các dạng đúng khác không được làm phương án nhiễu); bỏ phương án sai chính tả tự sinh (vd. "theoryze").
4. **Danh sách chặn cặp Word Form** (khi gặp cặp sai): chưa chọn cách.
   - Cách A: file trong repo (vd. `public/words/word-families-block.txt` hoặc trong `build-word-families.py`), sửa qua PR, không tốn AWS.
   - Cách B: nút "Báo cặp này sai" trong game → cần bảng AWS mới (model + guard + màn duyệt cho giáo viên), có chi phí ghi nhỏ và phải chống spam.

**Nối từ** (`utils/wordChain.ts`, `utils/dictionary.ts`)

5. **Wiktionary/Datamuse làm lọt từ lạ** (tên riêng, viết tắt, từ cổ, lóng, tục, từ của ngôn ngữ khác).
   Hướng: với Wiktionary chỉ nhận khi có mục **English** và loại các mục chỉ là tên riêng / viết tắt / cổ / lóng / tục (nhãn trong dữ liệu REST); Datamuse **chỉ dùng để lấy nghĩa**, không dùng để công nhận từ; thêm danh sách chặn từ tục (cả khi gõ lẫn khi máy chọn).
6. **Máy vẫn có thể ra từ lạ hoặc dạng chia** (vd. "throbbing"), vì lùi sang danh sách lớn khi danh sách nhỏ cạn.
   Hướng: máy chỉ dùng danh sách cơ bản + từ trong bài, không dùng dạng chia (‑ing, ‑ed, ‑s số nhiều…); mức Khó khó nhờ chọn từ có **chữ cuối hiểm** (x, z, q, y…), không nhờ từ lạ.

**Đồng bộ tiến độ theo tài khoản** (`utils/progressSync.ts`)

7. **`mergeStats` lấy max từng bộ đếm → chơi 2 máy bị đếm thiếu** (máy A 300 từ + máy B 200 từ → 300, không phải 500), nên huy hiệu theo bộ đếm đến chậm. Lấy max là cố ý để gộp nhiều lần không cộng trùng, nhưng mất phần chơi riêng của từng máy.
   Hướng: mỗi máy có mã máy riêng (lưu ở máy), bộ đếm lưu **riêng từng máy** `{ <mã máy>: số }`; tổng = cộng các máy; gộp = max **theo từng máy** (gộp lại nhiều lần vẫn đúng). Phải chuyển dữ liệu cũ (số trơn → gán cho một mã "cũ") và giữ app cũ đọc được. **Chưa làm.**
