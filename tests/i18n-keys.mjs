// Збирає українські рядки з коду — для тесту повноти перекладу.
// Маленький лексер JS: рядки '…' і "…" з кирилицею — ключі перекладу;
// кирилиця просто в тексті шаблону `…` — помилка (такий текст не перекладеться).
import { readFileSync } from 'node:fs';

const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const REGEX_BEFORE = /[(,=:[!&|?{};+\-*%<>~^]$|^$|\breturn$|\btypeof$/;

export function scan(file) {
  const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const keys = new Set();
  const leftovers = [];
  const line = (i) => src.slice(0, i).split('\n').length;
  const stack = []; // 'tpl' або число — глибина дужок у ${…}
  let i = 0;
  let lastCode = '';
  const readQuoted = (q) => {
    let v = '';
    for (i++; i < src.length && src[i] !== q; i++) {
      if (src[i] === '\\') {
        i++;
        v += src[i] === 'n' ? '\n' : src[i];
      } else v += src[i];
    }
    i++;
    return v;
  };
  const readTemplate = () => {
    // i стоїть після ` або після } що закрив ${
    let raw = '';
    const start = i;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { raw += src[i + 1]; i += 2; continue; }
      if (c === '`') { i++; stack.pop(); break; }
      if (c === '$' && src[i + 1] === '{') { i += 2; stack.push(0); break; }
      raw += c;
      i++;
    }
    if (CYR.test(raw)) leftovers.push(`${file}:${line(start)}: ${raw.trim().slice(0, 80)}`);
    lastCode = '';
  };
  while (i < src.length) {
    const c = src[i];
    const top = stack.at(-1);
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 2; continue; }
    if (c === "'" || c === '"') {
      const v = readQuoted(c);
      if (CYR.test(v)) keys.add(v);
      lastCode = 'x';
      continue;
    }
    if (c === '`') { i++; stack.push('tpl'); readTemplate(); continue; }
    if (c === '/' && REGEX_BEFORE.test(lastCode)) {
      let cls = false;
      for (i++; i < src.length; i++) {
        if (src[i] === '\\') { i++; continue; }
        if (src[i] === '[') cls = true;
        else if (src[i] === ']') cls = false;
        else if (src[i] === '/' && !cls) break;
      }
      i++;
      lastCode = 'x';
      continue;
    }
    if (typeof top === 'number') {
      if (c === '{') stack[stack.length - 1]++;
      else if (c === '}') {
        if (top === 0) { stack.pop(); i++; readTemplate(); continue; }
        stack[stack.length - 1]--;
      }
    }
    if (!/\s/.test(c)) lastCode = /\w/.test(c) ? (/\w$/.test(lastCode) ? lastCode + c : c) : c;
    i++;
  }
  return { keys, leftovers };
}
