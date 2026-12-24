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
import { withStudioToken } from '../api.js';

const inputCls = 'field px-3 py-2 text-[15.5px]';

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
    const onKey = (e) => e.key === 'Escape' && onClose();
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-dialog-title"
        onSubmit={submit}
        className="shell w-full max-w-[420px]"
      >
        <div className="core-solid overflow-hidden">
          <header className="flex items-center gap-2 border-b border-hairline px-4 py-3.5">
            <FolderSimple size={15} weight="light" className="text-accent" />
            <h2 id="project-dialog-title" className="text-[16px] font-semibold text-ink">
              {mode === 'create' ? '新建项目' : '项目设置'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="ml-auto grid size-7 place-items-center rounded-full text-ink-3 transition-colors hover:bg-shell hover:text-ink"
            >
              <X size={13} weight="light" />
            </button>
          </header>

          <div className="space-y-3.5 px-4 py-4">
            <label className="block">
              <span className="mb-1.5 flex items-baseline justify-between">
                <span className="text-[14px] font-medium text-ink-2">项目名称</span>
                <span className="font-mono text-[13px] text-ink-3 tnum">{name.length}/80</span>
              </span>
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
            </label>

            <label className="block">
              <span className="mb-1.5 flex items-baseline justify-between">
                <span className="text-[14px] font-medium text-ink-2">说明</span>
                <span className="text-[13px] text-ink-3">可选</span>
              </span>
              <textarea
                rows={3}
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
                placeholder="这个项目要做什么，方便以后回来找"
                className={`${inputCls} resize-none leading-relaxed`}
              />
            </label>

            {err && (
              <p className="rounded-[14px] border border-err/30 bg-err/10 px-3 py-2 text-[14.5px] leading-relaxed text-err">
                {err}
              </p>
            )}

            <p className="text-[13.5px] leading-relaxed text-ink-3">
              每个项目有独立的时间树与归档目录，切换项目不会把生成记录混在一起。
            </p>
          </div>

          <footer className="flex items-center justify-end gap-2 border-t border-hairline px-4 py-3">
            <button type="button" onClick={onClose} className="pill px-4 py-2 text-[14.5px] font-medium">
              取消
            </button>
            <button
              type="submit"
              disabled={!name.trim() || busy}
              className="btn-primary py-1.5 pl-4 pr-4 text-[14.5px]"
            >
              {busy && <CircleNotch size={13} weight="bold" className="animate-spin" />}
              {mode === 'create' ? '创建项目' : '保存'}
            </button>
          </footer>
        </div>
      </form>
    </div>
  );
}

/** 删除项目确认：说明会进回收站，默认焦点落在取消上 */
function ConfirmDelete({ project, onCancel, onConfirm }) {
  const cancelRef = useRef(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onCancel();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="project-delete-title"
        className="shell w-full max-w-[400px]"
      >
        <div className="core-solid overflow-hidden">
          <header className="flex items-center gap-2 border-b border-hairline px-4 py-3.5">
            <WarningCircle size={15} weight="light" className="text-err" />
            <h2 id="project-delete-title" className="text-[16px] font-semibold text-ink">
              删除项目
            </h2>
          </header>
          <div className="space-y-2 px-4 py-4">
            <p className="text-[15.5px] leading-relaxed text-ink">
              确定删除「<span className="font-medium">{project.name}</span>」？
            </p>
            <p className="text-[14.5px] leading-relaxed text-ink-3">
              {project.nodeCount || 0} 个节点与图片会移到 <span className="font-mono text-ink-2">output/.trash</span>
              ，可手动恢复。
            </p>
          </div>
          <footer className="flex items-center justify-end gap-2 border-t border-hairline px-4 py-3">
            <button
              ref={cancelRef}
              type="button"
              onClick={onCancel}
              className="pill px-4 py-2 text-[14.5px] font-medium"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="rounded-full bg-err px-4 py-2 text-[14.5px] font-semibold text-white transition-transform duration-300 ease-[var(--ease-spring)] hover:brightness-110 active:scale-[0.98]"
            >
              删除项目
            </button>
          </footer>
        </div>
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
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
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
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="pill max-w-[min(240px,calc(100vw-218px))] px-3 py-1.5 text-[15px] font-medium sm:max-w-[min(240px,calc(100vw-490px))]"
      >
        <FolderSimple size={14} weight="light" className="shrink-0 text-accent" />
        <span className="truncate text-ink">{current?.name || '选择项目'}</span>
        <CaretDown
          size={11}
          weight="light"
          className={`shrink-0 text-ink-3 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="项目列表"
          className="animate-rise absolute left-0 top-[calc(100%+10px)] z-40 w-[min(320px,calc(100vw-48px))] origin-top-left"
        >
          <div className="shell">
            <div className="core-solid overflow-hidden">
              <div className="flex items-center justify-between px-4 pb-1.5 pt-3">
                <span className="text-[13.5px] font-medium text-ink-3">项目</span>
                <span className="font-mono text-[13px] text-ink-3 tnum">{projects.length}</span>
              </div>

              <div className="max-h-[320px] overflow-y-auto p-1.5">
                {projects.map((p) => {
                  const active = p.id === projectId;
                  return (
                    <div
                      key={p.id}
                      className={`group flex items-center gap-1 rounded-[14px] pr-1 transition-colors ${
                        active ? 'bg-accent-soft' : 'hover:bg-shell'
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
                        className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-1.5 text-left"
                      >
                        {p.cover ? (
                          <img
                            src={withStudioToken(p.cover)}
                            alt=""
                            className="size-9 shrink-0 rounded-[10px] border border-hairline object-cover"
                          />
                        ) : (
                          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-hairline bg-surface-2 text-ink-3">
                            <FolderSimple size={15} weight="light" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span
                              className={`truncate text-[15px] ${active ? 'font-semibold text-ink' : 'font-medium text-ink-2'}`}
                            >
                              {p.name}
                            </span>
                            {active && <Check size={12} weight="bold" className="shrink-0 text-accent" />}
                          </span>
                          <span className="block font-mono text-[13px] text-ink-3 tnum">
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
                          className="grid size-7 place-items-center rounded-full text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink"
                        >
                          <PencilSimple size={12} weight="light" />
                        </button>
                        <button
                          type="button"
                          aria-label={`删除项目 ${p.name}`}
                          title={projects.length <= 1 ? '至少保留一个项目' : '删除项目'}
                          disabled={projects.length <= 1}
                          onClick={() => askDelete(p)}
                          className="grid size-7 place-items-center rounded-full text-ink-3 transition-colors hover:bg-surface-3 hover:text-err disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <Trash size={12} weight="light" />
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-hairline p-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    setDialog({ mode: 'create' });
                  }}
                  className="flex w-full items-center gap-2 rounded-[14px] px-2.5 py-2 text-[14.5px] font-medium text-ink-2 transition-colors hover:bg-shell hover:text-ink"
                >
                  <Plus size={13} weight="light" className="text-accent" />
                  新建项目
                  <span className="ml-auto text-[13px] text-ink-3">独立时间树</span>
                </button>
              </div>
            </div>
          </div>
        </div>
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
