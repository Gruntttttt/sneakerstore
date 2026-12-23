# Hồ sơ và dữ liệu Phần 5/7

| Nhóm | Tệp đang dùng | Phạm vi |
|---|---|---|
| Monitoring | [Snapshot và biểu đồ](monitoring/) | Collector, Grafana, Nginx và overhead theo mốc đã ghi. |
| Docker Local Staging | [CSV 62 dòng](local/performance-results.csv), [fixture và benchmark](local/) | Tách từng loại phép đo. Các dòng latency theo route có thể thuộc cùng một lượt. Bản xuất benchmark nguyên thủy trong `local/evidence/` giữ phục vụ tái lập. |
| VPS production | [Kết quả](production/performance-results.csv), [telemetry](production/telemetry.csv), [Rate Limiting](production/rate-limit-results.csv), [trước/sau](production/before-after.csv), [biểu đồ](production/charts/) | 11 lượt danh mục Origin với 653 request, một lượt Login đơn lẻ và 724 dòng telemetry. Giữ một quan sát 429 lịch sử và ba cặp LCP lịch sử. Chiến dịch 14:30 hoàn thành cả bốn stage. |
| Bằng chứng đối chiếu | [Evidence](evidence/) | Snapshot theo release, biên bản recovery, nguồn và hash. |
| Nghiệm thu | [Phần 5](../../docs/reports/PART5_MONITORING_REPORT.md), [Phần 7](../../docs/reports/PART7_PERFORMANCE_REPORT.md) | Một ma trận chính thức cho mỗi phần. |

Các CSV bốn lượt và telemetry 98 dòng cũ là tập con của bộ VPS hiện hành. CSV gộp môi trường đã tách thành production và local. Các báo cáo trung gian, biểu đồ trùng, manifest/gói WSL hết hạn và bản gốc từ thư mục `runs/` lưu ở kho riêng ngoài Git. Kho có bản chụp trước khi dọn, checksum từng tệp và nguyên trạng thư mục `runs/`. Ledger WSL nằm trên máy vận hành. Dùng checksum trong báo cáo để truy nguồn. [Cách thu dữ liệu mới](../../loadtest/vps/README.md)
