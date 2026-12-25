// Chạy trước mỗi file kiểm thử: thay các phần chỉ có trên điện thoại thật bằng bản giả.
import { FakeNetwork } from './fakeServer';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

// Lề an toàn do hệ điều hành báo; không có nó thì SafeAreaProvider không vẽ gì cả.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// App chốt ngôn ngữ một lần lúc nạp; các bài kiểm thử tìm nút theo chữ tiếng Việt.
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'vi' }] }));

jest.mock('expo-linking', () => ({ useLinkingURL: jest.fn(() => null) }));

// Camera giả chỉ là một ô trống; bài kiểm thử tự bắn sự kiện onBarcodeScanned vào ô này.
jest.mock('expo-camera', () => {
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  return {
    CameraView: (props: object) => createElement(View, { ...props, testID: 'camera' }),
    useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()],
  };
});

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  setNotificationHandler: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
}));

// Khung xem trước dùng WebView. `virtual`: mock cả khi gói này chưa được cài.
jest.mock('react-native-webview', () => ({ WebView: () => null }), { virtual: true });

// Không bài kiểm thử nào được ra mạng thật: chưa bật máy chủ giả thì mọi địa chỉ đều không nối được.
beforeEach(() => { new FakeNetwork().install(); });
