export interface TerminalQuickCommandArgument {
  label: string;
  placeholder?: string;
  type: 'container' | 'network' | 'host' | 'path' | 'mode' | 'owner' | 'pattern' | 'text' | 'domain' | 'port' | 'email' | 'memory' | 'password' | 'slug' | 'os' | 'provider' | 'cert-path' | 'route-profile' | 'toggle' | 'cidrs' | 'client-ip-header';
  defaultValue?: string;
  optional?: boolean;
  secretPrompt?: string;
}

export interface TerminalQuickCommand {
  id: string;
  category: 'Container' | 'Docker' | 'VPS' | 'Mạng' | 'Tệp và thư mục' | 'Cài đặt';
  setupGroup?: 'Docker' | 'Nginx' | 'MongoDB' | 'Redis' | 'Kết nối' | 'SSH';
  shortLabel: string;
  label: string;
  description: string;
  example: string;
  argumentLabel?: string;
  placeholder?: string;
  argumentType?: TerminalQuickCommandArgument['type'];
  defaultValue?: string;
  pathPrefill?: 'current-directory' | 'child-path';
  pathNeedsLeaf?: boolean;
  secondaryArgumentLabel?: string;
  secondaryPlaceholder?: string;
  secondaryArgumentType?: TerminalQuickCommand['argumentType'];
  secondaryDefaultValue?: string;
  secondaryPathPrefill?: 'current-directory' | 'child-path';
  secondaryPathNeedsLeaf?: boolean;
  additionalArguments?: TerminalQuickCommandArgument[];
  confirmTitle?: string;
  confirmMessage?: (argument: string, serverName: string, secondaryArgument: string) => string;
  confirmLabel?: string;
  warning?: string;
  build(argument: string, secondaryArgument?: string, additionalArguments?: string[]): string;
}

export const terminalQuickCommands: TerminalQuickCommand[] = [
  { id: 'containers', category: 'Container', shortLabel: 'Danh sách', label: 'Liệt kê container', description: 'Xem container đang chạy và đã dừng.', example: 'docker ps -a', build: () => 'docker ps -a' },
  { id: 'logs', category: 'Container', shortLabel: 'Xem log', label: 'Xem log container', description: 'In 200 dòng log gần nhất.', example: 'docker logs --tail 200 --timestamps <container>', argumentLabel: 'Tên hoặc ID container', argumentType: 'container', placeholder: 'igen-erp-production', build: (argument) => `docker logs --tail 200 --timestamps ${argument}` },
  { id: 'inspect', category: 'Container', shortLabel: 'Chi tiết', label: 'Xem chi tiết container', description: 'Xem cấu hình và trạng thái đầy đủ.', example: 'docker inspect <container>', argumentLabel: 'Tên hoặc ID container', argumentType: 'container', placeholder: 'igen-erp-production', build: (argument) => `docker inspect ${argument}` },
  { id: 'stats', category: 'Container', shortLabel: 'CPU / RAM', label: 'Tài nguyên container', description: 'Xem CPU và RAM hiện tại của container.', example: 'docker stats --no-stream', build: () => 'docker stats --no-stream' },
  { id: 'start', category: 'Container', shortLabel: 'Khởi chạy', label: 'Khởi chạy container', description: 'Khởi động container đang dừng.', example: 'docker start <container>', argumentLabel: 'Tên hoặc ID container', argumentType: 'container', placeholder: 'igen-erp-production', confirmTitle: 'Khởi chạy container?', confirmMessage: (argument, serverName) => `Khởi chạy ${argument} trên ${serverName}?`, confirmLabel: 'Khởi chạy', build: (argument) => `docker start ${argument}` },
  { id: 'stop', category: 'Container', shortLabel: 'Dừng', label: 'Dừng container', description: 'Dừng container đang chạy.', example: 'docker stop <container>', argumentLabel: 'Tên hoặc ID container', argumentType: 'container', placeholder: 'igen-erp-production', confirmTitle: 'Dừng container?', confirmMessage: (argument, serverName) => `Dừng ${argument} trên ${serverName}? Dịch vụ trong container sẽ tạm ngừng.`, confirmLabel: 'Dừng container', warning: 'Dịch vụ trong container sẽ tạm ngừng.', build: (argument) => `docker stop ${argument}` },
  { id: 'restart', category: 'Container', shortLabel: 'Khởi động lại', label: 'Khởi động lại container', description: 'Khởi động lại container.', example: 'docker restart <container>', argumentLabel: 'Tên hoặc ID container', argumentType: 'container', placeholder: 'igen-erp-production', confirmTitle: 'Khởi động lại container?', confirmMessage: (argument, serverName) => `Khởi động lại ${argument} trên ${serverName}? Dịch vụ có thể gián đoạn trong lúc khởi động lại.`, confirmLabel: 'Khởi động lại', warning: 'Dịch vụ sẽ gián đoạn trong lúc khởi động lại.', build: (argument) => `docker restart ${argument}` },
  { id: 'shell', category: 'Container', shortLabel: 'Mở shell', label: 'Mở shell trong container', description: 'Mở shell bên trong container. Gõ exit để quay lại terminal VPS.', example: 'docker exec -it <container> sh', argumentLabel: 'Tên hoặc ID container', argumentType: 'container', placeholder: 'igen-erp-production', build: (argument) => `docker exec -it ${argument} sh` },
  { id: 'compose', category: 'Docker', shortLabel: 'Compose', label: 'Danh sách Compose', description: 'Xem các Docker Compose project trên VPS.', example: 'docker compose ls --all', build: () => 'docker compose ls --all' },
  { id: 'networks', category: 'Docker', shortLabel: 'Mạng Docker', label: 'Liệt kê mạng Docker', description: 'Xem các mạng Docker trên VPS.', example: 'docker network ls', build: () => 'docker network ls' },
  { id: 'inspect-network', category: 'Docker', shortLabel: 'Chi tiết mạng', label: 'Xem chi tiết mạng Docker', description: 'Xem subnet và các container đang kết nối.', example: 'docker network inspect <network>', argumentLabel: 'Tên hoặc ID mạng', argumentType: 'network', placeholder: 'igen-erp_default', build: (argument) => `docker network inspect ${argument}` },
  { id: 'images', category: 'Docker', shortLabel: 'Images', label: 'Liệt kê Docker image', description: 'Xem image và dung lượng đang lưu trên VPS.', example: 'docker image ls', build: () => 'docker image ls' },
  { id: 'volumes', category: 'Docker', shortLabel: 'Volumes', label: 'Liệt kê Docker volume', description: 'Xem các volume lưu dữ liệu Docker.', example: 'docker volume ls', build: () => 'docker volume ls' },
  { id: 'docker-disk', category: 'Docker', shortLabel: 'Dung lượng', label: 'Dung lượng Docker', description: 'Xem dung lượng image, container và volume.', example: 'docker system df', build: () => 'docker system df' },
  { id: 'docker-events', category: 'Docker', shortLabel: 'Sự kiện', label: 'Theo dõi sự kiện Docker', description: 'Theo dõi sự kiện Docker trực tiếp. Nhấn Ctrl+C để dừng.', example: 'docker events --since 10m', build: () => 'docker events --since 10m' },
  { id: 'disk', category: 'VPS', shortLabel: 'Ổ đĩa', label: 'Dung lượng ổ đĩa', description: 'Xem dung lượng các phân vùng.', example: 'df -h', build: () => 'df -h' },
  { id: 'inodes', category: 'VPS', shortLabel: 'Inode', label: 'Dung lượng inode', description: 'Kiểm tra số inode đã dùng trên các phân vùng.', example: 'df -i', build: () => 'df -i' },
  { id: 'memory', category: 'VPS', shortLabel: 'RAM', label: 'Bộ nhớ RAM', description: 'Xem dung lượng RAM và swap.', example: 'free -h', build: () => 'free -h' },
  { id: 'uptime', category: 'VPS', shortLabel: 'Uptime', label: 'Thời gian hoạt động', description: 'Xem thời gian chạy và tải trung bình của VPS.', example: 'uptime', build: () => 'uptime' },
  { id: 'failed-services', category: 'VPS', shortLabel: 'Service lỗi', label: 'Dịch vụ lỗi', description: 'Liệt kê dịch vụ systemd đang lỗi.', example: 'systemctl --failed --no-pager', build: () => 'systemctl --failed --no-pager' },
  { id: 'system-errors', category: 'VPS', shortLabel: 'Lỗi hệ thống', label: 'Lỗi hệ thống gần đây', description: 'Hiển thị 100 dòng log mức lỗi gần nhất.', example: 'journalctl -p err -n 100 --no-pager', build: () => 'journalctl -p err -n 100 --no-pager' },
  { id: 'top-cpu', category: 'VPS', shortLabel: 'Tiến trình CPU', label: 'Tiến trình dùng CPU', description: 'Liệt kê các tiến trình đang dùng CPU nhiều nhất.', example: 'ps aux --sort=-%cpu | head -15', build: () => 'ps aux --sort=-%cpu | head -15' },
  { id: 'top-memory', category: 'VPS', shortLabel: 'Tiến trình RAM', label: 'Tiến trình dùng RAM', description: 'Liệt kê các tiến trình đang dùng RAM nhiều nhất.', example: 'ps aux --sort=-%mem | head -15', build: () => 'ps aux --sort=-%mem | head -15' },
  { id: 'listening-ports', category: 'Mạng', shortLabel: 'Port đang mở', label: 'Port đang lắng nghe', description: 'Liệt kê TCP/UDP port đang lắng nghe trên VPS.', example: 'ss -tulpn', build: () => 'ss -tulpn' },
  { id: 'addresses', category: 'Mạng', shortLabel: 'Địa chỉ IP', label: 'Địa chỉ IP của VPS', description: 'Xem địa chỉ IP gắn trên các giao diện mạng.', example: 'ip -brief address', build: () => 'ip -brief address' },
  { id: 'routes', category: 'Mạng', shortLabel: 'Định tuyến', label: 'Bảng định tuyến', description: 'Xem các tuyến mạng của VPS.', example: 'ip route', build: () => 'ip route' },
  { id: 'ping', category: 'Mạng', shortLabel: 'Ping host', label: 'Kiểm tra kết nối host', description: 'Gửi 4 gói ping từ VPS tới hostname hoặc IPv4.', example: 'ping -c 4 <host>', argumentLabel: 'Hostname hoặc IPv4', argumentType: 'host', placeholder: 'example.com', build: (argument) => `ping -c 4 ${argument}` },
  { id: 'dns', category: 'Mạng', shortLabel: 'Tra DNS', label: 'Tra cứu DNS', description: 'Tra địa chỉ DNS của hostname từ VPS.', example: 'getent hosts <host>', argumentLabel: 'Hostname', argumentType: 'host', placeholder: 'example.com', build: (argument) => `getent hosts ${argument}` },
  { id: 'list-files', category: 'Tệp và thư mục', shortLabel: 'Liệt kê', label: 'Liệt kê thư mục', description: 'Xem file ẩn, quyền truy cập và dung lượng trong thư mục.', example: 'ls -lah -- <đường dẫn>', argumentLabel: 'Đường dẫn thư mục', argumentType: 'path', pathPrefill: 'current-directory', placeholder: '/var/www', build: (argument) => `ls -lah -- ${quoteShellArgument(argument)}` },
  { id: 'go-parent', category: 'Tệp và thư mục', shortLabel: 'Thư mục cha', label: 'Quay lại thư mục cha', description: 'Chuyển terminal lên thư mục cha của vị trí hiện tại.', example: 'cd ..', build: () => 'cd ..' },
  { id: 'go-path', category: 'Tệp và thư mục', shortLabel: 'Đi đến đường dẫn', label: 'Di chuyển đến đường dẫn', description: 'Chuyển terminal tới thư mục đã nhập. Dùng đường dẫn tuyệt đối hoặc tương đối.', example: 'cd -- <đường dẫn>', argumentLabel: 'Đường dẫn thư mục', argumentType: 'path', pathPrefill: 'current-directory', placeholder: '/var/www/app', build: (argument) => `cd -- ${quoteShellPath(argument)}` },
  { id: 'create-folder', category: 'Tệp và thư mục', shortLabel: 'Tạo thư mục', label: 'Tạo thư mục', description: 'Tạo thư mục cùng các thư mục cha nếu chưa có.', example: 'mkdir -p -- <đường dẫn>', argumentLabel: 'Đường dẫn thư mục mới', argumentType: 'path', pathPrefill: 'child-path', pathNeedsLeaf: true, placeholder: '/var/www/app/uploads', build: (argument) => `mkdir -p -- ${quoteShellArgument(argument)}` },
  { id: 'create-file', category: 'Tệp và thư mục', shortLabel: 'Tạo file', label: 'Tạo file trống', description: 'Tạo file mới hoặc cập nhật thời gian sửa đổi của file đã có.', example: 'touch -- <đường dẫn>', argumentLabel: 'Đường dẫn file', argumentType: 'path', pathPrefill: 'child-path', pathNeedsLeaf: true, placeholder: '/var/www/app/notes.txt', build: (argument) => `touch -- ${quoteShellArgument(argument)}` },
  { id: 'edit-file', category: 'Tệp và thư mục', shortLabel: 'Sửa file', label: 'Mở file để chỉnh sửa', description: 'Mở bằng Nano hoặc vi nếu Nano chưa được cài. Nano: lưu bằng Ctrl+O, Enter; thoát bằng Ctrl+X.', example: 'nano -- <đường dẫn>', argumentLabel: 'Đường dẫn file', argumentType: 'path', pathPrefill: 'child-path', pathNeedsLeaf: true, placeholder: '/var/www/app/config.yml', build: (argument) => {
    const path = quoteShellArgument(argument);
    return `if command -v nano >/dev/null 2>&1; then nano -- ${path}; elif command -v vi >/dev/null 2>&1; then vi -- ${path}; else printf '%s\\n' 'Không tìm thấy nano hoặc vi trên VPS.'; fi`;
  } },
  { id: 'view-file', category: 'Tệp và thư mục', shortLabel: 'Xem file', label: 'Xem nội dung file', description: 'Hiển thị 200 dòng đầu của file trong terminal.', example: 'sed -n \'1,200p\' -- <đường dẫn>', argumentLabel: 'Đường dẫn file', argumentType: 'path', pathPrefill: 'child-path', pathNeedsLeaf: true, placeholder: '/var/www/app/README.md', build: (argument) => `sed -n '1,200p' -- ${quoteShellArgument(argument)}` },
  { id: 'delete-file', category: 'Tệp và thư mục', shortLabel: 'Xóa file', label: 'Xóa file', description: 'Xóa một file trên VPS. Không xóa thư mục.', example: 'rm -f -- <đường dẫn>', argumentLabel: 'Đường dẫn file cần xóa', argumentType: 'path', pathPrefill: 'child-path', pathNeedsLeaf: true, placeholder: '/var/www/app/old.txt', confirmTitle: 'Xóa file trên VPS?', confirmMessage: (argument, serverName) => `Xóa file “${argument}” trên ${serverName}? Thao tác này không thể hoàn tác.`, confirmLabel: 'Xóa file', warning: 'File sẽ bị xóa ngay khỏi VPS và không thể khôi phục bằng VPScope.', build: (argument) => `rm -f -- ${quoteShellArgument(argument)}` },
  { id: 'copy-path', category: 'Tệp và thư mục', shortLabel: 'Sao chép', label: 'Sao chép file hoặc thư mục', description: 'Sao chép file hoặc cả thư mục. Nếu đích đã tồn tại, terminal sẽ hỏi trước khi ghi đè.', example: 'cp -ai -- <nguồn> <đích>', argumentLabel: 'Đường dẫn nguồn', argumentType: 'path', pathPrefill: 'child-path', pathNeedsLeaf: true, placeholder: '/var/www/app/file.txt', secondaryArgumentLabel: 'Đường dẫn đích', secondaryArgumentType: 'path', secondaryPathPrefill: 'child-path', secondaryPathNeedsLeaf: true, secondaryPlaceholder: '/var/www/backup/file.txt', build: (source, destination = '') => `cp -ai -- ${quoteShellPath(source)} ${quoteShellPath(destination)}` },
  { id: 'move-path', category: 'Tệp và thư mục', shortLabel: 'Di chuyển', label: 'Di chuyển hoặc đổi tên', description: 'Di chuyển hoặc đổi tên file/thư mục. Terminal sẽ hỏi trước khi ghi đè đích.', example: 'mv -i -- <nguồn> <đích>', argumentLabel: 'Đường dẫn nguồn', argumentType: 'path', pathPrefill: 'child-path', pathNeedsLeaf: true, placeholder: '/var/www/app/old-name.txt', secondaryArgumentLabel: 'Đường dẫn đích', secondaryArgumentType: 'path', secondaryPathPrefill: 'child-path', secondaryPathNeedsLeaf: true, secondaryPlaceholder: '/var/www/app/new-name.txt', confirmTitle: 'Di chuyển file hoặc thư mục?', confirmMessage: (source, serverName, destination) => `Di chuyển “${source}” tới “${destination}” trên ${serverName}?`, confirmLabel: 'Di chuyển', build: (source, destination = '') => `mv -i -- ${quoteShellPath(source)} ${quoteShellPath(destination)}` },
  { id: 'find-files', category: 'Tệp và thư mục', shortLabel: 'Tìm file', label: 'Tìm file theo tên', description: 'Tìm tối đa 200 file theo tên hoặc mẫu như *.log trong thư mục hiện tại.', example: 'find <thư mục> -type f -iname <mẫu> -print | head -200', argumentLabel: 'Thư mục tìm kiếm', argumentType: 'path', pathPrefill: 'current-directory', placeholder: '/var/www/app', secondaryArgumentLabel: 'Tên hoặc mẫu file', secondaryArgumentType: 'pattern', secondaryPlaceholder: '*.log', build: (directory, pattern = '') => `find ${quoteShellPath(directory)} -type f -iname ${quoteShellArgument(pattern)} -print | head -200` },
  { id: 'search-content', category: 'Tệp và thư mục', shortLabel: 'Tìm nội dung', label: 'Tìm nội dung trong file', description: 'Tìm văn bản trong thư mục, bỏ qua .git và node_modules; hiển thị tối đa 200 kết quả.', example: 'grep -Rni --exclude-dir=.git --exclude-dir=node_modules -- <nội dung> <thư mục> | head -200', argumentLabel: 'Nội dung cần tìm', argumentType: 'text', placeholder: 'DATABASE_URL', secondaryArgumentLabel: 'Thư mục tìm kiếm', secondaryArgumentType: 'path', secondaryPathPrefill: 'current-directory', secondaryPlaceholder: '/var/www/app', build: (query, directory = '') => `grep -Rni --exclude-dir=.git --exclude-dir=node_modules -- ${quoteShellArgument(query)} ${quoteShellPath(directory)} | head -200` },
  { id: 'tail-file', category: 'Tệp và thư mục', shortLabel: 'Theo dõi log', label: 'Theo dõi file trực tiếp', description: 'Hiển thị 100 dòng cuối và tiếp tục theo dõi. Nhấn Ctrl+C để dừng.', example: 'tail -n 100 -f -- <file>', argumentLabel: 'Đường dẫn file', argumentType: 'path', pathPrefill: 'child-path', pathNeedsLeaf: true, placeholder: '/var/log/syslog', build: (argument) => `tail -n 100 -f -- ${quoteShellPath(argument)}` },
  { id: 'directory-size', category: 'Tệp và thư mục', shortLabel: 'Dung lượng', label: 'Xem dung lượng thư mục', description: 'Xem tổng dung lượng file hoặc thư mục.', example: 'du -sh -- <đường dẫn>', argumentLabel: 'Đường dẫn file hoặc thư mục', argumentType: 'path', pathPrefill: 'current-directory', placeholder: '/var/www/app', build: (argument) => `du -sh -- ${quoteShellPath(argument)}` },
  { id: 'chmod-path', category: 'Tệp và thư mục', shortLabel: 'Đổi quyền', label: 'Đổi quyền truy cập', description: 'Đổi quyền theo dạng số, ví dụ 644 cho file hoặc 755 cho thư mục. Không áp dụng đệ quy.', example: 'chmod <644|755> -- <đường dẫn>', argumentLabel: 'Quyền dạng số (ví dụ 644, 755)', argumentType: 'mode', placeholder: '644', secondaryArgumentLabel: 'Đường dẫn file hoặc thư mục', secondaryArgumentType: 'path', secondaryPathPrefill: 'current-directory', secondaryPlaceholder: '/var/www/app/file.txt', confirmTitle: 'Đổi quyền truy cập?', confirmMessage: (_mode, serverName, path) => `Đổi quyền cho “${path}” trên ${serverName}?`, confirmLabel: 'Đổi quyền', build: (mode, path = '') => `chmod ${mode} -- ${quoteShellPath(path)}` },
  { id: 'chown-path', category: 'Tệp và thư mục', shortLabel: 'Đổi chủ sở hữu', label: 'Đổi chủ sở hữu', description: 'Đổi chủ sở hữu file hoặc thư mục, không áp dụng đệ quy. Có thể cần quyền quản trị VPS.', example: 'chown <user[:group]> -- <đường dẫn>', argumentLabel: 'Người dùng hoặc user:group', argumentType: 'owner', placeholder: 'www-data:www-data', secondaryArgumentLabel: 'Đường dẫn file hoặc thư mục', secondaryArgumentType: 'path', secondaryPathPrefill: 'current-directory', secondaryPlaceholder: '/var/www/app/file.txt', confirmTitle: 'Đổi chủ sở hữu?', confirmMessage: (owner, serverName, path) => `Đổi chủ sở hữu của “${path}” thành ${owner} trên ${serverName}?`, confirmLabel: 'Đổi chủ sở hữu', build: (owner, path = '') => `chown ${owner} -- ${quoteShellPath(path)}` },
];

export const terminalCommandCategories: string[] = ['Docker & Container', 'VPS', 'Mạng', 'Tệp và thư mục'];

export function commandsForCategory(category: string): TerminalQuickCommand[] {
  if (category === 'Docker & Container') {
    return terminalQuickCommands.filter((command) => command.category === 'Container' || command.category === 'Docker');
  }
  return terminalQuickCommands.filter((command) => command.category === category);
}

export const setupCommands: TerminalQuickCommand[] = [
  {
    id: 'setup-docker', category: 'Cài đặt', setupGroup: 'Docker', shortLabel: 'Cài Docker', label: 'Cài Docker Engine và Compose',
    description: 'Chọn hệ điều hành và nhà cung cấp VPS trong popup để tạo lệnh cài Docker Engine và Compose phù hợp.',
    example: 'Chọn Ubuntu/Debian + Vietnix/khác → cài Engine + Compose → kiểm tra dịch vụ.',
    additionalArguments: [
      { label: 'Hệ điều hành', type: 'os', defaultValue: 'ubuntu' },
      { label: 'Nhà cung cấp VPS', type: 'provider', defaultValue: 'other' },
    ],
    warning: 'Vietnix chỉ áp dụng với Ubuntu và sẽ chuyển mirror APT sang Ubuntu Archive. Nếu VPS đã có docker.io hoặc containerd, hãy xử lý xung đột trước khi cài.',
    confirmTitle: 'Cài Docker trên VPS?',
    confirmMessage: (_argument, serverName) => `Cài Docker Engine và Compose trên ${serverName} theo hệ điều hành và nhà cung cấp đã chọn?`,
    confirmLabel: 'Cài Docker',
    build: (_argument, _secondaryArgument, additionalArguments = []) => buildDockerInstallCommand(additionalArguments[0] === 'debian' ? 'debian' : 'ubuntu', additionalArguments[1] === 'vietnix' ? 'vietnix' : 'other'),
  },
  {
    id: 'setup-nginx', category: 'Cài đặt', setupGroup: 'Nginx', shortLabel: 'Cài Nginx', label: 'Cài và bật Nginx',
    description: 'Cài Nginx, bật dịch vụ và dùng thư mục /etc/nginx/conf.d/ để lưu cấu hình domain.',
    example: 'sudo apt update && sudo apt install nginx -y && sudo systemctl enable --now nginx',
    confirmTitle: 'Cài Nginx trên VPS?', confirmMessage: (_argument, serverName) => `Cài và bật dịch vụ Nginx trên ${serverName}?`, confirmLabel: 'Cài Nginx',
    build: () => 'sudo apt update && sudo apt install nginx -y && sudo systemctl enable --now nginx',
  },
  {
    id: 'setup-nginx-test', category: 'Cài đặt', setupGroup: 'Nginx', shortLabel: 'Kiểm tra Nginx', label: 'Kiểm tra cấu hình Nginx',
    description: 'Kiểm tra cú pháp và cấu hình Nginx trước khi áp dụng thay đổi.',
    example: 'sudo nginx -t',
    build: () => 'sudo nginx -t',
  },
  {
    id: 'setup-nginx-reload', category: 'Cài đặt', setupGroup: 'Nginx', shortLabel: 'Reload Nginx', label: 'Tải lại cấu hình Nginx',
    description: 'Áp dụng cấu hình mới mà không dừng dịch vụ Nginx.',
    example: 'sudo systemctl reload nginx',
    confirmTitle: 'Tải lại Nginx?', confirmMessage: (_argument, serverName) => `Tải lại cấu hình Nginx trên ${serverName}?`, confirmLabel: 'Reload Nginx',
    build: () => 'sudo systemctl reload nginx',
  },
  {
    id: 'setup-certbot', category: 'Cài đặt', setupGroup: 'Nginx', shortLabel: 'Cài Certbot', label: 'Cài Certbot cho Nginx',
    description: 'Cài Certbot và plugin Nginx để cấp và gia hạn chứng chỉ SSL.',
    example: 'sudo apt install certbot python3-certbot-nginx -y',
    confirmTitle: 'Cài Certbot?', confirmMessage: (_argument, serverName) => `Cài Certbot và plugin Nginx trên ${serverName}?`, confirmLabel: 'Cài Certbot',
    build: () => 'sudo apt update && sudo apt install certbot python3-certbot-nginx -y',
  },
  {
    id: 'setup-nginx-ssl', category: 'Cài đặt', setupGroup: 'Nginx', shortLabel: 'Tạo SSL', label: 'Cấp SSL cho domain',
    description: 'Dùng Certbot cấu hình HTTPS cho site Nginx. Certbot tạo fullchain.pem và privkey.pem trong /etc/letsencrypt/live/<domain>/.',
    example: 'sudo certbot --nginx -d <domain> -m <email> --agree-tos --redirect',
    argumentLabel: 'Domain', argumentType: 'domain', placeholder: 'app.example.com',
    secondaryArgumentLabel: 'Email nhận thông báo Certbot', secondaryArgumentType: 'email', secondaryDefaultValue: 'chunga00d@example.com', secondaryPlaceholder: 'chunga00d@example.com',
    warning: 'Domain cần trỏ DNS về VPS và cổng 80/443 phải truy cập được từ Internet. Nên tạo cấu hình HTTP trong /etc/nginx/conf.d/ trước khi cấp SSL.',
    confirmTitle: 'Cấp chứng chỉ SSL?', confirmMessage: (domain, serverName) => `Cấp SSL và chuyển hướng HTTPS cho ${domain} trên ${serverName}?`, confirmLabel: 'Cấp SSL',
    build: (domain, email = '') => `sudo certbot --nginx --non-interactive --agree-tos --redirect -d ${domain} -m ${quoteShellArgument(email)}`,
  },
  {
    id: 'setup-ssh-key', category: 'Cài đặt', setupGroup: 'SSH', shortLabel: 'Tạo SSH key', label: 'Tạo SSH key Ed25519',
    description: 'Tạo cặp khóa Ed25519 trong ~/.ssh và hiển thị khóa công khai để sao chép. Khóa riêng tư vẫn nằm trên VPS.',
    example: 'ssh-keygen -t ed25519 -C "<email>"',
    argumentLabel: 'Email ghi chú vào key', argumentType: 'email', defaultValue: 'chunga00d@example.com', placeholder: 'chunga00d@example.com',
    confirmTitle: 'Tạo SSH key trên VPS?', confirmMessage: (_email, serverName) => `Tạo SSH key Ed25519 trong tài khoản đang đăng nhập trên ${serverName}?`, confirmLabel: 'Tạo SSH key',
    warning: 'Nếu ~/.ssh/id_ed25519 đã tồn tại, ssh-keygen sẽ hỏi trước khi ghi đè. Hãy giữ khóa riêng tư trên VPS và chỉ sao chép khóa .pub.',
    build: (email) => `mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh" && ssh-keygen -t ed25519 -C ${quoteShellArgument(email)} -f "$HOME/.ssh/id_ed25519" && printf '\\nKhóa công khai để sao chép:\\n' && cat "$HOME/.ssh/id_ed25519.pub"`,
  },
  {
    id: 'setup-mongodb', category: 'Cài đặt', setupGroup: 'MongoDB', shortLabel: 'Cài MongoDB', label: 'Tạo MongoDB bằng Compose',
    description: 'Tạo database/mongodb/docker-compose.yml, .env, data và keyFile; nhập mật khẩu root, tạo MongoDB 4.4 replica set rồi khởi chạy riêng service này.',
    example: 'database/mongodb/docker-compose.yml · database/mongodb/.env',
    argumentLabel: 'Thư mục chứa folder database', argumentType: 'path', pathPrefill: 'current-directory', placeholder: '/home/ubuntu',
    secondaryArgumentLabel: 'Giới hạn RAM cho MongoDB', secondaryArgumentType: 'memory', secondaryDefaultValue: '1g', secondaryPlaceholder: '1g',
    additionalArguments: [
      { label: 'Mật khẩu root MongoDB', type: 'password', placeholder: '12–128 ký tự; chữ, số và ._!@#%^&*+=-', secretPrompt: 'Nhập mật khẩu root MongoDB (không hiển thị): ' },
      { label: 'Mạng Docker nội bộ', type: 'network', defaultValue: 'default_network' },
    ],
    warning: 'Mật khẩu được nhập kín qua phiên SSH và lưu trong database/mongodb/.env. Mặc định dùng default_network; hãy chọn cùng mạng cho Redis và ứng dụng cần kết nối. Mạng chưa có sẽ được tạo. Cấu hình hoặc container trùng tên sẽ làm thao tác dừng để tránh ghi đè.',
    confirmTitle: 'Tạo MongoDB bằng Compose?', confirmMessage: (_path, serverName) => `Tạo cấu hình và khởi chạy MongoDB riêng trong database/mongodb trên ${serverName}?`, confirmLabel: 'Tạo MongoDB',
    build: (parentDirectory, memoryLimit = '1g', additionalArguments = []) => buildMongoComposeCommand(parentDirectory, memoryLimit, additionalArguments),
  },
  {
    id: 'setup-redis', category: 'Cài đặt', setupGroup: 'Redis', shortLabel: 'Cài Redis', label: 'Tạo Redis bằng Compose',
    description: 'Tạo database/redis/docker-compose.yml, .env và data; nhập mật khẩu Redis rồi khởi chạy riêng service Redis 7.',
    example: 'database/redis/docker-compose.yml · database/redis/.env',
    argumentLabel: 'Thư mục chứa folder database', argumentType: 'path', pathPrefill: 'current-directory', placeholder: '/home/ubuntu',
    additionalArguments: [
      { label: 'Mật khẩu Redis', type: 'password', placeholder: '12–128 ký tự; chữ, số và ._!@#%^&*+=-', secretPrompt: 'Nhập mật khẩu Redis (không hiển thị): ' },
      { label: 'Mạng Docker nội bộ', type: 'network', defaultValue: 'default_network' },
    ],
    warning: 'Mật khẩu được nhập kín qua phiên SSH và lưu trong database/redis/.env. Mặc định dùng default_network; hãy chọn cùng mạng cho MongoDB và ứng dụng cần kết nối. Mạng chưa có sẽ được tạo. Cấu hình hoặc container trùng tên sẽ làm thao tác dừng để tránh ghi đè.',
    confirmTitle: 'Tạo Redis bằng Compose?', confirmMessage: (_path, serverName) => `Tạo cấu hình và khởi chạy Redis riêng trong database/redis trên ${serverName}?`, confirmLabel: 'Tạo Redis',
    build: (parentDirectory, _unused, additionalArguments = []) => buildRedisComposeCommand(parentDirectory, additionalArguments),
  },
  {
    id: 'setup-nginx-project', category: 'Cài đặt', setupGroup: 'Nginx', shortLabel: 'Cấu hình dự án', label: 'Tạo cấu hình Nginx cho dự án',
    description: 'Tạo cấu hình HTTPS theo mẫu iGen ERP hoặc proxy cơ bản; có tùy chọn HSTS và địa chỉ IP khách qua CDN/proxy.',
    example: '/etc/nginx/conf.d/staging-erp.conf → chọn mẫu + domain + upstream + SSL → nginx -t → restart',
    argumentLabel: 'Tên file cấu hình (không gồm .conf)', argumentType: 'slug', defaultValue: 'staging-erp', placeholder: 'staging-erp',
    secondaryArgumentLabel: 'Domain phục vụ', secondaryArgumentType: 'domain', secondaryPlaceholder: 'staging-erp.example.com',
    additionalArguments: [
      { label: 'Mẫu route', type: 'route-profile', defaultValue: 'igen-erp' },
      { label: 'Upstream host', type: 'host', defaultValue: '127.0.0.1', placeholder: '127.0.0.1' },
      { label: 'Cổng ứng dụng', type: 'port', defaultValue: '3000', placeholder: '3000' },
      { label: 'Đường dẫn fullchain.pem trên VPS', type: 'cert-path', placeholder: '/etc/letsencrypt/live/staging-erp.example.com/fullchain.pem' },
      { label: 'Đường dẫn privkey.pem trên VPS', type: 'cert-path', placeholder: '/etc/letsencrypt/live/staging-erp.example.com/privkey.pem' },
      { label: 'Kích thước request tối đa', type: 'memory', defaultValue: '300m', placeholder: '300m' },
      { label: 'Bật HSTS', type: 'toggle', defaultValue: 'yes' },
      { label: 'Áp dụng HSTS cho subdomain', type: 'toggle', defaultValue: 'no' },
      { label: 'Đăng ký preload HSTS', type: 'toggle', defaultValue: 'no' },
      { label: 'VPS đứng sau CDN/proxy', type: 'toggle', defaultValue: 'no' },
      { label: 'Header địa chỉ IP do proxy gửi', type: 'client-ip-header', defaultValue: 'x-forwarded-for' },
      { label: 'CIDR của proxy được tin cậy', type: 'cidrs', optional: true, placeholder: 'Ví dụ: 203.0.113.0/24, 2001:db8::/32' },
    ],
    warning: 'Nhập đúng đường dẫn hai file SSL trên VPS. Chỉ khai báo CIDR của CDN/proxy bạn tin cậy. Bật HSTS cho subdomain hoặc preload khi toàn bộ subdomain đã hỗ trợ HTTPS.',
    confirmTitle: 'Tạo cấu hình Nginx?', confirmMessage: (fileName, serverName, domain) => `Tạo /etc/nginx/conf.d/${fileName}.conf cho ${domain} trên ${serverName}, kiểm tra cấu hình và chỉ restart khi hợp lệ?`, confirmLabel: 'Tạo và kiểm tra',
    build: (fileName, domain = '', additionalArguments = []) => buildProjectNginxCommand(fileName, domain, additionalArguments),
  },
  {
    id: 'setup-nginx-proxy', category: 'Cài đặt', setupGroup: 'Nginx', shortLabel: 'Proxy nhanh', label: 'Tạo cấu hình proxy cơ bản',
    description: 'Tạo cấu hình reverse proxy HTTP trong /etc/nginx/conf.d/ cho domain trỏ tới ứng dụng trên localhost VPS, kiểm tra rồi reload Nginx.',
    example: 'sudo tee /etc/nginx/conf.d/<domain>.conf … proxy_pass http://127.0.0.1:<cổng> …',
    argumentLabel: 'Domain', argumentType: 'domain', placeholder: 'app.example.com',
    secondaryArgumentLabel: 'Cổng ứng dụng trên VPS', secondaryArgumentType: 'port', secondaryDefaultValue: '3000',
    confirmTitle: 'Tạo cấu hình Nginx?', confirmMessage: (domain, serverName, port) => `Tạo site ${domain} trỏ tới localhost:${port} trên ${serverName}? Nếu file cấu hình đã tồn tại, lệnh sẽ dừng và không ghi đè.`, confirmLabel: 'Tạo cấu hình',
    build: (domain, port = '3000') => [
      '(',
      'set -e',
      `if sudo test -e '/etc/nginx/conf.d/${domain}.conf'; then`,
      `  printf '%s\\n' 'Đã có cấu hình cho ${domain}; dừng để tránh ghi đè.' >&2`,
      '  exit 1',
      'fi',
      `sudo tee '/etc/nginx/conf.d/${domain}.conf' >/dev/null <<'VPSCOPE_NGINX'`,
      'server {',
      '    listen 80;',
      '    listen [::]:80;',
      `    server_name ${domain};`,
      '    location / {',
      `        proxy_pass http://127.0.0.1:${port};`,
      '        proxy_http_version 1.1;',
      '        proxy_set_header Host $host;',
      '        proxy_set_header X-Real-IP $remote_addr;',
      '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
      '        proxy_set_header X-Forwarded-Proto $scheme;',
      '        proxy_set_header Upgrade $http_upgrade;',
      '        proxy_set_header Connection "upgrade";',
      '    }',
      '}',
      'VPSCOPE_NGINX',
      'sudo nginx -t',
      'sudo systemctl reload nginx',
      ')',
    ].join('\n'),
  },
  {
    id: 'setup-connect-app', category: 'Cài đặt', setupGroup: 'Kết nối', shortLabel: 'Kết nối app', label: 'Nối container ứng dụng vào mạng dữ liệu',
    description: 'Gắn container ứng dụng vào cùng mạng Docker với MongoDB/Redis để ứng dụng kết nối bằng tên container.',
    example: 'sudo docker network connect <mạng> <container ứng dụng>',
    argumentLabel: 'Tên hoặc ID container ứng dụng', argumentType: 'container', placeholder: 'my-app',
    secondaryArgumentLabel: 'Tên mạng Docker', secondaryArgumentType: 'network', secondaryDefaultValue: 'default_network', secondaryPlaceholder: 'default_network',
    confirmTitle: 'Kết nối container vào mạng riêng?', confirmMessage: (container, serverName, network) => `Kết nối ${container} vào mạng ${network} trên ${serverName}?`, confirmLabel: 'Kết nối',
    build: (container, network = 'default_network') => `sudo docker network inspect ${network} >/dev/null 2>&1 || sudo docker network create ${network}\nsudo docker network connect ${network} ${container}`,
  },
];

export const setupCommandGroups: TerminalQuickCommand['setupGroup'][] = ['Docker', 'Nginx', 'MongoDB', 'Redis', 'Kết nối', 'SSH'];

function buildMongoComposeCommand(parentDirectory: string, memoryLimit: string, additionalArguments: string[]): string {
  const networkName = additionalArguments[1]?.trim() || 'default_network';
  return [
    '(',
    'set -e',
    `SERVICE_DIR=${quoteShellPath(parentDirectory)}/database/mongodb`,
    'if [ -e "$SERVICE_DIR/docker-compose.yml" ] || [ -e "$SERVICE_DIR/.env" ]; then',
    '  printf \'%s\\n\' \'Đã có file Compose hoặc .env trong database/mongodb; dừng để tránh ghi đè.\' >&2',
    '  exit 1',
    'fi',
    'if sudo docker container inspect mongodb >/dev/null 2>&1; then printf \'%s\\n\' \'Container mongodb đã tồn tại; dừng để tránh thay thế dữ liệu.\' >&2; exit 1; fi',
    'if ! command -v openssl >/dev/null 2>&1; then printf \'%s\\n\' \'Cần cài openssl trước khi tạo keyFile MongoDB.\' >&2; exit 1; fi',
    'mkdir -p "$SERVICE_DIR/data"',
    'if [ ! -s "$SERVICE_DIR/mongodb.key" ]; then openssl rand -base64 756 | tr -d \'\\n\' > "$SERVICE_DIR/mongodb.key"; fi',
    'sudo chown 999:999 "$SERVICE_DIR/mongodb.key"',
    'sudo chmod 400 "$SERVICE_DIR/mongodb.key"',
    'printf \'\\n%s%s\' \'Nhập mật khẩu root MongoDB \' \'(không hiển thị): \'',
    'stty -echo',
    'if ! IFS= read -r MONGO_ROOT_PASS; then stty echo; exit 1; fi',
    'stty echo',
    'printf \'\\n\'',
    'case "$MONGO_ROOT_PASS" in *[!A-Za-z0-9._!@#%^&*+=-]*|\'\') printf \'%s\\n\' \'Mật khẩu chỉ dùng chữ, số và ._!@#%^&*+=-; không dùng dấu cách, dấu nháy, $, hoặc ký tự xuống dòng.\' >&2; exit 1 ;; esac',
    'if [ "${#MONGO_ROOT_PASS}" -lt 12 ] || [ "${#MONGO_ROOT_PASS}" -gt 128 ]; then printf \'%s\\n\' \'Mật khẩu cần dài từ 12 đến 128 ký tự.\' >&2; exit 1; fi',
    '(umask 077; {',
    '  printf \'MONGO_ROOT_USER=admin\\n\'',
    '  printf \'MONGO_ROOT_PASS=%s\\n\' "$MONGO_ROOT_PASS"',
    `  printf 'MONGO_MEM_LIMIT=%s\\n' '${memoryLimit}'`,
    '} > "$SERVICE_DIR/.env")',
    'unset MONGO_ROOT_PASS',
    'cat > "$SERVICE_DIR/docker-compose.yml" <<\'VPSCOPE_MONGO_COMPOSE\'',
    'services:',
    '  mongodb:',
    '    image: mongo:4.4',
    '    container_name: mongodb',
    '    restart: always',
    '    environment:',
    '      MONGO_INITDB_ROOT_USERNAME: ${MONGO_ROOT_USER}',
    '      MONGO_INITDB_ROOT_PASSWORD: ${MONGO_ROOT_PASS}',
    '    volumes:',
    '      - ./data:/data/db',
    '      - ./mongodb.key:/data/configdb/mongodb.key',
    '    ports:',
    '      - "127.0.0.1:27017:27017"',
    '    deploy:',
    '      resources:',
    '        limits:',
    '          memory: ${MONGO_MEM_LIMIT}',
    '    command: >',
    '      mongod --replSet rs0',
    '      --bind_ip_all',
    '      --keyFile /data/configdb/mongodb.key',
    '      --wiredTigerCacheSizeGB 0.5',
    '    networks:',
    '      - default_network',
    'networks:',
    '  default_network:',
    '    external: true',
    `    name: ${networkName}`,
    'VPSCOPE_MONGO_COMPOSE',
    `sudo docker network inspect ${quoteShellArgument(networkName)} >/dev/null 2>&1 || sudo docker network create ${quoteShellArgument(networkName)}`,
    'sudo docker compose --project-directory "$SERVICE_DIR" -f "$SERVICE_DIR/docker-compose.yml" up -d',
    'printf \'\\n%s\\n\' "MongoDB đã chạy. Cấu hình: $SERVICE_DIR"',
    'printf \'MONGO_ROOT_USER=admin\\nMật khẩu nằm trong file .env của MongoDB.\\n\'',
    ')',
  ].join('\n');
}

function buildRedisComposeCommand(parentDirectory: string, additionalArguments: string[]): string {
  const networkName = additionalArguments[1]?.trim() || 'default_network';
  return [
    '(',
    'set -e',
    `SERVICE_DIR=${quoteShellPath(parentDirectory)}/database/redis`,
    'if [ -e "$SERVICE_DIR/docker-compose.yml" ] || [ -e "$SERVICE_DIR/.env" ]; then',
    '  printf \'%s\\n\' \'Đã có file Compose hoặc .env trong database/redis; dừng để tránh ghi đè.\' >&2',
    '  exit 1',
    'fi',
    'if sudo docker container inspect redis >/dev/null 2>&1; then printf \'%s\\n\' \'Container redis đã tồn tại; dừng để tránh thay thế dữ liệu.\' >&2; exit 1; fi',
    'mkdir -p "$SERVICE_DIR/data"',
    'printf \'\\n%s%s\' \'Nhập mật khẩu Redis \' \'(không hiển thị): \'',
    'stty -echo',
    'if ! IFS= read -r REDIS_PASS; then stty echo; exit 1; fi',
    'stty echo',
    'printf \'\\n\'',
    'case "$REDIS_PASS" in *[!A-Za-z0-9._!@#%^&*+=-]*|\'\') printf \'%s\\n\' \'Mật khẩu chỉ dùng chữ, số và ._!@#%^&*+=-; không dùng dấu cách, dấu nháy, $, hoặc ký tự xuống dòng.\' >&2; exit 1 ;; esac',
    'if [ "${#REDIS_PASS}" -lt 12 ] || [ "${#REDIS_PASS}" -gt 128 ]; then printf \'%s\\n\' \'Mật khẩu cần dài từ 12 đến 128 ký tự.\' >&2; exit 1; fi',
    '(umask 077; printf \'REDIS_PASS=%s\\n\' "$REDIS_PASS" > "$SERVICE_DIR/.env")',
    'unset REDIS_PASS',
    'cat > "$SERVICE_DIR/docker-compose.yml" <<\'VPSCOPE_REDIS_COMPOSE\'',
    'services:',
    '  redis:',
    '    image: redis:7.0-alpine',
    '    container_name: redis',
    '    restart: always',
    '    ports:',
    '      - "127.0.0.1:6379:6379"',
    '    volumes:',
    '      - ./data:/data',
    '    command: redis-server --appendonly yes --requirepass ${REDIS_PASS}',
    '    networks:',
    '      - default_network',
    'networks:',
    '  default_network:',
    '    external: true',
    `    name: ${networkName}`,
    'VPSCOPE_REDIS_COMPOSE',
    `sudo docker network inspect ${quoteShellArgument(networkName)} >/dev/null 2>&1 || sudo docker network create ${quoteShellArgument(networkName)}`,
    'sudo docker compose --project-directory "$SERVICE_DIR" -f "$SERVICE_DIR/docker-compose.yml" up -d',
    'printf \'\\n%s\\n\' "Redis đã chạy. Cấu hình: $SERVICE_DIR"',
    'printf \'Mật khẩu nằm trong file .env của Redis.\\n\'',
    ')',
  ].join('\n');
}

function buildProjectNginxCommand(fileName: string, domain: string, additionalArguments: string[]): string {
  const routeProfile = additionalArguments[0] || 'igen-erp';
  const upstreamHost = additionalArguments[1] || '127.0.0.1';
  const upstreamPort = additionalArguments[2] || '3000';
  const certificateChain = additionalArguments[3] || '';
  const certificateKey = additionalArguments[4] || '';
  const bodyLimit = additionalArguments[5] || '300m';
  const hstsEnabled = additionalArguments[6] !== 'no';
  const hstsSubdomains = hstsEnabled && additionalArguments[7] === 'yes';
  const hstsPreload = hstsSubdomains && additionalArguments[8] === 'yes';
  const behindProxy = additionalArguments[9] === 'yes';
  const realIpHeader = additionalArguments[10] === 'cf-connecting-ip' ? 'CF-Connecting-IP' : 'X-Forwarded-For';
  const trustedProxyCidrs = (additionalArguments[11] || '').split(/[\s,]+/).filter(Boolean);
  const zoneSuffix = fileName.replaceAll('-', '_');
  const configPath = `/etc/nginx/conf.d/${fileName}.conf`;
  const realIpConfig = behindProxy
    ? [...trustedProxyCidrs.map((cidr) => `set_real_ip_from ${cidr};`), `real_ip_header ${realIpHeader};`, 'real_ip_recursive on;'].join('\n')
    : '';
  const rateLimitConfig = routeProfile === 'igen-erp' ? [
    `limit_req_zone $binary_remote_addr zone=igen_api_${zoneSuffix}:20m rate=30r/s;`,
    `limit_req_zone $binary_remote_addr zone=igen_auth_${zoneSuffix}:10m rate=2r/s;`,
    `limit_req_zone $binary_remote_addr zone=igen_expensive_${zoneSuffix}:20m rate=5r/s;`,
    `limit_conn_zone $binary_remote_addr zone=igen_per_ip_${zoneSuffix}:20m;`,
  ].join('\n') : '';
  const hstsHeader = hstsEnabled
    ? `    add_header Strict-Transport-Security "max-age=63072000${hstsSubdomains ? '; includeSubDomains' : ''}${hstsPreload ? '; preload' : ''}" always;\n`
    : '';
  const proxyHeaders = [
    '        proxy_set_header Host $host;',
    '        proxy_set_header X-Real-IP $remote_addr;',
    '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
    '        proxy_set_header X-Forwarded-Proto $scheme;',
  ].join('\n');
  const erpLocations = routeProfile === 'igen-erp' ? `
    # Health check bypasses API rate limiting.
    location = /api/v1/health {
        proxy_pass http://${upstreamHost}:${upstreamPort};
${proxyHeaders}
    }

    location ^~ /api/v1/auth/ {
        limit_req zone=igen_auth_${zoneSuffix} burst=10 nodelay;
        limit_conn igen_per_ip_${zoneSuffix} 50;
        proxy_pass http://${upstreamHost}:${upstreamPort};
        proxy_http_version 1.1;
${proxyHeaders}
    }

    location ~ ^/api/v1/(media/(upload|download)|resources/drive/upload|integrations/google-drive/upload|chatbot/) {
        limit_req zone=igen_expensive_${zoneSuffix} burst=10 nodelay;
        limit_conn igen_per_ip_${zoneSuffix} 50;
        proxy_pass http://${upstreamHost}:${upstreamPort};
        proxy_http_version 1.1;
${proxyHeaders}
    }

    location /api/ {
        limit_req zone=igen_api_${zoneSuffix} burst=60 nodelay;
        limit_conn igen_per_ip_${zoneSuffix} 50;
        proxy_pass http://${upstreamHost}:${upstreamPort};
        proxy_http_version 1.1;
${proxyHeaders}
    }

    location /socket.io/ {
        limit_req zone=igen_auth_${zoneSuffix} burst=10 nodelay;
        limit_conn igen_per_ip_${zoneSuffix} 30;
        proxy_pass http://${upstreamHost}:${upstreamPort};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
${proxyHeaders}
        proxy_buffering off;
        proxy_connect_timeout 60s;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
` : '';
  const config = `# ==========================================================================\n# NGINX Configuration - ${domain} (${fileName})\n# Location on Server (Host VPS): ${configPath}\n# ==========================================================================\n${realIpConfig}${realIpConfig ? '\n' : ''}${rateLimitConfig}${rateLimitConfig ? '\n' : ''}\nserver {\n    listen 80;\n    listen [::]:80;\n    server_name ${domain};\n    location /.well-known/acme-challenge/ { root /var/www/html; }\n    location / { return 301 https://$host$request_uri; }\n}\n\nserver {\n    listen 443 ssl;\n    listen [::]:443 ssl;\n    server_name ${domain};\n    client_max_body_size ${bodyLimit};\n    ${routeProfile === 'igen-erp' ? 'limit_req_status 429;\n    limit_conn_status 429;\n    limit_req_log_level warn;' : ''}\n    ssl_certificate ${certificateChain};\n    ssl_certificate_key ${certificateKey};\n    ssl_protocols TLSv1.2 TLSv1.3;\n    ssl_prefer_server_ciphers on;\n    ssl_ciphers 'ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:DHE-RSA-AES128-GCM-SHA256:DHE-RSA-AES256-GCM-SHA384';\n    ssl_session_timeout 1d;\n    ssl_session_cache shared:SSL:10m;\n    ssl_session_tickets off;\n    ssl_stapling on;\n    ssl_stapling_verify on;\n    resolver 8.8.8.8 1.1.1.1 valid=300s;\n    resolver_timeout 5s;\n${hstsHeader}    add_header X-Frame-Options "SAMEORIGIN" always;\n    add_header X-Content-Type-Options "nosniff" always;\n    add_header X-XSS-Protection "1; mode=block" always;\n    add_header Referrer-Policy "no-referrer-when-downgrade" always;\n${erpLocations}\n    location / {\n        proxy_pass http://${upstreamHost}:${upstreamPort};\n        proxy_http_version 1.1;\n        proxy_set_header Upgrade $http_upgrade;\n        proxy_set_header Connection $connection_upgrade;\n${proxyHeaders}\n        proxy_connect_timeout 60s;\n        proxy_send_timeout 60s;\n        proxy_read_timeout 60s;\n    }\n\n    gzip on;\n    gzip_vary on;\n    gzip_proxied any;\n    gzip_comp_level 6;\n    gzip_types text/plain text/css text/xml application/json application/javascript application/xml+rss application/atom+xml image/svg+xml;\n    access_log /var/log/nginx/${zoneSuffix}_access.log;\n    error_log /var/log/nginx/${zoneSuffix}_error.log warn;\n}\n`;
  return [
    '(',
    'set -e',
    `CONFIG_FILE=${quoteShellArgument(configPath)}`,
    'if sudo test -e "$CONFIG_FILE"; then printf \'%s\\n\' "Đã có $CONFIG_FILE; dừng để tránh ghi đè." >&2; exit 1; fi',
    'if ! sudo nginx -t; then printf \'%s\\n\' \'Cấu hình Nginx hiện tại chưa hợp lệ; hãy sửa lỗi hiện có trước khi thêm site.\' >&2; exit 1; fi',
    `if ! sudo test -s ${quoteShellArgument(certificateChain)} || ! sudo test -s ${quoteShellArgument(certificateKey)}; then`,
    '  printf \'%s\\n\' \'Không tìm thấy một trong hai file SSL đã nhập; hãy kiểm tra đường dẫn trên VPS rồi chạy lại.\' >&2',
    '  exit 1',
    'fi',
    `printf '%s\\n' '# ==========================================================================' '# NGINX Configuration - ${domain} (${fileName})' '# Location on Server (Host VPS): ${configPath}' '# ========================================================================== ' | sudo tee "$CONFIG_FILE" >/dev/null`,
    'if ! sudo nginx -T 2>/dev/null | grep -Eq \'^[[:space:]]*map[[:space:]]+\\$http_upgrade[[:space:]]+\\$connection_upgrade\'; then',
    '  sudo tee -a "$CONFIG_FILE" >/dev/null <<\'VPSCOPE_NGINX_MAP\'',
    'map $http_upgrade $connection_upgrade {',
    '    default upgrade;',
    '    \'\'      close;',
    '}',
    'VPSCOPE_NGINX_MAP',
    'fi',
    'sudo tee -a "$CONFIG_FILE" >/dev/null <<\'VPSCOPE_NGINX_SITE\'',
    config,
    'VPSCOPE_NGINX_SITE',
    'while ! sudo nginx -t; do',
    '  printf \'%s\\n\' \'Cấu hình chưa hợp lệ. Hãy sửa file trong editor; vòng kiểm tra sẽ chạy lại sau khi lưu và thoát.\'',
    '  if command -v nano >/dev/null 2>&1; then sudo nano "$CONFIG_FILE"; elif command -v vi >/dev/null 2>&1; then sudo vi "$CONFIG_FILE"; else printf \'%s\\n\' \'Không tìm thấy nano hoặc vi; hãy cài editor rồi chạy lại.\' >&2; exit 1; fi',
    'done',
    'sudo systemctl restart nginx',
    ')',
  ].join('\n');
}

export type SetupOperatingSystem = 'ubuntu' | 'debian';
export type SetupProvider = 'vietnix' | 'other';

function buildDockerInstallCommand(os: SetupOperatingSystem, provider: SetupProvider): string {
  const usesVietnixMirror = os === 'ubuntu' && provider === 'vietnix';
  const commands = ['(', 'set -e'];
  if (usesVietnixMirror) {
    commands.push(
      'sudo apt install -y ca-certificates curl gnupg',
      'for source_file in /etc/apt/sources.list /etc/apt/sources.list.d/ubuntu.sources; do',
      '  if [ -f "$source_file" ]; then sudo sed -i "s|https://mirror.vietnix.vn/ubuntu|https://archive.ubuntu.com/ubuntu|g" "$source_file"; fi',
      'done',
    );
  } else {
    commands.push('sudo apt-get update', 'sudo apt-get install -y ca-certificates curl gnupg');
  }
  commands.push(
    'sudo install -m 0755 -d /etc/apt/keyrings',
    'curl -fsSL https://download.docker.com/linux/' + os + '/gpg | sudo gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg',
    'sudo chmod a+r /etc/apt/keyrings/docker.gpg',
    'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/' + os + ' $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null',
    'sudo apt-get update',
    'sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin',
    'sudo systemctl enable --now docker',
    'sudo docker run --rm hello-world',
    ')',
  );
  return commands.join('\n');
}

function quoteShellArgument(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function quoteShellPath(value: string): string {
  if (value === '~') return '"$HOME"';
  if (value.startsWith('~/')) return `"$HOME"/${quoteShellArgument(value.slice(2))}`;
  return quoteShellArgument(value);
}

export function validQuickCommandArgument(command: TerminalQuickCommand, value: string, secondary = false): boolean {
  const argumentType = secondary ? command.secondaryArgumentType : command.argumentType;
  if (!argumentType) return true;
  const pathNeedsLeaf = secondary ? command.secondaryPathNeedsLeaf : command.pathNeedsLeaf;
  if (argumentType === 'path') return value.length > 0 && value.length <= 512 && !/[\0\r\n]/.test(value) && (!pathNeedsLeaf || !value.endsWith('/'));
  if (argumentType === 'host' || argumentType === 'domain') {
    if (value.length > 253) return false;
    const hostname = /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?))*\.?$/;
    return hostname.test(value) && (argumentType !== 'domain' || (value.includes('.') && !value.endsWith('.')));
  }
  if (argumentType === 'port') return /^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535;
  if (argumentType === 'mode') return /^[0-7]{3,4}$/.test(value);
  if (argumentType === 'owner') return /^(?:[a-zA-Z_][a-zA-Z0-9_-]*|\d+)(?::(?:[a-zA-Z_][a-zA-Z0-9_-]*|\d+))?$/.test(value);
  if (argumentType === 'pattern') return value.length > 0 && value.length <= 256 && !/[\0\r\n]/.test(value);
  if (argumentType === 'text') return value.length > 0 && value.length <= 256 && !/[\0\r\n]/.test(value);
  if (argumentType === 'email') return value.length <= 254 && /^[^\s@]+@[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/.test(value);
  if (argumentType === 'memory') return /^(?:[1-9]\d*)(?:[kKmMgGtT](?:[iI]?[bB])?|[bB])?$/.test(value);
  if (argumentType === 'password') return /^[A-Za-z0-9._!@#%^&*+=-]{12,128}$/.test(value);
  if (argumentType === 'slug') return /^[a-z0-9][a-z0-9-]{0,31}$/.test(value);
  if (argumentType === 'os') return value === 'ubuntu' || value === 'debian';
  if (argumentType === 'provider') return value === 'other' || value === 'vietnix';
  if (argumentType === 'cert-path') return value.length <= 512 && /^\/[A-Za-z0-9._/-]+$/.test(value) && !value.split('/').includes('..');
  if (argumentType === 'route-profile') return value === 'igen-erp' || value === 'basic';
  if (argumentType === 'toggle') return value === 'yes' || value === 'no';
  if (argumentType === 'client-ip-header') return value === 'x-forwarded-for' || value === 'cf-connecting-ip';
  if (argumentType === 'cidrs') {
    if (!value || value.length > 2048) return false;
    const entries = value.trim().split(/[\s,]+/).filter(Boolean);
    if (!entries.length || entries.length > 64) return false;
    return entries.every((entry) => {
      const [address, prefix, extra] = entry.split('/');
      if (extra !== undefined) return false;
      if (prefix !== undefined && (!/^\d{1,3}$/.test(prefix) || Number(prefix) > (address.includes(':') ? 128 : 32))) return false;
      if (address.includes(':')) {
        if (!/^[0-9a-fA-F:]+$/.test(address) || !address.includes(':')) return false;
        try { return new URL(`http://[${address}]/`).hostname.length > 0; } catch { return false; }
      }
      const octets = address.split('.');
      return octets.length === 4 && octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
    });
  }
  return /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(value);
}

