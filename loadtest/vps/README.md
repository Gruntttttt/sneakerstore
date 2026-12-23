# Gói WSL Phần 5 và Phần 7

Dùng từ root checkout của repo trên Windows WSL mirrored. Lưu ledger và artifact gốc dưới `~/.local/state/sneakerstore/p7-runs`. Chỉ chuyển CSV đã lọc sang Git. [Kế hoạch, ngân sách và phê duyệt](../../docs/PART7_PRODUCTION_TEST_PLAN.md)

Dùng Bash trong WSL từ repo đã đồng bộ và nạp `P7_VPS_SSH_TARGET`, `P7_SSH_IDENTITY` và `P5_NODE_EXPORTER_INSTANCE` từ cấu hình riêng. Khối khởi động dưới đây thu audit trước, tạo draft `approved: false` và chỉ chuyển sang chế độ phát tải khi có đường dẫn manifest đã được duyệt riêng. Luồng ghi, A/B cấu hình và thử ngưỡng 429 nằm ngoài phạm vi khối này.

```bash
set -e
: "${P7_RELEASE:?Set the verified release SHA}"
: "${P7_CAMPAIGN:?Set the new campaign ID}"
: "${P7_WINDOW_START:?Set the approved start with timezone}"
: "${P7_WINDOW_END:?Set the approved end with timezone}"
release=$P7_RELEASE
campaign=(--campaign "$P7_CAMPAIGN" --release "$release"
          --start "$P7_WINDOW_START" --end "$P7_WINDOW_END")
bash loadtest/vps/session.sh audit "$release" p7-20261223-1400
bash loadtest/vps/session.sh prepare "${campaign[@]}"
if [[ -n "${P7_APPROVED_MANIFEST:-}" ]]; then
  bash loadtest/vps/session.sh run "${campaign[@]}" --approval "$P7_APPROVED_MANIFEST"
fi
```

Nếu audit thất bại hoặc lệch release, chuỗi dừng. Audit và prepare không chạy k6 workload. Khi đã chuẩn bị xong và manifest được duyệt, có thể chạy riêng dòng `session.sh run` với cùng bộ tham số. Wrapper truyền Run ID tương ứng; Safety Controller hỏi **Có/Không** đúng một lần cho mỗi stage và hiển thị ngân sách. Chọn **Không** hoặc bỏ trống sẽ dừng chuỗi. Nhập sudo tại Terminal. Controller tiếp tục quản lý ledger, ngân sách, cooldown và điều kiện dừng. Các CSV và biểu đồ sau mỗi lượt nằm ở `~/.local/state/sneakerstore/p7-results/<campaign>/`.

Kết xuất lại bằng chứng có sẵn mà không chạy workload:

```sh
python3 -B loadtest/vps/export_full.py --release RELEASE_SHA --run /private/run-dir --out /private/review
python3 -B loadtest/vps/chart.py /private/review p7-YYYYMMDD-HHMM
```

Bốn đầu ra là `performance-results.csv`, `telemetry.csv`, `rate-limit-results.csv` và `before-after.csv`. CSV nền ở [production](../../artifacts/performance/production). Trường trống biểu thị dữ liệu thiếu. Cột tỷ lệ từ 0 đến 1. Không nhập vào CSV dữ liệu fixture, stage dự thảo, credential hoặc raw log.

### Kiểm fixture và log 429 chỉ đọc

Từ máy đã được cấp quyền, chạy truy vấn fixture bằng role PostgreSQL chỉ đọc. Nhập mã tài khoản, SKU và tag đã duyệt qua biến. Kết quả chỉ có boolean và số đếm cho bản chụp trước/sau.

```bash
psql -X -qAt -v ON_ERROR_STOP=1 \
  -v fixture_user_id="$FIXTURE_USER_ID" -v fixture_sku="$FIXTURE_SKU" \
  -v run_tag="$FIXTURE_RUN_TAG" -f loadtest/vps/fixture-audit.sql
```

Trên máy có quyền đọc log, nối cửa sổ access log cần đối chiếu vào bộ phân loại. Chỉ chuyển JSON tổng hợp đã lọc về máy bàn giao khi cả pipeline thành công. Nếu không có bản ghi Shop, cửa sổ đó thiếu bằng chứng. Ghi `upstream_429` cho tới khi ghép được bằng chứng với tầng ứng dụng cụ thể.

```bash
set -o pipefail
docker logs --since "$AUDIT_FROM_UTC" --until "$AUDIT_TO_UTC" "$GATEWAY_CONTAINER" 2>/dev/null |
  python3 -B loadtest/vps/rate-log-audit.py
```
