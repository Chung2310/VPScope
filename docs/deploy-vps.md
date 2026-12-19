# Triển khai VPScope qua GitHub Actions

Đặt mã nguồn VPScope ở thư mục gốc của repository GitHub. Pull request vào `develop` hoặc `production` sẽ build image, gồm kiểm tra TypeScript và build Vite. Push lên hai nhánh này sẽ xuất bản image vào GHCR rồi triển khai đúng digest vừa build.

| Nhánh | Container | Địa chỉ trên VPS |
| --- | --- | --- |
| develop | vpscope-staging | 0.0.0.0:${VPSCOPE_PORT} |
| production | vpscope-production | 127.0.0.1:${VPSCOPE_PORT} |

Đặt `VPSCOPE_PORT` trong `ENV_FILE` của từng môi trường. Chọn hai cổng khác nhau nếu cùng VPS. Cổng này dùng cho cả ứng dụng và cổng Docker công bố. Ví dụ với `VPSCOPE_PORT=4173` trên staging, truy cập `http://IP_VPS:4173` nếu firewall cho phép. Hạn chế IP nguồn được truy cập. HTTP không mã hóa thông tin đăng nhập và trình duyệt không gửi cookie Secure qua HTTP trên IP công khai. Dùng HTTPS để đăng nhập an toàn.

GHCR có tag theo nhánh và tag riêng cho từng bản build, ví dụ `ghcr.io/chung2310/vpscope:develop-abc12345-25.1`. VPS tải theo digest rồi gắn tag của bản build để dễ nhận diện và giữ đúng phiên bản khi rollback.

## Cấu hình một lần

1. Trên VPS Linux x86-64, cài Docker Engine và Docker Compose v2 có hỗ trợ `up --wait`. Cho tài khoản SSH quyền chạy Docker và ghi vào thư mục triển khai tương ứng.
2. Trong GitHub Actions, tạo các secret `SSH_HOST`, `SSH_KEY` (khóa riêng), `SSH_PORT` (mặc định `22`), `SSH_USER` và `ENV_FILE`. Nhánh `develop` dùng GitHub Environment `staging`, nhánh `production` dùng `production`. Đặt các giá trị riêng trong từng Environment. Secret cấp repository được dùng chung nếu Environment không ghi đè. Khi chuyển từ cấu hình cũ, hãy tạo secret cho production với tên mới trước khi push vào nhánh này.

   Để xác minh máy chủ ngay từ lần kết nối đầu tiên, thêm khóa công khai của các VPS đã đối chiếu vào `deploy/known_hosts` theo định dạng OpenSSH, dùng `[host]:port` nếu cổng khác 22. Khi thiếu tệp này, mỗi runner mới tự chấp nhận khóa lần đầu và chỉ phát hiện thay đổi trong cùng lần chạy.
3. Mỗi secret ENV_FILE chứa nội dung dotenv của riêng VPScope. Ví dụ production:

~~~dotenv
VPSCOPE_PORT=4173
MONGODB_URI=mongodb://mongodb/vpscope
# Tùy chọn khi triển khai. MoMo cần URL HTTPS này để hoạt động.
VPSCOPE_PUBLIC_ORIGIN=https://vpscope.example.com
VPSCOPE_TERMINAL_ORIGINS=https://vpscope.example.com
VPSCOPE_COOKIE_SECURE=true
VPSCOPE_ENCRYPTION_KEY=<khóa-32-byte-dạng-base64>
VPSCOPE_REGISTRATION_TOKEN=<mã-đăng-ký-riêng>
~~~

Đặt `MONGODB_URI` trong `ENV_FILE` theo địa chỉ MongoDB hiện có. Nếu cần, thêm `MONGODB_USER`, `MONGODB_PASSWORD` và `MONGODB_AUTH_SOURCE`. Tên database lấy từ URI trừ khi có `MONGODB_DATABASE`. Compose chỉ chạy ứng dụng trên mạng Docker có sẵn `default_network` của ERP. Với URI trên, MongoDB cần có tên hoặc bí danh `mongodb` trên cùng mạng.

Giữ nguyên `VPSCOPE_ENCRYPTION_KEY` của dữ liệu hiện có và sao lưu khóa. Với môi trường mới, tạo khóa một lần bằng `openssl rand -base64 32`.

4. Trỏ tên miền tới VPS và cấu hình reverse proxy HTTPS tới cổng trong bảng. Khi bỏ qua `VPSCOPE_PUBLIC_ORIGIN`, ứng dụng dùng `Host` và `X-Forwarded-Proto` để kiểm tra nguồn yêu cầu. Cấu hình proxy chỉ nhận tên miền hợp lệ và đặt lại hai header này theo tên miền và giao thức thực tế. Hỗ trợ WebSocket cho terminal và tắt buffering cho luồng sự kiện. Thay tên miền ví dụ trong ENV_FILE bằng tên miền thật.

## Kiểm tra sau triển khai

Pipeline chờ endpoint `/api/v1/health` trả thành công, bao gồm kiểm tra kết nối MongoDB. Thư mục `current` trỏ tới bản vừa triển khai thành công. Khi cập nhật thất bại, pipeline thử chạy lại image và cấu hình của bản thành công trước đó. Việc quay lại image không khôi phục dữ liệu MongoDB.

Trên VPS, xem cổng bằng `docker port vpscope-staging` hoặc `docker port vpscope-production`. Kiểm tra `http://127.0.0.1:<VPSCOPE_PORT>/api/v1/health`. Để đọc log production:

~~~sh
cd /opt/vpscope/production/current
docker compose -p vpscope-production --env-file .env --env-file image.env logs --tail=100 app
~~~
