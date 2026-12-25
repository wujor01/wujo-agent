import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Api, WorkspaceSession, timeAgo } from './api';
import { Badge, Button, Card, Field, Sheet, useTheme } from './ui';
import { confirm } from './screens/Servers';
import { tr } from './i18n';

/** Một dòng trong danh sách chat; nút ⋯ (hoặc nhấn giữ) mở các thao tác. */
export function SessionRow({ item: x, folder, onOpen, onMenu }: {
  item: WorkspaceSession; folder?: string; onOpen: () => void; onMenu: () => void;
}) {
  const t = useTheme();
  return (
    <Card onPress={onOpen} onLongPress={onMenu}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text numberOfLines={2} style={{ color: t.text, fontSize: 15, fontWeight: '500', flex: 1 }}>
          {x.title || tr('(chưa có tiêu đề)', '(untitled)')}
        </Text>
        {x.pinned ? <Badge text={tr('ghim', 'pinned')} color={t.accent} /> : null}
        {x.status === 'running' ? <Badge text={tr('đang chạy', 'running')} color={t.ok} /> : null}
        {x.status === 'waiting' ? <Badge text={tr('chờ duyệt', 'needs approval')} color={t.warn} /> : null}
        <Pressable onPress={onMenu} hitSlop={12} accessibilityRole="button"
          accessibilityLabel={tr(`Thao tác với ${x.title || 'session'}`, `Actions for ${x.title || 'session'}`)}>
          <Text style={{ color: t.sub, fontSize: 20, lineHeight: 22, fontWeight: '700' }}>⋯</Text>
        </Pressable>
      </View>
      {x.snippet ? <Text numberOfLines={2} style={{ color: t.sub, marginTop: 4, fontSize: 13, lineHeight: 18 }}>{x.snippet}</Text> : null}
      <Text numberOfLines={1} style={{ color: t.sub, marginTop: 3, fontSize: 12 }}>
        {folder ? `${folder} · ` : ''}{timeAgo(x.updatedAt)}{x.gitBranch ? ` · ${x.gitBranch}` : ''}
      </Text>
    </Card>
  );
}

/** Ghim, đổi tên, gỡ. Session chưa từng mở qua app thì được nạp vào trước khi ghim hoặc đổi tên. */
export function SessionMenu({ api, item, onClose, onDone, onError }: {
  api: Api; item: WorkspaceSession; onClose: () => void; onDone: () => void; onError: (m: string) => void;
}) {
  const t = useTheme();
  const [title, setTitle] = useState(item.title);
  const [busy, setBusy] = useState(false);

  async function run(job: (id: string) => Promise<unknown>) {
    setBusy(true);
    try {
      const id = item.id || (await api.open(item.cwd || '', item.claudeSessionId)).session.id;
      await job(id);
      onDone();
    } catch (e: any) { onError(e.message); } finally { onClose(); }
  }

  return (
    <Sheet title={item.title || tr('(chưa có tiêu đề)', '(untitled)')} onClose={onClose}>
      <Field label={tr('Tên cuộc trò chuyện', 'Conversation name')} value={title} onChangeText={setTitle} maxLength={80} autoCapitalize="sentences" />
      <View style={{ gap: 10 }}>
        <Button label={tr('Lưu tên', 'Save name')} disabled={!title.trim() || title.trim() === item.title} busy={busy}
          onPress={() => run((id) => api.patch(id, { title: title.trim() }))} />
        <Button kind="plain" label={item.pinned ? tr('Bỏ ghim', 'Unpin') : tr('Ghim lên đầu', 'Pin to top')} disabled={busy}
          onPress={() => run((id) => api.patch(id, { pinned: !item.pinned }))} />
        {item.id ? (
          <Button kind="danger" label={tr('Gỡ khỏi app', 'Remove from the app')} disabled={busy}
            onPress={() => confirm(tr('Gỡ session khỏi app?', 'Remove session from the app?'),
              tr('Lịch sử của Claude trên máy chủ vẫn còn nguyên. Tên, ghim và bản sao file bạn đã gửi kèm sẽ mất.', "Claude's history on the server is kept. The name, the pin and the copies of files you attached are deleted."),
              () => run((id) => api.remove(id)))} />
        ) : null}
      </View>
      <Text style={{ color: t.sub, fontSize: 12, marginTop: 10 }}>{item.cwd}</Text>
    </Sheet>
  );
}
