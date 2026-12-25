// app.json giữ toàn bộ cấu hình; file này chỉ thêm google-services.json của Firebase cho Android.
// Repo công khai nên file đó không được commit (docs/release.md, mục "Thông báo đẩy"):
//   - trên EAS: biến môi trường kiểu file GOOGLE_SERVICES_JSON, giá trị là đường dẫn tới file
//   - ở máy mình: app/google-services.json, nếu có
// Không có file thì app vẫn build và chạy được, chỉ không bật được thông báo đẩy trên Android.
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const local = './google-services.json';
  const file = process.env.GOOGLE_SERVICES_JSON
    || (fs.existsSync(path.join(__dirname, local)) ? local : undefined);
  if (!file) {
    // Chỉ cảnh báo trong máy build của EAS: ở máy mình, biến "secret" không đọc được nên thiếu là bình thường.
    if (process.env.EAS_BUILD_PLATFORM === 'android') {
      console.warn('Thiếu GOOGLE_SERVICES_JSON: bản Android này sẽ không nhận được thông báo đẩy (docs/release.md).');
    }
    return config;
  }
  return { ...config, android: { ...config.android, googleServicesFile: file } };
};
