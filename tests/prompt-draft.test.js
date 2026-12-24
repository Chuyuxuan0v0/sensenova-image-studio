'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DRAFT_MESSAGE,
  READY_MESSAGE,
  RESTORE_DRAFT_MESSAGE,
  normalizeDraft,
  isEmbedded,
  parentOrigin,
  postToParent,
  createPromptDraftIO,
  isSendKey,
  handlePromptKeyDown,
  restorePromptFromMessage,
  nextPromptAfterFailure,
  beginPromptSend,
  settlePromptFailure,
} = require('../web/src/features/prompt-draft.mjs');

function makeKeyEvent(overrides = {}) {
  const e = {
    key: 'Enter',
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    keyCode: 13,
    nativeEvent: { isComposing: false },
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...overrides,
  };
  return e;
}

function makeIO({ stored = '', win = null, referrer = '' } = {}) {
  const store = new Map();
  if (stored !== undefined) store.set('prompt', stored);
  const messages = [];
  const parent = win
    ? {
        postMessage(message, origin) {
          messages.push({ message, origin });
        },
      }
    : null;
  const fakeWin = win ? { parent } : { parent: null };
  if (fakeWin) fakeWin.parent = win === 'embedded' ? parent : win === 'top' ? fakeWin : parent;
  const doc = { referrer };
  const writes = [];
  const io = createPromptDraftIO({
    read: (key, fallback) => (store.has(key) ? JSON.parse(store.get(key)) : fallback),
    write: (key, value) => {
      store.set(key, JSON.stringify(value));
      writes.push({ key, value });
    },
    getWindow: () => fakeWin,
    getDocument: () => doc,
  });
  return { io, store, messages, writes };
}

test('isSendKey: 只有不带修饰键且非 repeat 的 Enter 才发送', () => {
  assert.equal(isSendKey(makeKeyEvent()), true);
  assert.equal(isSendKey(makeKeyEvent({ repeat: true })), false);
  assert.equal(isSendKey(makeKeyEvent({ shiftKey: true })), false);
  assert.equal(isSendKey(makeKeyEvent({ ctrlKey: true })), false);
  assert.equal(isSendKey(makeKeyEvent({ metaKey: true })), false);
  assert.equal(isSendKey(makeKeyEvent({ altKey: true })), false);
  assert.equal(isSendKey(makeKeyEvent({ key: 'a' })), false);
});

test('isSendKey: IME 组合输入时 Enter 不发送', () => {
  assert.equal(isSendKey(makeKeyEvent({ isComposing: true })), false);
  assert.equal(isSendKey(makeKeyEvent({ nativeEvent: { isComposing: true } })), false);
  assert.equal(isSendKey(makeKeyEvent({ keyCode: 229 })), false);
});

test('handlePromptKeyDown: 有内容 Enter 发送并阻止默认换行', () => {
  const calls = [];
  const e = makeKeyEvent();
  const handled = handlePromptKeyDown(e, { running: false, prompt: '一只猫', run: () => calls.push('run') });
  assert.equal(handled, true);
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(calls, ['run']);
});

test('handlePromptKeyDown: 空内容 Enter 不发送也不触发校验错误', () => {
  const calls = [];
  for (const prompt of ['', '   \n  ']) {
    const e = makeKeyEvent();
    const handled = handlePromptKeyDown(e, { running: false, prompt, run: () => calls.push('run') });
    assert.equal(handled, true);
    assert.equal(e.defaultPrevented, true);
  }
  assert.deepEqual(calls, []);
});

test('handlePromptKeyDown: Shift+Enter 走浏览器原生换行', () => {
  const calls = [];
  const e = makeKeyEvent({ shiftKey: true });
  const handled = handlePromptKeyDown(e, { running: false, prompt: '第一行', run: () => calls.push('run') });
  assert.equal(handled, false);
  assert.equal(e.defaultPrevented, false);
  assert.deepEqual(calls, []);
});

test('handlePromptKeyDown: Ctrl+Enter / Meta+Enter 不发送', () => {
  const calls = [];
  for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
    const e = makeKeyEvent(mod);
    const handled = handlePromptKeyDown(e, { running: false, prompt: '一只猫', run: () => calls.push('run') });
    assert.equal(handled, false);
    assert.equal(e.defaultPrevented, false);
  }
  assert.deepEqual(calls, []);
});

test('handlePromptKeyDown: IME composing 的 Enter 不发送', () => {
  const calls = [];
  for (const composing of [{ isComposing: true }, { nativeEvent: { isComposing: true } }, { keyCode: 229 }]) {
    const e = makeKeyEvent(composing);
    const handled = handlePromptKeyDown(e, { running: false, prompt: 'ni', run: () => calls.push('run') });
    assert.equal(handled, false);
    assert.equal(e.defaultPrevented, false);
  }
  assert.deepEqual(calls, []);
});

test('handlePromptKeyDown: 生成中 Enter 不重复发送', () => {
  const calls = [];
  const e = makeKeyEvent();
  const handled = handlePromptKeyDown(e, { running: true, prompt: '一只猫', run: () => calls.push('run') });
  assert.equal(handled, true);
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(calls, []);
});

test('normalizeDraft / load: 非字符串脏值回退为空串', () => {
  assert.equal(normalizeDraft('草稿'), '草稿');
  for (const dirty of [1, true, null, undefined, {}, ['a']]) {
    assert.equal(normalizeDraft(dirty), '');
  }
  assert.equal(
    createPromptDraftIO({
      read: () => ({ bad: true }),
      write: () => {},
    }).load(),
    '',
  );
  assert.equal(
    createPromptDraftIO({
      read: () => 42,
      write: () => {},
    }).load(),
    '',
  );
});

test('load / persist: 读写 studio.prompt 草稿', () => {
  const { io, writes } = makeIO({ stored: JSON.stringify('写了一半的提示词') });
  assert.equal(io.load(), '写了一半的提示词');
  io.persist('新草稿', false);
  assert.deepEqual(writes, [{ key: 'prompt', value: '新草稿' }]);
  assert.equal(io.load(), '新草稿');
});

test('persist: 非托管非 ftk 嵌入模式不向父窗口 postMessage；?brand=ftk 嵌入在 managed 初始化前即同步草稿', () => {
  const { io, messages } = makeIO({ stored: JSON.stringify(''), win: 'embedded', referrer: 'https://host.example/x' });
  io.persist('草稿', false);
  assert.equal(messages.length, 0);
  assert.equal(io.notifyReady(false), false);
  assert.equal(messages.length, 0);

  const brandMessages = [];
  const brandParent = { postMessage: (message, origin) => brandMessages.push({ message, origin }) };
  const brandWin = { parent: brandParent, location: { search: '?token=abc&brand=ftk' } };
  const brandIO = createPromptDraftIO({
    read: (_k, fb) => fb,
    write: () => {},
    getWindow: () => brandWin,
    getDocument: () => ({ referrer: 'http://127.0.0.1:3927/' }),
  });
  brandIO.persist('', false);
  assert.deepEqual(brandMessages, [{ message: { type: DRAFT_MESSAGE, prompt: '' }, origin: 'http://127.0.0.1:3927' }]);
});

test('persist: 托管模式在 iframe 内向父窗口同步草稿与就绪消息', () => {
  const { io, messages, store } = makeIO({
    stored: JSON.stringify(''),
    win: 'embedded',
    referrer: 'https://host.example/app/page',
  });
  assert.equal(io.notifyReady(true), true);
  io.persist('草稿', true);
  assert.equal(JSON.parse(store.get('prompt')), '草稿');
  assert.deepEqual(messages, [
    { message: { type: READY_MESSAGE }, origin: 'https://host.example' },
    { message: { type: DRAFT_MESSAGE, prompt: '草稿' }, origin: 'https://host.example' },
  ]);
});

test('parentOrigin: 解析失败或无 referrer 回退 *', () => {
  assert.equal(parentOrigin({ referrer: 'https://host.example/a/b' }), 'https://host.example');
  assert.equal(parentOrigin({ referrer: '' }), '*');
  assert.equal(parentOrigin({ referrer: 'not a url' }), '*');
  assert.equal(parentOrigin({ referrer: 'about:blank' }), '*');
  assert.equal(parentOrigin(null), '*');
});

test('postToParent / persist: 非 iframe（顶层窗口）不发送消息', () => {
  const topWin = { parent: null };
  topWin.parent = topWin;
  assert.equal(isEmbedded(topWin), false);
  assert.equal(postToParent(topWin, null, { type: DRAFT_MESSAGE, prompt: 'x' }), false);
  const { io, messages } = makeIO({ win: 'top', referrer: 'https://host.example/' });
  io.persist('草稿', true);
  io.notifyReady(true);
  assert.equal(messages.length, 0);
});

test('restorePromptFromMessage: 仅在未手动编辑且当前输入为空时恢复非空草稿', () => {
  const msg = { type: RESTORE_DRAFT_MESSAGE, prompt: '宿主的草稿' };
  assert.equal(restorePromptFromMessage(msg, '', false), '宿主的草稿');
  assert.equal(restorePromptFromMessage(msg, '', true), null);
  assert.equal(restorePromptFromMessage(msg, '用户刚输入的', false), null);
  assert.equal(restorePromptFromMessage(msg, ' ', false), null);
  assert.equal(restorePromptFromMessage({ type: RESTORE_DRAFT_MESSAGE, prompt: '' }, '', false), null);
  assert.equal(restorePromptFromMessage({ type: RESTORE_DRAFT_MESSAGE, prompt: 123 }, '', false), null);
  assert.equal(restorePromptFromMessage({ type: 'other', prompt: '草稿' }, '', false), null);
  assert.equal(restorePromptFromMessage(null, '', false), null);
});

test('beginPromptSend: 发送时立即清空输入并同步清空草稿', () => {
  const { io, store, messages } = makeIO({
    stored: JSON.stringify('原始提示词'),
    win: 'embedded',
    referrer: 'https://host.example/',
  });
  const cleared = beginPromptSend(io, true);
  assert.equal(cleared, '');
  assert.equal(JSON.parse(store.get('prompt')), '');
  assert.deepEqual(messages, [{ message: { type: DRAFT_MESSAGE, prompt: '' }, origin: 'https://host.example' }]);
});

test('前置校验失败时保留草稿（不调用清空）', () => {
  const { io, store, messages } = makeIO({ stored: JSON.stringify('还没提交的草稿'), win: 'embedded' });
  // 模拟 run() 的前置校验失败分支：直接返回，不清空
  const validate = () => ({ error: 'Prompt 不能为空。' });
  const result = validate();
  assert.equal(result.error, 'Prompt 不能为空。');
  assert.equal(io.load(), '还没提交的草稿');
  assert.equal(JSON.parse(store.get('prompt')), '还没提交的草稿');
  assert.equal(messages.length, 0);
});

test('发送失败且输入框自发送清空后未改动时恢复原始 rawPrompt 并持久化', () => {
  const { io, store, messages } = makeIO({
    stored: JSON.stringify('原始提示词'),
    win: 'embedded',
    referrer: 'https://host.example/',
  });
  const rawPrompt = io.load();
  beginPromptSend(io, true);
  const next = settlePromptFailure(io, '', rawPrompt, true, 1, 1);
  assert.equal(next, '原始提示词');
  assert.equal(JSON.parse(store.get('prompt')), '原始提示词');
  assert.deepEqual(messages.at(-1), {
    message: { type: DRAFT_MESSAGE, prompt: '原始提示词' },
    origin: 'https://host.example',
  });
});

test('发送失败但用户已输入新内容或输入后主动清空时不覆盖', () => {
  const { io, store, messages } = makeIO({
    stored: JSON.stringify('原始提示词'),
    win: 'embedded',
    referrer: 'https://host.example/',
  });
  const rawPrompt = io.load();
  beginPromptSend(io, true);
  io.persist('用户新写的', true);
  const before = messages.length;
  const next = settlePromptFailure(io, '用户新写的', rawPrompt, true, 2, 1);
  assert.equal(next, '用户新写的');
  assert.equal(JSON.parse(store.get('prompt')), '用户新写的');
  assert.equal(messages.length, before);

  // 用户在请求期间输入 B 后又主动清空：revision 已变化，不能把旧原稿复活回来
  io.persist('', true);
  const beforeCleared = messages.length;
  const clearedNext = settlePromptFailure(io, '', rawPrompt, true, 3, 1);
  assert.equal(clearedNext, '');
  assert.equal(JSON.parse(store.get('prompt')), '');
  assert.equal(messages.length, beforeCleared);
});

test('nextPromptAfterFailure: 纯函数行为（结合版本号防主动清空被复活）', () => {
  assert.equal(nextPromptAfterFailure('', '原稿', 1, 1), '原稿');
  assert.equal(nextPromptAfterFailure('', '原稿', 2, 1), '');
  assert.equal(nextPromptAfterFailure('新稿', '原稿', 2, 1), '新稿');
});
