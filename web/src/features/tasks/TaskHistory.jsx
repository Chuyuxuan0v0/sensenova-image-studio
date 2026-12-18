import { useEffect, useState } from 'react';
import { ClockCounterClockwise, X } from '@phosphor-icons/react';
import { Dialog } from 'radix-ui';
import { fetchTasks } from '../../api.js';
import { modelLabel } from '../../catalog.js';
import { useStore } from '../../store.js';

const states = { running: '生成中', failed: '失败', interrupted: '已中断', succeeded: '已完成' };
function History({ projectId }) {
  const [tasks, setTasks] = useState(null);
  const [error, setError] = useState('');
  const tree = useStore((s) => s.tree);
  const select = useStore((s) => s.select);
  useEffect(() => {
    let timer,
      disposed = false;
    async function refresh() {
      try {
        const rows = await fetchTasks(projectId);
        if (disposed) return;
        setTasks(rows);
        if (rows.some((row) => row.status === 'running')) timer = setTimeout(refresh, 2500);
      } catch (err) {
        if (!disposed) setError(err.message);
      }
    }
    refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [projectId]);
  return (
    <div className="min-h-0 overflow-y-auto px-4 pb-3">
      {error ? (
        <p role="alert" className="py-4 text-err">
          {error}
        </p>
      ) : !tasks?.length ? (
        <p className="py-6 text-center text-ink-2">{tasks ? '暂无生成任务' : '正在加载'}</p>
      ) : (
        tasks.map((task) => (
          <div key={task.id} className="flex items-center gap-3 border-t border-hairline py-3">
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium" title={task.model}>
                {modelLabel(task.model) || task.model || '未知模型'}
              </div>
              <div className="text-xs text-ink-2">
                {new Date(task.createdAt).toLocaleString('zh-CN', { hour12: false })}
              </div>
            </div>
            <span className={task.status === 'failed' ? 'text-err' : 'text-ink-2'}>
              {states[task.status]} {task.status === 'failed' && task.statusCode}
            </span>
            <div className="flex max-w-28 flex-wrap gap-1">
              {task.nodeIds
                .filter((id) => tree.some((n) => n.id === id))
                .map((id) => (
                  <Dialog.Close key={id} onClick={() => select(id)} className="text-accent underline" title="查看节点">
                    {id}
                  </Dialog.Close>
                ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
export default function TaskHistory({ className }) {
  const projectId = useStore((s) => s.projectId);
  return (
    <Dialog.Root>
      <Dialog.Trigger disabled={!projectId} className={className} title="生成记录" aria-label="生成记录">
        <ClockCounterClockwise size={16} />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Content
          aria-describedby={undefined}
          className="core-solid fixed left-1/2 top-1/2 z-50 flex max-h-[75dvh] w-[min(94vw,480px)] -translate-x-1/2 -translate-y-1/2 flex-col text-sm"
        >
          <header className="flex items-center justify-between px-4 py-3">
            <Dialog.Title className="text-base font-semibold">生成记录</Dialog.Title>
            <Dialog.Close aria-label="关闭记录" className={className}>
              <X size={16} />
            </Dialog.Close>
          </header>
          <History key={projectId} projectId={projectId} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
