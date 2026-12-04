# art-pulse: tách Tìm / Lệnh, điều hướng mobile — short design

Date: 2026-12-04 · Branch: `ap-mobile-nav` · App: `context-art-pulse/`

## Why
⌘K trộn tìm kiếm với ~21 lệnh (thao tác mục, chuyển trang, cài đặt); ô trống chỉ hiện lệnh. Trên mobile palette chỉ mở từ Home,
nên Đổi PIN / Xuất / Đăng xuất / Lưu bộ lọc gần như không tìm thấy, và mở 🔍 ra là một list lệnh. Mobile cũng thiếu back,
thiếu chỗ bấm Xoá/Lưu trữ, chọn nhiều chỉ có nhấn giữ (không ai biết), 🔍 và + chỉ ở Home.

## Approaches (đã chọn)
- Phím: **GitHub style** (chọn) — ⌘K Tìm, ⌘⇧K Lệnh, `>` đầu ô chuyển sang Lệnh. Linear style (`/` Tìm, ⌘K Lệnh) bị loại vì đổi thói quen ⌘K.
- Lệnh trên mobile: **nút ⋯ trên Home → bottom sheet** (chọn). Tab bar đáy bị loại: tốn chỗ, đụng thanh chọn nhiều.

## Design
1. **Tìm** (`Palette` mode `search`): chỉ mục + người. Ô trống = 8 mục mở gần đây (localStorage theo thiết bị, đọc/ghi bọc try/catch).
   Gõ `>` ở đầu → mode `commands`.
2. **Lệnh** (mode `commands`): danh sách lệnh hiện có (`lib/commands.ts`), lọc bằng `matchCommands`. Lệnh trên mục chỉ hiện khi có
   chọn nhiều hoặc đang mở một mục (như bây giờ). Xoá trống ô ở mode này → về Tìm. Phím: ⌘K Tìm, ⌘⇧K Lệnh. Sidebar web có nút ⋯ mở Lệnh.
   Trên mobile mở Lệnh không tự focus ô (không bật bàn phím), hiện dạng bottom sheet.
3. **Home mobile**: thêm ⋯ (mở Lệnh) cạnh 🔒 🔍 +. Bỏ hàng chip Thống kê / Đã xoá / Tải lại (đã có trong Lệnh: Thống kê, Đã xoá, Tải lại từ server).
4. **Header list mobile**: tiêu đề lớn như cũ; khi cuộn qua nó, một thanh nhỏ dính hiện ra: `‹ Home · <tên list>` + 🔍 + Chọn + `+`.
   (Cả lúc chưa cuộn, 🔍 / Chọn / + nằm trên hàng ‹ Home.)
5. **Chọn**: nút "Chọn" bật chế độ chọn — chạm dòng = chọn/bỏ chọn, thanh chọn nhiều hiện như hiện tại, nút đổi thành "Xong" để thoát.
   Nhấn giữ vẫn chạy.
6. **🔍 và + ở trang chi tiết**: header dính `‹ <list>  …  🔍 + ⋯`. `+` từ một list mở Thêm ở đúng tab loại của list đó
   (Site → Site, Note → Note, Người → Người, còn lại → Xem). Không điền sẵn trạng thái (Add chưa hỗ trợ; thêm khi cần).
7. Đã làm trên branch này (chưa commit): tìm trong Đã xem (tên + tag + diễn viên), back + ⋯ dính ở chi tiết, ‹ Home ở list.

## Non-goals
Vuốt dòng để xoá/lưu trữ; tab bar; tìm theo tag như một loại kết quả riêng trong palette; điền sẵn trạng thái khi Thêm.

## Left to the builder
Animation thanh dính (dùng `--t` và reduced-motion sẵn có), cách phát hiện cuộn (IntersectionObserver trên tiêu đề lớn), tên class.
Copy rule: không dùng chữ trong `test/copy.test.ts`.
