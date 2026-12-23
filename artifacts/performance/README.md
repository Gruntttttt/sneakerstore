# Hồ sơ và dữ liệu Phần 5/7

| Nhóm | Tệp đang dùng | Phạm vi |
|---|---|---|
| Monitoring | [Snapshot và biểu đồ](monitoring/) | Collector, Grafana, Nginx và overhead theo mốc đã ghi. |
| Docker Local Staging | [CSV 62 dòng](local/performance-results.csv), [fixture và benchmark](local/) | Tách từng loại phép đo. Các dòng latency theo route có thể thuộc cùng một lượt. Manifest, summary và telemetry theo từng run được giữ để tái tạo kết quả. Bản xuất trung gian nằm trong kho hoặc được tái tạo khi chạy bộ xuất. |
| VPS production | [Kết quả](production/performance-results.csv), [telemetry](production/telemetry.csv), [Rate Limiting](production/rate-limit-results.csv), [trước/sau](production/before-after.csv), [biểu đồ](production/charts/) | 11 lượt danh mục Origin với 653 request, một lượt Login đơn lẻ và 724 dòng telemetry. Giữ một quan sát 429 lịch sử và ba cặp LCP lịch sử. Chiến dịch 14:30 hoàn thành cả bốn stage. |
| Bằng chứng đối chiếu | [Evidence](evidence/) | Snapshot theo release, biên bản recovery, nguồn và hash. |
| Nghiệm thu | [Phần 5](../../docs/reports/PART5_MONITORING_REPORT.md), [Phần 7](../../docs/reports/PART7_PERFORMANCE_REPORT.md) | Một ma trận chính thức cho mỗi phần. |

Các CSV bốn lượt và telemetry 98 dòng cũ là tập con của bộ VPS hiện hành. CSV gộp môi trường đã tách thành production và local. Các báo cáo trung gian, biểu đồ trùng, manifest/gói WSL hết hạn và bản gốc từ thư mục `runs/` lưu ở kho riêng ngoài Git. Kho có bản chụp trước khi dọn, checksum từng tệp và nguyên trạng thư mục `runs/`. Ledger WSL nằm trên máy vận hành. Dùng checksum trong báo cáo để truy nguồn. [Cách thu dữ liệu mới](../../docs/MONITORING_PERFORMANCE_GUIDE.md#gói-wsl-và-kết-xuất-bằng-chứng)

## Kho ngoài repository

Bản chụp cleanup ngày 23/12/2026 giữ nguyên cây thư mục, thay đổi chưa commit, `cleanup-inventory.json` và SHA-256 từng file. Kho riêng nằm trong `~/Downloads/sneakerstore-p5p7-archive-20261223/` trên máy bàn giao.

| Đã hợp nhất hoặc lưu trữ | Cách tra cứu |
|---|---|
| Hướng dẫn WSL cũ `loadtest/vps/README.md` | Lệnh audit, export, fixture và đọc log được hợp nhất vào [hướng dẫn vận hành](../../docs/MONITORING_PERFORMANCE_GUIDE.md#gói-wsl-và-kết-xuất-bằng-chứng). |
| Ghi chú DEMO_SAFE 22:45 và kế hoạch WSL hết hạn | [Báo cáo Phần 7](../../docs/reports/PART7_PERFORMANCE_REPORT.md#nguồn-demo_safe-2245) ghi kết quả, provenance và checksum. [Runbook](../../docs/MONITORING_PERFORMANCE_GUIDE.md#đóng-phạm-vi-production) ghi kết cục từng cửa sổ. Bản kế hoạch bàn giao trước cleanup cũng có thể truy lại ở commit `7e40123`. |
| CSV/JSON benchmark 23 lượt và telemetry CSV local trung gian | [CSV local hợp nhất](local/performance-results.csv) giữ đủ 23 lượt và các phép đo khác. `infra/perf-local/results.py` vẫn xuất các file trung gian từ manifest/summary/telemetry còn trong repo. Các đầu ra trung gian được Git bỏ qua. |
| Snapshot idle 17/12, log audit VPS, raw k6 và log hai ca Cart/Checkout local | Tra tên member gốc trong `cleanup-inventory.json`. Summary, đồ thị đang dùng và bằng chứng audit đã lọc vẫn ở repo. |
| Cache Python và metadata Finder | Có trong bản chụp. Python và macOS có thể sinh lại các file này. |

Giữ [Window A/B](../../docs/p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md) vì đây là nguồn trực tiếp của REQ-7.5 và được tài liệu Phần 2/3 sử dụng. Ledger và manifest production gốc tiếp tục lưu ở WSL hoặc kho lịch sử riêng.

Tên archive cleanup mới là `p57-cleanup-20261223-162845.tar.gz`. SHA-256 `1b705f8c4f7628a085f9925f9f477ac92a4e1d17c3ffc30f8c1577dc4c2f4fe9`.
