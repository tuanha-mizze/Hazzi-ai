# Bot Telegram trên Supabase (không cần VPS, không cần máy tính)

Kiến trúc: Telegram gọi thẳng vào một Supabase Edge Function mỗi khi có tin
nhắn (webhook), hàm đó đọc/ghi quota trong Postgres của Supabase rồi gọi Groq
để lấy câu trả lời. Không có tiến trình nào phải chạy 24/7 do bạn quản lý.

## Việc duy nhất cần dòng lệnh: deploy

Deploy Edge Function chỉ làm được qua Supabase CLI, chưa có cách nào làm qua
giao diện web. CLI chạy được trong Codespace của GitHub (miễn phí, mở từ
Safari, không cần cài gì lên máy):

1. Vào github.com, tạo repo mới, upload cả thư mục `supabase/` này lên qua
   giao diện web (kéo thả file).
2. Mở repo đó, bấm nút xanh **Code → Codespaces → Create codespace on main**.
   Codespace mở ra là một VS Code chạy trên trình duyệt, có sẵn terminal.
3. Trong terminal của Codespace, chạy:
   ```
   npm install -g supabase
   supabase login
   supabase link --project-ref <project-ref-của-bạn>
   supabase db push
   supabase functions deploy telegram-webhook --no-verify-jwt
   supabase secrets set --env-file supabase/functions/telegram-webhook/.env
   ```
4. Lấy URL hàm vừa deploy (dạng
   `https://<project-ref>.supabase.co/functions/v1/telegram-webhook`), rồi
   đăng ký làm webhook cho bot bằng một request duy nhất (chạy trong chính
   terminal đó, hoặc dán link vào Safari):
   ```
   curl "https://api.telegram.org/bot<TELEGRAM_TOKEN>/setWebhook?url=<URL-hàm>&secret_token=<TELEGRAM_WEBHOOK_SECRET>"
   ```

## Tạo project Supabase (làm hoàn toàn trên Safari)

1. supabase.com → Start your project → đăng nhập bằng GitHub, không cần thẻ.
2. New project → đặt tên, chọn mật khẩu DB, chọn region gần Việt Nam
   (Singapore).
3. Project → Settings → API: lấy `Project URL` và khoá `service_role` (KHÔNG
   phải `anon` key), điền vào `supabase/functions/telegram-webhook/.env`.
4. Project → Settings → General: lấy `Reference ID`, đó là `<project-ref>`
   dùng ở bước `supabase link` phía trên.

## Giữ project khỏi tự tạm dừng

Project free tự pause sau 7 ngày không ai gọi API. Vào repo GitHub vừa tạo →
Actions → thêm một workflow chạy theo lịch (`cron`), mỗi vài ngày gọi một
request bất kỳ tới Supabase REST API của project — việc này không liên quan
tới bot, mình để lại thành ticket riêng nếu bạn cần, vì viết sai cron dễ làm
Action chạy lỗi âm thầm mà không ai biết.

## Những gì CHƯA làm trong bản này

- `/pdf`, `/excel` của bản Python chưa được port sang bản Supabase này. Deno
  cần thư viện và cách nhúng font khác hẳn Python, làm vội dễ ra PDF vỡ dấu
  mà không ai phát hiện kịp — mình để thành ticket riêng.
- Groq có hạn mức miễn phí theo ngày/phút, hết hạn mức thì bot báo lỗi cho
  người dùng chứ không tự chuyển sang nhà cung cấp khác.
