# Checklist 14 tiêu chí nghiệm thu P5

**Phần 2 và 3 · Cloud VPS và bảo mật** · Đọc cùng [báo cáo P5](HOAN_THIEN_HA_TANG_P5_ZHOST.md) và [hướng dẫn MobaXterm](HUONG_DAN_TRIEN_KHAI_P5_MOBAXTERM.md). Ngày 14/12/2026. Chưa có tiêu chí nào được xác nhận trên VPS thật. Đánh dấu ô cuối sau khi đối chiếu được bằng chứng máy thật và chủ lab xác nhận.

| # | Tiêu chí | Kết quả đã có và giới hạn | Kiểm tra còn lại và ảnh trong hướng dẫn | VPS |
|---|---|---|---|---|
| 1 | Container và Compose production | **Đạt local.** `raw/image-targets.txt`, `logs/build-full.log`, `raw/r3/ports.txt`. Backend runner khác migrate, frontend standalone. Bốn dịch vụ kín, thêm connector là năm. 160 + 256 + 192 + 48 + 96 = 752 MiB. Gateway xoay log 3 × 8 MiB, bốn dịch vụ khác 2 × 3 MiB mỗi dịch vụ. `ctl1` trượt khởi động | 1.1–1.3, 4.7, 5.1–5.3. So digest, profile, cgroup và quyền. 5-01…03 | ☐ |
| 2 | Reverse proxy | **Đạt local.** Nginx riêng dùng socket với tunnel, 8188 chỉ loopback. `logs/nginx-t.log` và `raw/r3/checks.log` có 28/28 ca. D1–D6 kiểm tra BYPASS để cache không che bản hỏng | 5.2, 5.4, 6.2. Giữ HAProxy 80/443. 5-02, 5-04, 6-01 | ☐ |
| 3 | DNS và Cloudflare Tunnel | **Chờ duyệt.** `logs/cloudflared-ingress.log` kiểm quy tắc shop và 404 mặc định. Mẫu để trống COMPOSE_PROFILES. Chưa tạo tunnel hay bản ghi thật | 0.2–0.4 tại bước 6.1. Kiểm đúng một hostname mới, lab5 nguyên trạng. 0-02, 0-03 | ☐ |
| 4 | HTTPS, chuyển hướng và gia hạn | **Một phần.** 301, HSTS và miễn trừ ACME trên mô phỏng tự ký. Chưa có chứng cứ chứng chỉ edge thực, cấp hoặc gia hạn Let's Encrypt tại origin. Profile tls không tự chứng minh đã có chứng chỉ | 6.2–6.3. Đối chiếu tên, hạn, issuer, cơ chế gia hạn theo yêu cầu giảng viên. 0-04, 6-01, 6-02 | ☐ |
| 5 | Tự khởi động và phục hồi | **Đạt local cho crash và treo.** `raw/r*/recovery.json`, `raw/deploy-drill/drill.log` D7. SIGSTOP cả init và Next, một lần restart thật, hai mốc bổ sung giả lập. Không kiểm reboot hoặc timer chạy thực tế. Connector không có Docker healthcheck | 5.3, 7.5–7.6. Kiểm Docker enabled, timer và journal. Không gây sự cố trên máy chung. 7-05, 7-06 | ☐ |
| 6 | CI/CD, deploy và rollback | **Một phần.** D0–D7 đạt với registry loopback, D6 giữ v2/v1 cùng 6 digest. Có gián đoạn API D2–D4. `PATCH_NGUOI_4.diff` là đề xuất, log actionlint không ghi lỗi. Chưa chạy Actions, GHCR hoặc SSH thật | 8.1–8.2. Duyệt riêng workflow, kiểm cả hai phiên bản và schema. 8-01, 8-02 | ☐ |
| 7 | UFW và cổng | **Chờ VPS.** `ports.txt` chỉ publish 127.0.0.1:8188, `checks.log` xác nhận cô lập từ mạng mô phỏng. Không thay rule máy chủ | 1.5, 3.4, 6.6. So UFW trước/sau, cổng 8188/4000/5432 từ ngoài phải đóng. 1-05, 3-03, 6-04 | ☐ |
| 8 | SSH key, sudo, tắt đăng nhập root | **Đạt cấu hình thử.** `raw/config-tests/ubuntu-config-tests.log` kiểm sshd và visudo. ssadmin có sudo, ssdeploy chỉ có lệnh manifest-stdin theo mẫu. Chưa tạo tài khoản thật | 2.1–2.6. Kiểm phiên thứ hai và console trước thay đổi được duyệt. 2-01…03 | ☐ |
| 9 | Fail2ban trên 8686 | **Đạt cấu hình thử.** Jail sshd dùng systemd, nftables, 5 lần/10 phút, ban đầu 1 giờ. Regex khớp 3/3 mẫu. Chưa ban IP thật | 3.1–3.3. Kiểm jail hiện hữu và đường cứu hộ. Không ghi đè jail lab. 3-01, 3-02 | ☐ |
| 10 | Rate limit | **Đạt cơ chế local.** Burst có 429, không 5xx. IP khác vẫn hoạt động, cửa sổ mở lại. k6 rate-limit đạt 3/3. Auth và checkout vẫn trượt, xem mục 6.3 báo cáo | 7.1. Đối chiếu Nginx web/API/auth/upload và limiter checkout ở ứng dụng. 7-01 | ☐ |
| 11 | WAF | **Đạt origin local.** `checks.log` ghi ca đường dẫn bị chặn, TRACE 405, body quá lớn 413 và tìm kiếm hợp lệ. Chưa kiểm managed rules thật | 7.2. Ghi trạng thái Cloudflare sẵn có, không thay rule zone. 7-02 | ☐ |
| 12 | Nguồn proxy và IP khách | **Đạt local.** Chỉ socket tin CF-Connecting-IP. Header thiếu bị từ chối, host lạ 444, loopback không tin header giả. `events.jsonl` và `checks.log`. IP VPS còn lộ qua load | 6.5–6.6. Đối chiếu IP khách, peer và cổng origin. 6-03, 6-04 | ☐ |
| 13 | Cô lập PostgreSQL và phân quyền | **Đạt local.** `raw/r*/isolation.json` 14/14 gồm cả kiểm tra mạng và bí mật. DB internal, tách ss_owner, ss_app và ss_readonly. Từ chối superuser TCP, DDL và sửa lịch sử migration | 5.2–5.3. Kiểm network và quyền ở môi trường được duyệt. 5-02 | ☐ |
| 14 | ENV, bí mật và bản sao | **Đạt local với giới hạn.** `raw/config-tests/make-secrets-test.log`, `isolation.json` và `backup-restore.log`. Kiểm UID và mode trong Ubuntu. Bind Windows ghi 644 cho manifest, chưa chứng minh mode trên VPS. Khóa GPG riêng ở PC | 4.2–4.5, 7.3–7.4. Kiểm quyền từng file, sao lưu ngoài máy, giải mã và restore verify cô lập. 4-01, 7-03, 7-04 | ☐ |

## Điều kiện ký nghiệm thu

- [ ] Chủ máy xác nhận mức nền và thời gian thao tác. Triển khai kín cần đạt ngưỡng cài lần đầu 1.183 MiB MemAvailable và 5.360 MiB đĩa trống cùng mọi kiểm tra preflight. Dừng khi tài nguyên hoặc lab thay đổi bất thường theo mục 9 của hướng dẫn.
- [ ] Đã kiểm tra bản phát hành chính xác, rollback ứng dụng, khả năng phục hồi dữ liệu và các giới hạn k6 trên bản được duyệt. Không dùng kết quả `r1–r3` để thay cho đối chứng `ctl1`.
- [ ] Nhóm đã xét riêng từng đề xuất. DNS, Tunnel, SSH, Fail2ban và CI chỉ nghiệm thu phần thực sự đã làm, có ảnh cùng thời gian. Chưa đủ bằng chứng thì giữ ô trống.

Người kiểm tra ____________________  Thời điểm ____________________  Bản phát hành ____________________
