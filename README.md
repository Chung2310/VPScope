# VPScope

MVP dùng TypeScript để theo dõi VPS và các ứng dụng Docker. Backend kết nối chủ động đến từng VPS qua SSH, đọc thông tin máy chủ và Docker, lưu dữ liệu vào MongoDB rồi kiểm tra lại định kỳ.

Hướng dẫn triển khai production, systemd, health check và sao lưu nằm trong [docs/operations.md](docs/operations.md).

API production chỉ lắng nghe trên loopback (`127.0.0.1`). Health endpoint `/api/v1/health` ping MongoDB và trả HTTP 503 nếu database không sẵn sàng. `VPSCOPE_PORT` phải là số nguyên từ 1 đến 65535.

## Yêu cầu

- Node.js 22.21 trở lên
- npm
- Docker Compose để chạy MongoDB cục bộ
- VPS đích chạy SSH và cho phép máy chạy VPScope kết nối đến SSH port

## Chạy trên máy cá nhân

```sh
cp .env.example .env
docker compose up -d mongodb
npm install
```

Tạo khóa mã hóa riêng cho VPScope:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Chép kết quả vào `VPSCOPE_ENCRYPTION_KEY` trong `.env`. Giữ bí mật và sao lưu khóa này an toàn. Nếu mất hoặc thay khóa, VPScope không thể giải mã SSH key đã lưu trong MongoDB.

Khi triển khai sau reverse proxy HTTPS, đặt `VPSCOPE_PUBLIC_ORIGIN` bằng origin của dashboard, ví dụ `https://vpscope.example.com`. Trong production cookie đăng nhập tự bật thuộc tính `Secure`; có thể đặt rõ `VPSCOPE_COOKIE_SECURE=true` khi cần.

SSH mặc định chỉ kết nối IP công khai và ghim địa chỉ DNS đã kiểm tra để tránh DNS rebinding. Nếu VPS chỉ truy cập được trong VPN/VPC, đặt `VPSCOPE_ALLOW_PRIVATE_SSH_TARGETS=true`. Loopback, link-local và các địa chỉ đặc biệt vẫn bị chặn.

Sau đó chạy ứng dụng:

```sh
npm run dev
```

Mở địa chỉ Vite hiển thị trong terminal (thường là `http://127.0.0.1:5173`). API chạy tại `http://127.0.0.1:4173`.

Để biên dịch và chạy bản production trên máy cá nhân:

```sh
npm run build
npm start
```

API production chỉ lắng nghe trên loopback (`127.0.0.1`). Có thể đổi cổng bằng `VPSCOPE_PORT`. MongoDB được cấu hình qua `MONGODB_URI`, `MONGODB_USER`, `MONGODB_PASSWORD` và `MONGODB_AUTH_SOURCE`. Tên database lấy từ URI; `MONGODB_DATABASE` có thể ghi đè tên này.

## Cấu trúc thư mục

```text
data/                  Dữ liệu mẫu cho bản demo
public/                Tài nguyên tĩnh
src/
  client/              Giao diện, CSS và mô-đun gọi API
  server/              HTTP API, xác thực, worker SSH/monitor, logging và lớp truy cập MongoDB
  shared/              Kiểu TypeScript dùng chung
compose.yaml           MongoDB cục bộ và vùng lưu dữ liệu
index.html             Tệp khởi chạy Vite
vite.config.ts         Cấu hình chuyển tiếp khi phát triển và biên dịch
tsconfig.client.json   Kiểm tra kiểu cho giao diện
tsconfig.server.json   Biên dịch API
```

## Chức năng hiện có

- Dashboard tổng quan VPS, container, port, network và sự cố
- Đăng ký, đăng nhập và đăng xuất; phiên đăng nhập lưu trong MongoDB và hết hạn sau 30 ngày
- Cô lập VPS, container, sự cố và kênh cảnh báo theo tài khoản
- Gửi thử cấu hình Telegram hoặc SMTP trước khi lưu kênh thông báo
- Thêm VPS bằng HOST, SSH KEY, SSH PORT và SSH USER
- Lấy SSH host fingerprint trước; yêu cầu người dùng xác minh trước khi gửi SSH key
- Mã hóa SSH key và passphrase bằng AES-256-GCM trước khi lưu vào MongoDB
- Kết nối SSH ngay sau khi thêm VPS; lưu trạng thái máy chủ, container, tài nguyên, port và Docker network
- Kiểm tra lại VPS qua SSH mỗi 10 giây
- Đẩy tín hiệu cập nhật tới dashboard bằng Server-Sent Events để giao diện tự tải snapshot mới
- Mở terminal SSH tương tác từ nút tên VPS hoặc nút **Mở terminal**
- Lưu dữ liệu VPS và Docker trong MongoDB
- Chạy monitor HTTP/HTTPS, TCP và trạng thái container theo lịch; lưu 30 ngày kết quả và hiển thị 100 lần kiểm tra gần nhất
- Tạo incident khi monitor chuyển sang lỗi, tự đóng incident khi dịch vụ hồi phục và gửi cảnh báo qua kênh đã cấu hình
- Đặt khoảng bảo trì theo VPS hoặc toàn bộ VPS; gom sự cố container phát sinh trong đợt triển khai thành một thông báo khi kết thúc
- Tạo báo cáo sự cố có liên kết công khai cho khách hàng; báo cáo chỉ chứa tên dịch vụ, nội dung do người dùng nhập và dòng thời gian đã lược bỏ tên VPS/container
- API có tiền tố `/api/v1`

## Đường dẫn các trang

Các trang dùng đường dẫn ngắn, không dấu và có thể mở trực tiếp hoặc tải lại:

- `/` — Trang giới thiệu VPScope
- `/dashboard` — Tổng quan hạ tầng
- `/vps` — Quản lý VPS
- `/container` — Container Docker
- `/cong-mang` — Cổng mạng VPS
- `/mang-docker` — Mạng Docker
- `/giam-sat` — Giám sát dịch vụ
- `/su-co` — Sự cố hạ tầng
- `/bao-cao` — Báo cáo chia sẻ cho khách hàng
- `/cai-dat` — Cài đặt VPScope

Báo cáo dùng đường dẫn `/report/<mã-chia-sẻ-ngẫu-nhiên>`. Bất kỳ ai có liên kết đều xem được báo cáo; xóa báo cáo sẽ thu hồi liên kết. Không đưa thông tin nhạy cảm vào phần tóm tắt công khai.

Trang giới thiệu ở `/` có thể được lập chỉ mục. Dashboard và báo cáo riêng được đánh dấu `noindex`; metadata theo trang được cập nhật để trình duyệt và công cụ chia sẻ nhận đúng tiêu đề, mô tả và URL.

## Thêm và kết nối VPS

1. Trong trang **Servers**, chọn **Add server**.
2. Nhập tên VPS, HOST, SSH PORT, SSH USER, SSH private key và passphrase nếu key có mã hóa.
3. VPScope đọc fingerprint máy chủ SSH. Đối chiếu fingerprint hiển thị với bảng điều khiển của nhà cung cấp VPS hoặc một kênh đáng tin cậy khác. Trên VPS Linux, có thể xem fingerprint các host key bằng lệnh:

   ```sh
   for key in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -E sha256 -lf "$key"; done
   ```

4. Chỉ xác nhận nếu fingerprint khớp. VPScope sau đó đăng nhập bằng SSH key và thu thập dữ liệu.

Backend cần truy cập được SSH port của VPS. SSH USER cần quyền đọc thông tin hệ thống và chạy các lệnh Docker chỉ đọc (`docker ps`, `docker inspect`, `docker stats`, `docker network`). Nếu user chưa có quyền Docker, phần dữ liệu container/network sẽ báo lỗi. Tài khoản thuộc nhóm `docker` có quyền rất cao trên host, dù VPScope chỉ gọi các lệnh đọc đã định sẵn. VPScope thu thập snapshot mỗi 10 giây; dashboard nhận sự kiện qua SSE và tải dữ liệu mới khi có snapshot. Đây là cập nhật gần realtime dựa trên polling SSH, không phải stream metrics liên tục.

VPScope không lưu khóa riêng dạng văn bản trong MongoDB. Khi người dùng chủ động mở terminal, trình duyệt tạo WebSocket cùng origin tới backend; backend giải mã khóa trong bộ nhớ, xác minh lại host fingerprint đã lưu rồi mở shell SSH bằng user của VPS. Lệnh được chạy trực tiếp với quyền của SSH user, nội dung terminal không được lưu vào MongoDB và phiên tự đóng sau 15 phút không hoạt động. Terminal giới hạn tối đa 4 phiên đồng thời.

## Tài khoản và dữ liệu hiện có

Đăng ký tài khoản đầu tiên từ màn hình đăng nhập với mật khẩu dài từ 6 đến 128 ký tự. Nếu MongoDB đã có dữ liệu VPScope, tài khoản đầu tiên tiếp nhận dữ liệu đó. Các tài khoản đăng ký sau chỉ xem được dữ liệu của mình. Mật khẩu được băm bằng scrypt; cookie phiên có thuộc tính HttpOnly và SameSite=Lax. Phiên hết hạn sau 30 ngày. Thao tác ghi API kiểm tra Origin và đăng nhập bị giới hạn số lần thử.

Tài khoản và phiên VPScope được lưu trong các collection riêng `vpscope_users` và `vpscope_sessions`, không dùng chung collection `users` của ứng dụng khác. Nếu database cũ có tài khoản VPScope dùng `passwordHash`, ứng dụng sẽ chuyển tài khoản và phiên sang collection mới khi khởi động.

Có thể đặt `VPSCOPE_REGISTRATION_TOKEN` để yêu cầu mã khi tạo tài khoản, ví dụ khi muốn giới hạn đăng ký trên VPS riêng. Để trống biến này thì đăng ký vẫn mở.

Người dùng có thể gửi đề xuất hoặc báo lỗi từ nút trợ giúp trên dashboard. Phản hồi được lưu trong MongoDB; đặt `VPSCOPE_ADMIN_EMAILS` thành danh sách email quản trị, phân cách bằng dấu phẩy, để các tài khoản đó xem và cập nhật trạng thái trong **Cài đặt → Hộp thư góp ý**.

Hiện chưa có xác minh email hoặc khôi phục mật khẩu. Thành viên workspace có trong Agency/Pro. Đăng ký đang mở cho người truy cập dashboard.

## Gói dịch vụ và giới hạn

Mỗi tài khoản mới bắt đầu ở gói **Free**. Màn hình **Gói dịch vụ** hiển thị mức sử dụng hiện tại và bốn gói đang thử nghiệm:

| Gói | VPS | Monitor | Kênh | Lịch sử | Bảo trì mở | Báo cáo/tháng | Webhook | Thành viên |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Free | 1 | 5 | 1 | 1 ngày | 1 | 1 | 0 | 1 |
| Developer | 3 | 30 | 3 | 7 ngày | 5 | 10 | 3 | 1 |
| Agency | 15 | 200 | 15 | 30 ngày | Không giới hạn | Không giới hạn | 15 | 5 |
| Pro | 50 | 1.000 | 50 | 90 ngày | Không giới hạn | Không giới hạn | 50 | 20 |

API kiểm tra giới hạn khi tạo VPS, monitor, kênh thông báo, lịch bảo trì và báo cáo. Telegram chỉ bật ở Agency và Pro; nếu hạ xuống gói không hỗ trợ Telegram, kênh đã lưu được giữ nhưng tạm dừng gửi. Khi hạ gói, VPScope giữ nguyên dữ liệu hiện có nhưng từ chối tạo thêm tài nguyên vượt hạn mức. Lịch sử monitor được lọc theo thời hạn của gói; MongoDB giữ dữ liệu tối đa 120 ngày để đáp ứng gói Pro.

Gói Developer trở lên có webhook CI/CD để tự mở lịch bảo trì khi bắt đầu deploy và kết thúc khi pipeline báo `finished` hoặc `failed`. Tạo webhook trong **Cài đặt → Webhook CI/CD**. Token chỉ hiện một lần và MongoDB chỉ lưu mã băm. Pipeline gửi `POST /api/v1/deploy-hooks/<id>/events` với `Authorization: Bearer <token>` và JSON `{"event":"started","durationMinutes":30}`; sau deploy gửi `{"event":"finished"}` hoặc `{"event":"failed"}`. Thời lượng được giới hạn từ 5 đến 180 phút. Webhook chỉ quản lý khoảng bảo trì, không chạy lệnh trên VPS.

Gói Agency và Pro có thể thêm tên thương hiệu/logo HTTPS vào báo cáo sự cố, bật nút in/lưu PDF trên liên kết chia sẻ và quản lý workspace nhiều thành viên. Thành viên phải có tài khoản VPScope chưa sở hữu dữ liệu riêng; quyền xem chỉ đọc không mở terminal. PDF được tạo qua hộp thoại in của trình duyệt.

Giá đang được đề xuất: Developer 99.000đ/tháng, Agency 399.000đ/tháng, Pro 999.000đ/tháng. Đây chưa phải giá đã chốt. Thanh toán MoMo là tùy chọn; khi chưa cấu hình thông tin merchant, tài khoản vẫn dùng gói Free và các nút đăng ký gói trả phí sẽ bị khóa.

### Bật thanh toán định kỳ MoMo

Sao chép các biến `MOMO_*` từ `.env.example` vào `.env` và điền thông tin merchant do MoMo cấp. Mặc định `MOMO_ENVIRONMENT=sandbox`; chỉ chọn `production` khi đã được cấp thông tin merchant production. `VPSCOPE_PUBLIC_ORIGIN` phải là origin HTTPS công khai để MoMo gọi IPN và chuyển người dùng quay lại dashboard. Giữ `MOMO_SECRET_KEY` và các khóa merchant trong nơi lưu secret an toàn, không commit vào Git.

Khi đủ cấu hình hợp lệ, trang **Gói dịch vụ** sẽ bật nút thanh toán. MoMo gửi kết quả về `POST /api/v1/billing/providers/momo/ipn`; VPScope xác minh chữ ký, số tiền và mã giao dịch trước khi kích hoạt gói. MoMo cấp token định kỳ sau lần thanh toán đầu tiên; backend mã hóa token trong MongoDB và worker thu phí theo tháng. Khi gia hạn lỗi, VPScope thử lại sau 1 giờ, 6 giờ, rồi mỗi 24 giờ; mỗi lần thử lại cùng một kỳ dùng cùng mã yêu cầu để tránh thu trùng. Chủ sở hữu workspace có thể hủy gia hạn, kể cả khi khoản thu đang quá hạn; quyền lợi vẫn còn đến hết kỳ đã thanh toán. Nếu cấu hình thiếu hoặc sai, checkout vẫn bị tắt và tài khoản không được tự nâng lên gói trả phí.

Chỉ dùng sandbox để xác nhận quy trình với merchant trước khi bật production. Giữ thông tin merchant cho đến khi mọi gói đang tự gia hạn đã được hủy; backend cần các thông tin này để gọi MoMo hủy ủy quyền. Bản phát triển chưa được xác nhận giao dịch sandbox hoặc giao dịch thật nếu chưa có thông tin merchant của VPScope.

## Bảo mật và giới hạn

Terminal cho phép chạy lệnh tùy ý với quyền SSH user. Backend chỉ lắng nghe trên `127.0.0.1`; hãy giữ nguyên cấu hình này sau reverse proxy. Trước khi mở dashboard ra Internet, cấu hình HTTPS, đặt `VPSCOPE_PUBLIC_ORIGIN` thành origin thật và kiểm tra kỹ quy tắc truy cập, giới hạn đăng ký và sao lưu khóa mã hóa. Chỉ cho phép kết nối SSH từ backend tới các VPS cần quản lý. Xác thực fingerprint giúp phát hiện SSH host không khớp với fingerprint đã xác nhận.

WebSocket terminal và log container ưu tiên `VPSCOPE_TERMINAL_ORIGINS` (các origin cách nhau bằng dấu phẩy), sau đó đến `VPSCOPE_PUBLIC_ORIGIN`. Nếu cả hai trống, trình duyệt phải dùng đúng giao thức, địa chỉ IP hoặc localhost và cổng của dashboard. Với tên miền qua reverse proxy, đặt origin HTTPS chính xác và bật WebSocket Upgrade. Cookie phiên mặc định chỉ được gửi qua HTTPS trong production.

MongoDB trong Compose chỉ dành cho phát triển cục bộ và chỉ lắng nghe trên loopback. Khi triển khai dùng chung, hãy sử dụng MongoDB có xác thực và giữ URI cùng `VPSCOPE_ENCRYPTION_KEY` trong nơi lưu secret an toàn.

Dữ liệu mẫu được chèn vào MongoDB nếu collection tương ứng còn trống. Đặt `VPSCOPE_SEED_DEMO=false` để tắt dữ liệu mẫu. Monitor HTTP/TCP chỉ kết nối tới địa chỉ IP công khai; mạng loopback, private, link-local và các địa chỉ đặc biệt bị chặn để tránh truy cập dịch vụ nội bộ từ server VPScope. Monitor container nhận tên hoặc ID container; nếu tên trùng trên nhiều VPS, cần dùng ID. Lỗi gửi thông báo được xếp hàng trong MongoDB và thử lại tối đa 8 lần với backoff. Trang port hiển thị Docker mapping và địa chỉ bind; chỉ địa chỉ bind không đủ để kết luận port có thể truy cập từ internet.

## Phần tiếp theo

1. Bổ sung xác minh email, khôi phục mật khẩu và quản lý thành viên workspace.
2. Bổ sung kiểm tra SSL.
3. Tách worker SSH và monitor khỏi API để có thể chạy nhiều replica web.
4. Kiểm thử end-to-end thanh toán MoMo trên sandbox, rồi bổ sung quy trình đối soát và hoàn tiền.
