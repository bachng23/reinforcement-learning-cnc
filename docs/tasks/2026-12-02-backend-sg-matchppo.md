# Giao việc Backend cho SC-MatchPPO trong AIMS

Ngày giao 02/12/2026. Ưu tiên P0.

Phối hợp với [Frontend](2026-12-02-frontend-sg-matchppo.md) và [Flex](2026-12-02-flex-sg-matchppo.md).

Dùng [runtime SC-MatchPPO và hợp đồng API nội bộ](../../sc_matchppo_runtime/README.md) làm điểm tích hợp.

## Kết quả cần đạt

AIMS tạo, tiến, đóng và mở lại được phiên điều phối PM/CM theo giờ. Engineer có thể duyệt hoặc chỉnh một phương án phân công, so sánh hai controller trên cùng kịch bản và thử một phương án khác từ đúng giờ đang duyệt. API và PostgreSQL giữ trạng thái, phân quyền và audit nhất quán qua tải lại, retry và thao tác từ nhiều tab.

Chủ dự án giữ repo nghiên cứu và checkpoint trong môi trường riêng, đồng thời triển khai runtime dưới dạng dịch vụ Python có xác thực. Backend sở hữu client gọi dịch vụ, API cho frontend, persistence và audit. Backend dùng đặc tả API nội bộ, fixture và release ID để triển khai từ M0. Nghiệm thu với policy thật chạy qua AIMS staging khi dịch vụ sẵn sàng.

## Hợp đồng chung cho ba nhóm

- Một bước vật lý bằng **1 giờ mô phỏng**. Preset đầu tiên có **4 dây chuyền × 6 máy, 3 kỹ thuật viên, ca 4 giờ**. Có hai preset bắt đầu ở mức 50% máy có cảm biến, một giữ độ phủ và một mất một phần tín hiệu giữa phiên. Flex xác minh seed, mốc dropout và mốc sự kiện trước khi công bố catalogue.
- API công khai dùng ID ổn định cho dây chuyền, máy, kỹ thuật viên, đề xuất, công việc và sự cố. Một phân công gồm `technicianId`, `machineId`, loại `PM` hoặc `CM`, và `durationHours`. Khi gửi override, client chỉ gửi cặp ID. Runtime xác định loại và thời lượng từ trạng thái hiện tại. Danh sách phân công rỗng là WAIT và các công việc đang chạy tiếp tục.
- Mọi bản đọc trạng thái mang `sessionId`, `revision`, `hour` và `stepSeconds`. Một đề xuất có thể tăng revision tại cùng giờ. `advance` đưa phiên tới giờ sau hoặc trả đề xuất ở trạng thái `REVIEW`. Trong `REVIEW`, `approve` hoặc `override` chốt đúng `proposalId` và tiến một giờ. `COMPLETE` là kết thúc horizon đã ghi khi tạo phiên.
- Bản đọc công khai gồm topology, trạng thái quan sát được của máy, cảm biến, roster, công việc đang chạy, KPI và đề xuất đang chờ. Trạng thái cảm biến phân biệt đang có dữ liệu, chưa được gắn và đã mất tín hiệu. Giá trị thiếu trả `null`. Dữ liệu ẩn và trạng thái nội bộ của policy lưu ở phía server. Dự báo 3h/6h chỉ trả khi runtime hỗ trợ và phải kèm định nghĩa chỉ số.
- KPI dùng chung định nghĩa giữa Dashboard, Compare và What-if. Đơn vị gồm giờ mô phỏng, tỷ lệ sẵn sàng và đơn vị chi phí mô phỏng. Tách PM, CM, downtime có trọng số, phạt dừng dây chuyền và setup. So sánh phải ghi rõ khoảng giờ được tính, chính sách, bản phát hành và nguồn kịch bản.

### API đề xuất chốt tại M0

Prefix `/api/v1/research/sc-matchppo`. Dùng envelope và quy ước xác thực của API research hiện tại.

| Điểm vào | Hợp đồng cần bàn giao |
| --- | --- |
| `GET /capabilities` | Preset, controller, giới hạn cấu hình và trạng thái sẵn sàng của bản phát hành. |
| `POST /sessions` | Preset, seed nếu preset cho phép, chế độ duyệt và `Idempotency-Key`. Trả phiên ở giờ đầu. |
| `GET /sessions/:id` | Bản đọc tại một revision với topology, máy, thợ, KPI, đề xuất và công việc đang chạy. |
| `GET /sessions/:id/events` | Cursor và bộ lọc máy hoặc loại sự kiện. Trả ID sự kiện, thứ tự, giờ mô phỏng, loại và tham chiếu liên quan. |
| `POST /sessions/:id/commands` | `advance`, `approve`, `override` với `expectedRevision` và `Idempotency-Key`. Hai lệnh duyệt dùng `proposalId` và lý do theo hợp đồng. |
| `POST /sessions/:id/comparisons` | So sánh SC-MatchPPO và Dynamic Priority từ cùng trạng thái khởi tạo, lịch cảm biến và chuỗi nhiễu, trên cùng khoảng giờ. |
| `POST /sessions/:id/what-if` | Cùng giờ, revision và proposal đang duyệt. So sánh đề xuất gốc với một phương án hợp lệ khác, sau đó dùng cùng controller cho phần tiếp diễn của hai nhánh. |

Chốt tại M0 mã lỗi có cấu trúc cho phiên hoặc đề xuất cũ (`409`), phương án không hợp lệ (`422`) và runtime hoặc release chưa sẵn sàng (`503`). Phương án lỗi phải có mã lý do để frontend gắn vào đúng cặp hoặc hàng. Backend bàn giao OpenAPI cùng payload ví dụ cho phiên đang chạy, đang duyệt, mất tín hiệu và các lỗi chính.

## Hạng mục triển khai

1. **Client nội bộ và trạng thái sẵn sàng.** Gọi runtime từ Express bằng thông tin xác thực dịch vụ giới hạn theo môi trường, lưu trong cấu hình triển khai phía server. Client có timeout và kiểm tra phiên bản API/release. Dùng release ID để khôi phục phiên cũ và trả lỗi rõ khi dịch vụ hoặc release chưa sẵn sàng. Backend và Flex kiểm thử policy thật qua AIMS staging. Trình duyệt chỉ gọi API AIMS.
2. **Persistence và audit.** Thêm migration hỗ trợ session, snapshot có phiên bản, lệnh và log sự kiện theo giờ. Gắn owner scope, preset/config, seed và release ID với phiên. AIMS lưu một tham chiếu snapshot bất biến hoặc một blob được mã hoá mà chỉ runtime mở được. Runtime khôi phục trạng thái vật lý, bộ nhớ policy của từng nhánh và vị trí chuỗi nhiễu từ snapshot. Ghi tham chiếu hoặc blob mới, revision, sự kiện, kết quả lệnh và audit trong cùng transaction. Retry của một lệnh đã ghi phải trả được kết quả kể cả sau khi có lệnh khác. Cùng khóa khác payload trả conflict. Hai lệnh cạnh tranh trên cùng revision chỉ có một lần ghi thành công.
3. **Duyệt phân công.** Kiểm tra role, revision, proposal và ID trước khi gọi runtime. Runtime xác nhận toàn bộ phương án hợp lệ trước khi tiến giờ. Bao phủ trường hợp trùng máy hoặc trùng thợ, ngoài ca, đang bận, máy đang sửa, sai kỹ năng, vượt thời gian còn lại của ca và PM chưa đủ điều kiện. Phương án sai giữ nguyên phiên ở `REVIEW`. Audit giữ người duyệt, phương án đề xuất và phương án đã chốt. Công việc PM/CM có ID ổn định để nối bắt đầu với hoàn thành, kể cả công việc bắt đầu và kết thúc trong cùng bước.
4. **Dữ liệu màn hình và phân trang.** Tạo bản đọc nhất quán cho Dashboard, Simulation, chi tiết máy và Activity. Mỗi sự cố lặp lại có ID riêng. Sự kiện dùng thứ tự ổn định để mở lại hoặc tải thêm mà không lặp. Tái sử dụng thông tin quan sát và chi phí từ runtime thay vì tính lại luật mô phỏng trong Express. Kiểm tra phạm vi đọc và ghi cho mọi biến thể của endpoint.
5. **Compare, What-if và chuyển mặc định.** Giới hạn horizon và khối lượng trả về. Giữ cả nguồn, seed/tape, revision gốc và provenance của kết quả. Việc chạy nhánh chỉ ghi kết quả so sánh, còn phiên nguồn giữ nguyên. Bổ sung cấu hình bật SC-MatchPPO cho frontend khi Flex xác nhận nghiệm thu. Giữ các endpoint và replay JCST cùng Joint MBRL/Direct tương thích với link và dữ liệu cũ.

## Mốc và bàn giao

| Mốc | Đầu ra |
| --- | --- |
| **M0 · Hợp đồng** | Chốt base SHA cùng Frontend/Flex. Bàn giao OpenAPI, state machine, lỗi, ví dụ và điểm nối runtime. |
| **M1 · API và DB** | API phiên, đọc dữ liệu, duyệt và lịch sử chạy trên PostgreSQL với fixture Flex. Có test migration, quyền, stale, retry và transaction rollback. |
| **M2 · Runtime thật** | Ghép được release do chủ dự án bàn giao. Chạy Start → Review → Approve/Override → PM/CM hoàn tất → Reload qua API thật. Xác nhận process restart vẫn khôi phục đúng. |
| **M3 · So sánh và chuyển mặc định** | Compare/What-if cho kết quả truy vết được. Hồi quy API/archive cũ và kiểm thử chung với Frontend/Flex đạt. |

Nộp PR Backend, migration, OpenAPI, ví dụ request/response, hướng dẫn chạy cục bộ và kết quả test theo SHA. Các điểm bắt đầu là [routes research](../../backend/src/research/routes.js), [quản lý phiên JCST](../../backend/src/research/demo-service.js), [OpenAPI research](../../backend/research-openapi.yaml) và [Prisma schema](../../backend/prisma/schema.prisma).
