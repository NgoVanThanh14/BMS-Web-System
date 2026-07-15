#!/bin/bash
set -e

OUT="$HOME/BMS_DoAn_Code_Exact_From_VPS"
ZIP="$HOME/BMS_DoAn_Code_Exact_From_VPS.zip"

rm -rf "$OUT" "$ZIP"
mkdir -p "$OUT/backend" "$OUT/frontend" "$OUT/database" "$OUT/config" "$OUT/esp32"

cd /opt/bms-server

cp server.js "$OUT/backend/server.js"
cp package.json "$OUT/backend/package.json" 2>/dev/null || true
cp package-lock.json "$OUT/backend/package-lock.json" 2>/dev/null || true

cp public/index.html "$OUT/frontend/index.html"
cp public/login.html "$OUT/frontend/login.html" 2>/dev/null || true
cp public/history.html "$OUT/frontend/history.html" 2>/dev/null || true

mysqldump -u bms_app -pBmsDB12345678 --no-data bms_db > "$OUT/database/bms_schema.sql"

cat > "$OUT/config/env_example.txt" <<'EOF'
MQTT_HOST=your_vps_ip_or_domain
MQTT_PORT=1883
MQTT_USER=your_mqtt_user
MQTT_PASS=your_mqtt_password

DB_HOST=127.0.0.1
DB_NAME=bms_db
DB_USER=your_db_user
DB_PASS=your_db_password

WEB_PORT=3000
DOMAIN=https://bms.info.vn/dashboard/
EOF

cat > "$OUT/README.md" <<'EOF'
# BMS Web Dashboard Project

BMS -> STM32 -> ESP32 -> MQTT -> NodeJS -> MySQL -> Web Dashboard.

Chức năng:
- Giám sát dữ liệu BMS realtime.
- Lưu lịch sử MySQL.
- Đăng nhập user/admin.
- Phân quyền theo device_id.
- Điều khiển tải 0W / 250W / 500W / 750W / 1000W qua 4 relay.
EOF

cd "$HOME"
zip -r "$ZIP" "BMS_DoAn_Code_Exact_From_VPS"

echo "Đã tạo: $ZIP"
