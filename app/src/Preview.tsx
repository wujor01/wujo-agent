import React, { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { copyText, shareText } from './actions';
import { HtmlFrame } from './HtmlFrame';
import { Markdown, PreviewSource } from './Markdown';
import { Button, FullModal, Segmented, mono, useTheme } from './ui';
import { tr } from './i18n';

/** Xem trang HTML, ảnh SVG hay tài liệu Markdown mà Claude vừa viết, như phần Artifacts của Claude. */
export function Preview({ source, onClose }: { source: PreviewSource; onClose: () => void }) {
  const t = useTheme();
  const [tab, setTab] = useState<'view' | 'code'>('view');
  const [copied, setCopied] = useState(false);
  const html = source.kind === 'svg'
    ? `<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0;min-height:100vh;display:grid;place-items:center}svg{max-width:100%;height:auto}</style>${source.text}`
    : source.text;
  return (
    <FullModal onClose={onClose}>
      <View style={{ paddingHorizontal: 14, paddingVertical: 10, gap: 10, borderBottomWidth: 1, borderBottomColor: t.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={{ color: t.text, fontSize: 16, fontWeight: '600', flex: 1 }}>{source.title}</Text>
          <Button small kind="plain" label={tr('Đóng', 'Close')} onPress={onClose} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1 }}>
            <Segmented label="" value={tab} onChange={setTab}
              options={[{ value: 'view', label: tr('Xem', 'View') }, { value: 'code', label: tr('Mã nguồn', 'Source') }]} />
          </View>
          <Button small kind="plain" label={copied ? tr('Đã chép', 'Copied') : tr('Sao chép', 'Copy')}
            onPress={() => copyText(source.text).then((ok) => { if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1500); } })} />
          <Button small kind="plain" label={tr('Chia sẻ', 'Share')} onPress={() => { shareText(source.text, source.title).catch(() => {}); }} />
        </View>
      </View>
      {tab === 'code' ? (
        <ScrollView contentContainerStyle={{ padding: 14 }}>
          <Text selectable style={{ color: t.text, fontFamily: mono, fontSize: 12.5, lineHeight: 18 }}>{source.text}</Text>
        </ScrollView>
      ) : source.kind === 'markdown' ? (
        <ScrollView contentContainerStyle={{ padding: 16 }}><Markdown text={source.text} /></ScrollView>
      ) : <HtmlFrame html={html} />}
    </FullModal>
  );
}
