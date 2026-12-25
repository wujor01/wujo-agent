import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, TextInput, View } from 'react-native';
import { Api, Session, WorkspaceSession } from '../api';
import { SessionMenu, SessionRow } from '../SessionList';
import { Empty, Header, Notice, useTheme } from '../ui';
import { tr } from '../i18n';

/** Mọi cuộc trò chuyện trên máy chủ, không phân biệt thư mục, kèm ô tìm kiếm. */
export function Recent({ api, onBack, onOpen }: { api: Api; onBack: () => void; onOpen: (s: Session) => void }) {
  const t = useTheme();
  const [items, setItems] = useState<WorkspaceSession[] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [menu, setMenu] = useState<WorkspaceSession | null>(null);
  const opening = useRef(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current; // câu trả lời đến muộn của lần tìm trước không được đè lên lần sau
    setLoading(true); setError('');
    try {
      const out = await api.recent(q.trim());
      if (mine === latest.current) setItems(out.sessions);
    } catch (e: any) {
      if (mine === latest.current) setError(e.status === 404 ? tr('Server trên máy tính chưa có tính năng này. Chạy "wa update".', 'The server on your computer does not have this yet. Run "wa update".') : e.message);
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [api, q]);
  useEffect(() => { const timer = setTimeout(load, q ? 300 : 0); return () => clearTimeout(timer); }, [load, q]);

  async function open(x: WorkspaceSession) {
    if (opening.current) return;
    opening.current = true;
    try {
      onOpen((x.id ? await api.session(x.id) : await api.open(x.cwd || '', x.claudeSessionId)).session);
    } catch (e: any) { setError(e.message); } finally { opening.current = false; }
  }

  return (
    <View style={{ flex: 1 }}>
      <Header title={tr('Chat gần đây', 'Recent chats')} onBack={onBack} />
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <TextInput value={q} onChangeText={setQ} placeholder={tr('Tìm theo tên hoặc nội dung…', 'Search names or messages…')} placeholderTextColor={t.sub}
          accessibilityLabel={tr('Tìm cuộc trò chuyện', 'Search conversations')} autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search"
          style={{ borderWidth: 1, borderColor: t.border, backgroundColor: t.card, color: t.text, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 }} />
      </View>
      <FlatList
        data={items || []}
        keyExtractor={(x) => x.id || x.claudeSessionId || x.title}
        contentContainerStyle={{ padding: 16 }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={t.accent} />}
        ListHeaderComponent={<Notice text={error} />}
        ListEmptyComponent={items && !loading && !error ? <Empty text={q ? tr('Không tìm thấy cuộc trò chuyện nào.', 'No conversations found.') : tr('Chưa có cuộc trò chuyện nào.', 'No conversations yet.')} /> : undefined}
        renderItem={({ item: x }) => (
          <SessionRow item={x} folder={(x.cwd || '').split(/[\\/]/).filter(Boolean).pop()} onOpen={() => open(x)} onMenu={() => setMenu(x)} />
        )}
      />
      {menu ? <SessionMenu api={api} item={menu} onClose={() => setMenu(null)} onDone={load} onError={setError} /> : null}
    </View>
  );
}
