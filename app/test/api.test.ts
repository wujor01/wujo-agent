import { MIN_SERVER, compareVersions, parseAddress, parseServerLink, serverVersion } from '../src/api';

test.each([
  ['100.64.0.10', { host: '100.64.0.10', port: 7433 }],
  [' http://100.64.0.10:7500/ ', { host: '100.64.0.10', port: 7500 }],
  ['may-tinh.local', { host: 'may-tinh.local', port: 7433 }],
  ['', null],
  ['100.64.0.10:99999', null],
  ['địa chỉ sai', null],
])('parseAddress(%j)', (text, expected) => {
  expect(parseAddress(text)).toEqual(expected);
});

test.each([
  // Trang agent.wujo.dev không phải máy chủ, chỉ lấy địa chỉ trong `h`.
  ['https://agent.wujo.dev/add#t=abc&p=7500&h=10.0.0.2,100.64.0.10', { hosts: ['10.0.0.2', '100.64.0.10'], port: 7500, token: 'abc' }],
  // Link tới chính máy tính: địa chỉ vừa quét đứng đầu.
  ['http://10.0.0.2:7433/add#t=abc&h=100.64.0.10', { hosts: ['10.0.0.2', '100.64.0.10'], port: 7433, token: 'abc' }],
  ['wujoagent://add#t=abc&h=10.0.0.2', { hosts: ['10.0.0.2'], port: 7433, token: 'abc' }],
  ['https://agent.wujo.dev/add#h=10.0.0.2', null], // thiếu token
  ['https://agent.wujo.dev/add#t=abc', null], // thiếu địa chỉ
  ['https://example.com/khac#t=abc&h=10.0.0.2', null],
])('parseServerLink(%j)', (text, expected) => {
  expect(parseServerLink(text)).toEqual(expected);
});

test('phiên bản server: so theo số, không theo chữ', () => {
  expect(compareVersions('1.0.10', '1.0.9')).toBeGreaterThan(0);
  expect(serverVersion({ version: '0.9.9' }).tooOld).toBe(true);
  expect(serverVersion({}).tooOld).toBe(true);
  expect(serverVersion({ version: MIN_SERVER, latest: '99.0.0' })).toMatchObject({ tooOld: false, updatable: true });
});
