# Nguồn kết quả · DEMO_SAFE Origin 22:45 UTC+7

Run p7-20261222-2245-demo-safe-origin thuộc cửa sổ được duyệt **22:45–23:00 ngày 22/12/2026 UTC+7**. Người vận hành xác nhận WSL trả PREVIOUS_SLOT_CLEAR, preflight có hai mẫu khỏe lúc 22:40:20, bốn probe monitoring đạt và không có alert Pending/Firing. Lượt thực thi có hai mẫu preflight mới, bốn mẫu trong workload và hai mẫu cooldown. Kết quả PASS và cooldown VERIFIED được đối chiếu qua cả hai CSV kết quả và CSV telemetry.

Bốn tệp WSL được giữ nguyên tại artifacts/performance/runs/p7-20261222-2245-demo-safe-origin/originals/ trên máy bàn giao. Đường dẫn trên là tên nguồn. Bản gốc đã chuyển nguyên trạng sang kho riêng ngoài Git. Bản lưu được đối chiếu byte theo byte với MacBook Downloads.

| Tệp nguồn trong Downloads | SHA-256 |
|---|---|
| part7-vps-performance-results.csv | 98728f8c21538f875db54ceb8492df23b909c179cefc58e369e2c3a0dcba76c3 |
| part7-vps-telemetry.csv | fdd9769d92a9ba44bcb46d3d051f705bbfc6cb98ee0db64b60dd88461689cc20 |
| part7-performance-results (1).csv | b90ed87d88728d9d2bf702c7de769f8bef44a835a5c2d748030fb430936ba859 |
| part7-vps-performance-summary.md | c8f7f4f91a02f7ecdeaa1b0845bb4b159716eb6734f3bb71da7737071b45d971 |

Checksum bằng chứng phía runner lưu trong CSV là 7883248af19a0e3e463e1f82810a24617ae5e8c1523a5bcf7e23501cdd3192c1. Checksum này nhận diện tập manifest, summary và telemetry thô phía WSL. Bốn checksum trên nhận diện các tệp xuất đã nhận trên Mac.

Hợp nhất 66 dòng nguồn local với 53 dòng xuất WSL. Khóa gồm Run ID, môi trường, loại phép đo, biến thể, route và concurrency. Mức đồng thời 1 và 2 của POST Login là phép đo riêng trong cùng Run ID. Loại 52 bản ghi trùng và thay một dòng dự thảo NOT_RUN bằng kết quả quan sát. CSV ngày 22/12 có 66 dòng, giữ 62 dòng local/fixture và đủ bốn lượt Origin. CSV telemetry dùng khóa Run ID, timestamp UTC, phạm vi và service, giữ đủ 98 dòng. [CSV tổng hợp](../local/performance-results.csv) · [CSV VPS](../production/performance-results.csv) · [CSV telemetry](../production/telemetry.csv)
