# Giao việc Flex cho SC-MatchPPO trong AIMS

Ngày giao 02/12/2026. Ưu tiên P0.

Phối hợp với [Backend](2026-12-02-backend-sg-matchppo.md) và [Frontend](2026-12-02-frontend-sg-matchppo.md). Dùng hợp đồng API trong brief Backend và trace tham chiếu do chủ dự án cung cấp.

Dùng [runtime SC-MatchPPO và hợp đồng API nội bộ](../../sc_matchppo_runtime/README.md) làm điểm tích hợp.

## Kết quả cần đạt

Có bộ kịch bản tái lập, fixture dùng chung và kiểm thử toàn luồng qua UI, API và PostgreSQL. Flex sở hữu catalogue, harness, kiểm tra tích hợp, runbook và bằng chứng nghiệm thu. Chủ dự án giữ mã nguồn, runtime và checkpoint trong môi trường riêng, chạy tham chiếu và xuất các trace ở mức dữ liệu API. Flex kiểm thử bản tích hợp trên AIMS staging với tài khoản test.

Flex có thể bắt đầu ngay với fixture, ma trận test, môi trường DB riêng và phép kiểm tra hồi quy JCST. Báo cáo nghiệm thu ghi riêng kết quả fixture và kết quả chạy runtime thật.

## Hạng mục triển khai

### 1. Chốt bản tích hợp và bàn giao dữ liệu mẫu

- Cùng hai nhóm chọn base SHA có phần frontend 2D/3D cần giữ. Đối chiếu với các commit bổ sung observation/incident trên remote và ghi SHA tích hợp trong runbook. Dùng checkout được thống nhất để kiểm thử.
- Tạo fixture theo OpenAPI cho phiên mới, đang chạy, mất tín hiệu, đang chờ duyệt, công việc đã hoàn tất và phiên đã kết thúc. Có các cặp hợp lệ và ví dụ bị chặn vì sai kỹ năng, thợ bận hoặc vượt ca. Thêm lỗi stale, runtime unavailable và bản đọc sau reload. Cùng Backend kiểm fixture với schema. Frontend dùng đúng bộ fixture này.
- Chuẩn bị harness chạy qua AIMS staging. Đầu vào gồm phiên bản API, release ID, preset và seed hoặc mã chuỗi nhiễu, trace hành vi được phép chia sẻ và cách chạy smoke qua AIMS. Chủ dự án xác minh mã nguồn/checkpoint trong môi trường riêng. Khi staging hoặc trace còn thiếu, ghi ca đang chờ và tiếp tục kiểm tra schema, API với fixture và UI.

### 2. Xây catalogue kịch bản có thể tái lập

Chọn seed kỹ thuật trên cấu hình 4 dây chuyền × 6 máy, 3 kỹ thuật viên, ca 4 giờ. Chạy bộ xác minh với giới hạn seed hoặc thời gian đã chốt tại M0. Dùng cùng lịch cảm biến và chuỗi nhiễu cho SC-MatchPPO và Dynamic Priority trong mỗi phép so sánh.

| Kịch bản | Mốc phải xác minh |
| --- | --- |
| **Độ phủ ổn định** | 12/24 máy có cảm biến từ đầu. Theo được ít nhất một công việc PM hoặc CM từ đề xuất tới khi hoàn thành. |
| **Mất tín hiệu giữa phiên** | Cùng mặt nạ khởi tạo với kịch bản đối chiếu. Tại giờ đã công bố, một nhóm máy chuyển sang mất tín hiệu và biểu đồ để trống tại các giờ thiếu dữ liệu. Hai controller có cùng lịch cảm biến. |
| **Phân công dưới ràng buộc ca** | Có cặp bị loại do kỹ năng, người đang bận hoặc thiếu giờ còn lại. Mở được cả trường hợp có lựa chọn thay thế và trường hợp WAIT hợp lệ. |
| **Tác động tại cấp dây chuyền** | Có mốc dừng hoặc hoạt động trở lại theo ngưỡng của runtime. Dashboard, Activity và chi phí ghi cùng diễn biến khi xem lại. |

Một seed có thể đáp ứng nhiều ca nếu mọi mốc đều có assertion riêng. Ghi preset, seed/tape, mask ban đầu, giờ dropout nếu có, bản phát hành, policy, horizon, các mốc tìm được và kết quả check. Các seed chỉ được gắn trạng thái đã xác minh sau khi chạy bằng runtime thật. Nếu hết ngân sách mà chưa thấy một mốc, ghi phạm vi đã tìm và lý do để nhóm đánh giá phần còn thiếu.

### 3. Đối chiếu hành vi và chạy toàn luồng

| Nhóm kiểm tra | Ca nghiệm thu |
| --- | --- |
| **Đối chiếu với trace tham chiếu** | Từ cùng release ID, preset, seed hoặc mã chuỗi nhiễu và lịch mask, đối chiếu kết quả AIMS với trace do chủ dự án xuất. So sánh phân công theo giờ, quan sát được phép hiển thị, PM/CM, giờ dừng và từng thành phần chi phí. Chốt dung sai cho số thực. Kiểm chứng mốc dropout và tổng vi phạm của từng controller. |
| **Duyệt và reload** | Qua web thật, tạo phiên → tới sự cố hoặc dropout → mở máy → approve và override ở các ca riêng → quan sát hoàn tất → reload đúng giờ, công việc, đề xuất và lịch sử. Chạy thêm ca khởi động lại process trước khi tiếp tục phiên. |
| **Ràng buộc và cạnh tranh** | Thử trùng thợ, trùng máy, sai kỹ năng, ngoài ca, đang bận, vượt ca và PM chưa đủ điều kiện. Phương án sai giữ nguyên giờ, trạng thái và lịch sử quyết định đã chốt. Hai tab chốt cùng revision chỉ có một lần được ghi. Thử mất response rồi retry, kể cả sau khi có một lệnh mới. |
| **Compare và What-if** | Compare dùng cùng điều kiện ngoại sinh và cùng khoảng đo. What-if sao chép đúng revision đang duyệt, thay một quyết định và giữ cùng controller cho đoạn tiếp diễn. Thử override giống đề xuất để xác nhận hai nhánh trùng nhau. Kiểm tra cả snapshot, revision, lịch sử và audit của nguồn sau khi chạy nhánh. |
| **Lỗi và tương thích** | Thiếu runtime/artifact trả trạng thái rõ trên UI. Test owner khác, role không có quyền ghi, session hết horizon, timeout, dữ liệu 3D không khả dụng và link/replay JCST hoặc Joint MBRL/Direct cũ. Kiểm tra migration trên schema mới và schema đã có phiên cũ. |

Kiểm thử UI toàn luồng dùng web, Express, PostgreSQL và runtime SC-MatchPPO thật trên AIMS staging. Dùng schema hoặc database kiểm thử riêng và tài khoản test cho các vai trò cần xác minh. Ghi phiên bản API, preset, release ID, SHA tích hợp và lệnh chạy. Dùng log, ảnh hoặc video đã bỏ thông tin truy cập. Các lượt demo dùng để xác minh chức năng. Mỗi policy có thể tốt hơn hoặc kém hơn trong một kịch bản cụ thể.

## Mốc và bàn giao

| Mốc | Đầu ra |
| --- | --- |
| **M0 · Fixture và kế hoạch** | Chốt base SHA, fixture có schema, preset, tiêu chí seed, budget và ma trận kiểm thử. Gửi mẫu sớm để Backend và Frontend làm song song. |
| **M1 · Harness và môi trường** | Có lệnh chạy fixture/API/browser và môi trường DB riêng. Bàn giao dữ liệu mẫu cùng ghi chú phần đã xác minh trên fixture. |
| **M2 · Runtime thật** | Có catalogue kèm trace và kết quả parity. Chạy luồng duyệt/reload, lỗi, race và idempotency trên bản tích hợp cùng runtime. |
| **M3 · Nghiệm thu bản mặc định** | Chạy Compare/What-if, kiểm hồi quy các entrypoint cũ và tổng hợp ca đạt, lỗi còn mở và ca bị chặn. Chỉ chốt chuyển mặc định sau khi toàn bộ ca bắt buộc chạy qua. |

Nộp PR Flex gồm fixture, harness, catalogue, hướng dẫn trình diễn và báo cáo test theo SHA. Mỗi lỗi cần có preset, seed/revision/giờ, thao tác tái hiện, expected/actual và bằng chứng. Dùng [integration test phiên JCST](../../backend/tests/integration/jcst-demo.postgres.test.js) làm điểm xuất phát và đối chiếu browser test Dispatch Simulator nếu nhóm đưa bản frontend cục bộ vào nhánh tích hợp.
