export const pageRoutes = {
  overview: {
    path: '/dashboard',
    title: 'Tổng quan hạ tầng',
    description: 'Theo dõi tình trạng VPS, container Docker, cổng mạng và sự cố hạ tầng trong một bảng điều khiển.',
  },
  domains: {
    path: '/ten-mien',
    title: 'Tên miền',
    description: 'Quản lý tên miền và bản ghi DNS trên Cloudflare.',
  },
  servers: {
    path: '/vps',
    title: 'Quản lý VPS',
    description: 'Theo dõi trạng thái kết nối SSH, tài nguyên và container trên các máy chủ VPS.',
  },
  containers: {
    path: '/container',
    title: 'Container Docker',
    description: 'Xem trạng thái, sức khỏe, mức sử dụng tài nguyên và mạng của các container Docker.',
  },
  ports: {
    path: '/cong-mang',
    title: 'Cổng mạng VPS',
    description: 'Kiểm tra các cổng Docker đã công bố, địa chỉ ánh xạ và phạm vi lắng nghe trên VPS.',
  },
  networks: {
    path: '/mang-docker',
    title: 'Mạng Docker',
    description: 'Theo dõi mạng Docker, dải mạng và các container được kết nối trên từng VPS.',
  },
  monitors: {
    path: '/giam-sat',
    title: 'Giám sát dịch vụ',
    description: 'Quản lý các mục giám sát dịch vụ và xem trạng thái hoạt động của chúng.',
  },
  incidents: {
    path: '/su-co',
    title: 'Sự cố hạ tầng',
    description: 'Theo dõi, tìm kiếm và xử lý sự cố liên quan đến VPS và container.',
  },
  reports: {
    path: '/bao-cao',
    title: 'Báo cáo khách hàng',
    description: 'Tạo báo cáo sự cố có thể chia sẻ với khách hàng agency bằng một liên kết công khai.',
  },
  billing: {
    path: '/goi-dich-vu',
    title: 'Gói dịch vụ',
    description: 'Xem gói VPScope, giới hạn sử dụng và trạng thái thanh toán định kỳ.',
  },
  settings: {
    path: '/cai-dat',
    title: 'Cài đặt VPScope',
    description: 'Cấu hình kết nối SSH và các kênh nhận thông báo của VPScope.',
  },
} as const;

export type ViewName = keyof typeof pageRoutes;

export function getViewForPath(pathname: string): ViewName | null {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  return (Object.entries(pageRoutes).find(([, route]) => route.path === normalizedPath)?.[0] as ViewName | undefined) ?? null;
}

export function getPathForView(view: ViewName): string {
  return pageRoutes[view].path;
}
