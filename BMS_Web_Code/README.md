# BMS Web Dashboard Project

## 1. Mô tả
Hệ thống giám sát và điều khiển BMS qua Web. Dữ liệu từ BMS được ESP32 gửi lên VPS bằng MQTT, NodeJS lưu vào MySQL và hiển thị trên Web Dashboard.

## 2. Kiến trúc
BMS -> STM32 -> ESP32 -> MQTT Broker -> NodeJS Backend -> MySQL -> Web Dashboard

## 3. Chức năng chính
- Giám sát điện áp pack, dòng điện, SOC, nhiệt độ.
- Giám sát điện áp từng cell.
- Lưu dữ liệu lịch sử vào MySQL.
- Đăng nhập tài khoản.
- Phân quyền theo thiết bị device_id.
- Điều khiển tải thử nghiệm 0W / 250W / 500W / 750W / 1000W.
- ESP32 điều khiển 4 relay tải theo lệnh từ web.

## 4. Luồng điều khiển tải
Người dùng bấm nút tải trên web -> NodeJS kiểm tra quyền -> NodeJS publish MQTT topic `bms/cmd/<device_id>` -> ESP32 nhận lệnh -> ESP32 bật relay tương ứng.

| Mức tải | Relay bật |
|---|---|
| 0W | Tắt Relay 1, 2, 3, 4 |
| 250W | Relay 1 |
| 500W | Relay 1 + Relay 2 |
| 750W | Relay 1 + Relay 2 + Relay 3 |
| 1000W | Relay 1 + Relay 2 + Relay 3 + Relay 4 |

## 5. Cấu trúc thư mục
- `esp32/`: code ESP32.
- `backend/`: NodeJS server.
- `frontend/`: giao diện web.
- `database/`: cấu trúc MySQL.
- `config/`: cấu hình mẫu.

## 6. Lưu ý bảo mật
Các file nộp bài đã để thông tin mật khẩu ở dạng mẫu. Khi triển khai thật cần thay lại trong `.env` hoặc trong code ESP32.
