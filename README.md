# all-with-english

Những app nhỏ để mình và học sinh học tiếng Anh tốt hơn.
*Small apps I build to help my students (and myself) learn English.*

| App | Là gì | Trạng thái |
|---|---|---|
| [`word-rain/`](./word-rain) | Game học từ vựng cho cả lớp: từ rơi, 8 trò luyện một bài, thi đấu trực tiếp trên máy chiếu, giáo viên giao bài và xem tiến độ | **Đang chạy:** https://word-rain.chilonthon.com ([giới thiệu](https://word-rain.chilonthon.com/gioi-thieu)) |
| [`reading-iellts/`](./reading-iellts) | Mô phỏng giao diện thi IELTS Academic Reading trên máy tính, đề lấy từ file Markdown | Chạy ở máy, chưa deploy |

---

## Word Rain

Học sinh mở link là chơi, không cần tài khoản. Giáo viên tạo bài, giao bài cho lớp, chiếu trận đấu lên bảng và xem ai đang tiến bộ.

### Học sinh chơi gì

Một bài từ vựng (dạng `từ - loại từ - nghĩa`) luyện được bằng 8 cách:

| Trò | Cách chơi |
|---|---|
| **Từ rơi** | Nghĩa rơi xuống, gõ từ tiếng Anh trước khi chạm đáy. 4 tốc độ, vật phẩm, boss cuối bài |
| **Gõ theo** | Từ tiếng Anh rơi xuống, gõ lại đúng từng chữ (cho học sinh mới bắt đầu) |
| **Nghe chép** | Máy đọc từ, học sinh gõ lại |
| **Ghép cặp** | Lật thẻ, ghép từ với nghĩa |
| **Điền chữ** | Điền chữ còn thiếu trong từ |
| **Nối từ** | Nối chữ cái cuối, chơi với máy (3 mức) hoặc PK online với bạn |
| **Word Form** | `beauty (n) → ? (adj)`: biến đổi dạng của từ, dữ liệu từ WordNet |
| **Flashcard** | Lật thẻ, ôn ngắt quãng (5 hộp Leitner) với "Ôn hôm nay" |

Thêm vào đó:
- **Thi đấu cả lớp (Battle):** giáo viên chiếu câu hỏi lên máy chiếu, học sinh trả lời bằng điện thoại qua mã phòng hoặc QR. Một trận lấy từ một bài hoặc trộn tới 6 bài (ôn nhiều unit cùng lúc, câu hỏi chia đều theo bài). 7 kiểu câu, 10/20/30 câu, boss chung của cả lớp.
- **12 theme** (Arcade và 11 theme lễ hội), **49 huy hiệu**, chuỗi ngày học, lịch sử chơi. Học sinh đăng nhập email thì tiến độ theo tài khoản sang máy khác.
- **Cài như app** (PWA), chơi được bài đã tải khi mất mạng.

### Giáo viên làm gì

- Tạo lớp (mã lớp), giao bài có hạn nộp, xem biểu đồ tiến độ và từ hay sai của cả lớp.
- Tạo/sửa bài bằng cách dán danh sách hoặc nhập file `.txt`/`.csv`; nút "Tách loại từ" cho bài cũ.
- Duyệt bài học sinh gửi lên, xem lịch sử sửa và khôi phục bản cũ.
- Xếp bài vào thư mục, cho từng thư mục hiện với lớp nào.

### Công nghệ

```
Trình duyệt ── Nuxt 4 (SPA, build tĩnh) ── Amplify Hosting (CDN)
     │
     ├── Cognito: khách (identity pool) · đăng nhập email OTP (user pool)
     └── AppSync (GraphQL) ── DynamoDB on-demand
              └── resolver AppSync JS cho bài học (không Lambda)
```

- **Frontend:** Nuxt 4, Vue 3, TypeScript, CSS pixel tự viết (Press Start 2P, VT323), không thư viện UI. Âm thanh và nhạc 8-bit tự tổng hợp bằng Web Audio.
- **Backend:** AWS Amplify Gen 2, `amplify/` trong `word-rain/`. Không Lambda cho logic, không API Gateway, DynamoDB `PAY_PER_REQUEST`: ưu tiên số một là **chi phí AWS gần như bằng 0** khi lớp không dùng.
- **Realtime:** subscription của AppSync, luôn có poll dự phòng (mạng trường hay chặn WebSocket).
- **Dữ liệu từ:** SCOWL (danh sách từ cho nối từ), WordNet 3.0 (họ từ cho Word Form), dictionaryapi.dev, Wiktionary, Datamuse (phát âm, kiểm từ). Giấy phép ở `word-rain/public/words/`.

### Chạy ở máy

Cần Node ≥ 22.19.

```bash
cd word-rain
npm ci
npm run dev          # http://localhost:3000
npm test             # Vitest
NITRO_PRESET=static npm run generate   # build tĩnh như trên Amplify
```

> ⚠️ `amplify_outputs.json` (không commit) có thể trỏ vào **backend thật** của học sinh. Chạy dev chỉ để xem, đừng tạo/sửa dữ liệu. Muốn backend riêng: `npm run sandbox` (xem `word-rain/docs/SANDBOX-TEST.md`).

Script kiểm giao diện (dùng Playwright, không nằm trong `package.json`, cách cài ghi ở đầu mỗi file; mọi request AWS được giả lập):

| Script | Làm gì |
|---|---|
| `scripts/landing-shots.mjs` | Chụp lại toàn bộ ảnh của trang giới thiệu |
| `scripts/overflow-check.mjs` | Chơi mọi màn với từ dài, báo chỗ chữ tràn khỏi khung |
| `scripts/evaluate-resolvers.sh` | Chạy resolver bài học qua linter thật của AppSync (chỉ đọc) |

### Deploy

Push (merge) vào `main` là Amplify tự build và deploy **cả backend lẫn frontend** cho học sinh. Vì vậy mọi thay đổi đi qua pull request; CI (`.github/workflows/ci.yml`) chạy test và build cho mọi PR. Chi tiết, lịch sử và các lỗi build đã gặp: [`word-rain/DEPLOY.md`](./word-rain/DEPLOY.md).

### Tài liệu

| File | Nội dung |
|---|---|
| [`word-rain/CLAUDE.md`](./word-rain/CLAUDE.md) | Mô tả đầy đủ tính năng và các quy ước kỹ thuật, theo từng round |
| [`word-rain/docs/`](./word-rain/docs/README.md) | Sơ đồ kiến trúc, báo cáo audit, báo cáo round 10–11, hướng dẫn chạy sandbox |
| [`word-rain/DEPLOY.md`](./word-rain/DEPLOY.md) | Deploy, tên miền, tài khoản giáo viên/admin |

---

## Reading IELTS

Web app chạy ở máy, giống giao diện thi IELTS Academic Reading trên máy tính: chọn đề, làm bài có đồng hồ, nộp bài, chấm tự động, xem lại từng câu kèm giải thích và chiến thuật. Thêm một file `.md` vào `reading-iellts/test/` là có thêm một đề, không sửa code.

Vite, React 18, TypeScript, Tailwind; không backend. Tên thư mục viết `iellts` (đúng như vậy, `amplify.yml` trỏ theo tên này).

```bash
cd reading-iellts
npm install
npm run dev
npm test
npm run validate     # kiểm mọi đề trong test/ parse đúng định dạng
```

Chi tiết: [`reading-iellts/CLAUDE.md`](./reading-iellts/CLAUDE.md).

---

## Cấu trúc repo

```
all-with-english/
├── word-rain/        # app Word Rain (Nuxt + Amplify Gen 2)
├── reading-iellts/   # app luyện IELTS Reading (Vite + React)
├── prompts/          # yêu cầu từng đợt việc cho Claude Code (xem dưới)
├── amplify.yml       # build spec chung cho 2 app trên Amplify (monorepo)
├── customHttp.yml    # header HTTP cho Amplify Hosting
├── .github/workflows/ci.yml
└── CLAUDE.md         # luật làm việc cho Claude Code ở thư mục này
```

**`prompts/`**: mỗi đợt việc (round, audit, deploy) được viết thành một file yêu cầu, rồi giao cho Claude Code bằng câu `Đọc prompts/<tên file> và làm theo.` Phần lớn các file này chỉ nằm trên máy của mình vì có thông tin riêng; trên GitHub chỉ có `prompts/feature-plan.md`.

Code được viết cùng [Claude Code](https://claude.com/claude-code).
