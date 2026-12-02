# Giao việc Frontend cho SC-MatchPPO trong AIMS

Ngày giao 02/12/2026. Ưu tiên P0.

Phối hợp với [Backend](2026-12-02-backend-sg-matchppo.md) và [Flex](2026-12-02-flex-sg-matchppo.md). Hợp đồng API, trạng thái và đơn vị thời gian dùng chung nằm trong brief Backend.

Dùng [runtime SC-MatchPPO và hợp đồng API nội bộ](../../sc_matchppo_runtime/README.md) làm điểm tích hợp.

## Kết quả cần đạt

Giữ bố cục, điều hướng và cách thao tác hiện tại của AIMS. Từ giao diện, engineer có thể tạo phiên SC-MatchPPO, theo dõi máy trên dây chuyền, xem dữ liệu cảm biến, xử lý đề xuất PM/CM, kiểm tra kết quả sau khi tải lại và đối chiếu với Dynamic Priority. Dispatch Simulator là nơi tích hợp đầu tiên. Bản bàn giao cuối đưa cùng dữ liệu tới Factory Simulation, Dashboard, Decision Center và Compare/What-if.

Chủ dự án giữ runtime và checkpoint trong môi trường riêng. Frontend chỉ gọi API AIMS và có thể triển khai component, trạng thái loading/lỗi và test UI với fixture Flex ngay khi Backend bàn giao hợp đồng. Nghiệm thu trên AIMS staging với runtime thật đứng sau Express.

## Hạng mục triển khai

### 1. Kết nối dữ liệu và điều khiển phiên

- Chốt base tích hợp với Backend/Flex và đối chiếu phần 2D/3D của workspace với luồng incident trên nhánh remote. Giữ phần giao diện được chọn làm đích trước khi chỉnh các component đang dùng chung.
- Tạo client có kiểu từ OpenAPI mới. Dùng lại auth và shell. Tách logic tải phiên, gửi lệnh và điều khiển playback khỏi component render. Cấp dữ liệu theo ID ổn định cho các view. Lấy `hour` và `stepSeconds` từ server. Mỗi giờ mô phỏng độc lập với tốc độ playback trên trình duyệt.
- Dùng URL để giữ phiên, máy hoặc sự cố được chọn. Reload chỉ đọc dữ liệu và phục hồi lựa chọn, playback vẫn dừng. Hủy hoặc bỏ qua response của session/revision đã đổi. Chỉ có một lệnh đang gửi trên mỗi workspace. Retry sau timeout dùng lại khóa của thao tác cũ. Với `409`, tạm dừng, tải revision mới và yêu cầu người dùng xem lại trước khi chốt.

### 2. Dispatch Simulator và Factory Simulation

- Dùng lại form, timeline và chart của Dispatch Simulator cho chế độ SC-MatchPPO. Form đọc preset và trạng thái controller từ API. Cho chọn kịch bản giữ 50% độ phủ hoặc mất tín hiệu giữa phiên. Khi thiếu release, hiển thị trạng thái chờ và cách thử lại theo API. Bản replay Joint MBRL/Direct vẫn mở được từ khu Research.
- Giữ các nút chạy, tạm dừng, đi một bước, tốc độ playback và thao tác phóng to màn mô phỏng. Dừng tại điểm cần duyệt. Nếu bật pause-on-incident, dừng khi có sự cố mới để mở được máy và Activity tương ứng. Activity đánh dấu dropout, failure, PM/CM bắt đầu hoặc hoàn tất và trạng thái dây chuyền.
- 2D cho xem toàn bộ 24 máy, theo thứ tự trong từng dây chuyền. 3D giữ model, camera và thao tác chọn máy hiện có, hiển thị dây chuyền đang chọn và đủ các trạm của dây chuyền đó. Dùng topology và ID từ API để đặt nhãn, highlight máy và nối công việc của kỹ thuật viên. Có đường quay về 2D nếu WebGL không khả dụng. Kiểm tra ít nhất một layout khác fixture ba trạm hiện tại trong test render.

### 3. Dashboard, máy và Activity

- Giữ bố cục KPI, bảng máy và drawer. Dashboard nhận số liệu độ sẵn sàng, giờ dừng từng dây chuyền, tổng chi phí mô phỏng và lượt PM/CM từ backend. Hiển thị khoảng giờ mà KPI đo. Khi lọc theo dây chuyền, giữ đúng phạm vi của số liệu và lựa chọn đang mở.
- Đổi chi tiết linh kiện thành chi tiết máy, vị trí trong dây chuyền, trạng thái đang chạy/hỏng/đang bảo trì, thợ phụ trách và công việc đang xử lý. Biểu đồ cảm biến dùng khoảng trống khi thiếu dữ liệu. Badge và nhãn chữ phân biệt chưa gắn cảm biến với mất tín hiệu. Nếu API có dự báo 3h/6h, trình bày như ước lượng hỏng trước PM trên máy đủ điều kiện và dùng đơn vị của API.
- Click sự cố mở đúng máy và lần sự cố, kể cả khi máy đã phục hồi hoặc hỏng lần nữa. Timeline dùng event ID để gộp trang và giữ thứ tự. Dữ liệu đang tải, lịch sử trống, mất kết nối và thiếu quyền có trạng thái riêng.

### 4. Decision Center

- Giữ drawer, nút duyệt và thao tác chỉnh phương án. Hiện đề xuất theo cặp kỹ thuật viên → máy, loại PM/CM, số giờ thực hiện, thời gian còn lại trong ca và các công việc đã được giao. WAIT hiển thị rõ là tiếp tục các công việc đang chạy và chưa giao việc mới.
- Dựng editor từ các cặp hợp lệ do API trả. Chặn chọn trùng bằng trạng thái form. Hiển thị lý do bị chặn như sai kỹ năng, đang bận hoặc vượt ca. Nếu server từ chối, gắn lỗi vào đúng hàng và giữ lựa chọn đã nhập nếu proposal vẫn còn hiệu lực. Khi proposal đổi, đóng hoặc làm mới review theo revision mới.
- Sau khi duyệt hoặc override, cập nhật bản đồ, Activity và KPI từ response đã ghi. Chuyển trạng thái chỉ sau khi nhận kết quả có revision đúng. Giữ focus hợp lý khi mở và đóng drawer, nút duyệt dùng được bằng bàn phím.

### 5. Compare, What-if và chuyển entrypoint

- Dùng lại biểu đồ và thanh tua cho SC-MatchPPO và Dynamic Priority. Đồng bộ hai bên theo giờ mô phỏng. Hiển thị các mốc mất tín hiệu, chi phí theo nhóm, giờ dừng dây chuyền và độ sẵn sàng. Nêu rõ preset, seed và cửa sổ được tính.
- Từ đề xuất đang duyệt, mở What-if bằng một phương án thay thế hợp lệ. Hiện hai nhánh từ cùng giờ, đánh dấu đây là kết quả thử và giữ lựa chọn duyệt trong phiên chính. Hết hạn revision thì dừng kết quả cũ với thông báo cập nhật. Tách thao tác xem kết quả thử khỏi thao tác chốt phương án.
- Khi nghiệm thu chung đạt, dùng SC-MatchPPO cho các phiên mới từ entrypoint hiện có. Cập nhật tên controller, nội dung mô tả và đường điều hướng Activity để khớp phiên đang xem. Các link JCST và Joint MBRL/Direct mở theo loại dữ liệu gốc, kể cả khi người dùng quay lại từ bookmark.

## Mốc và nghiệm thu

| Mốc | Điều kiện bàn giao |
| --- | --- |
| **M0 · Hợp đồng và UI** | Chốt base SHA, DTO, route cũ cần giữ và luồng mở phiên mới. Đọc được các fixture cùng contract với Backend và Flex. |
| **M1 · Màn hình dùng fixture** | Dispatch Simulator, Factory, Dashboard và Decision Center render đủ 24 máy. Có component test cho dropout, lỗi phân công, reload, stale và hai lần bấm. Ghi rõ bằng chứng ở giai đoạn fixture. |
| **M2 · Luồng thật** | Start → quan sát mất tín hiệu hoặc sự cố → mở máy → duyệt/chỉnh → hoàn thành PM/CM → reload đúng lịch sử. Kiểm tra 2D toàn xưởng và 3D dây chuyền trên viewport desktop, kiểm tra màn hình nhỏ và thao tác bàn phím. |
| **M3 · Compare và chuyển mặc định** | Hai policy đồng bộ theo giờ. What-if không ghi đè phiên gốc và UI thể hiện rõ khác biệt giữa thử và duyệt. Link cũ mở đúng nghiên cứu. Flex chạy bộ E2E chung trên bản tích hợp. |

Nộp PR Frontend, component tests, kết quả kiểm tra kiểu và build, ảnh màn hình chính, video luồng thật và SHA nghiệm thu. Các điểm bắt đầu trên nhánh tích hợp là [DemoWorkspace](../../frontend/components/simulation/demo-workspace.tsx), [kiểu phiên hiện tại](../../frontend/lib/simulation/types.ts) và [Decision View](../../frontend/components/simulation/decision-view.tsx). Đối chiếu thêm `factory-preview-scene.tsx` và `dispatch-simulator.tsx` trong bản frontend cục bộ khi chốt base.
