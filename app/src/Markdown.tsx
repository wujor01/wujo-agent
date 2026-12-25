import React, { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { copyText } from './actions';
import { mono, Theme, useTheme } from './ui';
import { tr } from './i18n';

// ---------- phân tích ----------

export type Block =
  | { kind: 'text' | 'quote'; text: string }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'code'; lang: string; text: string; open: boolean }
  | { kind: 'item'; depth: number; marker: string; text: string }
  | { kind: 'table'; head: string[]; rows: string[][]; align: ('left' | 'center' | 'right')[] }
  | { kind: 'rule' };

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const HEADING = /^#{1,6}\s+/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

function cells(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let code = false;
  const body = line.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1');
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\' && body[i + 1] === '|') { cur += '|'; i++; continue; }
    if (body[i] === '`') code = !code;
    if (body[i] === '|' && !code) { out.push(cur.trim()); cur = ''; } else cur += body[i];
  }
  return [...out, cur.trim()];
}

/** Markdown thành các khối. Khối ``` chưa đóng (Claude đang viết dở) vẫn được coi là mã. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ kind: 'text', text: para.join('\n') }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(FENCE);
    if (fence) {
      flush();
      const body: string[] = [];
      let closed = false;
      for (i++; i < lines.length; i++) {
        const end = lines[i].trim();
        if (end.length >= fence[2].length && end === fence[2][0].repeat(end.length)) { closed = true; break; }
        body.push(lines[i].startsWith(fence[1]) ? lines[i].slice(fence[1].length) : lines[i]);
      }
      out.push({ kind: 'code', lang: fence[3].toLowerCase(), text: body.join('\n'), open: !closed });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    if (HEADING.test(line)) {
      flush();
      out.push({ kind: 'heading', level: line.indexOf(' '), text: line.replace(HEADING, '').replace(/\s+#+\s*$/, '') });
      continue;
    }
    if (RULE.test(line)) { flush(); out.push({ kind: 'rule' }); continue; }
    if (line.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && TABLE_LINE.test(lines[i + 1])
      && cells(line).length === cells(lines[i + 1]).length) {
      flush();
      const head = cells(line);
      const align = cells(lines[i + 1]).map((c) => (/^:.*:$/.test(c) ? 'center' as const : /:$/.test(c) ? 'right' as const : 'left' as const));
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i++) {
        const row = cells(lines[i]);
        rows.push(head.map((_, c) => row[c] || ''));
      }
      i--;
      out.push({ kind: 'table', head, rows, align });
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const body: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ''));
      i--;
      out.push({ kind: 'quote', text: body.join('\n') });
      continue;
    }
    const item = line.match(ITEM);
    if (item) {
      flush();
      const task = item[3].match(/^\[([ xX])\]\s+(.*)$/);
      out.push({
        kind: 'item', depth: Math.min(4, Math.floor(item[1].replace(/\t/g, '  ').length / 2)),
        marker: task ? (task[1] === ' ' ? '☐' : '☑') : /\d/.test(item[2]) ? item[2] : '•',
        text: task ? task[2] : item[3],
      });
      continue;
    }
    // Dòng thụt vào ngay sau một mục danh sách là phần tiếp của mục đó.
    const last = out[out.length - 1];
    if (!para.length && last?.kind === 'item' && /^\s{2,}/.test(line) && lines[i - 1]?.trim()) { last.text += `\n${line.trim()}`; continue; }
    para.push(line);
  }
  flush();
  return out;
}

export type Span = { text: string; code?: boolean; bold?: boolean; italic?: boolean; strike?: boolean; href?: string };

const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|!?\[([^\]\n]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)|\*\*([^\n]+?)\*\*(?!\*)|__([^\n]+?)__(?!_)|~~([^\n]+?)~~|\*([^\s*](?:[^*\n]*[^\s*])?)\*|(?<![\p{L}\p{N}_])_([^\s_](?:[^_\n]*[^\s_])?)_(?![\p{L}\p{N}_])|(https?:\/\/[^\s<>()\[\]`]*[^\s<>()\[\]`.,;:!?'"*])/u;

/** Đậm, nghiêng, gạch ngang, `mã` và liên kết trong một đoạn chữ. */
export function parseInline(text: string, style: Omit<Span, 'text'> = {}): Span[] {
  const out: Span[] = [];
  let rest = text;
  while (rest) {
    const m = rest.match(INLINE);
    if (!m) break;
    if (m.index) out.push({ ...style, text: rest.slice(0, m.index) });
    if (m[1]) out.push({ ...style, code: true, text: m[2] });
    else if (m[4]) out.push(...parseInline(m[3] || m[4], { ...style, href: m[4] }));
    else if (m[5] || m[6]) out.push(...parseInline(m[5] || m[6], { ...style, bold: true }));
    else if (m[7]) out.push(...parseInline(m[7], { ...style, strike: true }));
    else if (m[8] || m[9]) out.push(...parseInline(m[8] || m[9], { ...style, italic: true }));
    else out.push({ ...style, text: m[10], href: style.href || m[10] });
    rest = rest.slice((m.index || 0) + m[0].length);
  }
  if (rest) out.push({ ...style, text: rest });
  return out.map((s) => (s.code ? s : { ...s, text: s.text.replace(/\\([\\`*_{}\[\]()#+\-.!|~>])/g, '$1') }));
}

/** Bỏ ký hiệu markdown, để đọc to nghe như lời nói. Khối mã được thay bằng một câu ngắn. */
export function plainText(source: string): string {
  const flat = (s: string) => parseInline(s).map((x) => x.text).join('');
  return parseMarkdown(source).map((b) => {
    if (b.kind === 'code') return tr('(đoạn mã)', '(code block)');
    if (b.kind === 'rule') return '';
    if (b.kind === 'table') return [b.head, ...b.rows].map((r) => r.map(flat).join(', ')).join('.\n');
    return flat(b.text);
  }).filter(Boolean).join('\n');
}

const KEYWORDS = new Set(('abstract and as async await begin bool boolean break case catch char class const continue create def default del '
  + 'delete do double elif else end enum except export extends false final finally float fn for foreach from func function go group having if implements '
  + 'import in inner insert instanceof int interface into is join lambda left let limit long match mut new nil None not null on or order '
  + 'package pass private protected public raise readonly return right select self set static string struct super switch table then this '
  + 'throw true True False try type typeof undefined union update use using values var void when where while with yield by').split(' '));
const SQL = new Set(['sql', 'mysql', 'postgres', 'postgresql', 'plsql', 'tsql']);
const HASH = new Set(['py', 'python', 'sh', 'bash', 'shell', 'zsh', 'yaml', 'yml', 'toml', 'ruby', 'rb', 'r', 'dockerfile', 'makefile', 'perl', 'powershell', 'ps1']);

type Tok = { text: string; kind: 'plain' | 'comment' | 'string' | 'number' | 'keyword' };

/** Tô màu đơn giản, dùng chung cho mọi ngôn ngữ: chú thích, chuỗi, số, từ khoá. */
export function highlight(code: string, lang: string): Tok[] {
  if (!lang || ['text', 'txt', 'plain', 'md', 'markdown', 'diff', 'csv'].includes(lang) || code.length > 20000) return [{ text: code, kind: 'plain' }];
  const comment = SQL.has(lang) ? '--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/' : HASH.has(lang) ? '#[^\\n]*'
    : ['html', 'xml', 'svg', 'vue'].includes(lang) ? '<!--[\\s\\S]*?-->' : lang === 'css' ? '\\/\\*[\\s\\S]*?\\*\\/' : '(?<!:)\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/';
  const re = new RegExp(`(${comment})|("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d[\\d_]*(?:\\.\\d+)?\\b)|([A-Za-z_][\\w]*)`, 'g');
  const out: Tok[] = [];
  const push = (text: string, kind: Tok['kind']) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text; else out.push({ text, kind });
  };
  let at = 0;
  for (const m of code.matchAll(re)) {
    if (m.index > at) push(code.slice(at, m.index), 'plain');
    const word = SQL.has(lang) ? m[0].toLowerCase() : m[0];
    push(m[0], m[1] ? 'comment' : m[2] ? 'string' : m[3] ? 'number' : KEYWORDS.has(word) ? 'keyword' : 'plain');
    at = m.index + m[0].length;
  }
  if (at < code.length) push(code.slice(at), 'plain');
  return out;
}

// ---------- hiển thị ----------

export type PreviewSource = { kind: 'html' | 'svg' | 'markdown'; text: string; title: string };

/** Đoạn mã này xem trước được không (trang HTML, ảnh SVG, tài liệu Markdown). */
export function previewKind(langOrFile: string, text: string): PreviewSource['kind'] | null {
  const ext = langOrFile.toLowerCase().split('.').pop() || '';
  if (ext === 'html' || ext === 'htm') return 'html';
  if (ext === 'svg' || (ext === 'xml' && /^\s*<svg[\s>]/.test(text))) return 'svg';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  return null;
}

/** Chỉ mở liên kết web và email; Claude có thể trích lại link lạ từ file hay trang web. */
function openLink(href: string) {
  if (/^(https?:|mailto:)/i.test(href)) Linking.openURL(href).catch(() => {});
}

function Inline({ text, t }: { text: string; t: Theme }) {
  return parseInline(text).map((x, i) => {
    const link = x.href && /^(https?:|mailto:)/i.test(x.href) ? x.href : null;
    if (!x.code && !x.bold && !x.italic && !x.strike && !link) return x.text;
    return (
      <Text key={i} onPress={link ? () => openLink(link) : undefined} accessibilityRole={link ? 'link' : undefined}
        style={[
          x.code && { fontFamily: mono, fontSize: 14, backgroundColor: t.code },
          x.bold && { fontWeight: '700' }, x.italic && { fontStyle: 'italic' },
          x.strike && { textDecorationLine: 'line-through' },
          link ? { color: t.accent, textDecorationLine: 'underline' } : null,
        ]}>{x.text}</Text>
    );
  });
}

function CodeBlock({ block, onPreview }: { block: Extract<Block, { kind: 'code' }>; onPreview?: (p: PreviewSource) => void }) {
  const t = useTheme();
  const [copied, setCopied] = useState(false);
  const kind = previewKind(block.lang, block.text);
  const tokens = useMemo(() => highlight(block.text, block.lang), [block.text, block.lang]);
  const color = { plain: t.text, comment: t.sub, string: t.ok, number: t.warn, keyword: t.accent };
  return (
    <View style={[s.code, { backgroundColor: t.code, borderColor: t.border }]}>
      <View style={[s.codeBar, { borderBottomColor: t.border }]}>
        <Text style={{ color: t.sub, fontSize: 12, flex: 1 }}>{block.lang || tr('mã', 'code')}</Text>
        {kind && onPreview && !block.open ? (
          <Pressable onPress={() => onPreview({ kind, text: block.text, title: tr('Xem trước', 'Preview') })} hitSlop={8} accessibilityRole="button">
            <Text style={{ color: t.accent, fontSize: 13, fontWeight: '700' }}>{tr('Xem trước', 'Preview')}</Text>
          </Pressable>
        ) : null}
        <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('Sao chép đoạn mã', 'Copy code')}
          onPress={() => copyText(block.text).then((ok) => { if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1500); } })}>
          <Text style={{ color: t.sub, fontSize: 13, fontWeight: '600' }}>{copied ? tr('Đã chép', 'Copied') : tr('Sao chép', 'Copy')}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal contentContainerStyle={{ padding: 10 }}>
        <Text selectable style={{ color: t.text, fontFamily: mono, fontSize: 12.5, lineHeight: 18 }}>
          {tokens.map((k, i) => (k.kind === 'plain' ? k.text : <Text key={i} style={{ color: color[k.kind] }}>{k.text}</Text>))}
        </Text>
      </ScrollView>
    </View>
  );
}

function Table({ block }: { block: Extract<Block, { kind: 'table' }> }) {
  const t = useTheme();
  // Bề ngang mỗi cột theo ô dài nhất, trong khoảng dễ đọc; bảng rộng thì cuộn ngang.
  const widths = block.head.map((h, c) => {
    const longest = Math.max(...[h, ...block.rows.map((r) => r[c])].map((x) => parseInline(x).reduce((n, p) => n + p.text.length, 0)));
    return Math.max(64, Math.min(220, longest * 8.4 + 22));
  });
  const row = (list: string[], key: string, head: boolean) => (
    <View key={key} style={{ flexDirection: 'row', backgroundColor: head ? t.code : undefined, borderTopWidth: head ? 0 : StyleSheet.hairlineWidth, borderTopColor: t.border }}>
      {list.map((c, i) => (
        <Text key={i} selectable style={{
          width: widths[i], paddingHorizontal: 10, paddingVertical: 7, color: t.text, fontSize: 14, lineHeight: 19,
          fontWeight: head ? '700' : '400', textAlign: block.align[i],
        }}><Inline text={c} t={t} /></Text>
      ))}
    </View>
  );
  return (
    <ScrollView horizontal style={{ marginVertical: 8 }}>
      <View style={{ borderWidth: 1, borderColor: t.border, borderRadius: 8, overflow: 'hidden' }}>
        {row(block.head, 'h', true)}
        {block.rows.map((r, i) => row(r, `r${i}`, false))}
      </View>
    </ScrollView>
  );
}

export const Markdown = React.memo(function Markdown({ text, onPreview }: { text: string; onPreview?: (p: PreviewSource) => void }) {
  const t = useTheme();
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const body = { color: t.text, fontSize: 15.5, lineHeight: 23 };
  return (
    <View>
      {blocks.map((b, i) => {
        if (b.kind === 'code') return <CodeBlock key={i} block={b} onPreview={onPreview} />;
        if (b.kind === 'table') return <Table key={i} block={b} />;
        if (b.kind === 'rule') return <View key={i} style={{ height: 1, backgroundColor: t.border, marginVertical: 12 }} />;
        if (b.kind === 'heading') {
          return (
            <Text key={i} selectable accessibilityRole="header" style={{
              color: t.text, fontWeight: '700', fontSize: [21, 18.5, 17][b.level - 1] || 15.5, lineHeight: [28, 25, 24][b.level - 1] || 23,
              marginTop: i ? 12 : 0, marginBottom: 4,
            }}><Inline text={b.text} t={t} /></Text>
          );
        }
        if (b.kind === 'item') {
          return (
            <View key={i} style={{ flexDirection: 'row', marginLeft: b.depth * 18, marginVertical: 2 }}>
              <Text style={[body, { minWidth: 20, paddingRight: 6, color: t.sub }]}>{b.marker}</Text>
              <Text selectable style={[body, { flex: 1 }]}><Inline text={b.text} t={t} /></Text>
            </View>
          );
        }
        if (b.kind === 'quote') {
          return (
            <View key={i} style={{ borderLeftWidth: 3, borderLeftColor: t.border, paddingLeft: 10, marginVertical: 6 }}>
              <Text selectable style={[body, { color: t.sub }]}><Inline text={b.text} t={t} /></Text>
            </View>
          );
        }
        return <Text key={i} selectable style={[body, { marginVertical: 4 }]}><Inline text={b.text} t={t} /></Text>;
      })}
    </View>
  );
});

const s = StyleSheet.create({
  code: { borderRadius: 10, borderWidth: 1, marginVertical: 8, overflow: 'hidden' },
  codeBar: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 10, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth },
});
