import { screen, waitFor } from '@testing-library/react-native';
import { FakeServer } from './fakeServer';
import { fromServer, openChat } from './helpers';

const input = () => screen.getByLabelText('Tin nhắn');
const button = (name: string) => screen.getByRole('button', { name });

describe('gửi việc cho Claude', () => {
  test('gửi tin, thấy Claude viết dần rồi trả lời xong', async () => {
    const { user, server } = await openChat();
    await user.type(input(), '  Sửa giúp lỗi đăng nhập ');
    await user.press(button('Gửi'));

    expect(await screen.findByText('Sửa giúp lỗi đăng nhập')).toBeOnTheScreen();
    expect(server.sent('POST', '/sessions/s1/messages').map((c) => c.body)).toEqual([{ text: 'Sửa giúp lỗi đăng nhập' }]);
    expect(input()).toHaveDisplayValue('');
    expect(await screen.findByText('Claude đang làm việc…')).toBeOnTheScreen();

    await fromServer(() => server.update({ partial: 'Mình đang xem' }));
    expect(await screen.findByText('Mình đang xem')).toBeOnTheScreen();

    await fromServer(() => {
      server.partial = '';
      server.session = { ...server.session, status: 'idle' };
      server.append({ type: 'assistant', text: 'Đã sửa xong.' }, { type: 'result', ok: true });
    });
    expect(await screen.findByText('Đã sửa xong.')).toBeOnTheScreen();
    expect(screen.queryByText('Mình đang xem')).not.toBeOnTheScreen();
    expect(screen.queryByText('Claude đang làm việc…')).not.toBeOnTheScreen();
  });

  test('gửi lỗi: báo lỗi và giữ nguyên chữ để gửi lại', async () => {
    const { user, server } = await openChat();
    server.failNextSend = { status: 500, body: { error: 'Máy chủ đang bận.' } };
    await user.type(input(), 'Chạy test');
    await user.press(button('Gửi'));
    expect(await screen.findByText('Máy chủ đang bận.')).toBeOnTheScreen();
    expect(input()).toHaveDisplayValue('Chạy test');

    await user.press(button('Gửi'));
    await waitFor(() => expect(input()).toHaveDisplayValue(''));
    expect(screen.queryByText('Máy chủ đang bận.')).not.toBeOnTheScreen();
    expect(server.events.map((e) => e.text)).toEqual(['Chạy test']);
  });

  test('gửi lúc Claude đang bận: tin vào hàng chờ và huỷ được', async () => {
    const server = new FakeServer();
    server.session.status = 'running';
    const { user } = await openChat(server);
    await screen.findByRole('button', { name: 'Dừng' });
    await user.type(input(), 'Nhớ viết test');
    await user.press(button('Gửi'));
    expect(await screen.findByText('1 tin chờ gửi khi Claude xong')).toBeOnTheScreen();
    expect(screen.getByText('Nhớ viết test')).toBeOnTheScreen();

    await user.press(button('Huỷ'));
    await waitFor(() => expect(screen.queryByText('Nhớ viết test')).not.toBeOnTheScreen());
    expect(server.queued).toEqual([]);
  });

  test('bấm Dừng: lượt chat dừng lại', async () => {
    const server = new FakeServer();
    server.session.status = 'running';
    const { user } = await openChat(server);
    await user.press(await screen.findByRole('button', { name: 'Dừng' }));

    expect(await screen.findByText('Đã dừng.')).toBeOnTheScreen();
    expect(server.sent('POST', '/sessions/s1/interrupt')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Dừng' })).not.toBeOnTheScreen();
  });

  test('tạo session mới trong đúng thư mục rồi gửi tin đầu tiên', async () => {
    const { user, server } = await openChat();
    await user.press(button('Quay lại'));
    await user.press(await screen.findByRole('button', { name: 'Session mới' }));
    expect(await screen.findByText('Gõ tin nhắn đầu tiên để bắt đầu.')).toBeOnTheScreen();
    expect(server.sent('POST', '/sessions')[0].body).toEqual({ cwd: '/home/wujo/shop' });

    await user.type(input(), 'Xin chào');
    await user.press(button('Gửi'));
    expect(await screen.findByText('Xin chào')).toBeOnTheScreen();
    expect(server.sent('POST', '/sessions/s2/messages')).toHaveLength(1);
  });
});

describe('mất kết nối', () => {
  test('máy chủ mất rồi có lại: app tự nối lại, nhận tin bị lỡ và không lặp tin cũ', async () => {
    const server = new FakeServer();
    server.append({ type: 'assistant', text: 'Tin cũ' });
    await openChat(server);
    await screen.findByText('Tin cũ');

    await fromServer(() => server.goDown());
    expect(await screen.findByText('Mất kết nối, đang thử lại…')).toBeOnTheScreen();

    server.down = false;
    server.append({ type: 'assistant', text: 'Tin trong lúc mất mạng' });
    expect(await screen.findByText('Tin trong lúc mất mạng', {}, { timeout: 4000 })).toBeOnTheScreen();
    expect(screen.queryByText('Mất kết nối, đang thử lại…')).not.toBeOnTheScreen();
    expect(screen.getAllByText('Tin cũ')).toHaveLength(1);
  });

  test('token đã bị đổi: báo lỗi và thôi hỏi máy chủ', async () => {
    const { server } = await openChat();
    await fromServer(() => { server.token = 'token-moi'; server.update(); });
    expect(await screen.findByText('Sai token.')).toBeOnTheScreen();

    const polls = server.sent('GET', '/sessions/s1/events').length;
    await new Promise((r) => setTimeout(r, 2300)); // lâu hơn nhịp thử lại 2 giây của app
    expect(server.sent('GET', '/sessions/s1/events')).toHaveLength(polls);
  });
});
