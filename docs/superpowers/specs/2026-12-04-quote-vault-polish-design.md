# quote-vault polish: tìm nhanh, ít chuyển động, phím tắt, a11y

Ngày: 2026-12-04 · Side: personal · Nguồn: phiên review ý tưởng 2026-12-04.

## Vì sao

quote-vault là thư viện caption cá nhân để **tra rồi copy**. Tác giả tìm bằng vài chữ nhớ được hoặc theo chủ đề (collection), dùng cả điện thoại lẫn desktop (Chrome, Brave). Review thấy: tìm không dấu ra 0 kết quả, desktop sai thứ tự mới→cũ, card animate lại mỗi phím gõ, tag không ai dùng, desktop không có phím tắt, vài lỗ a11y.

## Mục tiêu / không làm / phản mục tiêu

- Mục tiêu: tìm ra câu trong 1 lần gõ (không dấu, nhiều từ, theo chủ đề); desktop dùng được không cần chuột; giao diện yên tĩnh hơn.
- Không làm: dark mode, đổi phong cách (giữ Paper), ôn lại kiểu Readwise, web clipper, template, đếm lượt copy, export, share target.
- Phản mục tiêu: thêm chuyển động mới; làm mobile tệ đi để desktop tốt hơn (hoặc ngược lại); mất dữ liệu khi xoá/hoàn tác.

## Ràng buộc

- Client vẫn là `public/app.js` + `app.css` thuần, không thư viện, không build step.
- Không đụng Discord sync. Cột `tags` trong DB giữ nguyên, server không đổi hành vi tag.
- Bản sửa kéo/lăn hàng chip (đang chưa commit) phải giữ nguyên.
- Mỗi lần đổi client tăng `VERSION` trong `public/sw.js` (làm một lần ở cuối, `qv-5`).
- Kiểm cả **390×844 (touch)** và **1440×900 (chuột)** cho mọi mục.

## Cách tiếp cận

- Đã cân nhắc: (a) prototype riêng rồi mới build, (b) build thẳng theo spec này. Chọn (b): mọi mục cụ thể, nhỏ, tác giả đã bảo "làm hết"; một prototype sẽ gần như chính là bản build.
- Thứ tự cột desktop: (a) CSS grid hàng ngang (để lỗ hở giữa card cao thấp), (b) masonry đặt vào cột ngắn nhất (phải đo chiều cao, vướng `content-visibility`), (c) chia vòng tròn card i → cột i mod N. Chọn (c): giữ dáng so le, thứ tự đúng, không cần đo.

## Thiết kế theo mục

**1. Tìm không dấu, nhiều từ, theo chủ đề.** `fold(s)` = NFD → bỏ dấu (`\p{M}`) → `đ/Đ`→`d` → lowercase. Câu khớp khi **mọi** từ (tách theo khoảng trắng) đều có trong `fold(text + ' ' + tên collection)`. Chữ khớp trong nội dung được bọc `<mark>` (nền accent nhạt, không đậm), tính trên bản fold nhưng bọc đúng ký tự gốc. Bỏ cú pháp `#tag`. Ô tìm: `enterkeyhint="search"`, Enter trên mobile thì đóng bàn phím (blur).

**2. Ít chuyển động.** Bỏ hẳn animation `rise` của card. Giữ: phản hồi nút copy, sheet trượt/pop, toast, spinner đồng bộ. `prefers-reduced-motion` giữ như cũ.

**3. Desktop đúng thứ tự.** `main` chứa N cột (`div.colm`), N = số cột vừa (min 300px, tối đa 3) theo độ rộng; card thứ i vào cột `i % N`. Đổi N khi resize qua ngưỡng thì vẽ lại. Mobile N = 1. Desktop cũng tải dần theo trang (bỏ `PAGE = Infinity`). Thứ tự đọc trái→phải, trên→dưới = mới→cũ.

**4. Gỡ tag khỏi giao diện.** Bỏ ô tag + gợi ý trong sheet Thêm/Sửa, bỏ tag ở chân card, placeholder thành "Tìm câu, chủ đề…". Lưu Sửa không gửi `tags` (server giữ tag cũ), Thêm không gửi `tags`.

**5. Phím tắt (desktop, có bàn phím).** Khi không đang gõ trong ô nhập: `/` hoặc `Ctrl/⌘+K` → focus ô tìm. Trong ô tìm: `Esc` xoá chữ (lần nữa thì blur), `↓` → focus card đầu. Trên card đang focus: `↑/↓` sang card trước/sau (cuộn `block:nearest`), `Enter` copy, `Esc` về ô tìm. Trong sheet: `Ctrl/⌘+Enter` = nút chính. Card có `tabindex="-1"`, focus hiện viền accent 2px. Gợi ý `/` hiện mờ ở cuối ô tìm chỉ trên `(hover:hover) and (pointer:fine)`.

**6. Xoá có hoàn tác.** "Xoá" trong menu → bỏ câu khỏi danh sách ngay, đóng sheet, toast "Đã xoá" + nút "Hoàn tác" trong 5 s. Hết 5 s mới gọi `DELETE`. Hoàn tác → trả câu về đúng vị trí. `DELETE` lỗi → trả câu về + toast lỗi. Đóng tab trong 5 s → câu còn nguyên (hướng an toàn). Bỏ sheet xác nhận xoá.

**7. A11y.** Sheet: `aria-labelledby` trỏ tới tiêu đề; mở thì focus phần tử đầu (textarea cho Thêm/Sửa); Tab bị giữ trong sheet; đóng thì trả focus về nút đã mở. Chip collection: `aria-pressed`, hàng chip `role="group" aria-label="Collection"`. Nút `⋯`: `aria-label="Tuỳ chọn"`. Nút copy có `aria-label="Copy"` (desktop chỉ hiện icon). Toast có nút thì nút bấm được bằng Tab/chuột.

**8. Nguồn trong sheet Tuỳ chọn.** Dưới đoạn trích: "Lưu 12/11/2026 · <author>" (bỏ phần thiếu). Câu từ Discord (`channel_id` có) thêm hàng "Mở trên Discord" → `https://discord.com/channels/<guild>/<channel_id>/<id>`, mở tab mới. Server: `COLS` thêm `channel_id`; `GET /api/quotes` trả thêm `guild_id` (từ `env.GUILD_ID`); cập nhật test.

**9. Tách theo câu.** Nếu không có ≥2 đoạn/dòng: tách theo câu (`(?<=[.!?…])\s+`). Chế độ này mặc định **không** cắt chỗ nào (người dùng chạm để cắt); chế độ đoạn/dòng giữ mặc định cắt hết. Vẫn <2 phần → toast như cũ.

**10. Chỉnh UI trong Paper.** Tên collection trên card: chữ thường như gốc, 12px, weight 500, màu `--mute` (không uppercase/tracking). Dòng đếm: "232 câu", lọc collection "18 câu · Tộc", có tìm "5 câu khớp “người”". Trạng thái rỗng: "Không thấy câu nào khớp “x”" + nút "Xoá tìm kiếm" (hoặc "Chưa có câu nào" khi vault rỗng).

## Chất lượng (áp cho mọi phiên)

- **Hiệu năng:** `fold()` tính một lần cho mỗi câu và cache lại (tính lại khi câu đổi), không fold lại lúc mỗi phím gõ. Gõ tìm chỉ vẽ lại danh sách, không vẽ lại header/dock/chip. Không đọc layout trong vòng lặp. Giữ `content-visibility:auto` cho card. Phím ↑/↓ không vẽ lại danh sách. Đo được: gõ 1 phím trên 232 câu < 16 ms phần script (Performance panel / `performance.now()`).
- **Font:** giữ nguyên bộ font (serif Iowan/Palatino/Georgia cho nội dung, system sans cho UI). `<mark>` thừa hưởng font/cỡ/độ đậm, chỉ đổi nền; dấu tiếng Việt không bị cắt (`line-height` giữ 1.48). Không thêm webfont.
- **Style:** chỉ dùng biến có sẵn (`--accent`, `--mute`, `--line`, `--bg`, `--fg`, `--ease`); không thêm màu ngoài tông Paper. Bán kính, khoảng cách, cỡ chữ theo thang hiện có (12/13/13.5/16.5/17). Viền focus thống nhất: 2px accent, chỉ `:focus-visible`.
- **UI/UX:** vùng chạm ≥ 40px trên touch; không có gì nhảy layout khi copy/xoá/hoàn tác; toast không che nút "+"/ô tìm; mọi chữ tiếng Việt có dấu đầy đủ.

## Tiêu chí nghiệm thu

Kiểm bằng Playwright trên 232 câu thật ở 390×844 touch và 1440×900 chuột, cộng `node --test 'quote-vault/test/*.test.mjs'` xanh.

1. `nguoi`, `người`, `NGUOI` cho cùng số kết quả (55); `nguoi tham` chỉ ra câu có cả hai; `voz` ra các câu collection "Còm voz"; `<mark>` bọc đúng chữ gốc có dấu.
2. Gõ tìm / bấm "Xem thêm" / đổi chip: không card nào có animation đang chạy (`getAnimations()` rỗng trên `.item`).
3. 1440: 3 cột, 3 card đầu của danh sách nằm ở hàng đầu từ trái sang phải; cuộn xuống tải thêm card, thứ tự vẫn đúng. 390: 1 cột, như cũ.
4. Không còn ô tag ở sheet, không còn `#tag` ở card; Sửa một câu có tag cũ → tag vẫn còn trong DB.
5. 1440: `/` focus ô tìm; `↓` `↓` `Enter` copy câu thứ 2 (toast "Đã copy"); `Esc` trong ô tìm xoá chữ; `⌘/Ctrl+Enter` lưu sheet. 390: không hiện gợi ý `/`.
6. Xoá → câu biến mất, toast có "Hoàn tác"; bấm → câu về đúng chỗ, không có request DELETE; không bấm → sau 5 s có đúng 1 DELETE.
7. Mở sheet bằng bàn phím → focus vào trong; Tab không thoát ra ngoài; Esc đóng và focus về nút cũ. Chip có `aria-pressed` đúng.
8. Câu từ Discord có link đúng dạng; câu thêm tay không có link; ngày + tác giả hiện đúng.
9. Câu 1 đoạn nhiều câu mở được sheet tách theo câu, mặc định 0 vết cắt.
10. Ảnh chụp 390 và 1440 cho: danh sách, tìm có kết quả, tìm rỗng, sheet Thêm, sheet Tuỳ chọn. Kéo/lăn hàng chip trên desktop vẫn chạy.

## Chia việc (fk do, tuần tự vì cùng sửa `app.js`/`app.css`)

| Phiên | Mục | File |
|---|---|---|
| `qv-search` | 1, 2, 3, 4, 10 | `public/app.js`, `public/app.css` |
| `qv-keys` | 5, 7 | `public/app.js`, `public/app.css` |
| `qv-actions` | 6, 8, 9 | `public/app.js`, `public/app.css`, `src/db.js`, `src/worker.js`, `test/api.test.mjs` |

Mỗi phiên tách từ commit của phiên trước. Orchestrator review, chạy test + Playwright, chờ duyệt commit, rồi mới chạy phiên sau. Bump `sw.js` → `qv-5` ở cuối.

## Để builder tự quyết

Tên class/hàm, màu `<mark>` chính xác trong tông accent, cách giữ Tab trong sheet, ngưỡng resize.
