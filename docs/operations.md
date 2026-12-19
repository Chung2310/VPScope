# Vận hành VPScope

Tài liệu này áp dụng cho một máy VPS chạy VPScope sau Nginx và MongoDB. Hãy giữ API ở `127.0.0.1`; chỉ reverse proxy HTTPS được phép nhận lưu lượng từ Internet.

## Triển khai bằng systemd

1. Cài Node.js theo phiên bản trong `package.json` (`>=22.21.0`) và MongoDB có xác thực.
2. Đặt source code tại `/opt/vpscope`, sau đó chạy `npm ci` và `npm run build`.
3. Tạo `/etc/vpscope/vpscope.env` từ `.env.example`. Điền URI MongoDB, user/password, authentication source và `VPSCOPE_ENCRYPTION_KEY`. Đặt quyền tệp thành `0600`; không commit tệp này vào Git.
4. Tạo user hệ thống riêng tên `vpscope` không có quyền sudo. User này chỉ cần quyền đọc source và ghi log qua journald.
5. Tạo unit file `/etc/systemd/system/vpscope.service`:

   ```ini
   [Unit]
   Description=VPScope API and dashboard
   Wants=network-online.target
   After=network-online.target

   [Service]
   Type=simple
   User=vpscope
   Group=vpscope
   WorkingDirectory=/opt/vpscope
   EnvironmentFile=/etc/vpscope/vpscope.env
   ExecStart=/usr/bin/node /opt/vpscope/dist/server/index.js
   Restart=on-failure
   RestartSec=5
   NoNewPrivileges=true
   PrivateTmp=true
   ProtectHome=true
   ProtectSystem=strict

   [Install]
   WantedBy=multi-user.target
   ```

   Nếu Node.js không nằm ở `/usr/bin/node`, sửa `ExecStart` thành đường dẫn thực tế.

6. Bật dịch vụ:

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now vpscope
   sudo systemctl status vpscope
   journalctl -u vpscope -f
   ```

7. Đặt Nginx nhận HTTPS và chuyển tiếp tới `http://127.0.0.1:4173`. Chuyển các header `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`, đồng thời bật HTTP/1.1 và chuyển tiếp `Upgrade`/`Connection` để terminal WebSocket hoạt động.
8. Trong environment, đặt `VPSCOPE_PUBLIC_ORIGIN=https://<domain-dashboard>` và thêm đúng origin vào `VPSCOPE_TERMINAL_ORIGINS`. Có thể phân cách nhiều origin bằng dấu phẩy. Sau khi sửa environment, chạy `sudo systemctl restart vpscope`.
9. Trước khi mở dashboard công khai, đặt `VPSCOPE_REGISTRATION_TOKEN` thành một chuỗi ngẫu nhiên dài trong environment. Người tạo tài khoản cần nhập mã này ở màn hình đăng ký. Giữ mã như secret và chỉ cấp cho người được phép đăng ký; bỏ trống biến này sẽ mở đăng ký tự do.
10. Đặt `VPSCOPE_ADMIN_EMAILS` thành email tài khoản vận hành, phân cách bằng dấu phẩy, để cấp quyền xem và phân loại hộp thư góp ý. Khởi động lại dịch vụ sau khi đổi biến.

## Kiểm tra sau triển khai

- `curl -fsS http://127.0.0.1:4173/api/v1/health` phải trả HTTP 200 với `status: ok` và `database: ready`.
- Nếu MongoDB không truy cập được, health endpoint trả HTTP 503; xem lỗi khởi động và log bằng `journalctl -u vpscope`.
- Mở dashboard qua HTTPS, tạo tài khoản đầu tiên, đăng xuất rồi đăng nhập lại.
- Thêm một VPS thử nghiệm, xác minh fingerprint SSH, kiểm tra snapshot container/network, thử monitor và xác nhận cảnh báo đến kênh đã cấu hình.
- Xác nhận cổng API `4173` và MongoDB không mở trực tiếp ra Internet. Chỉ mở HTTPS công khai và các cổng SSH cần thiết.

## Sao lưu và khôi phục

VPScope cần cả bản sao lưu MongoDB và bản sao lưu riêng của `VPSCOPE_ENCRYPTION_KEY`. Bản sao lưu MongoDB chứa thông tin xác thực SSH/alert đã mã hóa; thiếu đúng khóa mã hóa thì không thể giải mã sau khi khôi phục. Lưu hai bản sao ở nơi kiểm soát truy cập riêng, mã hóa khi lưu và kiểm tra khả năng khôi phục định kỳ trên một database cô lập.

Lập lịch `mongodump` cho database VPScope theo cơ chế secret của môi trường triển khai. Dùng URI/cấu hình xác thực giống dịch vụ, bật archive và gzip, giới hạn quyền đọc bản sao lưu. Tránh đặt password trực tiếp vào lịch sử shell hoặc trong repository. Khi khôi phục, dùng database cô lập trước; chỉ thay database đang chạy sau khi xác nhận bản sao lưu và khóa mã hóa khớp.

## Cập nhật phiên bản

```sh
cd /opt/vpscope
git pull --ff-only
npm ci
npm run build
sudo systemctl restart vpscope
sudo systemctl status vpscope
curl -fsS http://127.0.0.1:4173/api/v1/health
```

Sao lưu database trước khi cập nhật có thay đổi mô hình dữ liệu. Ứng dụng tạo các index MongoDB cần dùng khi khởi động; kiểm tra log nếu index không được tạo.

## Giới hạn vận hành hiện tại

- Worker SSH và monitor chạy trong cùng tiến trình API; không chạy nhiều replica API vì chưa có cơ chế leader election cho worker.
- Giới hạn đăng nhập và đăng ký hiện lưu trong bộ nhớ của một tiến trình.
- Kiểm tra quota tạo tài nguyên được tuần tự hóa trong một tiến trình API; chưa dùng khóa phân tán cho nhiều replica.
- Cảnh báo lỗi được lưu trong MongoDB và tự gửi lại tối đa 8 lần với backoff; theo dõi log `alert.retry.exhausted` để biết các cảnh báo đã hết lượt thử.
- Gói Free/Developer/Agency/Pro và quota đã có; checkout chưa bật vì chưa có cổng thanh toán. Thành viên workspace chỉ thêm được tài khoản đã đăng ký và có thể dùng một workspace tại một thời điểm.
- Chưa có xác minh email hoặc khôi phục mật khẩu.
