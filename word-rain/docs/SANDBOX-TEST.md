# Thử nhánh audit trên sandbox trước khi merge

Mọi lệnh dưới đây **bạn tự chạy** (Git Bash, trong `word-rain/`). Không lệnh nào đụng vào backend thật
(`d2eu1mn2ux8xtn` / `main`): sandbox là một stack riêng, bảng riêng, user pool riêng, xoá được hết ở bước cuối.

## A. Kiểm resolver bằng linter thật của AppSync (vài giây, không ghi gì)

```bash
cd word-rain
git checkout fix/audit-backend
bash scripts/evaluate-resolvers.sh            # amplify/data/guards + amplify/data/lessons
bash scripts/evaluate-resolvers.sh folders    # thêm amplify/data/folders (round 9) nếu muốn
```

Script chạy `aws appsync evaluate-code` cho **từng file, cả `request` lẫn `response`**. Mỗi dòng một kết quả:
- `OK` hoặc một câu nghiệp vụ (`Không tìm thấy bài`, `Unauthorized`, `Có bản cập nhật…`): **được** (ngữ cảnh cố ý tối thiểu);
- lỗi cú pháp / lint / "not supported" / `Unexpected token`: **phải sửa** trước khi merge (lần deploy round 8 hỏng vì vậy).

Muốn chạy tay một file:
```bash
AWS_CLI_FILE_ENCODING=UTF-8 aws appsync evaluate-code --region ap-southeast-1 \
  --runtime name=APPSYNC_JS,runtimeVersion=1.0.0 \
  --code file://amplify/data/guards/modelGuard.js --context file://ctx.json --function request
```
(`ctx.json`: xem hai mẫu `guest.json` / `teacher.json` trong `scripts/evaluate-resolvers.sh`.)

## B. Sandbox

### B1. Chuẩn bị (một lần)

```bash
cd word-rain
git checkout fix/audit-backend && git pull
npm ci
export AWS_REGION=ap-southeast-1          # ampx cần biến này
# (nếu dùng profile: export AWS_PROFILE=<tên profile>)

# amplify_outputs.json hiện trỏ vào backend THẬT: cất bản này ra ngoài repo
cp amplify_outputs.json ~/amplify_outputs.main.json
```

### B2. Dựng sandbox (~10–20 phút lần đầu)

```bash
npx ampx sandbox --identifier audit --once
```
- `--once`: deploy một lần rồi thoát (không ngồi theo dõi file).
- Xong thì `amplify_outputs.json` **trỏ vào sandbox** (stack `amplify-word-rain-audit-sandbox-…`). Bảng trống.
- User pool của sandbox có `DeletionProtection: INACTIVE` (commit "deletion protection on the main branch only"),
  nên bước dọn ở cuối xoá được. Kiểm:
  ```bash
  POOL=$(node -p "require('./amplify_outputs.json').auth.user_pool_id")
  aws cognito-idp describe-user-pool --user-pool-id $POOL --query 'UserPool.DeletionProtection'   # "INACTIVE"
  ```
- Mã đăng nhập email vẫn gửi qua SES `chilonthon.com` (cùng tài khoản): chỉ dùng email thật của bạn (xem B3).

### B3. Tài khoản thử trên sandbox

Dùng **email thật của bạn với dấu `+`** (vd `tenban+gv@…`, `tenban+ad@…`, `tenban+ed@…`: cùng về một hộp thư).
**Không** dùng `example.com` hay địa chỉ không có thật: mail bị trả về làm hỏng uy tín SES của `chilonthon.com`, nơi gửi mã
đăng nhập cho web thật. `SUPPRESS` + mật khẩu cố định: không mail nào được gửi, editor cũng đăng nhập bằng mật khẩu ở form
`/teacher` (form này gọi `signIn` mật khẩu, dùng được cho mọi tài khoản).
```bash
POOL=$(node -p "require('./amplify_outputs.json').auth.user_pool_id")    # phải KHÁC pool thật
PW='<mật khẩu mạnh, chỉ giữ trong biến>'
for R in gv:teachers ad:admins ed:; do
  ROLE=${R%%:*}; GROUP=${R##*:}; EMAIL="tenban+$ROLE@<hộp thư của bạn>"
  aws cognito-idp admin-create-user --user-pool-id $POOL --username "$EMAIL" \
    --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true --message-action SUPPRESS
  aws cognito-idp admin-set-user-password --user-pool-id $POOL --username "$EMAIL" --password "$PW" --permanent
  [ -n "$GROUP" ] && aws cognito-idp admin-add-user-to-group --user-pool-id $POOL --username "$EMAIL" --group-name $GROUP
done
```
Xoá trước khi xoá sandbox: `aws cognito-idp admin-delete-user --user-pool-id $POOL --username …`.

### B4. Chạy web với sandbox

```bash
npm run dev            # http://localhost:3000, đọc amplify_outputs.json của sandbox
```
"Nhiều máy" = nhiều cửa sổ **khác hồ sơ trình duyệt** trên cùng máy (Chrome thường = giáo viên, Chrome ẩn danh = học sinh 1,
Edge/Firefox = học sinh 2): mỗi hồ sơ là một khách riêng. Điện thoại thật qua LAN thì phải **https**
(`npx nuxi dev --host --https`, chấp nhận cảnh báo chứng chỉ): battle băm đáp án bằng `crypto.subtle`, trình duyệt chỉ có nó
trên https/localhost.

### B5. Kịch bản thử tay (đánh dấu từng dòng)

| # | Ai / ở đâu | Làm | Phải thấy |
|---|---|---|---|
| 1 | GV, `/teacher` | Đăng nhập tài khoản `+gv` bằng mật khẩu. Tạo lớp "7A" | Lớp có mã 6 ký tự |
| 2 | GV, `/create` | Tạo bài 8–10 từ | Bài hiện ở trang chủ (bài của giáo viên được duyệt luôn; nếu thấy "chờ duyệt" thì duyệt ở `/teacher/duyet`) |
| 3 | HS1 (ẩn danh), `/` | PRESS START → nhập mã lớp → chơi hết 1 lượt Từ rơi | Màn kết quả: "Đã lưu kết quả vào lớp 7A" |
| 4 | GV, `/teacher/progress` | Mở lớp 7A | Thấy lượt của HS1; ghi chú "Kết quả chỉ lưu 90 ngày — tải CSV…" |
| 5 | GV, `/battle/host` | Chọn bài → tạo phòng | Mã phòng + QR |
| 6 | HS1, HS2, `/battle` | Nhập mã + tên, vào phòng | Máy chiếu thấy 2 tên |
| 7 | Cả 3 | Chơi 3–4 câu, HS1 đúng, HS2 sai một câu | **Máy chiếu**: câu trả lời hiện ngay. **Điện thoại**: máu boss và hạng chỉ đổi lúc lật đáp án (0,6–2 s sau); điểm của chính mình đổi ngay |
| 8 | HS1, DevTools → Network → WS | Lọc tin `start` | Chỉ có `onUpdateBattle`, **không** có `onCreateBattlePlayer` / `onUpdateBattlePlayer` |
| 9 | GV | Kết thúc trận | Điện thoại: bục top 3, hạng, "Kết quả trận chỉ hiện lúc này…" |
| 10 | HS1 + HS2, `/chain` | PK online: HS1 tạo phòng, HS2 vào bằng mã; nối 4–5 từ; để hết giờ một lượt | Cả hai máy cùng thấy mất tim đúng một lần; ván kết thúc có bảng từ |
| 11 | GV, `/edit/<id>` | Sửa bài (thêm 1 từ) → lưu | Lưu được; `/lich-su/<id>` có bản mới |
| 12 | GV | Xoá bài thử ở danh sách | Bài biến mất khỏi trang chủ |
| 13 | GV, `/lich-su/<id>` | Khôi phục bản trước khi xoá | Bài hiện lại |
| 14 | Editor (Edge) | Đăng nhập `+ed` bằng mật khẩu ở `/teacher`, rồi `/edit/<id>` của một bài đã duyệt → sửa → lưu | Chuyển sang `/cho-duyet`, bài nằm ở nhóm "Đề xuất sửa"; bài đang chạy **không** đổi |
| 15 | GV, `/teacher/duyet` | Mục "Đề xuất sửa bài đang dùng" → **Áp dụng** | Bài đổi theo đề xuất; `/lich-su/<id>` có bản mới |
| 16 | GV (phiên hết hạn) | DevTools → Application → Local Storage, các khoá `CognitoIdentityServiceProvider.<…>.<…>.`: đặt `refreshToken` = `x` và `clockDrift` = `99999999999` (Amplify coi token đã hết hạn và làm mới bằng refresh token hỏng, như khi phiên hết hạn thật). Rồi bấm "Xem tiến độ học sinh" (link trong app, **không** tải lại trang: tải lại thì Amplify bỏ token trước, trang chỉ hiện "đăng nhập") | Về `/teacher`, form đăng nhập có "Phiên đăng nhập đã hết hạn"; **không** hiện màn bảo trì |
| 17 | HS1 (giờ lệch, tuỳ chọn) | Tắt "Đặt giờ tự động" của Windows, lùi giờ 7 tiếng → chơi 1 lượt, vào 1 trận battle | Kết quả vẫn lưu; góc dưới hiện "Giờ trên máy bạn đang lệch…". **Nhớ bật lại giờ tự động** |

### B6. Dọn sandbox (bắt buộc, tránh tốn tiền)

```bash
npx ampx sandbox delete --identifier audit --yes
cp ~/amplify_outputs.main.json amplify_outputs.json        # trả lại cấu hình backend thật
node -p "require('./amplify_outputs.json').data.url"       # phải là URL AppSync của app thật như trước
aws cloudformation list-stacks --region ap-southeast-1 --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE \
  --query "StackSummaries[?contains(StackName,'sandbox')].StackName"    # []
```
Không còn stack nào chứa `sandbox` là xong. (Nếu `delete` báo user pool đang được bảo vệ: bạn đang ở nhánh cũ; checkout
`fix/audit-backend` rồi chạy lại.)
