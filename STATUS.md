# STATUS (updated 2026-11-26)
Side: personal
Stage: 3 build (bắt đầu 2026-11-26)

## Now
- collect Worker live: cron `$collect` mỗi 2h, Telegram báo khi lỗi.
- context-art-pulse: spec v3 đã duyệt (2026-11-26), 14 tiêu chí nghiệm thu (thêm AC 14: chặn SSRF khi fetch title).
- Neon (Singapore) + Vercel `art-pulse` đã nối, `DATABASE_URL` có ở Vercel và `.env.local` (RUNBOOK mục 1).
- Plan: `docs/superpowers/plans/2026-11-26-art-pulse.md` (18 task, 4 milestone: data core → client/UI → title fetch → Discord).
- Discord: đã tạo forum 🔍sites, 🔞sites-nsfw và thêm tag cho 2 forum phim.
- Dữ liệu thô ở `context-art-pulse/raw/`, đã commit (repo giữ public, chủ repo chọn lại 2026-11-26).

## Next
1. Build (Stage 3) bằng worker pane qua `rex-orchestrate`: worker `ap-core` làm Task 1–4 (data core).
2. Sau đó: Task 5–6 (auth, sync), rồi Milestone 2.

## Open
- Repo PUBLIC và `raw/` có dòng Safe-text/mật khẩu trong lịch sử git: chủ repo chấp nhận.
- README gốc lộ email và Cloudflare account ID (có từ trước).
- Sau khi import: archive `sites-catalog` và `shadow-archive`, xoá các tin Safe-text trên Discord (runbook Task 18).
