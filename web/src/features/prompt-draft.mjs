// 提示词草稿的纯逻辑：发送快捷键、localStorage 持久化与托管模式 postMessage 同步。
// 独立于 React / zustand，便于 node --test 直接导入测试。

export const DRAFT_MESSAGE = 'ftk-studio-draft';
export const READY_MESSAGE = 'ftk-studio-ready';
export const RESTORE_DRAFT_MESSAGE = 'ftk-studio-restore-draft';

/** localStorage 里可能是任意脏值，只接受字符串草稿 */
export function normalizeDraft(value) {
  return typeof value === 'string' ? value : '';
}

export function isEmbedded(win) {
  return Boolean(win && win.parent && win.parent !== win);
}

/** 优先取 document.referrer 的 origin，取不到时退回 '*' */
export function parentOrigin(doc) {
  try {
    const referrer = doc && doc.referrer;
    if (referrer) {
      const origin = new URL(referrer).origin;
      if (origin && origin !== 'null') return origin;
    }
  } catch {
    /* 解析失败时退回 '*' */
  }
  return '*';
}

export function postToParent(win, doc, message) {
  if (!isEmbedded(win)) return false;
  try {
    win.parent.postMessage(message, parentOrigin(doc));
    return true;
  } catch {
    return false;
  }
}

export function isEmbeddedBrandHost(win) {
  if (!isEmbedded(win)) return false;
  try {
    return new URLSearchParams(win.location?.search || '').get('brand') === 'ftk';
  } catch {
    return false;
  }
}

export function shouldSyncParentDraft(managed, win) {
  return managed === true || isEmbeddedBrandHost(win);
}

/**
 * 草稿读写与宿主通知。
 * read/write 与 store.js 中的同名函数签名一致（key 不含 studio. 前缀）。
 */
export function createPromptDraftIO({ read, write, getWindow, getDocument }) {
  const getWin = getWindow || (() => null);
  const getDoc = getDocument || (() => null);
  return {
    load() {
      return normalizeDraft(read('prompt', ''));
    },
    persist(value, managed) {
      const prompt = normalizeDraft(value);
      write('prompt', prompt);
      const win = getWin();
      if (shouldSyncParentDraft(managed, win)) {
        return postToParent(win, getDoc(), { type: DRAFT_MESSAGE, prompt });
      }
      return false;
    },
    notifyReady(managed) {
      const win = getWin();
      if (!shouldSyncParentDraft(managed, win)) return false;
      return postToParent(win, getDoc(), { type: READY_MESSAGE });
    },
    notifyDraft(value, managed) {
      const win = getWin();
      if (!shouldSyncParentDraft(managed, win)) return false;
      return postToParent(win, getDoc(), { type: DRAFT_MESSAGE, prompt: normalizeDraft(value) });
    },
  };
}

/** Enter 发送；Shift + Enter 换行；Ctrl/Cmd/Alt + Enter 不发送；IME 组合输入与长按 repeat 不发送 */
export function isSendKey(e) {
  if (!e) return false;
  if (e.repeat) return false;
  if (e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229) return false;
  return e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
}

/**
 * textarea onKeyDown 处理。返回是否命中发送键（命中时已 preventDefault）。
 * 空内容或生成中不调用 run，也不触发错误条。
 */
export function handlePromptKeyDown(e, { running, prompt, run }) {
  if (!isSendKey(e)) return false;
  e.preventDefault();
  if (!running && typeof prompt === 'string' && prompt.trim()) run();
  return true;
}

/** 宿主要求恢复草稿：仅在用户尚未编辑且当前输入框为空、消息携带非空字符串时生效 */
export function restorePromptFromMessage(msg, currentPrompt, promptTouched = false) {
  if (promptTouched) return null;
  if (!msg || msg.type !== RESTORE_DRAFT_MESSAGE) return null;
  if (typeof msg.prompt !== 'string' || msg.prompt.length === 0) return null;
  if (currentPrompt !== '') return null;
  return msg.prompt;
}

/** 发送失败时决定输入框内容：仅当自本次发送清空后用户从未改动过输入（版本号未变且仍为空）才恢复原草稿 */
export function nextPromptAfterFailure(currentPrompt, rawPrompt, currentRevision = 0, sendRevision = 0) {
  return currentRevision === sendRevision && currentPrompt === '' ? rawPrompt : currentPrompt;
}

/** 通过全部前置校验、真正发起请求时调用：立即清空草稿并同步存储与宿主 */
export function beginPromptSend(io, managed) {
  io.persist('', managed);
  return '';
}

/** 请求失败时调用：仅当自发送清空后用户未改动过输入框时恢复原始草稿并同步持久化 */
export function settlePromptFailure(io, currentPrompt, rawPrompt, managed, currentRevision = 0, sendRevision = 0) {
  const next = nextPromptAfterFailure(currentPrompt, rawPrompt, currentRevision, sendRevision);
  if (next !== currentPrompt) io.persist(next, managed);
  return next;
}
