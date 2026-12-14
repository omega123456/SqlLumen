export function StreamingCursor() {
  return (
    <span
      className="ml-0.5 inline-block h-em w-half-em animate-blink align-text-bottom bg-light-primary window-blurred:animate-blink-paused dark:bg-dark-primary"
      data-testid="ai-streaming-cursor"
      aria-hidden="true"
    />
  )
}
