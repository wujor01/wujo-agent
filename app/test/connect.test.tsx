import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useLinkingURL } from 'expo-linking';
import { FakeNetwork, FakeServer } from './fakeServer';
import { openApp, savedServer, storedServers } from './helpers';

const TOKEN = 'token-dung-12';

afterEach(() => { jest.mocked(useLinkingURL).mockReturnValue(null); });

describe('thêm máy chủ bằng tay', () => {
  test('đúng địa chỉ và token: lưu máy chủ rồi mở màn chọn thư mục', async () => {
    new FakeNetwork().add('192.168.1.10:7500', new FakeServer()).install();
    const user = await openApp();
    await user.type(await screen.findByLabelText(/^Địa chỉ IP/), 'http://192.168.1.10:7500/');
    await user.type(screen.getByLabelText('Token'), TOKEN);
    await user.press(screen.getByRole('button', { name: 'Kết nối' }));

    expect(await screen.findByText('Chọn thư mục gốc')).toBeOnTheScreen();
    expect(await storedServers()).toEqual([
      expect.objectContaining({ name: 'PC-Wujo', host: '192.168.1.10', port: 7500, token: TOKEN }),
    ]);
  });

  test('sai token: báo lỗi của máy chủ và không lưu gì', async () => {
    new FakeNetwork().add('192.168.1.10:7433', new FakeServer()).install();
    const user = await openApp();
    await user.type(await screen.findByLabelText(/^Địa chỉ IP/), '192.168.1.10');
    await user.type(screen.getByLabelText('Token'), 'token-sai');
    await user.press(screen.getByRole('button', { name: 'Kết nối' }));

    expect(await screen.findByText('Sai token.')).toBeOnTheScreen();
    expect(await storedServers()).toEqual([]);
  });

  test('không nối được: báo lỗi và giữ nguyên thông tin đã nhập', async () => {
    const user = await openApp();
    await user.type(await screen.findByLabelText(/^Địa chỉ IP/), '192.168.1.99');
    await user.type(screen.getByLabelText('Token'), TOKEN);
    await user.press(screen.getByRole('button', { name: 'Kết nối' }));

    expect(await screen.findByText(/^Không nối được máy chủ/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Địa chỉ IP/)).toHaveDisplayValue('192.168.1.99');
  });

  test('địa chỉ là một dịch vụ khác: từ chối và không gửi token cho nó', async () => {
    const other = new FakeServer();
    other.app = 'router-admin';
    new FakeNetwork().add('192.168.1.1:7433', other).install();
    const user = await openApp();
    await user.type(await screen.findByLabelText(/^Địa chỉ IP/), '192.168.1.1');
    await user.type(screen.getByLabelText('Token'), TOKEN);
    await user.press(screen.getByRole('button', { name: 'Kết nối' }));

    expect(await screen.findByText('Địa chỉ này không phải máy chủ WujoAgent.')).toBeOnTheScreen();
    expect(other.sent('GET', '/info')).toHaveLength(0);
  });
});

describe('thêm máy chủ bằng mã QR', () => {
  const qr = `https://agent.wujo.dev/add#t=${TOKEN}&p=7433&h=192.168.1.10,100.64.0.10`;

  test('quét mã: thử lần lượt các địa chỉ và dùng địa chỉ nối được', async () => {
    const net = new FakeNetwork().add('100.64.0.10:7433', new FakeServer()).install();
    const user = await openApp();
    await user.press(await screen.findByRole('button', { name: 'Quét mã QR' }));
    await fireEvent(screen.getByTestId('camera'), 'barcodeScanned', { data: qr });

    expect(await screen.findByText('Chọn thư mục gốc')).toBeOnTheScreen();
    expect(net.tried.slice(0, 2)).toEqual(['192.168.1.10:7433', '100.64.0.10:7433']);
    expect(await storedServers()).toEqual([expect.objectContaining({ host: '100.64.0.10' })]);
  });

  test('quét mã lạ: nhắc người dùng và vẫn để camera mở', async () => {
    const user = await openApp();
    await user.press(await screen.findByRole('button', { name: 'Quét mã QR' }));
    await fireEvent(screen.getByTestId('camera'), 'barcodeScanned', { data: 'https://example.com' });

    expect(screen.getByText(/^Mã này không phải mã của WujoAgent/)).toBeOnTheScreen();
    expect(screen.getByTestId('camera')).toBeOnTheScreen();
  });

  test('mở link từ ngoài app cho máy chủ đã có: chỉ đổi token, giữ thư mục gốc', async () => {
    new FakeNetwork().add('100.64.0.10:7433', new FakeServer()).install();
    jest.mocked(useLinkingURL).mockReturnValue(`wujoagent://add#t=${TOKEN}&p=7433&h=100.64.0.10`);
    await openApp([{ ...savedServer, token: 'token-cu' }]);

    expect(await screen.findByText('shop')).toBeOnTheScreen();
    await waitFor(async () => expect(await storedServers()).toEqual([savedServer]));
  });
});
