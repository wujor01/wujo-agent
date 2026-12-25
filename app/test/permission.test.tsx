import { screen, waitFor } from '@testing-library/react-native';
import type { Pending } from '../src/api';
import { FakeServer } from './fakeServer';
import { fromServer, openChat } from './helpers';

const TITLE = 'Claude muốn chạy npm test';
const button = (name: string) => screen.getByRole('button', { name });

async function openWaiting(request?: Partial<Pending>) {
  const server = new FakeServer();
  server.askPermission(request);
  return openChat(server);
}

const answers = (server: FakeServer) => server.sent('POST', '/sessions/s1/permission').map((c) => c.body);

describe('duyệt yêu cầu dùng tool', () => {
  test.each([
    ['Cho phép', 'allow', 'Đã cho phép'],
    ['Luôn cho phép', 'allow_always', 'Đã cho phép (luôn luôn)'],
    ['Từ chối', 'deny', 'Đã từ chối'],
  ])('bấm %s gửi đúng quyết định "%s"', async (label, decision, note) => {
    const { user, server } = await openWaiting();
    expect(await screen.findByText(TITLE)).toBeOnTheScreen();
    expect(screen.getByText('npm test')).toBeOnTheScreen(); // thấy đúng lệnh sắp chạy trước khi duyệt
    expect(answers(server)).toEqual([]);

    await user.press(button(label));
    expect(await screen.findByText(note)).toBeOnTheScreen();
    expect(answers(server)).toEqual([{ requestId: 'r1', decision }]);
    expect(screen.queryByText(TITLE)).not.toBeOnTheScreen();
  });

  test('không có nút Luôn cho phép khi máy chủ không cho', async () => {
    await openWaiting({ canAlways: false });
    await screen.findByText(TITLE);
    expect(screen.queryByRole('button', { name: 'Luôn cho phép' })).not.toBeOnTheScreen();
  });

  test('sửa file: thấy đường dẫn, phần bỏ và phần thêm', async () => {
    await openWaiting({
      toolName: 'Edit', title: 'Claude muốn sửa file',
      input: { file_path: '/home/wujo/shop/login.ts', old_string: 'cũ', new_string: 'mới' },
    });
    expect(await screen.findByText('/home/wujo/shop/login.ts\n\n- cũ\n+ mới')).toBeOnTheScreen();
  });

  test('thu popup để đọc lại chat: chưa trả lời gì, mở lại được', async () => {
    const { user, server } = await openWaiting();
    await screen.findByText(TITLE);
    await user.press(button('Xem cuộc trò chuyện'));
    expect(screen.queryByText(TITLE)).not.toBeOnTheScreen();
    expect(answers(server)).toEqual([]);

    await user.press(screen.getByText('Claude đang chờ bạn duyệt'));
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
  });

  test('yêu cầu mới tới sau khi thu popup cũ: popup tự bật lên với yêu cầu mới', async () => {
    const { user, server } = await openWaiting();
    await screen.findByText(TITLE);
    await user.press(button('Xem cuộc trò chuyện'));
    await fromServer(() => server.askPermission({ requestId: 'r2', input: { command: 'rm -rf dist' }, title: 'Claude muốn xoá dist' }));

    expect(await screen.findByText('Claude muốn xoá dist')).toBeOnTheScreen();
    await user.press(button('Từ chối'));
    await waitFor(() => expect(answers(server)).toEqual([{ requestId: 'r2', decision: 'deny' }]));
  });

  test('yêu cầu đã được trả lời ở máy khác: popup tự đóng', async () => {
    const { server } = await openWaiting();
    await screen.findByText(TITLE);
    await fromServer(() => server.update({ pending: null, session: { status: 'running' } }));
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeOnTheScreen());
    expect(answers(server)).toEqual([]);
  });
});

describe('các loại yêu cầu khác', () => {
  test('câu hỏi của Claude: phải chọn đủ mới gửi được, và gửi đúng câu trả lời', async () => {
    const { user, server } = await openWaiting({
      toolName: 'AskUserQuestion', title: '',
      input: { questions: [
        { question: 'Dùng CSDL nào?', options: [{ label: 'SQLite' }, { label: 'Postgres' }] },
        { question: 'Viết test không?', options: [{ label: 'Có' }, { label: 'Không' }] },
      ] },
    });
    await user.press(await screen.findByRole('button', { name: 'Postgres' }));
    expect(button('Gửi câu trả lời')).toBeDisabled();
    await user.press(button('Có'));
    await user.press(button('Gửi câu trả lời'));

    await waitFor(() => expect(answers(server)).toEqual([
      { requestId: 'r1', decision: 'allow', answers: { 'Dùng CSDL nào?': 'Postgres', 'Viết test không?': 'Có' } },
    ]));
  });

  test('kế hoạch: hiện nội dung và đồng ý được, không có Luôn cho phép', async () => {
    const { user, server } = await openWaiting({ toolName: 'ExitPlanMode', title: '', input: { plan: '1. Sửa login' } });
    expect(await screen.findByText('1. Sửa login')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Luôn cho phép' })).not.toBeOnTheScreen();
    await user.press(button('Đồng ý'));
    await waitFor(() => expect(answers(server)).toEqual([{ requestId: 'r1', decision: 'allow' }]));
  });
});
