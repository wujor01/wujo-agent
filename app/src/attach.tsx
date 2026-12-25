import React, { useEffect, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { Api, Attachment } from './api';
import { FullModal, Button, useTheme } from './ui';
import { tr } from './i18n';

export const MAX_FILES = 10;
export const MAX_TOTAL = 25 * 1024 * 1024;
const MAX_EDGE = 1568; // lớn hơn mức này Claude cũng tự thu nhỏ lại, gửi chỉ tốn mạng

/** File đã chọn, chờ gửi. `data` là base64; `uri` để hiện ảnh thu nhỏ. */
export type Draft = { key: string; name: string; data: string; size: number; image: boolean; uri?: string };

const sizeOf = (base64: string) => Math.floor((base64.length * 3) / 4);
let counter = 0;
const key = () => `d${++counter}`;

async function imageDraft(a: ImagePicker.ImagePickerAsset): Promise<Draft> {
  const work = ImageManipulator.manipulate(a.uri);
  if (Math.max(a.width, a.height) > MAX_EDGE) work.resize(a.width >= a.height ? { width: MAX_EDGE } : { height: MAX_EDGE });
  // Ảnh chụp màn hình (PNG) giữ PNG cho chữ nét; ảnh chụp thì JPEG cho nhẹ. HEIC của iPhone cũng thành JPEG.
  const png = a.mimeType === 'image/png';
  const out = await (await work.renderAsync()).saveAsync({ base64: true, format: png ? SaveFormat.PNG : SaveFormat.JPEG, compress: 0.85 });
  const data = (out.base64 || '').replace(/^data:[^,]*,/, '');
  const base = (a.fileName || tr('anh', 'photo')).replace(/\.\w+$/, '');
  return { key: key(), name: `${base}.${png ? 'png' : 'jpg'}`, data, size: sizeOf(data), image: true, uri: out.uri };
}

export async function pickImages(limit: number): Promise<Draft[]> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: limit });
  return r.canceled ? [] : Promise.all(r.assets.slice(0, limit).map(imageDraft));
}

export async function takePhoto(): Promise<Draft[]> {
  const p = await ImagePicker.requestCameraPermissionsAsync();
  if (!p.granted) throw new Error(tr('Chưa được phép dùng camera. Bật lại trong phần Cài đặt của điện thoại.', 'Camera access is off. Turn it on in your phone settings.'));
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] });
  return r.canceled ? [] : Promise.all(r.assets.map(imageDraft));
}

export async function pickFiles(limit: number): Promise<Draft[]> {
  const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, base64: Platform.OS === 'web' });
  if (r.canceled) return [];
  const chosen = r.assets.slice(0, limit);
  if (chosen.reduce((n, a) => n + (a.size || 0), 0) > MAX_TOTAL) throw tooLarge(); // báo trước khi đọc cả file vào bộ nhớ
  return Promise.all(chosen.map(async (a) => {
    const raw = Platform.OS === 'web' ? a.base64 || a.uri : await new File(a.uri).base64();
    const data = raw.replace(/^data:[^,]*,/, '');
    if (!data) throw new Error(tr(`File rỗng: ${a.name}`, `Empty file: ${a.name}`));
    const image = /^image\/(png|jpeg|gif|webp)$/.test(a.mimeType || '');
    return { key: key(), name: a.name, data, size: sizeOf(data), image, uri: image ? `data:${a.mimeType};base64,${data}` : undefined };
  }));
}

export const tooLarge = () => new Error(tr('Các file gửi kèm quá lớn (tối đa 25 MB mỗi tin).', 'The attached files are too large (25 MB per message at most).'));

export function fileSize(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

function FileChip({ name, size }: { name: string; size: number }) {
  const t = useTheme();
  const ext = (name.match(/\.(\w{1,5})$/)?.[1] || 'file').toUpperCase();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: t.border, backgroundColor: t.card, borderRadius: 10, padding: 8, maxWidth: 220, minHeight: 56 }}>
      <View style={{ backgroundColor: t.code, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 8 }}>
        <Text style={{ color: t.accent, fontSize: 11, fontWeight: '700' }}>{ext}</Text>
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: t.text, fontSize: 13, fontWeight: '600' }}>{name}</Text>
        {size ? <Text style={{ color: t.sub, fontSize: 11.5 }}>{fileSize(size)}</Text> : null}
      </View>
    </View>
  );
}

/** Dãy file chờ gửi phía trên ô nhập, mỗi file có nút bỏ. */
export function DraftRow({ drafts, onRemove }: { drafts: Draft[]; onRemove: (key: string) => void }) {
  const t = useTheme();
  if (!drafts.length) return null;
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, marginBottom: 8 }} contentContainerStyle={{ gap: 10, paddingTop: 8, paddingRight: 8 }}>
      {drafts.map((d) => (
        <View key={d.key}>
          {d.image && d.uri
            ? <Image source={{ uri: d.uri }} accessibilityLabel={d.name} style={{ width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderColor: t.border }} />
            : <FileChip name={d.name} size={d.size} />}
          <Pressable onPress={() => onRemove(d.key)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr(`Bỏ ${d.name}`, `Remove ${d.name}`)}
            style={{ position: 'absolute', top: -7, right: -7, width: 22, height: 22, borderRadius: 11, backgroundColor: t.text, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: t.bg, fontSize: 14, lineHeight: 17, fontWeight: '700' }}>×</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

/** Ảnh nằm trên máy chủ, cần token mới tải được. Trình duyệt không gửi header cho thẻ ảnh nên phải tải bằng fetch. */
function useServerImage(api: Api, sessionId: string, file: string) {
  const { uri, headers } = api.attachment(sessionId, file);
  const auth = headers.Authorization;
  const [blob, setBlob] = useState<string | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let alive = true, made: string | null = null;
    fetch(uri, { headers: { Authorization: auth } }).then((r) => (r.ok ? r.blob() : null)).then((b) => {
      if (!b || !alive) return;
      made = (globalThis as any).URL.createObjectURL(b);
      setBlob(made);
    }).catch(() => {});
    return () => { alive = false; if (made) (globalThis as any).URL.revokeObjectURL(made); };
  }, [uri, auth]);
  return Platform.OS === 'web' ? (blob ? { uri: blob } : null) : { uri, headers };
}

function Thumb({ api, sessionId, a }: { api: Api; sessionId: string; a: Attachment }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const source = useServerImage(api, sessionId, a.file);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} disabled={!source} accessibilityRole="imagebutton" accessibilityLabel={tr(`Ảnh ${a.name}. Bấm để phóng to.`, `Image ${a.name}. Tap to enlarge.`)}>
        {source
          ? <Image source={source} resizeMode="cover" style={{ width: 150, height: 150, borderRadius: 12, backgroundColor: t.code }} />
          : <View style={{ width: 150, height: 150, borderRadius: 12, backgroundColor: t.code }} />}
      </Pressable>
      {open && source ? (
        <FullModal onClose={() => setOpen(false)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 }}>
            <Text numberOfLines={1} style={{ color: t.text, fontSize: 15, fontWeight: '600', flex: 1 }}>{a.name}</Text>
            <Button small kind="plain" label={tr('Đóng', 'Close')} onPress={() => setOpen(false)} />
          </View>
          <ScrollView maximumZoomScale={4} minimumZoomScale={1} contentContainerStyle={{ flex: 1 }}>
            <Image source={source} resizeMode="contain" accessibilityLabel={a.name} style={{ flex: 1, margin: 8 }} />
          </ScrollView>
        </FullModal>
      ) : null}
    </>
  );
}

/** Ảnh và file trong một tin đã gửi. */
export function SentAttachments({ api, sessionId, list }: { api: Api; sessionId: string; list: Attachment[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'flex-end', gap: 8, marginHorizontal: 16, marginTop: 6 }}>
      {list.map((a, i) => (a.kind === 'image' ? <Thumb key={i} api={api} sessionId={sessionId} a={a} /> : <FileChip key={i} name={a.name} size={a.size} />))}
    </View>
  );
}
