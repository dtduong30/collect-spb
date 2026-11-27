# STATUS (updated 2026-11-27)
Side: personal
Stage: 4 test+verify (code Task 1–17 xong, chờ go-live)

## Now
- collect Worker live: cron `$collect` mỗi 2h, Telegram báo khi lỗi.
- context-art-pulse: spec v3 đã duyệt (2026-11-26), 14 tiêu chí nghiệm thu (thêm AC 14: chặn SSRF khi fetch title).
- Neon (Singapore) + Vercel `art-pulse` đã nối, `DATABASE_URL` có ở Vercel và `.env.local` (RUNBOOK mục 1).
- Code Task 1–17 đã merge vào `orch/art-pulse-plan`: 171 test, tsc sạch, next build xanh (2026-11-27).
- Plan: `docs/superpowers/plans/2026-11-26-art-pulse.md` (18 task, 4 milestone: data core → client/UI → title fetch → Discord).
- Discord: đã tạo forum 🔍sites, 🔞sites-nsfw và thêm tag cho 2 forum phim.
- Dữ liệu thô ở `context-art-pulse/raw/`, đã commit (repo giữ public, chủ repo chọn lại 2026-11-26).

## Next
1. Chạy tay `context-art-pulse/RUNBOOK.md` mục 2 (go-live: secrets, migrate+import trên `dev`, thử local, rồi production, deploy, iPhone) và mục 3 (Discord bot, backfill).
2. Ghi kết quả AC 1–14 khi chạy runbook; lỗi gì báo lại.
3. Lỗi nhỏ để lại: `.superpowers/m2-ledger.md`, `.superpowers/m34-ledger.md` (git-ignored).

## Open
- Repo PUBLIC và `raw/` có dòng Safe-text/mật khẩu trong lịch sử git: chủ repo chấp nhận.
- README gốc lộ email và Cloudflare account ID (có từ trước).
- Sau khi import: archive `sites-catalog` và `shadow-archive`, xoá các tin Safe-text trên Discord (runbook Task 18).
