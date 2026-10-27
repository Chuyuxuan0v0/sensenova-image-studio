import { useEffect, useRef, useState } from 'react';
import {
  CaretDown,
  Check,
  CircleNotch,
  FolderSimple,
  PencilSimple,
  Plus,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useStore } from '../store.js';

const inputCls =
  'w-full rounded-ctl border border-line-2 bg-canvas px-2.5 py-2 text-[12.5px] text-ink placeholder:text-ink-3 outline-none transition-colors hover:border-ink-3 focus:border-accent';

/** 新建 / 编辑项目信息的弹窗 */
function ProjectDialog({ mode, project, onClose }) {
  const createProject = useStore((s) => s.createProject);
  const renameProject = useStore((s) => s.renameProject);
  const [name, setName] = useState(project?.name || '');
  const [note, setNote] = useState(project?.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const nameRef = useRef(null);

  useEffect(() => {
    nameRef.current?.focus();
    nameRef.current?.select();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setErr(null);
    const res =
      mode === 'create'
        ? await createProject({ name: trimmed, note: note.trim() })
        : await renameProject(project.id, { name: trimmed, note: note.trim() });
    setBusy(false);
    if (res) onClose();
    else setErr(mode === 'create' ? '创建失败，请检查归档服务后重试' : '保存失败，请重试');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-dialog-title"
        onSubmit={submit}
        className="w-full max-w-[400px] overflow-hidden rounded-panel border border-line-2 bg-surface shadow-2xl"
      >
        <header className="flex items-center gap-2 border-b border-line px-4 py-3">
          <FolderSimple size={15} weight="bold" className="text-accent-ink" />
          <h2 id="project-dialog-title" className="text-[12.5px] font-semibold tracking-[0.01em]">
            {mode === 'create' ? '新建项目' : '项目设置'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="ml-auto rounded-chip p-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink-2"
          >
            <X size={14} weight="bold" />
          </button>
        </header>

        <div className="space-y-3.5 px-4 py-4">
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-medium text-ink-2">项目名称</span>
              <span className="font-mono text-[10px] text-ink-3 tnum">{name.length}/80</span>
            </div>
            <input
              ref={nameRef}
              type="text"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：春季新品 KV"
              spellCheck={false}
              className={inputCls}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-medium text-ink-2">说明</span>
              <span className="font-mono text-[10px] text-ink-3">可选</span>
            </div>
            <textarea
              rows={3}
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="这个项目要做什么，方便以后回来找"
              className={`${inputCls} resize-none leading-relaxed`}
            />
          </div>

          {err && (
            <p className="rounded-ctl border border-err/30 bg-err/10 px-2.5 py-2 text-[11.5px] leading-relaxed text-err">
              {err}
            </p>
          )}

          <p className="text-pretty text-[10.5px] leading-relaxed text-ink-3">
            每个项目有独立的时间树与归档目录，切换项目不会把生成记录混在一起。
          </p>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-ctl border border-line-2 px-3 py-2 text-[11.5px] font-medium text-ink-2 transition-colors hover:border-ink-3 hover:text-ink"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!name.trim() || busy}
            className="inline-flex items-center gap-1.5 rounded-ctl bg-accent px-3 py-2 text-[11.5px] font-semibold text-white transition-colors hover:bg-[#3f74ec] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55"
          >
            {busy && <CircleNotch size={13} weight="bold" className="animate-spin" />}
            {mode === 'create' ? '创建项目' : '保存'}
          </button>
        </footer>
      </form>
    </div>
  );
}

/** 删除项目确认：说明会进回收站，默认焦点落在取消上 */
function ConfirmDelete({ project, onCancel, onConfirm }) {
  const cancelRef = useRef(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="project-delete-title"
        aria-describedby="project-delete-desc"
        className="w-full max-w-[380px] overflow-hidden rounded-panel border border-line-2 bg-surface shadow-2xl"
      >
        <header className="flex items-center gap-2 border-b border-line px-4 py-3">
          <WarningCircle size={15} weight="bold" className="text-err" />
          <h2 id="project-delete-title" className="text-[12.5px] font-semibold">
            删除项目
          </h2>
        </header>
        <div className="space-y-2 px-4 py-4">
          <p className="text-[12.5px] leading-relaxed text-ink">
            确定删除「<span className="font-medium">{project.name}</span>」？
          </p>
          <p id="project-delete-desc" className="text-pretty text-[11.5px] leading-relaxed text-ink-3">
            {project.nodeCount || 0} 个节点与图片会移到{' '}
            <span className="font-mono text-ink-2">output/.trash</span>，可手动恢复。
          </p>
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-ctl border border-line-2 px-3 py-2 text-[11.5px] font-medium text-ink-2 transition-colors hover:border-ink-3 hover:text-ink"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-ctl bg-err px-3 py-2 text-[11.5px] font-semibold text-white transition-colors hover:bg-[#ef5f5f] active:translate-y-px"
          >
            删除项目
          </button>
        </footer>
      </div>
    </div>
  );
}

/** 顶栏项目切换器：选择 / 新建 / 改名 / 删除 */
export default function ProjectSwitcher() {
  const projects = useStore((s) => s.projects);
  const projectId = useStore((s) => s.projectId);
  const selectProject = useStore((s) => s.selectProject);
  const deleteProject = useStore((s) => s.deleteProject);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const rootRef = useRef(null);

  const current = projects.find((p) => p.id === projectId);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const askDelete = (p) => {
    if (projects.length <= 1) return;
    setOpen(false);
    setPendingDelete(p);
  };

  return (
    <div ref={rootRef} className="relative ml-1">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-[260px] items-center gap-1.5 rounded-ctl border border-line-2 bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink-2 transition-colors hover:border-accent hover:text-accent-ink"
      >
        <FolderSimple size={14} weight="bold" className="shrink-0 text-accent-ink" />
        <span className="max-w-[150px] truncate text-[11.5px] font-medium text-ink">
          {current?.name || '选择项目'}
        </span>
        {current && (
          <span className="hidden font-mono text-[10px] text-ink-3 sm:inline">{current.id}</span>
        )}
        <CaretDown
          size={11}
          weight="bold"
          className={`shrink-0 text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-20" aria-hidden onClick={() => setOpen(false)} />
          <div
            role="menu"
            aria-label="项目列表"
            className="absolute left-0 top-[calc(100%+6px)] z-30 w-[300px] overflow-hidden rounded-panel border border-line-2 bg-surface shadow-2xl"
          >
            <div className="flex items-center justify-between px-3 pb-1 pt-2.5">
              <span className="text-[10px] font-medium text-ink-3">项目</span>
              <span className="font-mono text-[10px] text-ink-3 tnum">{projects.length}</span>
            </div>

            <div className="max-h-[320px] overflow-y-auto p-1.5">
              {projects.map((p) => {
                const active = p.id === projectId;
                return (
                  <div
                    key={p.id}
                    className={`group flex items-center gap-1.5 rounded-ctl pr-1 transition-colors ${
                      active ? 'bg-accent-soft' : 'hover:bg-surface-2'
                    }`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => {
                        setOpen(false);
                        selectProject(p.id);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-1.5 text-left"
                    >
                      {p.cover ? (
                        <img
                          src={p.cover}
                          alt=""
                          className="size-8 shrink-0 rounded-[6px] border border-line-2 object-cover"
                        />
                      ) : (
                        <span className="grid size-8 shrink-0 place-items-center rounded-[6px] border border-line-2 bg-canvas text-ink-3">
                          <FolderSimple size={14} weight="bold" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-[12px] ${
                              active ? 'font-semibold text-ink' : 'font-medium text-ink-2'
                            }`}
                          >
                            {p.name}
                          </span>
                          {active && <Check size={12} weight="bold" className="shrink-0 text-accent" />}
                        </span>
                        <span className="block font-mono text-[10px] text-ink-3 tnum">
                          {p.id} · {p.nodeCount || 0} 节点
                        </span>
                      </span>
                    </button>

                    <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                      <button
                        type="button"
                        aria-label={`设置项目 ${p.name}`}
                        title="项目设置"
                        onClick={() => {
                          setOpen(false);
                          setDialog({ mode: 'edit', project: p });
                        }}
                        className="rounded-chip p-1 text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink-2"
                      >
                        <PencilSimple size={12} weight="bold" />
                      </button>
                      <button
                        type="button"
                        aria-label={`删除项目 ${p.name}`}
                        title={projects.length <= 1 ? '至少保留一个项目' : '删除项目'}
                        disabled={projects.length <= 1}
                        onClick={() => askDelete(p)}
                        className="rounded-chip p-1 text-ink-3 transition-colors hover:bg-surface-3 hover:text-err disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-ink-3"
                      >
                        <Trash size={12} weight="bold" />
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-line p-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  setDialog({ mode: 'create' });
                }}
                className="flex w-full items-center gap-2 rounded-ctl px-2 py-2 text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <Plus size={13} weight="bold" className="text-accent" />
                新建项目
                <span className="ml-auto font-mono text-[10px] text-ink-3">独立时间树</span>
              </button>
            </div>
          </div>
        </>
      )}

      {dialog && (
        <ProjectDialog
          key={`${dialog.mode}-${dialog.project?.id || 'new'}`}
          mode={dialog.mode}
          project={dialog.project}
          onClose={() => setDialog(null)}
        />
      )}

      {pendingDelete && (
        <ConfirmDelete
          project={pendingDelete}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const p = pendingDelete;
            setPendingDelete(null);
            deleteProject(p.id);
          }}
        />
      )}
    </div>
  );
}
