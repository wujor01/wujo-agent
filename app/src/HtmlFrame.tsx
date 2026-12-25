import React from 'react';
import { WebView } from 'react-native-webview';

/** Trang do Claude viết, chạy tách biệt: không có cầu nối sang app và không đi sang trang khác được. */
export function HtmlFrame({ html }: { html: string }) {
  return (
    <WebView
      source={{ html, baseUrl: 'about:blank' }}
      // Cho qua hết ở đây để mọi điều hướng tới được hàm dưới: link ngoài danh sách sẽ bị WebView tự mở bằng app khác.
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(r) => r.url.startsWith('about:') || r.isTopFrame === false}
      setSupportMultipleWindows={false}
      incognito
      style={{ flex: 1, backgroundColor: '#ffffff' }}
    />
  );
}
