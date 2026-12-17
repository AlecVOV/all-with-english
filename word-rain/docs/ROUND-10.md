# Round 10 — sửa theo feedback (2026-12-16)

Nhánh `feat/round-10` (từ `main` e9ade1b). Có đổi **guard backend** (mục 7), đã thử trên sandbox (cuối file).

## Kết quả từng mục

| # | Làm gì | File chính | Commit |
|---|---|---|---|
| 1 | Bảng → danh sách thẻ (từ + loại từ + "bài học", nút 🔊/Tra luôn nguyên bên phải; nghĩa = câu đầu ≤ ~120 ký tự, 2 dòng, "Xem thêm"; người nối chữ nhỏ). **Kẹt 22/23**: `lookupWord` không có giới hạn thời gian, một request không bao giờ trả lời là bộ đếm đứng mãi → `fillMeanings` cho mỗi từ ≤ 8 s, lỗi/hết giờ hiện "—". **"+24"**: thông báo điểm của lượt cuối (PK online, `notice`) còn sót xuống màn kết thúc → tách thành `scored`, xoá khi hết ván. Khung lồng khung: trong phòng PK, panel cài đặt thành `tone="plain"`. File .txt vẫn nghĩa đầy đủ. | `ChainReview.vue`, `utils/chainReview.ts`, `ChainOnline.vue`, `PixelPanel.vue`, `pages/chain/index.vue` | 84a8926 |
| 2 | Biến vai trò `--color-copy-{todo,done,wrong}-{bg,fg}` cho cả 12 theme; ô đã gõ sáng + lún + gạch chân dày, ô kế tiếp có con trỏ nhấp nháy. `themeContrast` kiểm thêm chữ/nền ≥ 4.5 và ô đã gõ/chưa gõ ≥ 3 (thấp nhất: Sakura 6.9). | `themes/*.css`, `pixel.css`, `WordRainGame.vue`, `useGameState.ts` | 7521f74 |
| 3 | 20/30/40 s, mặc định 30, nhớ trên máy (`wordrain:chain-seconds`), 10/15 cũ → 30. Guard 5–60 s và hạn lượt ±10 phút vẫn ổn. | `wordChain.ts`, chain page, `ChainOnline.vue` | 663d277 |
| 4 | Máy không còn cố ý bỏ lượt; `thinkMs < seconds·1000 − 2000`. Dễ: từ bài học (60 %) hoặc từ ngắn, thông dụng (SCOWL 10–20), không kết thúc x/z/q; Vừa: SCOWL 35 ngẫu nhiên; Khó: như cũ. Cạn danh sách thì lùi sang danh sách lớn hơn. Test 1 000 lượt × 3 mức với danh sách thật: không lượt nào `null`. | `wordChain.ts`, `useWordList.ts` | 663d277 |
| 5 | Thanh cuộn pixel 14px (nút vuông viền + bóng cứng, rãnh caro, không mũi tên) cho trang và mọi vùng cuộn, chỉ trên màn có chuột; Firefox đổi màu. | `pixel.css` | 463f895 |
| 6 | Danh sách lớn + tra online 3 nguồn + cache + CSP (chi tiết dưới). | `public/words/*`, `dictionary.ts`, `customHttp.yml` | af602d7, 338983e, 663d277 |
| 7 | Tiến độ theo tài khoản: tài liệu v3, `mergeProgress`, tự đồng bộ, guard ≤ 100 KB. | `progressSync.ts`, `useProgressSync.ts`, `modelGuard.js`, `backend.ts`, `profile.vue`, `BadgeToast.vue` | b3cc531, 0fd9fd0 (backend), 81e5eed (app) |

Ghi chú: mục 3, 4 và phần kiểm từ của mục 6 nằm chung một commit (663d277) vì cùng sửa `wordChain.ts` và hai trang nối từ.

## Từ điển (mục 6)

| File | Nguồn | Số từ | Dung lượng | gzip |
|---|---|---|---|---|
| `en-full.txt` (kiểm người chơi) | ESDB size 60, US + GB (-ise, -ize), variant 1 | 81 710 | 783 KB | 218 KB |
| `en-common.txt` (máy: Vừa/Khó) | ESDB size 35 US (như cũ, bớt 15 từ) | 38 518 | 343 KB | 101 KB |
| `en-basic.txt` (máy: Dễ) | SCOWL 2020.12.07 size 10 + 20, US + GB | 10 937 | 92 KB | 30 KB |

Size 70 (131 402 từ, 350 KB gzip) gấp rưỡi mà phần thiếu đã có tra online bù → chọn size 60. Vẫn chỉ tải ở trang nối từ.

Nguồn tra (kiểm CORS thật 2026-12-16, cả 3 trả `Access-Control-Allow-Origin: *`, không cần khoá): dictionaryapi.dev, Wiktionary REST (`/api/rest_v1/page/definition/<từ>`), Datamuse (`/words?sp=<từ>&max=1&md=d`, chỉ tính khi khớp chính xác vì Datamuse tự sửa lỗi chính tả). **Không nguồn nào bị bỏ.**

## evaluate-resolvers.sh

Mọi file chạy được trên runtime APPSYNC_JS thật: `OK` hoặc câu báo nghiệp vụ (do context tối giản) — `modelGuard.js (updateUserProfile) request OK` (context mới, có tiếng Việt), playerGuard "Không tìm thấy người chơi.", loadLesson/loadRevision "Không tìm thấy bài học.", reviewSuggestion "Quyết định không hợp lệ.". Không lỗi cú pháp/lint.

## Kiểm tra

- `npm test`: 53 file, 608 test xanh (gồm `themeContrast`, `backendCycles`).
- `vue-tsc --noEmit` (vue-tsc 3 + TS 5.9 cài tạm trong scratchpad, không đổi `package.json`): sạch.
- `NITRO_PRESET=static npm run generate`: thành công.
- Ảnh (mock `.playwright-mcp/mock10.js`, không commit): `.playwright-mcp/r10/` — nối từ trước/sau (Arcade 360 + 1280), sau ở Noel/Valentine/Summer 360 + 1280; Gõ theo trước/sau ở Arcade/Noel/Valentine/Summer/Sports; `scrollbars-before-after.png`; phần đồng bộ ở /profile.

## Chi phí (mục 7)

- Mỗi học sinh có tài khoản = 1 MAU Cognito trong tháng có đăng nhập; miễn phí tới 10 000 MAU/tháng.
- Ghi `UserProfile`: mỗi lần đồng bộ = 1 đọc + tối đa 1 ghi, chỉ ghi khi tài khoản thiếu gì; tối đa 1 lần / 2 phút. Ước tính học sinh dùng 20 buổi/tháng, mỗi buổi ~4 lần → ~80 ghi/học sinh/tháng; 200 học sinh → ~16 000 ghi/tháng. Bản lưu thường 5–30 KB (1 WRU/KB) → ~0,3 triệu WRU ≈ dưới 0,5 USD/tháng; AppSync ~32 000 request (trong free tier). Trần cứng: 100 KB/bản.

## Rủi ro lúc chuyển bản

- App round 9 còn mở trên máy khác: đọc tài liệu v3 vẫn ra đúng profile (trường profile được lặp lại). Nếu bấm "Cập nhật profile lên tài khoản" ở bản cũ thì tài khoản chỉ còn profile; bản mới ở máy khác đồng bộ lại từ dữ liệu trên máy nên không mất gì trên máy.
- PK online giữa bản cũ và bản mới: bản cũ không tin `checked` cho từ đơn, nên một từ ngoài SCOWL 35 (vd "sightseeing") có thể bị máy cũ bác. Hết khi cả hai tải lại trang.

## Sandbox `r10` (2026-12-16, ~25 phút từ dựng tới xoá)

Theo `sandbox-run-prompt.md`: sao lưu `amplify_outputs.json` thật ra ngoài repo, kiểm pool sandbox ≠ pool thật, tag `sandbox`, `DeletionProtection = INACTIVE` trước mỗi lệnh ghi Cognito; chỉ tạo tài khoản editor `+ed` (không group, mật khẩu cố định, không gửi mail).

| Phép thử | Kết quả |
|---|---|
| 1 tài khoản, 2 browser context, mỗi bên streak/huy hiệu/thống kê/theme khác nhau → A đồng bộ, B đồng bộ, A đồng bộ lại | ✅ hai bên giống hệt: streak `{last: 12-16, count: 2, best: 6}`, huy hiệu hợp kèm ngày sớm nhất, `wordsCleared` = 90 (max), `lessonIds` = l1 + l2, theme thống nhất; /profile hiện "✓ Đã đồng bộ lúc …" |
| Ghi profile của chính mình (create/update) | ✅ được |
| `updateUserProfile` ~110 KB UTF-8 | ❌ lần 1 lọt → **sửa** (dưới) → ✅ bị chặn "Dữ liệu đồng bộ quá lớn (tối đa 100 KB)"; ~95 KB vẫn ghi được |
| `createUserProfile` id `quota#<sub>#<giờ>` | ✅ bị chặn (Unauthorized) |
| `updateUserProfile` id của người khác | ✅ bị chặn |
| thêm trường lạ (`expiresAt`) | ✅ schema từ chối |

**Lỗi sandbox tìm ra (commit 0fd9fd0):** trên runtime APPSYNC_JS thật, `json.split('')` rồi so từng ký tự với `'\u007f'` chỉ đếm được 981/5 000 chữ "ă" (Node/Vitest đếm đủ nên test cũ xanh), nên guard đo thiếu kích thước. Đổi sang `util.urlEncode`: độ dài trừ 2 × số `%` = đúng số byte UTF-8 (kiểm bằng `evaluate-code`: 8 023 byte qua, 10 023 byte bị chặn khi hạ ngưỡng còn 9 000), rồi deploy lại sandbox và thử lại.

**Lỗi có từ trước (chưa sửa, chờ quyết):** `itemsBytes` trong các resolver bài học (`amplify/data/lessons/*.js`, audit D1) đếm cùng kiểu nên cũng đo thiếu với tiếng Việt. App đo đúng trong trình duyệt nên học sinh dùng web không vượt được 150 KB; chỉ người gọi API trực tiếp mới lọt, và DynamoDB vẫn chặn cứng ở 400 KB/dòng. Sửa giống hệt (dùng `util.urlEncode`) nếu muốn.

Dọn dẹp: đã xoá user thử, `ampx sandbox delete --identifier r10`, trả `amplify_outputs.json` về bản thật (URL + pool khớp), `list-stacks` lọc `sandbox` → `[]`, xoá file tạm; không có địa chỉ email nào trong các commit (đã grep).
