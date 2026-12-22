import { joinClassNames } from '../../lib/class-names'
import { SHIMMER_BLOCK, SHIMMER_BLOCK_CONTROL } from '../../lib/class-names-skeleton'

export default function AiPanelSkeleton() {
  return (
    <div
      className="flex h-full flex-col bg-light-surface-container dark:bg-dark-surface-container"
      aria-hidden="true"
    >
      <div className="flex h-command-bar shrink-0 items-center gap-1 pr-2 pl-4">
        <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'h-4 w-25'])} />
        <div className="flex-1" />
        <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'size-7 shrink-0'])} />
        <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'size-7 shrink-0'])} />
      </div>
      <div className="flex flex-1 flex-col gap-3 px-4 pt-2">
        <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'h-7 w-9/10'])} />
        <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'h-5 w-7/10'])} />
        <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'h-5 w-3/4'])} />
        <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'h-5 w-7/10'])} />
      </div>
      <div className="flex shrink-0 flex-col gap-3 border-t border-light-stroke-divider bg-light-surface-container-high px-4 pt-3 pb-2.5 dark:border-dark-stroke-divider dark:bg-dark-surface-container-high">
        <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'h-5 w-3/4'])} />
        <div className="flex items-center gap-2">
          <div className={joinClassNames([SHIMMER_BLOCK_CONTROL, 'h-5 w-25'])} />
          <div className="flex-1" />
          <div className={joinClassNames([SHIMMER_BLOCK, 'size-7 shrink-0 rounded-pill'])} />
        </div>
      </div>
    </div>
  )
}
