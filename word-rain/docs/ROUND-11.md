# Round 11 — loại từ, Word Form, battle 10/20/30, nghe trên điện thoại, đổi câu nhanh hơn (2026-12-17)

Nhánh `feat/round-11` (từ `main` f5361fb). Đổi schema `Word` (thêm field tuỳ chọn) + resolver bài học; đã thử trên sandbox `r11` (cuối file).

## Kết quả từng mục

| # | Làm gì | Commit |
|---|---|---|
| 1.2 | `utils/wordLine.ts`: một định dạng `từ - loại từ - nghĩa` cho ô nhập, file tải về/nhập, file nối từ. Đọc cả dòng cũ `từ - nghĩa` và `(n) …`/`n. …` ở đầu nghĩa. `well - known - nổi tiếng` → 2 phần (từ `well`, có test; viết `well-known` liền). | a2cdf0f |
| 1.1 | `Word.pos` (tuỳ chọn) + `items[].pos` (null hoặc ≤ 30 ký tự) qua create/save/đề xuất/restore/revision. Thiếu khoá `pos` → `AppOutdated`. Tóm tắt revision "sửa N loại từ". | d875eca |
| 1.3 | Xem trước 3 cột (vàng: thiếu/không nhận ra loại từ, vẫn lưu được); ô loại từ khi nhập từng cặp; "Tách loại từ" ở trang sửa (xem trước → bấm lưu, có revision); tải/nhập .txt/.csv; tag `(n)` ở flashcard, Ghép cặp, xem trước/lịch sử, hộp tra từ, bảng nối từ. | 2f93e35, 0cee464 |
| 2–4 | Battle 10/20/30 (mặc định 20, dùng lại từ với kiểu câu khác, tối đa 2 lần/từ); nghe gõ trên điện thoại (làm rối từ, tự đọc 1 lần + 3 lần nghe lại/đọc chậm, mở khoá âm thanh trong cú bấm "Vào phòng", hướng dẫn khi thiếu giọng English); nghỉ 3 s (2/3/5); đọc theo kỳ vọng; đăng ký lại khi bật màn hình/có mạng; chỉ chờ người đang chơi; đồng hồ theo giờ server; `?debug=battle`. | 0c1f7e6 |
| 5 | `word-families.json` (WordNet 3.0) + trò `/wordform/[id]` (Chọn/Gõ, 3 tim, chuỗi họ từ, đọc to), kiểu câu `wordform` trong battle, 2 huy hiệu. | 9e405f8, df5c63b |
| – | Tài liệu `word-rain/CLAUDE.md` | 4d03fad |

Ghi chú định dạng: đề nói thiếu loại từ thì ghi `từ - - nghĩa` "giống file nối từ", nhưng file nối từ thật ghi `từ - - - nghĩa`. Giữ cách của file cũ để file học sinh đã tải vẫn đọc lại đúng; ô nhập đọc được cả hai.

## word-families.json

- Nguồn: WordNet 3.0 (Princeton), quan hệ "derivationally related form" (`+`) và pertainym (`\`). Giấy phép cho phép dùng/sửa/phân phối, kèm thông báo bản quyền: `public/words/LICENSE-WORDNET.txt`.
- Lọc: chỉ từ trong `en-common.txt` (SCOWL 35), 4 loại n/v/adj/adv, hai loại khác nhau, một từ = từ kia + hậu tố/tiền tố quen thuộc (có đổi chính tả ở chỗ nối), + ~40 cặp bất quy tắc, − danh sách chặn (`beauty → beautician`, `dine → dinner`, `bet → better`…). Bỏ cặp cùng chữ khác loại (`burden` n/v) và danh từ `-ing`.
- 3 586 cặp (6 335 mục), **190 KB thô, 39 KB gzip**. Đủ 13 cặp mẫu của đề (test). Dựng lại: `scripts/build-word-families.py`.

## Sandbox r11 (2026-12-17, 14:31 → 15:01, ~30 phút)

Theo `sandbox-run-prompt.md`: sao lưu outputs thật, kiểm pool ≠ pool thật + tag `sandbox` + `DeletionProtection = INACTIVE` trước mỗi lệnh ghi Cognito; tài khoản `+gv` (teachers), `+ad` (admins), `+ed`; mật khẩu chỉ trong thư mục tạm.

### Bài học có `pos` (API thật)

| Phép thử | Kết quả |
|---|---|
| Giáo viên tạo bài 15 từ có `pos` | ✅ approved, giữ đủ `pos` (null cho từ không có) |
| Sửa 1 nghĩa + 1 loại từ | ✅ v2, revision "sửa 1 nghĩa, sửa 1 loại từ", before/after có `pos` |
| Tab app cũ (item thiếu khoá `pos`) lưu | ✅ `AppOutdated: Có bản cập nhật, bấm để tải lại.`; version và mọi `pos` giữ nguyên |
| Khôi phục bản tạo | ✅ v3, `pos` của bản đó quay về |
| Editor đề xuất sửa bài của giáo viên | ✅ thành đề xuất, bài không đổi; revision `suggest` có `pos`; giáo viên áp dụng → v4 đúng `pos` |
| Editor tạo bài riêng | ✅ pending, giữ `pos` |

### Battle: 1 máy chiếu + 5 điện thoại, điện thoại 5 mất mạng từ câu 5 tới câu 9

Đo bằng Playwright, cùng một bài (15 từ), mỗi điện thoại trả lời sau 0,4–1,6 s. "Độ trễ DOM" = lúc điện thoại hiện câu mới (đồng hồ chạy) trừ lúc màn máy chiếu hiện câu đó (đồng hồ của harness, cùng máy). Bản mới còn có nhật ký giờ server (`?debug=battle`).

| | Bản cũ (`main`) | Bản mới |
|---|---|---|
| Số câu | 15 (tối đa của bản cũ) | 30 |
| Khoảng giữa hai câu khi cả lớp trả lời nhanh | ~7,1 s (≈2 s trả lời + 5 s nghỉ) | ~5,0 s (≈2 s + 3 s) |
| Độ trễ DOM, điện thoại 1–4 | n = 56, p50 50 ms, p95 316 ms, max 374 ms, 0 lần > 1 s | n = 116, 0 lần > 1 s, max 885 ms; phần lớn < 200 ms |
| Độ trễ theo giờ server, điện thoại 1–4 | (không có nhật ký) | n = 116, p50 ≈ 45 ms, **p95 ≈ 954 ms, 115/116 (99 %) ≤ 1 s**, max 1 176 ms |
| Máy chiếu chờ điện thoại mất mạng | chờ hết giờ 4 câu liền (Q5→Q9: 21,3 + 20,8 + 20,8 + 20,7 s) | chờ 2 câu (Q5→Q6 19,7 s, Q6→Q7 20,2 s), từ Q7 không chờ nữa (5,6 s, 7,4 s) |
| Điện thoại 5 có mạng lại (Q9) | thấy câu sau 203 ms | đọc ngay (`check`) 547 ms sau lúc máy chiếu ghi |
| Nghe gõ | chỉ máy chiếu đọc | 4 câu nghe hiện nút Nghe lại/Đọc chậm trên cả 5 điện thoại |

Đọc kết quả cho đúng:
- Trong sandbox, WebSocket không bị kẹt, nên bản cũ cũng đã nhanh (subscription). Trường hợp "WebSocket báo kết nối nhưng tin không tới" (màn hình tắt, mạng yếu) không giả lập được bằng Playwright; với nó bản mới đọc lại sau hạn + 1,5 s thay vì chờ poll 30 s.
- Các độ trễ 0,9–1,2 s của bản mới dồn vào câu 6–8, đúng lúc máy chiếu cũng chậm (khứ hồi ghi 1,3–1,5 s, có lẽ máy chạy 6 trình duyệt + chế độ offline); ngoài khoảng đó hầu hết < 100 ms.
- Lợi ích đo được rõ nhất: nghỉ 5 → 3 s, và lớp không phải chờ em đã rời phòng quá 2 câu.

Mục tiêu "95 % điện thoại thấy câu mới ≤ 1 s": **đạt** trong sandbox (99 % theo giờ server; 100 % theo DOM).

### Dọn dẹp
Đã xoá 3 user thử, `ampx sandbox delete --identifier r11`, trả `amplify_outputs.json` (URL + pool khớp bản thật), `list-stacks` lọc `sandbox` → `[]`, xoá thư mục tạm và các file harness có token; không có địa chỉ email nào trong commit.

## Chi phí thêm
- Đọc theo kỳ vọng: tối đa 3 lần `getBattle` mỗi điện thoại mỗi câu, chỉ khi thay đổi chưa tới. Trần: 30 câu × 40 học sinh × 3 = 3 600 request/trận ≈ 0,015 USD (AppSync 4 USD/triệu) + đọc DynamoDB không đáng kể. Bình thường (subscription chạy) gần như 0.
- `pos`: vài byte mỗi từ trong `WordSet.items`; revision lớn hơn tương ứng. Không đáng kể.

## Hướng dẫn: tách loại từ cho bài cũ
Mở bài → **Sửa** → đăng nhập email → khung **POS**: "N từ có loại từ nằm trong nghĩa" → **🔀 Tách loại từ (xem trước)** → kiểm bảng trước/sau → **Lưu: tách N từ**. Mỗi lần lưu có lịch sử, khôi phục được. Bài không có `(n)`/`adj.` ở đầu nghĩa thì thêm loại từ bằng tay trong ô nhập nhanh (`beauty - noun - vẻ đẹp`). Word Form mở khi bài có ít nhất một cặp.
