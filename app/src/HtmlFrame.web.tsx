import React from 'react';

/** Bản web: iframe có sandbox và không có allow-same-origin, nên trang không đọc được token hay dữ liệu của app. */
export function HtmlFrame({ html }: { html: string }) {
  return React.createElement('iframe', {
    srcDoc: html, sandbox: 'allow-scripts', title: 'preview',
    style: { flex: 1, width: '100%', border: 0, background: '#ffffff' },
  });
}
