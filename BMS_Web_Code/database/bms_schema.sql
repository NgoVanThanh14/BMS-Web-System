-- BMS Web Dashboard database schema
-- Database: bms_db

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','user','viewer') NOT NULL DEFAULT 'user',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(50) NOT NULL UNIQUE,
  device_name VARCHAR(150) NULL,
  user_id INT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_devices_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS bms_data (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(50) NOT NULL,
  pack_v DECIMAL(10,3) DEFAULT 0,
  current_a DECIMAL(10,3) DEFAULT 0,
  soc DECIMAL(6,2) DEFAULT 0,
  temp_c DECIMAL(6,2) DEFAULT 0,
  cap_remain DECIMAL(10,3) DEFAULT 0,
  cap_full DECIMAL(10,3) DEFAULT 0,
  cycles INT DEFAULT 0,
  delta_mv INT DEFAULT 0,
  cell_count INT DEFAULT 0,
  chg_mos TINYINT(1) DEFAULT 0,
  dsg_mos TINYINT(1) DEFAULT 0,
  load_level_w INT DEFAULT 0,
  load_relay_1 VARCHAR(10) DEFAULT 'OFF',
  load_relay_2 VARCHAR(10) DEFAULT 'OFF',
  load_relay_3 VARCHAR(10) DEFAULT 'OFF',
  load_relay_4 VARCHAR(10) DEFAULT 'OFF',
  raw_json JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_device_time (device_id, created_at)
);

CREATE TABLE IF NOT EXISTS load_commands (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  username VARCHAR(100) NULL,
  device_id VARCHAR(50) NOT NULL,
  load_w INT NOT NULL,
  payload JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_device_time (device_id, created_at)
);

-- Tài khoản admin mẫu:
-- Tạo password_hash bằng lệnh:
-- node -e "require('bcryptjs').hash('BmsAdmin123456',10).then(console.log)"
-- Sau đó INSERT vào users.
