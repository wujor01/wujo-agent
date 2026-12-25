import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type * as Recognition from 'expo-speech-recognition';
import { ChatEvent } from './api';
import { speak, stopSpeaking } from './actions';
import { plainText } from './Markdown';
import { Button, Segmented, useTheme } from './ui';
import { Lang, lang as appLang, tr } from './i18n';

// Thư viện nghe là module native, không có trong Expo Go: thiếu thì ẩn nút Nói thay vì làm app không mở được.
let recognition: typeof Recognition | null = null;
try { recognition = require('expo-speech-recognition'); } catch { /* không có module native */ }
const mic = recognition?.ExpoSpeechRecognitionModule;

/** Máy này nghe được không. Trình duyệt chỉ cho dùng micro qua HTTPS hoặc localhost. */
export function voiceSupported(): boolean {
  try { return !!mic && (globalThis as any).isSecureContext !== false && mic.isRecognitionAvailable(); } catch { return false; }
}

type Phase = 'listening' | 'thinking' | 'speaking' | 'paused';

const LABEL: Record<Phase, string> = {
  listening: tr('Đang nghe…', 'Listening…'), thinking: tr('Claude đang xử lý…', 'Claude is working…'),
  speaking: tr('Claude đang nói', 'Claude is speaking'), paused: tr('Đang tạm dừng', 'Paused'),
};
const HINT: Record<Phase, string> = {
  listening: tr('Nói xong thì ngừng một chút, hoặc bấm vòng tròn để gửi ngay.', 'Pause when you are done, or tap the circle to send now.'),
  thinking: tr('Bấm vòng tròn để nói thêm.', 'Tap the circle to add something.'),
  speaking: tr('Bấm vòng tròn để ngắt lời và nói tiếp.', 'Tap the circle to interrupt and talk.'),
  paused: tr('Bấm vòng tròn để nói.', 'Tap the circle to talk.'),
};

function problem(code: string): string {
  switch (code) {
    case 'not-allowed': return tr('Chưa được phép dùng micro hoặc nhận giọng nói. Bật lại trong phần Cài đặt của máy.', 'Microphone or speech recognition is not allowed. Turn it on in your device settings.');
    case 'network': return tr('Nhận giọng nói cần mạng. Kiểm tra kết nối rồi thử lại.', 'Speech recognition needs a network connection. Check it and try again.');
    case 'language-not-supported': return tr('Máy này chưa hỗ trợ nghe ngôn ngữ đã chọn.', 'This device cannot recognize the chosen language.');
    case 'no-speech': case 'speech-timeout': return tr('Mình chưa nghe thấy gì.', "I didn't hear anything.");
    default: return tr('Không nghe được. Thử lại nhé.', 'Could not listen. Please try again.');
  }
}

/**
 * Nói chuyện hai chiều: nghe → gửi cho Claude → đọc câu trả lời → nghe tiếp. Không nghe trong lúc đang đọc,
 * để micro không thu lại chính giọng của máy.
 *
 * Là lớp phủ trong màn chat chứ không phải Modal, để popup xin quyền vẫn hiện được bên trên (xem Sheet).
 */
export function Voice({ events, busy, waiting, onSend, onClose }: {
  events: ChatEvent[]; busy: boolean;
  /** Claude đang chờ duyệt một thao tác. */
  waiting: boolean;
  onSend: (text: string) => Promise<void>; onClose: () => void;
}) {
  const t = useTheme();
  const [phase, setPhase] = useState<Phase>('paused');
  const [heard, setHeard] = useState('');
  const [saying, setSaying] = useState('');
  const [note, setNote] = useState('');
  const [language, setLanguage] = useState<Lang>(appLang);
  const run = useRef(0); // tăng mỗi lần đổi việc; sự kiện đến muộn của việc cũ bị bỏ qua
  const cleanup = useRef<() => void>(() => {});
  const sentAt = useRef(0); // seq cuối cùng trước tin vừa gửi: chỉ quan tâm những gì đến sau nó
  const spoken = useRef(0); // seq câu trả lời cuối cùng đã đọc
  const latest = useRef({ events, onSend });
  latest.current = { events, onSend };
  const lastSeq = () => latest.current.events.at(-1)?.seq ?? 0;

  /** Dừng cả nghe lẫn đọc. */
  const halt = useCallback(() => {
    run.current++;
    cleanup.current(); cleanup.current = () => {};
    stopSpeaking();
  }, []);
  const pause = useCallback((why = '') => { halt(); setNote(why); setPhase('paused'); }, [halt]);

  const send = useCallback(async (text: string) => {
    halt();
    const mine = run.current;
    sentAt.current = lastSeq(); spoken.current = lastSeq();
    setPhase('thinking'); setSaying('');
    try { await latest.current.onSend(text); } catch (e: any) { if (mine === run.current) pause(e.message); }
  }, [halt, pause]);

  const listen = useCallback(async (code: Lang) => {
    halt();
    if (!mic) return;
    const mine = run.current;
    setHeard(''); setNote(''); setPhase('listening');
    const allowed = await mic.requestPermissionsAsync().catch(() => null);
    if (mine !== run.current) return;
    if (!allowed?.granted) { pause(problem('not-allowed')); return; }
    let text = '';
    let failed = '';
    const subs = [
      mic.addListener('result', (e) => {
        if (mine !== run.current) return;
        text = e.results[0]?.transcript?.trim() || text;
        setHeard(text);
      }),
      mic.addListener('error', (e) => { failed = e.error; }),
      mic.addListener('end', () => {
        if (mine !== run.current) return;
        // Đã nghe được chữ thì gửi, kể cả khi máy báo lỗi lúc kết thúc (ví dụ hết thời gian chờ).
        if (text) send(text); else pause(problem(failed || 'no-speech'));
      }),
    ];
    cleanup.current = () => { subs.forEach((s) => s.remove()); try { mic.abort(); } catch { /* đã dừng */ } };
    try {
      mic.start({
        lang: code === 'vi' ? 'vi-VN' : 'en-US', interimResults: true, continuous: false, addsPunctuation: true,
        iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth'], mode: 'default' },
      });
    } catch { pause(problem('')); }
  }, [halt, pause, send]);

  useEffect(() => { listen(appLang); return halt; }, [listen, halt]);

  // App xuống nền thì tắt micro và ngừng đọc.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') pause(); });
    return () => sub.remove();
  }, [pause]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);

  // Đọc từng câu trả lời ngay khi có; đọc hết và lượt đã xong thì nghe tiếp.
  useEffect(() => {
    if (phase !== 'thinking') return;
    const next = events.find((e) => e.type === 'assistant' && e.seq > spoken.current && e.text);
    if (next) {
      spoken.current = next.seq;
      const mine = ++run.current;
      const body = plainText(next.text || '');
      setSaying(body); setPhase('speaking');
      speak(body, () => { if (mine === run.current) setPhase('thinking'); });
      return;
    }
    const end = events.find((e) => e.seq > sentAt.current && (e.type === 'result' || e.type === 'error' || e.type === 'stopped'));
    if (!end || busy) return;
    if (end.type === 'error' || end.type === 'stopped' || !end.ok) pause(end.text || tr('Lượt chat kết thúc với lỗi.', 'The turn ended with an error.'));
    else listen(language);
  }, [phase, events, busy, language, listen, pause]);

  function tap() {
    if (phase === 'listening') { try { mic?.stop(); } catch { pause(); } } else listen(language);
  }

  const color = phase === 'paused' ? t.sub : phase === 'thinking' ? t.warn : t.accent;
  return (
    <View style={[s.cover, { backgroundColor: t.bg }]} accessibilityViewIsModal>
      <View style={s.top}>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '600', flex: 1 }}>{tr('Nói chuyện', 'Voice')}</Text>
        <Segmented<Lang> label="" value={language} onChange={(l) => { setLanguage(l); if (phase === 'listening' || phase === 'paused') listen(l); }}
          options={[{ value: 'vi', label: 'Tiếng Việt' }, { value: 'en', label: 'English' }]} />
      </View>
      <View style={s.middle}>
        <Pressable onPress={tap} accessibilityRole="button" accessibilityLabel={`${LABEL[phase]} ${HINT[phase]}`}
          style={({ pressed }) => [s.ring, { borderColor: color, opacity: pressed ? 0.7 : 1 }]}>
          <View style={[s.orb, { backgroundColor: color }, phase === 'paused' && { transform: [{ scale: 0.8 }] }]} />
        </Pressable>
        <Text accessibilityLiveRegion="polite" style={{ color: t.text, fontSize: 21, fontWeight: '600', marginTop: 24 }}>
          {waiting && phase === 'thinking' ? tr('Claude đang chờ bạn duyệt', 'Claude is waiting for your approval') : LABEL[phase]}
        </Text>
        <Text style={{ color: t.sub, fontSize: 14, textAlign: 'center', marginTop: 6 }}>{HINT[phase]}</Text>
        {note ? <Text accessibilityRole="alert" style={{ color: t.danger, fontSize: 14.5, textAlign: 'center', marginTop: 12 }}>{note}</Text> : null}
      </View>
      <ScrollView style={s.words} contentContainerStyle={{ paddingBottom: 12 }}>
        {heard ? (
          <>
            <Text style={{ color: t.sub, fontSize: 12.5, fontWeight: '700' }}>{tr('Bạn', 'You')}</Text>
            <Text style={{ color: t.text, fontSize: 17, lineHeight: 25, marginBottom: 14 }}>{heard}</Text>
          </>
        ) : null}
        {saying && phase !== 'listening' ? (
          <>
            <Text style={{ color: t.sub, fontSize: 12.5, fontWeight: '700' }}>Claude</Text>
            <Text style={{ color: t.text, fontSize: 17, lineHeight: 25 }}>{saying}</Text>
          </>
        ) : null}
      </ScrollView>
      <Button kind="plain" label={tr('Kết thúc', 'End')} onPress={onClose} />
    </View>
  );
}

const s = StyleSheet.create({
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 40, elevation: 40, padding: 16 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  middle: { alignItems: 'center', paddingVertical: 36 },
  ring: { width: 176, height: 176, borderRadius: 88, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  orb: { width: 136, height: 136, borderRadius: 68 },
  words: { flex: 1 },
});
