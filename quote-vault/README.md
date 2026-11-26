# quote-vault

Worker Cloudflare lưu quote từ forum Discord: cron `*/15 * * * *` kéo tin mới vào D1, bot thả ✅ lên tin đã lưu, PWA tĩnh (`public/`) để đọc/tìm, có nút "Đồng bộ" gọi sync tay.

- Code: `src/worker.js`, config: `wrangler.toml`, schema: `migrations/`.
- `extract.js` + `fetch-files.mjs` là tool export tay (DevTools / Node), không chạy trên Worker.
- Guild `1547165758549925908`, forum `1562759428615442453` (var trong `wrangler.toml`).

## Account / auth

Dùng **chung account Cloudflare với collect-spb** (`duong.dangtuan@tribox.me's Account`). Credentials lấy từ `.env` ở **root repo** (đã gitignore), đúng như README root: `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`. Wrangler chỉ tự đọc `.env` trong thư mục đang đứng, mà ta chạy từ `quote-vault/`, nên nạp tay vào shell trước (bước 0).

## Biến & secrets

| Tên | Loại | Ghi chú |
|---|---|---|
| `DISCORD_BOT_TOKEN` | secret | Token của bot (bước 1), dùng để đọc forum và thả ✅ |
| `QV_PASSWORD` | secret | Mật khẩu đăng nhập PWA |
| `QV_SECRET` | secret | Khoá ký cookie phiên (đổi = đăng xuất mọi máy) |
| `GUILD_ID`, `FORUM_ID` | var (`wrangler.toml`) | Server và forum cần sync |
| `DB` | binding D1 | Database `quote-vault` |

## Deploy lần đầu

Mọi lệnh chạy từ `quote-vault/`. Không bước nào tự chạy hộ — làm tay, kiểm tra từng bước.

### 0. Nạp credentials Cloudflare

Nạp `.env` ở root vào shell (không in ra màn hình):

```bash
cd quote-vault
set -a; source ../.env; set +a
npx wrangler whoami
```

Thấy: đăng nhập bằng API Token, account tribox (`5dc36d58...`). Sai account thì dừng.

### 1. Tạo Discord app + bot

1. https://discord.com/developers/applications → New Application → tab **Bot** → Reset Token, copy (dùng ở bước 4).
2. Cũng ở tab Bot: bật **Message Content Intent** (bắt buộc để đọc nội dung quote), Save.
3. Mời bot vào server — thay `<APP_ID>` bằng Application ID (tab General Information):

```
https://discord.com/oauth2/authorize?client_id=<APP_ID>&scope=bot&permissions=66624&guild_id=1547165758549925908
```

`66624` = View Channel + Read Message History + Add Reactions.

Thấy: bot xuất hiện trong danh sách thành viên server; vào được forum (kiểm quyền channel nếu forum private).

### 2. Tạo D1

```bash
npx wrangler d1 create quote-vault
```

Thấy: in ra `database_id = "xxxxxxxx-..."`. Dán vào `wrangler.toml`, thay `TBD-after-create`. Commit thay đổi này.

### 3. Chạy migration

```bash
npx wrangler d1 migrations apply quote-vault --remote
```

Thấy: `0001_init.sql` trạng thái ✅ applied.

### 4. Đặt secrets

```bash
openssl rand -base64 32     # copy kết quả làm QV_SECRET
npx wrangler secret put QV_PASSWORD
npx wrangler secret put QV_SECRET
npx wrangler secret put DISCORD_BOT_TOKEN
```

Mỗi lệnh hỏi giá trị rồi dán vào. Thấy: `Success! Uploaded secret ...`. Lưu ý: `secret put` trước khi deploy lần đầu có thể hỏi tạo Worker mới — trả lời `y`. Kiểm: `npx wrangler secret list` ra đủ 3 tên.

### 5. Import dữ liệu cũ (một lần)

File export JSON đặt ở `data/` (đã gitignore), ví dụ `data/export.json` — dạng `{ "threads": [ { "id", "name", "messages": [ { "id", "content", "author", "at" } ] } ] }`.

```bash
node scripts/import.mjs init data/export.json data/mapping.json
```

Thấy: `data/mapping.json` có mỗi thread một dòng `"tên thread": "keep"`. Mở sửa tay từng dòng:

- `"keep"`: giữ nguyên, collection trùng tên thread.
- `"drop"`: không import quote; thread vẫn được ghi cursor (sync sau không kéo lại) và nằm collection `Inbox`.
- `{ "to": "Tên khác" }`: gộp vào collection `Tên khác`.

Thread thiếu trong mapping thì bước sau báo lỗi `No mapping entry for thread: ...`.

```bash
node scripts/import.mjs sql data/export.json data/mapping.json > data/import.sql
wc -l data/import.sql
npx wrangler d1 execute quote-vault --remote --file data/import.sql
```

Thấy: số dòng SQL hợp lý (1 dòng/quote), execute báo số queries thành công, không lỗi. Kiểm:

```bash
npx wrangler d1 execute quote-vault --remote --command "SELECT COUNT(*) AS n FROM quotes"
```

Chỉ chạy import **một lần** — chạy lại sẽ lỗi trùng khoá (`threads.thread_id`).

### 6. Deploy

```bash
npx wrangler deploy
```

Thấy: URL `https://quote-vault.<subdomain>.workers.dev` và `schedule: */15 * * * *`.

### 7. Kiểm tra

1. Mở URL workers.dev, đăng nhập bằng `QV_PASSWORD`. Sai mật khẩu phải bị trễ ~1 giây.
2. Bấm "Đồng bộ". Thấy không lỗi, quote hiện ra.
3. Trên Discord, trong vài lượt cron tiếp theo (mỗi 15 phút) các tin đã lưu lần lượt có ✅.
4. Log: dash → Workers → `quote-vault` → Logs; hoặc `npx wrangler tail`.

## Cập nhật về sau

Sửa client trong `public/` thì **tăng `VERSION` trong `public/sw.js`** (vd `qv-1` → `qv-2`), nếu không PWA vẫn dùng bản cache cũ. Rồi:

```bash
npx wrangler deploy
```

Test unit: `node --test 'quote-vault/test/*.test.mjs'` (từ root repo).

## Giới hạn gói free

- Mỗi lượt sync tối đa **40 call Discord** (gồm fetch tin + thả ✅); hết ngân sách hoặc gặp 429 thì dừng, lượt cron sau (15 phút) làm tiếp. Backlog lớn sẽ mất vài lượt mới xong ✅.
- Cron mỗi 15 phút; Worker free giới hạn CPU/subrequest mỗi lượt nên không tăng ngân sách tuỳ tiện.
