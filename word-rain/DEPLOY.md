# Deploy log — Word Rain (ap-southeast-1)

Ghi lại toàn bộ lệnh đã chạy để deploy backend (Amplify Gen 2: Cognito guest + AppSync + DynamoDB) và frontend (Amplify Hosting, static) lên region **Singapore (ap-southeast-1)**, account AWS `677276113002`.

- **App ID:** `d2eu1mn2ux8xtn` (tên `word-rain-v2`)
- **URL:** https://word-rain.chilonthon.com (tên miền riêng, round 9 — xem mục "Tên miền word-rain.chilonthon.com"). Địa chỉ mặc định https://main.d2eu1mn2ux8xtn.amplifyapp.com vẫn chạy song song.
- **Region:** ap-southeast-1
- **Cách deploy:** tự động — app nối repo GitHub `AlecVOV/all-with-english` (monorepo, root `word-rain`), mỗi lần push `main` Amplify chạy `amplify.yml` ở gốc repo (backend `ampx pipeline-deploy` + frontend `npm run generate`). Không cần chạy tay lệnh nào.
- **App cũ:** `d32yqkh16ilzqk` (deploy thủ công, không nối được repo vì Amplify đòi xoá nhánh `main` — tức là xoá luôn backend). Dữ liệu đã chép nguyên sang app mới ngày 2026-09-27 (3 bài, 153 từ, giữ nguyên ID), sau đó app cũ và stack `amplify-d32yqkh16ilzqk-main-branch-ee15bf4951` đã bị xoá. Các mục 1–7 bên dưới là lịch sử deploy tay của app cũ.

## Chuyển sang app mới (2026-09-27)

1. Tạo app `d2eu1mn2ux8xtn` qua Amplify Console (GitHub → `all-with-english`, monorepo root `word-rain`). Console tự đặt env var `AMPLIFY_MONOREPO_APP_ROOT=word-rain`.
2. Console **không** gắn service role → build đầu lỗi `ssm:GetParameter ... cdk-bootstrap`. Sửa: `aws amplify update-app --region ap-southeast-1 --app-id d2eu1mn2ux8xtn --iam-service-role-arn arn:aws:iam::677276113002:role/AmplifyWordRainServiceRole` (role có policy `AmplifyBackendDeployFullAccess`).
3. Nitro tự nhận môi trường Amplify và chuyển sang preset `aws-amplify` (xuất ra `.amplify-hosting/`) → lỗi `Artifact directory doesn't exist: .output/public`. Sửa trong `amplify.yml`: `NITRO_PRESET=static npm run generate`.
4. Chép dữ liệu: Scan 2 bảng cũ (`WordSet/Word-wy52jfqxtzhmbevan253h63d2i-NONE`) → BatchWrite nguyên item sang bảng mới (`…-igy63z6akfdvnp565snosapwue-NONE`).
5. Gắn rewrite SPA: `aws amplify update-app --region ap-southeast-1 --app-id d2eu1mn2ux8xtn --custom-rules file://custom-rules.json`.

## Tài khoản giáo viên (Cognito User Pool)

Học sinh không có tài khoản. Giáo viên đăng nhập ở `/teacher` bằng email + mật khẩu. App **tắt tự đăng ký**, nên chỉ admin tạo được tài khoản. Có 2 nhóm:

| Nhóm | Được làm |
|---|---|
| `teachers` | tạo / xoá lớp của mình, xem tiến độ các lớp của mình, sửa và xoá mọi bài học |
| `admins` | như trên, cộng thêm xem mọi lớp và mọi kết quả |

Một tài khoản không thuộc nhóm nào thì đăng nhập được nhưng không làm được gì; trang `/teacher` sẽ báo cho họ biết. Các lệnh dưới đây chạy trong **Git Bash**, với credential AWS của bạn.

**1. Lấy ID của User Pool** (ghi lại để dùng nhiều lần). Lệnh này cũng làm mới `amplify_outputs.json` ở máy cho đúng app thật, xem lưu ý ở mục C3 của `feature-plan.md`:

```bash
cd word-rain
AWS_REGION=ap-southeast-1 npx ampx generate outputs --app-id d2eu1mn2ux8xtn --branch main
POOL=$(node -p "require('./amplify_outputs.json').auth.user_pool_id")
echo $POOL   # hiện tại: ap-southeast-1_78jY93CyE
```

> **Nhớ `AWS_REGION=ap-southeast-1`.** AWS CLI trên máy đang để region mặc định `us-east-1` (`aws configure get region`). `ampx` không có tuỳ chọn `--region`, nó đọc region từ biến môi trường hoặc cấu hình CLI. Thiếu biến này, lệnh báo `Stack with id amplify-d2eu1mn2ux8xtn-main-branch-a76328653a does not exist`, nhưng stack vẫn còn, chỉ là đang tìm nhầm region. Các lệnh `aws ...` bên dưới đã ghi sẵn `--region ap-southeast-1`.
>
> Sau lệnh này, `amplify_outputs.json` ở máy trỏ vào **backend thật**: `npm run dev` sẽ đọc và ghi dữ liệu thật của học sinh.

**2. Tạo tài khoản và cho vào nhóm.** Cognito sẽ gửi mật khẩu tạm qua email; lần đăng nhập đầu, app bắt giáo viên đặt mật khẩu mới.

```bash
EMAIL=co.lan@truong.edu.vn
aws cognito-idp admin-create-user --region ap-southeast-1 --user-pool-id $POOL \
  --username $EMAIL \
  --user-attributes Name=email,Value=$EMAIL Name=email_verified,Value=true \
  --desired-delivery-mediums EMAIL
aws cognito-idp admin-add-user-to-group --region ap-southeast-1 --user-pool-id $POOL \
  --username $EMAIL --group-name teachers     # tài khoản của bạn: --group-name admins
```

Muốn tự đưa mật khẩu tạm cho giáo viên (không gửi email): thêm `--temporary-password 'Tam#2026abc' --message-action SUPPRESS` vào lệnh `admin-create-user`. Mật khẩu cần ít nhất 8 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt.

Email mặc định của Cognito giới hạn khoảng 50 email/ngày, quá đủ cho vài giáo viên. Đổi nhóm chỉ có hiệu lực **sau khi giáo viên đăng xuất rồi đăng nhập lại**, vì nhóm nằm trong token.

**3. Việc hay gặp**

```bash
# Quên mật khẩu: đặt mật khẩu tạm mới, lần đăng nhập sau phải đổi
aws cognito-idp admin-set-user-password --region ap-southeast-1 --user-pool-id $POOL \
  --username $EMAIL --password 'Tam#2026xyz' --no-permanent

# Giáo viên nghỉ: khoá tài khoản (giữ lại lớp và kết quả)
aws cognito-idp admin-disable-user --region ap-southeast-1 --user-pool-id $POOL --username $EMAIL

# Xem ai đang ở nhóm nào
aws cognito-idp list-users-in-group --region ap-southeast-1 --user-pool-id $POOL --group-name teachers \
  --query 'Users[].Attributes[?Name==`email`].Value' --output text
```

**Lớp và kết quả:**
- Mã lớp gồm 6 ký tự, không dùng 0/O/1/I/L.
- Xoá lớp thì học sinh không vào lớp bằng mã đó được nữa, nhưng kết quả cũ vẫn nằm ở trang tiến độ, ghi "(lớp đã xoá)".
- Mỗi lượt chơi ghi 1 dòng vào bảng `GameResult`, tốn 1 lần ghi DynamoDB on-demand.
- Lượt chơi không có mã lớp vẫn được lưu, nhưng chỉ `admins` thấy.
- **Bài giao** (bảng `Assignment`, có từ round 4 đợt 3): giáo viên giao bài cho lớp ở `/teacher`. Học sinh nhập mã lớp sẽ thấy bài được giao ở trang chủ. Bảng này có bật PITR như các bảng khác.
- **Thi đấu trực tiếp** (bảng `Battle`, `BattlePlayer`, có từ round 4 đợt 4): mỗi trận tạo 1 dòng `Battle` và 1 dòng cho mỗi học sinh, cùng vài lần ghi cho mỗi câu. Realtime qua AppSync tính khoảng $2 cho mỗi triệu tin nhắn, nên cả lớp chơi 15 phút chỉ tốn chưa tới 1 cent. Từ audit 2026-12, phòng và người chơi mới tự xoá sau 2 ngày (DynamoDB TTL, mục "Audit 2026-12" bên dưới).
- **Nối từ PK online** (bảng `ChainMatch`, có từ round 5): 2 người, không cần tài khoản. **Đã deploy** cùng PR #10 (Amplify job 14, 2026-12-11): bảng `ChainMatch-igy63z6akfdvnp565snosapwue-NONE` đang chạy trên backend thật. Ước tính cho một ván khoảng 30 lượt, giá ap-southeast-1:

  | Mục | Số lần | Tiền |
  |---|---|---|
  | AppSync: tạo phòng, vào phòng, khoảng 30 lượt ghi (cộng vài lần trừ tim) | khoảng 35 mutation | |
  | AppSync: tìm phòng theo mã, tải bài học, poll dự phòng 8 giây/máy trong khoảng 8 phút | khoảng 125 query | 160 × $4/triệu ≈ $0.0006 |
  | Realtime: mỗi lệnh ghi đẩy tới 2 máy | khoảng 70 tin nhắn, khoảng 16 phút kết nối | ≈ $0.0002 |
  | DynamoDB: mỗi lần ghi khoảng 1–3 WRU (chuỗi từ nằm trong dòng) | khoảng 70 WRU, khoảng 130 RRU | ≈ $0.0001 |
  | **Một ván** | | **≈ $0.001 (0,1 cent)** |

  Từ audit 2026-12, tìm phòng theo mã là Query trên GSI `code` và phòng tự xoá sau 2 ngày (TTL).
- **Thư mục bài học** (bảng `Folder` + cột tuỳ chọn `WordSet.folderId`, có từ round 6): **chưa deploy**. Khi merge vào `main`, pipeline sẽ tạo bảng `Folder` (bật PITR) và thêm một GSI `gsi-Folder.wordSets` trên bảng `WordSet` thật (DynamoDB tự điền GSI cho dữ liệu cũ, bài cũ không có `folderId` nên không vào GSI). Không cần chuyển dữ liệu: bài cũ hiện ở nhóm "Chưa xếp thư mục". Chi phí: mỗi lần ghi bài có `folderId` tốn thêm 1 lần ghi GSI (vài bài một tuần, không đáng kể); số thư mục chỉ vài dòng.
- **Bảng xếp hạng** mặc định tắt cho mọi lớp. Khi bật, lớp lưu thêm bản top 10 gồm tên do học sinh tự ghi và tổng điểm 7 ngày. Lưu ý: khách (học sinh) đọc được bảng `Classroom`, nên ai gọi thẳng API cũng xem được top 10 của các lớp đang bật, giống như mã lớp hiện nay.

## Đăng nhập email, duyệt bài, nhật ký sửa bài (round 8)

**Deploy cùng lần merge `main`** (pipeline tự làm, không cần lệnh tay):
- Cognito: bật đăng nhập bằng mã email (song song với mật khẩu của giáo viên), **mở tự đăng ký** (tài khoản mới không thuộc group nào), gửi email qua **Amazon SES** từ `Word Rain <no-reply@chilonthon.com>` (domain `chilonthon.com` đã xác minh trong account, region này). Lần đầu, Cognito tự tạo service-linked role `AWSServiceRoleForAmazonCognitoIdpEmailService` (role thực thi CloudFormation của CDK có quyền tạo).
- Bảng mới: `WordSetRevision` (nhật ký, PITR bật), `UserProfile` (PITR bật), `ClassMember`. Bảng `WordSet` có thêm các cột tuỳ chọn (`items`, `version`, `status`…), không đổi khoá, không thêm GSI.
- Data source AppSync `LessonTxDataSource` + 5 resolver JS (không Lambda).

**Kiểm tra sau deploy:**
```bash
aws cognito-idp describe-user-pool --region ap-southeast-1 --user-pool-id ap-southeast-1_78jY93CyE \
  --query "UserPool.{email:EmailConfiguration,adminOnly:AdminCreateUserConfig.AllowAdminCreateUserOnly,firstFactors:Policies.SignInPolicy.AllowedFirstAuthFactors}"
```
Phải thấy `EmailSendingAccount: DEVELOPER`, `adminOnly: false`, `["PASSWORD","EMAIL_OTP"]`. Rồi mở `/create`, đăng nhập bằng một email thật, tạo một bài thử: bài phải nằm ở `/cho-duyet`; giáo viên duyệt ở `/teacher/duyet`; lịch sử ở `/lich-su/<id>`.

**Nếu email OTP không tới / deploy báo lỗi SES:** tạo trước service-linked role rồi chạy lại job:
```bash
aws iam create-service-linked-role --aws-service-name email.cognito-idp.amazonaws.com
```
Gửi email qua SES: khoảng $0,10 / 1.000 email. Cognito Essentials: miễn phí 10.000 người dùng hoạt động/tháng.

**Bài cũ** (trước round 8) vẫn để từ ở bảng `Word`; app đọc được, và lần lưu đầu tiên qua trang Sửa sẽ chuyển sang `WordSet.items`. Không cần chạy gì. Nhật ký chỉ có từ lần sửa đầu tiên sau round 8; trước đó vẫn khôi phục bằng PITR (mục bên dưới).

**Cho một tài khoản tự đăng ký làm giáo viên:** thêm vào group như cũ (`admin-add-user-to-group … --group-name teachers`). Tự đăng ký không cho thêm quyền gì ngoài tạo bài (chờ duyệt) và sửa bài (có nhật ký).

## Trang giới thiệu `/gioi-thieu` và rewrite rule (round 7)

`/gioi-thieu` là trang giới thiệu tĩnh: `nuxt generate` xuất `gioi-thieu/index.html` có sẵn title, description và thẻ `og:*` (plugin `server/plugins/landing-meta.ts`), để Zalo/Facebook hiện ảnh xem trước. Ảnh chia sẻ: `public/landing/og.png` (1200×630).

Rule rewrite nằm trên Amplify Console, **không** tự cập nhật theo repo. Sau khi merge, chạy một lần từ thư mục `word-rain/`:

```bash
aws amplify update-app --region ap-southeast-1 --app-id d2eu1mn2ux8xtn --custom-rules file://custom-rules.json
```

`custom-rules.json` có 3 rule, theo thứ tự:
1. `/gioi-thieu` → `/gioi-thieu/index.html` (200)
2. `/gioi-thieu/` → `/gioi-thieu/index.html` (200)
3. Rule SPA cũ (mọi đường dẫn không có đuôi file → `/index.html`), thêm đuôi `webp` và `xml` vào danh sách được bỏ qua, để ảnh `/landing/*.webp` và `/sitemap.xml` không bị đẩy về app.

Chưa chạy lệnh trên thì `/gioi-thieu` vẫn mở được (app tự hiện trang), nhưng ảnh `.webp` trên trang bị hỏng và link chia sẻ không có ảnh xem trước. Kiểm tra sau khi chạy:

```bash
curl -s https://word-rain.chilonthon.com/gioi-thieu | grep -o 'og:image" content="[^"]*'
curl -sI https://word-rain.chilonthon.com/landing/rain.webp | grep -i content-type   # image/webp
```

Facebook giữ bản xem trước cũ một thời gian; muốn làm mới thì dán link vào https://developers.facebook.com/tools/debug/ và bấm "Scrape Again".

## Tên miền word-rain.chilonthon.com (round 9)

### Kiểm tra trước (chỉ đọc, 2026-12-13)

- DNS của `chilonthon.com` nằm ở **Route 53 cùng account** (hosted zone `Z0587891YUXNJL0MMKU8`, public).
- Portfolio `it-portfolio` (`d21kdgth3ccglp`) gán `chilonthon.com` + `www`, **không** có wildcard (`enableAutoSubDomain: false`, không có bản ghi `*`). App `photography-portfolio` (`d9tbb9ql4bwpu`) gán riêng `photo.chilonthon.com` theo đúng kiểu sẽ dùng ở đây (tên miền = subdomain, prefix rỗng). Không đụng hai app này.
- App word-rain `d2eu1mn2ux8xtn` chưa có domain nào; service role `AmplifyWordRainServiceRole` vẫn gắn đúng.
- Cognito: client `304gci00s3ds5oaa95ku1ntuo6` không dùng Hosted UI/OAuth (callback chỉ là `https://example.com` mặc định, `amplify_outputs.json` không có mục `oauth`); đăng nhập email OTP và mật khẩu đi thẳng qua API → **không cần thêm callback/logout URL**.
- Không có biến `NUXT_PUBLIC_SITE_URL` trên app/nhánh: `siteUrl` trong `nuxt.config.ts` là nguồn duy nhất của thẻ `og:url`/`og:image`/canonical.

### Gán tên miền (chạy SAU khi round 9 đã merge và deploy xong)

```bash
# 1. gán subdomain cho nhánh main, chứng chỉ do Amplify cấp (ACM, miễn phí)
aws amplify create-domain-association --region ap-southeast-1 --app-id d2eu1mn2ux8xtn \
  --domain-name word-rain.chilonthon.com \
  --sub-domain-settings '[{"prefix":"","branchName":"main"}]' \
  --certificate-settings type=AMPLIFY_MANAGED

# 2. theo dõi: PENDING_VERIFICATION → PENDING_DEPLOYMENT → AVAILABLE (thường 15–45 phút)
aws amplify get-domain-association --region ap-southeast-1 --app-id d2eu1mn2ux8xtn \
  --domain-name word-rain.chilonthon.com \
  --query 'domainAssociation.{status:domainStatus,reason:statusReason,cert:certificate.certificateVerificationDNSRecord,sub:subDomains[].dnsRecord}'
```

Hosted zone ở Route 53 cùng account nên Amplify **tự tạo** 2 bản ghi (như đã làm cho `photo.chilonthon.com`):
1. CNAME xác minh chứng chỉ `_<hash>.word-rain.chilonthon.com → _<hash>.<...>.acm-validations.aws.`
2. Bản ghi trỏ `word-rain.chilonthon.com → <id>.cloudfront.net` (Amplify tạo ALIAS A).

Nếu sau ~1 giờ vẫn `PENDING_VERIFICATION` và `list-resource-record-sets` không có 2 bản ghi trên, thêm tay đúng 2 CNAME lấy từ lệnh theo dõi (`cert` = bản ghi xác minh, `sub` = bản ghi trỏ subdomain):

```bash
aws route53 list-resource-record-sets --hosted-zone-id Z0587891YUXNJL0MMKU8 \
  --query "ResourceRecordSets[?contains(Name, 'word-rain')]"
# rồi UPSERT (thay <...> bằng giá trị thật):
aws route53 change-resource-record-sets --hosted-zone-id Z0587891YUXNJL0MMKU8 --change-batch '{"Changes":[
 {"Action":"UPSERT","ResourceRecordSet":{"Name":"<tên CNAME xác minh>","Type":"CNAME","TTL":300,"ResourceRecords":[{"Value":"<giá trị CNAME xác minh>"}]}},
 {"Action":"UPSERT","ResourceRecordSet":{"Name":"word-rain.chilonthon.com","Type":"CNAME","TTL":300,"ResourceRecords":[{"Value":"<id>.cloudfront.net"}]}}]}'
```

Kiểm tra khi `AVAILABLE`:

```bash
curl -s https://word-rain.chilonthon.com/gioi-thieu | grep -o 'og:url" content="[^"]*'      # .../word-rain.chilonthon.com/gioi-thieu
curl -s https://word-rain.chilonthon.com/gioi-thieu | grep -o 'canonical" href="[^"]*'
curl -s -o /dev/null -w "%{http_code}\n" https://word-rain.chilonthon.com/play/abc           # 200 (rewrite SPA áp cho mọi domain của app)
curl -s -o /dev/null -w "%{http_code}\n" https://main.d2eu1mn2ux8xtn.amplifyapp.com/         # 200: địa chỉ cũ vẫn chạy
```

Rewrite rule (`custom-rules.json`) áp cho mọi tên miền của app, không phải sửa. Chi phí: tên miền riêng trên Amplify, chứng chỉ ACM: 0đ; Route 53 chỉ tính truy vấn DNS (không đáng kể).

### Học sinh chuyển nhà (dữ liệu trên máy)

`localStorage` gắn với từng tên miền, nên dữ liệu ở địa chỉ cũ không tự sang địa chỉ mới (app đã cài/PWA cũng gắn địa chỉ cũ).
- Ở địa chỉ cũ (nhận ra bằng hostname, `utils/moveHouse.ts`) có banner + nút **"Chuyển sang, mang theo dữ liệu"**: bản sao lưu (định dạng round 7) được nén gzip → base64url, đặt sau `#wr-move=1.` của địa chỉ mới (phần `#` không gửi lên server).
- Ở địa chỉ mới: hỏi "Nhập dữ liệu từ địa chỉ cũ?", chỉ ghi khi bấm "Nhập dữ liệu", rồi xoá `#` khỏi địa chỉ.
- Gói quá lớn (> 60 000 ký tự) hoặc trình duyệt không có `CompressionStream`: banner chuyển sang "Tải file sao lưu" + "Khôi phục từ file" ở `/profile` địa chỉ mới.
- Ai đã đăng nhập tài khoản email (round 8) chỉ cần đăng nhập lại ở địa chỉ mới để kéo profile về.
- Nút "Cài app" ở địa chỉ cũ dẫn sang địa chỉ mới; ai đang mở app đã cài từ địa chỉ cũ được nhắc cài lại rồi gỡ app cũ.

## Thư mục theo lớp, `setFolderClasses` (round 9)

Đổi schema: `Folder.classIds` (tuỳ chọn, trống = thư mục cộng đồng), `Classroom.ownerEmail` (tuỳ chọn, chỉ giáo viên/admin đọc), mutation `setFolderClasses` (3 hàm AppSync JS trong `amplify/data/folders/`, data source mới `FolderClassesDataSource` trên bảng `Folder`, được đọc bảng `Classroom`). Thư mục và lớp cũ không phải di chuyển dữ liệu. Deploy = merge vào `main` như mọi lần.

Kiểm resolver trước khi merge (chỉ chạy thử, không ghi gì):

```bash
AWS_CLI_FILE_ENCODING=UTF-8 aws appsync evaluate-code --region ap-southeast-1 \
  --runtime name=APPSYNC_JS,runtimeVersion=1.0.0 \
  --code file://amplify/data/folders/setFolderClasses.js --context file://<ctx>.json --function request
```

## Audit 2026-12: GSI, TTL, xoá mềm (`fix/audit-backend`)

Báo cáo đầy đủ: `docs/AUDIT-2026-12.md` (nhánh `fix/audit-app`). Deploy = merge vào `main` như mọi lần. Thay đổi backend:
- **5 GSI trên bảng có sẵn**, mỗi bảng một cái: `BattlePlayer.battleId` (`playersByBattle`), `Battle.code` (`battlesByCode`),
  `ChainMatch.code` (`chainMatchesByCode`), `Classroom.code` (`classroomsByCode`), `GameResult.teacher` (`resultsByTeacher`).
  Cập nhật tại chỗ (khoá chính không đổi; đã so template synth). Stack chỉ xong khi index `ACTIVE`.
- **TTL** trên `Battle`, `BattlePlayer`, `ChainMatch` (field `expiresAt`, giây epoch; app đặt = lúc tạo + 2 ngày).
  Dòng cũ không có `expiresAt` thì giữ nguyên; lệnh dọn ở mục 3 của báo cáo.
- Mutation **`deleteLesson`** (xoá mềm: `status = "deleted"` + revision "delete"); khôi phục bằng `restoreLesson` ở
  `/lich-su/<id>` ("↺ Khôi phục bài đã xoá"); danh sách ở `/teacher` → "🗑 Bài đã xoá". Teachers mất `delete` trên `WordSet`
  và quyền ghi trên `Word`; admins giữ.
- Resolver bài học từ chối danh sách từ > 150 KB (ước tính UTF-8) hoặc revision > 360 KB.

**Kiểm tra sau deploy:**
```bash
for T in Battle BattlePlayer ChainMatch Classroom GameResult; do
  aws dynamodb describe-table --region ap-southeast-1 --table-name $T-igy63z6akfdvnp565snosapwue-NONE \
    --query '[Table.TableName, Table.GlobalSecondaryIndexes[].[IndexName,IndexStatus]]' --output text
done
for T in Battle BattlePlayer ChainMatch; do
  aws dynamodb describe-time-to-live --region ap-southeast-1 --table-name $T-igy63z6akfdvnp565snosapwue-NONE \
    --query 'TimeToLiveDescription' --output text
done
```

**Quay lại:** Revert PR trên GitHub rồi merge. Trước đó khôi phục mọi bài đang "đã xoá" (bản cũ coi `deleted` là đã duyệt).

**Cảnh báo chi phí:** tài khoản đã có budget $1 / $5 / $10 / $20 mỗi tháng (email) và Cost Anomaly Detection mặc định
(ngưỡng hiện ≥ $100 và ≥ 40%: nên hạ). Lệnh hạ ngưỡng anomaly, alarm ghi DynamoDB theo giờ và alarm uy tín SES
(bounce/complaint): mục 3 của `docs/AUDIT-2026-12.md`.

## Audit đợt 2 (2026-12): chống phá, chi phí có trần (cùng nhánh `fix/audit-backend`)

Chi tiết và lệnh: `docs/AUDIT-2026-12.md`, mục "Đợt 2". Tóm tắt những gì deploy cùng nhánh này:
- **Guard phía server** (`amplify/data/guards/*.js`, nối trong `backend.ts`): hàm APPSYNC_JS chạy **đầu tiên** trong pipeline
  resolver của chính Amplify cho các model trò chơi. Amplify không cho khách (identity pool) gọi custom resolver
  (`a.handler.custom` báo lỗi lúc synth), nên các kiểm tra nằm ở đây. Đổi tên model/field mà làm mất resolver được canh thì
  build **dừng** ("audit guard: no resolver for …").
- TTL: phòng chơi 6 giờ, `GameResult` 90 ngày, dòng đếm lượt lưu (bảng `UserProfile`, owner `__quota__`) 2 giờ.
- GSI mới: `Assignment.classId`, `WordSet.createdBySub` (mỗi bảng một cái, cập nhật tại chỗ).
- Quyền: giáo viên chỉ đọc/sửa lớp, bài giao, trận, thư mục **của mình**; admin tất cả. `Folder.owner`/`ownerEmail` mới.
- Editor: tối đa 5 bài chờ duyệt, 30 lần lưu/giờ; sửa bài đang dùng thành **đề xuất** (`reviewSuggestion`).
- User pool: `DeletionProtection: ACTIVE`.

**Sau deploy:** thư mục cũ (không có owner) chỉ admin sửa được: vào `/teacher` → mục thư mục → "Giao cho" để giao từng thư mục
cho giáo viên. Kiểm GSI/TTL bằng lệnh ở mục "Audit 2026-12" bên dưới, thêm `Assignment`, `WordSet`, `GameResult`, `UserProfile`.

**Bản web cũ đang mở lúc deploy:** vào trận battle/nối từ, gửi kết quả lượt chơi sẽ bị từ chối (thiếu `expiresAt`) cho tới khi
tải lại trang; học sinh mở lại app là có bản mới (service worker tải trang mới ở lần mở sau).

## Khôi phục dữ liệu bị xoá / sửa nhầm (Point-in-time recovery)

Từ round 2 (`amplify/backend.ts`), các bảng `WordSet`, `Word`, `Classroom`, `GameResult` bật **point-in-time recovery (PITR)**: DynamoDB tự sao lưu liên tục, khôi phục được về **bất kỳ giây nào trong 35 ngày gần nhất**. Phí tính theo dung lượng bảng (vài KB) → gần 0. Chỉ có hiệu lực sau khi nhánh có thay đổi này được merge vào `main` và deploy xong.

Kiểm tra đã bật chưa:

```bash
aws dynamodb describe-continuous-backups --region ap-southeast-1 \
  --table-name Word-igy63z6akfdvnp565snosapwue-NONE \
  --query 'ContinuousBackupsDescription.PointInTimeRecoveryDescription'
# → "PointInTimeRecoveryStatus": "ENABLED", có EarliestRestorableDateTime
```

**Nguyên tắc:** PITR **không** ghi đè lên bảng đang chạy. Nó khôi phục ra một **bảng mới**; mình xem bảng mới đó rồi chép lại đúng những item bị mất. Làm tay, từng bước:

1. **Xác định thời điểm** ngay *trước* khi bị xoá/sửa nhầm (giờ Việt Nam ghi kèm `+07:00`). Không chắc thì lùi thêm vài phút — bài tạo sau mốc đó sẽ không có trong bản khôi phục, nhưng bảng thật vẫn còn nguyên nên không mất gì.

2. **Khôi phục ra bảng mới** (mỗi bảng cần thì chạy một lần; mất vài phút tới vài chục phút):

   ```bash
   aws dynamodb restore-table-to-point-in-time --region ap-southeast-1 \
     --source-table-name WordSet-igy63z6akfdvnp565snosapwue-NONE \
     --target-table-name restore-WordSet-20261210 \
     --restore-date-time 2026-12-10T08:00:00+07:00 \
     --billing-mode-override PAY_PER_REQUEST

   aws dynamodb restore-table-to-point-in-time --region ap-southeast-1 \
     --source-table-name Word-igy63z6akfdvnp565snosapwue-NONE \
     --target-table-name restore-Word-20261210 \
     --restore-date-time 2026-12-10T08:00:00+07:00 \
     --billing-mode-override PAY_PER_REQUEST

   # Chờ tới khi "ACTIVE"
   aws dynamodb describe-table --region ap-southeast-1 --table-name restore-Word-20261210 --query 'Table.TableStatus'
   ```

3. **Tìm bài cần lấy lại** trong bảng khôi phục (đây là bảng phụ, scan thoải mái):

   ```bash
   aws dynamodb scan --region ap-southeast-1 --table-name restore-WordSet-20261210 \
     --projection-expression 'id, title, wordCount' --output table
   ```

   Ghi lại `id` của bài (ví dụ `abc-123`).

4. **Xuất các item của bài đó** ra file:

   ```bash
   aws dynamodb get-item --region ap-southeast-1 --table-name restore-WordSet-20261210 \
     --key '{"id":{"S":"abc-123"}}' --output json > wordset.json

   aws dynamodb scan --region ap-southeast-1 --table-name restore-Word-20261210 \
     --filter-expression 'wordSetId = :w' \
     --expression-attribute-values '{":w":{"S":"abc-123"}}' --output json > words.json
   ```

5. **Chép ngược vào bảng thật.** `batch-write-item` nhận tối đa 25 item một lần, nên chia lô bằng Node (đã có sẵn trên máy). Chạy trong **Git Bash**, cùng thư mục với 2 file ở bước 4:

   ```bash
   node -e '
     const fs = require("fs");
     const ws = JSON.parse(fs.readFileSync("wordset.json")).Item;
     const words = JSON.parse(fs.readFileSync("words.json")).Items;
     const reqs = [["WordSet-igy63z6akfdvnp565snosapwue-NONE", ws], ...words.map((w) => ["Word-igy63z6akfdvnp565snosapwue-NONE", w])];
     for (let i = 0; i < reqs.length; i += 25) {
       const batch = {};
       for (const [t, Item] of reqs.slice(i, i + 25)) (batch[t] ||= []).push({ PutRequest: { Item } });
       fs.writeFileSync(`batch-${i / 25}.json`, JSON.stringify(batch));
     }
     console.log(reqs.length, "item →", Math.ceil(reqs.length / 25), "file batch-*.json");
   '
   for f in batch-*.json; do
     aws dynamodb batch-write-item --region ap-southeast-1 --request-items "file://$f"
   done
   # Kết quả có "UnprocessedItems": {} là xong. Nếu không rỗng thì chạy lại file đó.
   ```

   - Bài **bị xoá hẳn**: làm như trên là đủ — item giữ nguyên `id`, link `/play/<id>` cũ dùng lại được.
   - Bài **bị sửa nhầm** (vẫn còn nhưng mất từ / sai từ): "Cập nhật bài học" xoá hết từ cũ rồi tạo từ mới với `id` mới, nên chép lại sẽ thành **hai bộ từ chồng lên nhau**. Cách gọn nhất: trên web, sửa bài đó, dán lại danh sách từ lấy từ `words.json` (cột `term` / `meaning`), lưu — thay vì chép item.

6. **Mở web kiểm tra** bài đã về đủ từ, rồi **xoá 2 bảng phụ** (tránh tính phí lưu trữ):

   ```bash
   aws dynamodb delete-table --region ap-southeast-1 --table-name restore-WordSet-20261210
   aws dynamodb delete-table --region ap-southeast-1 --table-name restore-Word-20261210
   ```

**PITR không cứu được:** xoá nhánh `main` / app `d2eu1mn2ux8xtn` / stack backend — bảng bị xoá cùng stack. Khi một bảng có PITR bị xoá, DynamoDB tự tạo một *system backup* giữ 35 ngày (`aws dynamodb list-backups --backup-type SYSTEM --region ap-southeast-1`), nhưng đừng trông vào đó: quy tắc "không xoá `main`" vẫn giữ nguyên.

## Lock file hỏng (`npm ci` lỗi)

GitHub Action `.github/workflows/ci.yml` (gốc repo) chạy `npm ci` + test + build cho cả 2 app trên mỗi PR và mỗi lần push `main`. Nếu bước `npm ci` của word-rain đỏ, gần như chắc là một trong hai bẫy dưới đây. Sửa trên một nhánh, chờ CI xanh rồi mới merge — Amplify cũng chạy `npm ci`, lock hỏng là deploy hỏng.

Trên máy này mặc định là Node 23, nên mọi lệnh chạy qua `fnm exec --using=22 -- npm.cmd …`.

**Bẫy 1 — semver ra bản mới.** `@aws-cdk/toolkit-lib` (nằm bundled trong `@aws-amplify/data-construct` và `graphql-api-construct`) cần `semver ^7.7.4` nhưng bundle kèm 7.7.1, nên npm lấy semver **mới nhất** trên registry. Khi semver phát hành bản mới, `npm ci` báo kiểu:

```
npm error `npm ci` can only install packages when your package.json and package-lock.json are in sync
npm error Invalid: lock file's semver@7.8.6 does not satisfy semver@7.8.7
```

Sửa: đổi entry `"node_modules/semver"` trong `package-lock.json` sang bản mà lỗi đòi (ở ví dụ là 7.8.7), lấy 3 giá trị từ registry:

```bash
curl -s https://registry.npmjs.org/semver/7.8.7 | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const p = JSON.parse(s);
    console.log(JSON.stringify({ version: p.version, resolved: p.dist.tarball, integrity: p.dist.integrity }, null, 2));
  });'
```

Chép `version` / `resolved` / `integrity` vào entry `"node_modules/semver"` (chỉ entry đó, không đụng các `…/node_modules/semver` lồng bên trong package khác), rồi chạy `fnm exec --using=22 -- npm.cmd ci` để kiểm.

**Bẫy 2 — `npm install` xoá entry bundled.** Bất kỳ `npm install` nào trong word-rain (kể cả thêm 1 dev dependency) đều xoá 4 entry:

```
node_modules/@aws-amplify/data-construct/node_modules/@opentelemetry/resources/node_modules/@opentelemetry/core
node_modules/@aws-amplify/data-construct/node_modules/@opentelemetry/sdk-trace-base/node_modules/@opentelemetry/core
node_modules/@aws-amplify/graphql-api-construct/node_modules/@opentelemetry/resources/node_modules/@opentelemetry/core
node_modules/@aws-amplify/graphql-api-construct/node_modules/@opentelemetry/sdk-trace-base/node_modules/@opentelemetry/core
```

rồi `npm ci` báo thiếu chúng. Sửa: lấy lock cũ (`git show HEAD:word-rain/package-lock.json > old-lock.json`), chép nguyên 4 entry đó vào lock mới **đúng vị trí cũ** (ngay sau entry `…/@opentelemetry/resources` và `…/@opentelemetry/sdk-trace-base` tương ứng), xoá `old-lock.json`, chạy `npm ci` dưới Node 22 (~5 phút) trước khi commit.

## Lịch sử deploy

| Job ID | Nội dung | Có redeploy backend? |
|---|---|---|
| backend (lần 1) | Schema ban đầu, thử `allow.owner().identityClaim(...)` — bị lỗi guest không truy cập được | Có |
| backend (lần 2) | Sửa lại `allow.guest()` — hoạt động đúng | Có |
| frontend job 1 | Bản đầu tiên: danh sách, tạo bài, chơi, flashcard | Không |
| frontend job 2 | Thêm tính năng **Sửa bài học** (`edit/[id].vue`, `updateWordSet()`) — chỉ đổi frontend, schema/quyền không đổi (`update` đã nằm sẵn trong `allow.guest()` mặc định) nên không cần chạy lại `ampx pipeline-deploy` | Không |
| frontend job 3 | Fix parser bulk-text với từ có gạch nối (`hand-craft`) + thêm chọn tốc độ rơi Chậm/Vừa/Nhanh (`WordRainGame.vue`, `useGameState.ts`) — chỉ đổi frontend | Không |

## 0. Kiểm tra credentials

```bash
aws sts get-caller-identity
```

## 1. Bootstrap CDK cho region ap-southeast-1 (chỉ cần chạy 1 lần / account / region)

Amplify Gen 2 dùng AWS CDK bên dưới, cần bootstrap trước khi deploy backend lần đầu vào 1 region:

```bash
export AWS_REGION=ap-southeast-1
npx cdk bootstrap aws://677276113002/ap-southeast-1
```

## 2. Tạo Amplify App (Hosting)

```bash
aws amplify create-app --name word-rain --platform WEB --region ap-southeast-1
# -> ghi lại "appId": "d32yqkh16ilzqk"

aws amplify create-branch --app-id d32yqkh16ilzqk --branch-name main --region ap-southeast-1
```

## 3. Deploy backend (Cognito guest + AppSync + DynamoDB)

`ampx pipeline-deploy` được thiết kế để chạy trong CI/CD (Amplify Hosting build container tự set các env var cần thiết). Để chạy thủ công từ máy local, set `CI=true` để bypass check môi trường:

```bash
export AWS_REGION=ap-southeast-1
export CI=true
npx ampx pipeline-deploy --branch main --app-id d32yqkh16ilzqk
```

Lệnh này tạo/cập nhật CloudFormation stack chứa Cognito Identity Pool (unauthenticated identities), AppSync GraphQL API, và 2 bảng DynamoDB (`WordSet`, `Word`, billing mode mặc định `PAY_PER_REQUEST`), đồng thời ghi file `amplify_outputs.json` (real config — KHÔNG commit file này, đã có trong `.gitignore`).

> **Lưu ý quan trọng đã phát hiện khi deploy:** thử nghiệm đầu tiên dùng `allow.owner().identityClaim('cognito:identity_id')` để cô lập dữ liệu theo từng thiết bị — nhưng Amplify Data hiện chỉ hỗ trợ `userPools`/`oidc` làm provider cho owner-auth (`identityPool` không được hỗ trợ ở API `allow.owner()`), nên rule đó thực ra làm **guest không truy cập được gì cả** (bị AppSync từ chối). Đã sửa lại schema dùng `allow.guest()` đúng như CLAUDE.md — nghĩa là **mọi khách (chưa đăng nhập) chia sẻ chung 1 vùng dữ liệu**, không có cách nào cô lập riêng theo từng học sinh/thiết bị nếu không bắt đăng nhập thật (Cognito User Pool). Đây là đánh đổi cố hữu của kiến trúc "không cần đăng nhập" — nên biết trước khi đưa nhiều lớp/nhiều học sinh dùng chung 1 link.

## 4. Cấu hình SPA fallback rewrite cho Amplify Hosting

App là SPA thuần (`ssr: false`), các route động `/play/[id]`, `/review/[id]` không có HTML tĩnh tương ứng → cần rewrite mọi path không khớp file tĩnh về `/index.html`:

```bash
aws amplify update-app --app-id d32yqkh16ilzqk --region ap-southeast-1 \
  --custom-rules file://custom-rules.json
```

Nội dung `custom-rules.json`:

```json
[
  {
    "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json)$)([^.]+$)/>",
    "target": "/index.html",
    "status": "200"
  }
]
```

## 5. Build static site

```bash
npm run generate
# output: .output/public
```

## 6. Deploy thủ công lên Amplify Hosting (không cần git)

```bash
cd .output/public && zip -r ../../deploy.zip . && cd ../..

# Tạo deployment, lấy jobId + zipUploadUrl (presigned S3 URL, hết hạn sau 3 tiếng)
aws amplify create-deployment --app-id d32yqkh16ilzqk --branch-name main --region ap-southeast-1

# Upload file zip lên URL vừa nhận được
curl -X PUT -T deploy.zip "<zipUploadUrl>"

# Kích hoạt deployment
aws amplify start-deployment --app-id d32yqkh16ilzqk --branch-name main --job-id <jobId> --region ap-southeast-1

# Theo dõi trạng thái
aws amplify get-job --app-id d32yqkh16ilzqk --branch-name main --job-id <jobId> --region ap-southeast-1
```

Deploy lần đầu: `jobId = 1`, kết quả `SUCCEED`.

## 7. Kiểm tra sau deploy

Đã test trực tiếp qua browser thật (Playwright headless) trên URL live: tạo bài học → hiện trong danh sách → chơi word rain (gõ đúng từ cộng điểm) → flashcard hoạt động → xoá bài học. Không có lỗi console.

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://main.d32yqkh16ilzqk.amplifyapp.com/
curl -s -o /dev/null -w "%{http_code}\n" https://main.d32yqkh16ilzqk.amplifyapp.com/play/<any-id>
```

## Deploy lại sau khi sửa code

Hiện tại: chỉ cần push `main`. Các lệnh dưới đây là cách cũ cho app `d32yqkh16ilzqk`, chỉ giữ để tham khảo.

```bash
# Backend đổi (amplify/**): chạy lại bước 3
export AWS_REGION=ap-southeast-1 CI=true
npx ampx pipeline-deploy --branch main --app-id d32yqkh16ilzqk

# Frontend đổi: chạy lại bước 5 + 6
npm run generate
cd .output/public && zip -r ../../deploy.zip . && cd ../..
aws amplify create-deployment --app-id d32yqkh16ilzqk --branch-name main --region ap-southeast-1
curl -X PUT -T deploy.zip "<zipUploadUrl>"
aws amplify start-deployment --app-id d32yqkh16ilzqk --branch-name main --job-id <jobId> --region ap-southeast-1
```

## Dọn dẹp tài nguyên (nếu muốn xoá hết, ví dụ ngừng dùng)

App cũ `d32yqkh16ilzqk` đã được xoá theo đúng cách này (2026-09-27). Với app đang dùng, xoá app/stack = **mất toàn bộ dữ liệu học sinh** — chỉ làm khi thật sự ngừng dùng.

```bash
aws amplify delete-app --app-id d32yqkh16ilzqk --region ap-southeast-1
# Lưu ý: lệnh trên chỉ xoá phần Hosting. Backend (Cognito/AppSync/DynamoDB) được quản lý
# bởi CloudFormation stack "amplify-d32yqkh16ilzqk-main-branch-..." — xoá qua CloudFormation
# console hoặc: aws cloudformation delete-stack --stack-name <tên-stack> --region ap-southeast-1
```
