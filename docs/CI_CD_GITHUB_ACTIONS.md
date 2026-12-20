# SneakerStore · Từ commit đến bản chạy trên VPS

Mở [GitHub Actions](https://github.com/Gruntttttt/sneakerstore/actions/workflows/ci-cd.yml) và chọn một lượt chạy theo commit. Bấm từng job để xem thời gian, log của mỗi bước và bước đầu tiên báo lỗi.

## 1. Đọc quy trình theo thứ tự

| Sự kiện | GitHub-hosted Runner thực hiện |
| --- | --- |
| Push `feature/cicd`, PR vào `main`, chạy thủ công trên nhánh thử | Chạy CI Docker và diễn tập rollback. Không dùng khóa VPS. |
| Push hoặc chạy thủ công trên `main` | Sau khi hai job đầu đạt, build và push ba image production lên GitHub Container Registry (GHCR). Lưu artifact `release-manifest`. |
| Như dòng trên, kèm biến repository `DEPLOY_ENABLED=true` | Job deploy dùng SSH tới VPS, đợi kiểm tra hoặc rollback, rồi trả trạng thái về Actions. |

[ci-cd.yml](../.github/workflows/ci-cd.yml) nối các job bằng `needs`. Nếu test thất bại, job publish bị bỏ qua, kéo theo job deploy. Một lượt xanh với deploy là `Skipped` chưa chứng minh VPS đã cập nhật.

- **CI** ghép [Compose gốc](../docker-compose.yml) và [cấu hình CI](../.github/compose.ci.yml). Hai Dockerfile chạy `npm ci` và build từ lockfile. Runner chạy ESLint, TypeScript, tạo DB tạm, migration, seed, Vitest gồm cả test ghi dữ liệu và kiểm tra HTTP. Các volume CI bị gỡ cuối job.
- **Publish** dùng target `runner` cho API và web, `migrate` cho Prisma. Mỗi image có tag là Git SHA. File `release.env` trong artifact chứa ba digest cố định và `APP_VERSION`. Không đưa token vào artifact.
- **Deploy** kiểm tra SHA còn là đầu nhánh main, chỉ cho một lượt SSH triển khai tại một thời điểm. VPS đã cài [deploy.sh](../infra/zhost/deploy.sh) sẽ nhận manifest, kiểm tra tài nguyên, pull image, backup khi có DB đang chạy, migrate và cập nhật dịch vụ bằng Compose. Không build hoặc seed demo trên VPS.
- **Xác minh** do [verify.sh](../infra/zhost/verify.sh) chạy qua gateway nội bộ `127.0.0.1:8188`. Script kiểm tra trang chủ, danh sách sản phẩm, API, kết nối DB và SHA web/API, kể cả lỗi trang trả HTTP 200 nhưng hiện thông báo ngừng dịch vụ. DNS và Cloudflare công khai cần kiểm tra riêng khi đã bật tunnel.

## 2. Xử lý quyền GitHub trước khi bật deploy

[Lượt main cũ](https://github.com/Gruntttttt/sneakerstore/actions/runs/50259266833) đã nhận `Packages: write` nhưng GHCR trả `permission_denied: read_package`. Chủ package kiểm tra các package hiện có dưới tài khoản Gruntttttt, đặc biệt `sneakerstore-backend`, rồi `sneakerstore-frontend` và `sneakerstore-backend-migrate`.

1. Vào **Packages → chọn package → Package settings → Manage Actions access → Add repository**. Chọn `Gruntttttt/sneakerstore`, cấp **Write**. Nếu chưa có package, kiểm tra quyền tạo package của chủ namespace và chính sách Actions. Xem [hướng dẫn của GitHub](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility).
2. Ở [Settings → Secrets and variables → Actions](https://github.com/Gruntttttt/sneakerstore/settings/secrets/actions), tab **Variables**, giữ `DEPLOY_ENABLED` trống hoặc `false`. Nếu cần, đặt `NEXT_PUBLIC_APP_URL` bằng URL HTTPS của shop trước khi build. Mặc định là `https://sneakerstore.duonghieuduc.id.vn`. URL này phải khớp `.env.prod` trên VPS.
3. Xem kết quả PR và merge khi đã duyệt. Xác nhận lần chạy trên `main` có ba image cùng SHA và artifact `release-manifest`. GitHub tự cấp `GITHUB_TOKEN` theo job, không cần tự tạo PAT. Job SSH chỉ nhận quyền đọc package.

## 3. Chuẩn bị VPS một lần

Quản trị viên thực hiện qua phiên SSH quản trị hiện có. Máy dùng chung cần có bộ cấu hình P5 trong `/opt/sneakerstore`, Docker Compose production, secret files, khóa công khai GPG nhận backup, systemd slice và guard. Nếu chưa cài, theo [hướng dẫn Zhost, mục 0–4](p5/HUONG_DAN_TRIEN_KHAI_P5_MOBAXTERM.md) với gói host từ commit hạ tầng đã duyệt. Không chép đè cấu hình của máy đang vận hành. Các lần triển khai ứng dụng sau chỉ gửi digest, nên thay đổi script hoặc Compose production cần cập nhật riêng trên host.

```bash
z=/opt/sneakerstore/infra/zhost
sudo test -x "$z/deploy.sh" && sudo test -x "$z/verify.sh"
sudo "$z/preflight.sh"
```

Tạo **khóa riêng cho CI** trên máy quản trị, ngoài thư mục repo. Ví dụ trong PowerShell, dùng tên mới nếu file đã tồn tại. Nếu khóa có passphrase, lưu passphrase trong repository secret `VPS_SSH_KEY_PASSPHRASE`. Runner dùng ssh-agent để mở khóa trong job deploy.

```powershell
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\sneakerstore_ci" -C sneakerstore-ci
```

Trên VPS, dùng tài khoản riêng `ssdeploy` không thuộc nhóm docker hoặc sudo. Nếu cần tạo tài khoản mới, dùng `sudo adduser --disabled-password --gecos "" ssdeploy`. Cài cấu hình giới hạn lệnh như sau.

```bash
sudo install -d -m 700 -o ssdeploy -g ssdeploy /home/ssdeploy/.ssh
sudoedit /home/ssdeploy/.ssh/authorized_keys
sudo chown ssdeploy:ssdeploy /home/ssdeploy/.ssh/authorized_keys
sudo chmod 600 /home/ssdeploy/.ssh/authorized_keys
sudo visudo -cf "$z/sudoers.d/sneakerstore-deploy" &&
  sudo install -m 440 -o root -g root "$z/sudoers.d/sneakerstore-deploy" /etc/sudoers.d/sneakerstore-deploy
sudo -l -U ssdeploy
```

Trong `authorized_keys`, thêm đúng một dòng theo [mẫu forced command](../infra/zhost/ssh/ssdeploy.authorized_keys.example). Giữ nguyên phần `restrict,command="... --manifest-stdin"`, thay phần bắt đầu bằng `ssh-ed25519` bằng cả dòng của file `.pub`. Không thêm bản sao khóa không giới hạn. [Sudoers mẫu](../infra/zhost/sudoers.d/sneakerstore-deploy) chỉ cấp quyền chạy lệnh này.

## 4. Khai báo Secrets rồi bật CD

Job deploy dùng environment `production`. Trong [Settings → Environments](https://github.com/Gruntttttt/sneakerstore/settings/environments), quản trị viên có thể giới hạn Deployment branches cho `main`. Năm secret dưới đây được khai báo ở **Settings → Secrets and variables → Actions → Repository secrets**. Nếu quản trị viên đặt secret cùng tên trong environment `production`, job deploy sẽ dùng giá trị của environment.

| Secret | Cách lấy |
| --- | --- |
| `VPS_HOST` | IP hoặc DNS quản trị mà runner truy cập được, không kèm user, giao thức hoặc port. Workflow dùng `ssdeploy` và cổng `8686`. |
| `VPS_SSH_KEY` | Toàn bộ khóa **riêng** dành cho `ssdeploy`, giữ nguyên dòng đầu/cuối và xuống dòng. Khóa công khai tương ứng phải có trong `/home/ssdeploy/.ssh/authorized_keys` theo mục 3. Khóa quản trị dùng chung của `ssadmin` chỉ dùng cho phiên quản trị. |
| `VPS_KNOWN_HOSTS` | Một dòng dạng `[HOST]:8686 ssh-ed25519 AAAA...` với HOST giống hệt `VPS_HOST`. Lấy hai trường cuối từ `sudo cat /etc/ssh/ssh_host_ed25519_key.pub` qua console VPS đã xác thực. Đây là khóa công khai của **máy chủ**, khác khóa CI. |
| `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` | Khi SSH chỉ qua Tailscale, quản trị viên mạng cấp OAuth client có quyền ghi `auth_keys` và tag `tag:ci`. Cấp đường mạng từ tag đó tới đúng VPS TCP 8686. Xem [Tailscale GitHub Action](https://github.com/tailscale/github-action). |

Trong **Repository variables**, đặt `USE_TAILSCALE=true` nếu dùng mạng quản trị Tailscale của Zhost. Không mở SSH công khai chỉ để runner truy cập. Bật `DEPLOY_ENABLED=true` sau khi xác nhận quyền GHCR, kết nối, cấu hình và tài nguyên VPS. Trên Actions chọn **Run workflow → main**, để `fail_test` tắt. Thay đổi biến không tự khởi động một lượt chạy. Những lần push main sau sẽ tự chạy.

## 5. Kiểm thử và đọc kết quả

Hai lượt chạy ngày 18/12/2026 trên nhánh `feature/cicd`, commit `1372c60`, có thể dùng để đối chiếu log.

- [Lượt CI thành công](https://github.com/Gruntttttt/sneakerstore/actions/runs/50271990673) chạy 16 test trong 4 file, kiểm tra ba container healthy và gọi HTTP thành công. Job CI mất 3 phút 59 giây. [Job diễn tập 19 giây](https://github.com/Gruntttttt/sneakerstore/actions/runs/50271990673/job/155056417282) xác minh các nhánh xử lý lỗi trong script.
- [Lượt cố ý gây lỗi](https://github.com/Gruntttttt/sneakerstore/actions/runs/50271999911) ghi `AssertionError: expected 1 to be 2` và exit code 1. Publish và deploy đều bị bỏ qua. Cả hai lượt chạy ở nhánh thử, chưa kiểm chứng quyền ghi GHCR hay SSH tới VPS.

| Tình huống | Cách thử và dấu hiệu đạt |
| --- | --- |
| CI đạt | Push nhánh thử, mở log Vitest và kiểm tra website/API/DB. Cả CI và drill xanh. |
| Mã nguồn trượt test | Run workflow với `fail_test` bật. Một test tạm trong container cố tình so sánh 1 với 2. Bước Vitest đỏ, publish/deploy bị bỏ qua. Không sửa mã nguồn nhánh. |
| Deploy thành công, lỗi migrate, lỗi startup, DB hoặc web lỗi | Job drill chạy [test-deploy.sh](../.github/test-deploy.sh) trên Linux. Dùng parser, worker và verify thật với Docker, backup và HTTP mô phỏng. Xem các dòng `PASS`, `ROLLBACK` và `running release restored and verified`. |
| Deploy thật | Lượt main phải có job SSH xanh, log kiểm đúng SHA cho cả hai ứng dụng và `run ... finished with status 0`. Kiểm thêm website qua trình duyệt khi đã public. |
| Rollback thật trên máy thử | Chuẩn bị staging riêng có bản tốt A. Dùng manifest của B đã duyệt nhưng có lỗi healthcheck trên staging, triển khai qua `sudo /opt/sneakerstore/infra/zhost/deploy.sh --manifest "$HOME/candidate.env"`. Mong đợi mã thoát 1, log khôi phục A. Chạy `sudo /opt/sneakerstore/infra/zhost/verify.sh SHA_CUA_A` và kiểm tra `release.env` vẫn ghi A. |

Lần đầu chưa có bản ổn định để khôi phục. Lỗi trước khi đổi ứng dụng giữ bản cũ. Lỗi sau khi đổi khiến worker khôi phục và xác minh lại bản đã chạy trước đó. Lượt deploy vẫn báo **failed** dù rollback thành công. Rollback chỉ đổi image, không tự hạ schema DB. Dùng migration tương thích ngược và kiểm tra backup trước khi đổi schema.

Nếu mất SSH hoặc Actions bị hủy, worker trên VPS có thể còn chạy. Đọc ID trong log, đối chiếu `/var/lib/sneakerstore/deploy/<id>.log` và `<id>.rc` bằng sudo trước khi thử lại. Để ngừng tự động triển khai cho các lượt sau, đặt `DEPLOY_ENABLED=false`.
