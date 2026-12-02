# art-pulse (context-art-pulse/)

App cá nhân, nơi duy nhất để lưu và tìm phim, clip, site, diễn viên và ghi chú (thường và 🔒). v2 gom dữ liệu một lần từ notepad online, Discord "Cinematic Realm" và Notion Watch List, rồi thay hẳn chúng. Dạng PWA chạy offline, đồng bộ qua Vercel + Neon. Không còn đăng lên Discord.

Không liên quan tới Worker `$collect` ở `src/`; chỉ dùng chung repo.

## Trạng thái (2026-12-01)

**v2 xây xong và nghiệm thu trên Neon `dev`; production chưa chuyển** (làm theo `RUNBOOK.md` mục 2.5 trở đi).

| File | Nội dung |
|---|---|
| `docs/superpowers/specs/2026-12-01-art-pulse-v2-design.md` | **Spec v2**: Sẽ xem / Đang xem / Đã xem + Site / Diễn viên / Note, nhật ký kiểu Letterboxd, kiểm tra link + Dọn, 🔒, 14 tiêu chí nghiệm thu |
| `docs/superpowers/plans/2026-12-01-art-pulse-v2.md` | Kế hoạch 15 task |
| `RUNBOOK.md` | Các bước chạy tay: schema v2, import, lên production, cài iPhone |
| `raw/notion/` | Export Notion (git bỏ qua, chép tay giữa các máy như `raw/`) |
| `public/sakuga-vfx/`, `public/fonts/` | Sakuga VFX (MIT) và Space Mono (OFL), chép nguyên file |

## Làm tiếp trên máy khác

1. Pull repo rồi đọc `STATUS.md` (hoặc gõ `/kickoff` trong Claude Code).
2. **Chép dữ liệu riêng tư sang bằng tay.** Dữ liệu không nằm trên git (`.gitignore` có `context-art-pulse/raw/`). Từ máy cũ, chép cả thư mục `context-art-pulse/raw/` (9 file: 8 `.txt` notepad và `discord-cinematic-realm.json`) qua AirDrop, USB hoặc file zip có mật khẩu. **Không** gửi qua GitHub, Discord hay chat.
   - Không chép được thì dump lại (xem "Dump lại dữ liệu" bên dưới).
   - Kiểm tra: `wc -l context-art-pulse/raw/*.txt` phải ra tổng khoảng 1029 dòng.
3. Xem prototype:
   ```bash
   python3 -I docs/superpowers/specs/art-pulse-prototype/extract.py   # sinh raw/data.js
   open docs/superpowers/specs/art-pulse-prototype/app.html           # cần mạng lần đầu để tải MiniSearch
   ```
   PIN 18+ trong prototype là `1234`. Chạy được là thấy 4 tab Xem / Người / Nguồn / Hộp thư, tab Hộp thư có số khoảng 445.
4. Đọc spec rồi **duyệt spec và 14 tiêu chí nghiệm thu**. Sau đó lập kế hoạch triển khai (`superpowers:writing-plans`).

## Dump lại dữ liệu (khi cần cập nhật `raw/`)

Mọi script đều chỉ đọc, chạy trong DevTools Console (Cmd+Option+J trên Chrome, Cmd+Option+I trên Discord desktop). Nếu bị chặn dán thì gõ `allow pasting` trước.

| Nguồn | Cách làm | Kết quả |
|---|---|---|
| protectedtext / sealnotes / hypernotepad | Mở note, mở khoá, rồi dán `distool/dump-tabs.js` | `~/Downloads/<site>-<note>.txt`; mỗi tab là một khối `===== TAB: tên =====` |
| Discord Cinematic Realm | Mở một kênh bất kỳ của server trên Discord desktop, rồi dán `distool/dump-discord.js` | `~/Downloads/discord-cinematic-realm.json` (nếu không tải được: `copy(JSON.stringify(__cinematicDump))` rồi `pbpaste > …`) |

Chuyển file vào thư mục dữ liệu:
```bash
find ~/Downloads -maxdepth 1 \( -name 'protectedtext-*.txt' -o -name 'sealnotes-*.txt' -o -name 'hypernotepad-*.txt' -o -name 'discord-cinematic-realm.json' \) -exec mv {} context-art-pulse/raw/ \;
```

## Discord (đã làm ngày 2026-11-25)

- `distool/setup-cinematic.js` đã tạo forum `🔍sites` và `🔞sites-nsfw`, đồng thời thêm tag cho `⭐phim-việt-đỉnk-kout` và `🍿blockbuster-boulevard`. Mặc định script để `DRY_RUN = true`; chạy lại vẫn an toàn.
- **Chưa làm** (chỉ làm sau khi import xong và đã kiểm tra): archive `sites-catalog` và `shadow-archive`, rồi xoá các tin trong thread Safe-text (có link notepad và dòng giống mật khẩu).
- App sẽ dùng **bot chính thức**, không dùng user token.

## Lưu ý

- **Repo này đang PUBLIC** và `raw/` đã được commit (theo quyết định của chủ repo, 2026-11-25). Đừng commit thêm secret mới như token hay `.env`. Test dùng dòng bịa.
- Chính sách của Vercel không cấm rõ nội dung người lớn hợp pháp, nhưng có các từ mơ hồ như "obscene" và "objectionable purpose". Xem mục Constraints trong spec.
