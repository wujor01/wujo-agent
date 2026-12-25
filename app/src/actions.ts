import { Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import { ChatEvent } from './api';
import { tr } from './i18n';

export async function copyText(text: string): Promise<boolean> {
  try {
    if (await Clipboard.setStringAsync(text)) return true;
  } catch { /* bản web qua http: trình duyệt chặn Clipboard API, dùng cách cũ bên dưới */ }
  if (Platform.OS !== 'web') return false;
  const doc = (globalThis as any).document;
  const area = doc.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed'; area.style.opacity = '0';
  doc.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = doc.execCommand('copy'); } catch { /* không chép được */ }
  area.remove();
  return ok;
}

/** Mở bảng chia sẻ của điện thoại; trình duyệt không có thì tải về file .md. */
export async function shareText(text: string, title: string): Promise<void> {
  if (Platform.OS !== 'web') { await Share.share({ message: text, title }); return; }
  const g = globalThis as any;
  if (g.navigator?.share) {
    try { await g.navigator.share({ title, text }); return; } catch (e: any) { if (e?.name === 'AbortError') return; }
  }
  const url = g.URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const a = g.document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'chat'}.md`;
  a.click();
  setTimeout(() => g.URL.revokeObjectURL(url), 10000);
}

/** Cả cuộc trò chuyện dưới dạng Markdown: chỉ lời của hai bên, không kèm suy nghĩ và kết quả tool. */
export function conversationMarkdown(events: ChatEvent[], title: string): string {
  const parts = [`# ${title}`];
  let who = '';
  for (const e of events) {
    if (e.type !== 'user' && e.type !== 'assistant') continue;
    if (e.type !== who) { parts.push(`## ${e.type === 'user' ? tr('Bạn', 'You') : 'Claude'}`); who = e.type; }
    if (e.attachments?.length) parts.push(e.attachments.map((a) => `[${a.name}]`).join(' '));
    if (e.text) parts.push(e.text);
  }
  return parts.join('\n\n') + '\n';
}

const VIET = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

export function speak(text: string, onEnd: () => void) {
  Speech.stop();
  // Máy đọc có giới hạn độ dài mỗi lần: cắt theo dòng, dòng quá dài thì cắt theo độ dài.
  const max = Math.min(Speech.maxSpeechInputLength || 3000, 3000);
  const chunks: string[] = [];
  for (const line of text.split('\n')) {
    for (let i = 0; i < line.length; i += max) {
      const part = line.slice(i, i + max);
      const last = chunks.length - 1;
      if (last >= 0 && chunks[last].length + part.length < Math.min(max, 1000)) chunks[last] += `\n${part}`; else chunks.push(part);
    }
  }
  if (!chunks.length) { onEnd(); return; }
  const language = VIET.test(text) ? 'vi-VN' : 'en-US';
  chunks.forEach((c, i) => Speech.speak(c, {
    language, onError: onEnd, ...(i === chunks.length - 1 ? { onDone: onEnd } : {}),
  }));
}
export function stopSpeaking() { Speech.stop(); }
