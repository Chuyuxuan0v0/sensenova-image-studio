import { FolderOpen, GearSix, Moon, Sun, TreeStructure } from '@phosphor-icons/react';
import { useStore } from '../store.js';
import { withStudioToken } from '../api.js';
import ProjectSwitcher from './ProjectSwitcher.jsx';
import TaskHistory from '../features/tasks/TaskHistory.jsx';
import { channelOf, readiness } from '../features/settings/slice.js';

/** 顶部两座浮岛：左品牌与项目，右工具 */
export default function TopBar() {
  const tree = useStore((s) => s.tree);
  const theme = useStore((s) => s.theme);
  const toggleTheme = useStore((s) => s.toggleTheme);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const channelConfigs = useStore((s) => s.channelConfigs);
  const activeChannel = useStore((s) => s.activeChannel);
  const managed = useStore((s) => s.managed);

  const missing = readiness(useStore(channelOf), channelConfigs[activeChannel], managed);

  const iconBtn =
    'grid size-8 place-items-center rounded-full text-ink-2 transition-all duration-300 ease-[var(--ease-spring)] hover:bg-shell hover:text-ink active:scale-95';

  return (
    <>
      <header className="pointer-events-none fixed left-3 top-3 z-30 sm:left-4 sm:top-4">
        <div className="shell pointer-events-auto">
          <div className="core blur-glass flex items-center gap-2 px-2.5 py-1.5">
            <span className="hidden size-7 shrink-0 place-items-center rounded-full bg-accent sm:grid" aria-hidden>
              <span className="size-2.5 rounded-full bg-canvas" />
            </span>
            <div className="hidden min-w-0 pr-1 sm:block">
              <h1 className="truncate text-[15.5px] font-semibold leading-tight text-ink">图像创作台</h1>
              <p className="truncate text-[13px] leading-tight text-ink-3">多模型生图 · 本地归档</p>
            </div>
            <span className="mx-0.5 hidden h-5 w-px bg-hairline sm:block" aria-hidden />
            <ProjectSwitcher />
          </div>
        </div>
      </header>

      <div className="pointer-events-none fixed right-3 top-3 z-30 sm:right-4 sm:top-4">
        <div className="shell pointer-events-auto">
          <div className="core blur-glass flex items-center gap-1 px-2 py-1.5">
            <span className="hidden items-center gap-1.5 px-2 text-[14px] text-ink-3 sm:inline-flex">
              <TreeStructure size={13} weight="light" />
              <span className="font-mono tnum">{tree.length}</span>
              <span>节点</span>
            </span>
            <TaskHistory className={iconBtn} />

            <button
              type="button"
              onClick={toggleTheme}
              className={iconBtn}
              aria-label={theme === 'dark' ? '切换到浅色' : '切换到深色'}
              title={theme === 'dark' ? '切换到浅色' : '切换到深色'}
            >
              {theme === 'dark' ? <Sun size={15} weight="light" /> : <Moon size={15} weight="light" />}
            </button>

            {!managed && (
              <button
                type="button"
                onClick={() => setSettingsOpen(!settingsOpen)}
                className={`${iconBtn} relative`}
                aria-label="接入设置"
                title="接入设置（API Key / Base URL）"
              >
                <GearSix size={15} weight="light" />
                {missing && (
                  <span
                    className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-warn"
                    title={'当前渠道缺少 ' + missing}
                  />
                )}
              </button>
            )}

            <a
              href={withStudioToken('/output/')}
              target="_blank"
              rel="noreferrer"
              className={iconBtn}
              aria-label="打开归档目录"
              title="打开 output/ 归档目录"
            >
              <FolderOpen size={15} weight="light" />
            </a>
          </div>
        </div>
      </div>
    </>
  );
}
