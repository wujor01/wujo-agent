import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import App from '../App';
import type { Server } from '../src/api';
import { FakeNetwork, FakeServer } from './fakeServer';

const STORAGE_KEY = 'cs.servers.v1';

export const savedServer: Server = {
  id: 'pc', name: 'PC-Wujo', host: '100.64.0.10', port: 7433, token: 'token-dung-12', root: '/home/wujo',
};

export async function storeServers(list: Server[]) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export async function storedServers(): Promise<Server[]> {
  return JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) || '[]');
}

/** Mở app với danh sách máy chủ đã lưu sẵn. */
export async function openApp(servers: Server[] = []) {
  await storeServers(servers);
  await render(<App />);
  return userEvent.setup();
}

/** Đi từ màn đầu tới màn chat của session có sẵn, bấm từng bước như người dùng. */
export async function openChat(server = new FakeServer()) {
  new FakeNetwork().add('100.64.0.10:7433', server).install();
  const user = await openApp([savedServer]);
  await user.press(await screen.findByText('PC-Wujo'));
  await user.press(await screen.findByText('shop'));
  await user.press(await screen.findByText('Sửa lỗi đăng nhập'));
  await screen.findByLabelText('Tin nhắn');
  return { user, server };
}

/** Đổi trạng thái phía máy chủ rồi chờ app nhận được qua long-poll. */
export async function fromServer(change: () => void) {
  await act(async () => { change(); });
}
