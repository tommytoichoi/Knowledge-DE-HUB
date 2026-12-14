import { useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { Toast } from 'radix-ui'
import { X } from 'lucide-react'

export function useNotice() {
  const [notice, setNotice] = useState({ text: '', count: 0, open: false })
  return {
    notify: (text: string) =>
      setNotice((n) => ({ text, count: n.count + 1, open: true })),
    toast: (
      <Toast.Provider duration={4000}>
        <Toast.Root
          key={notice.count}
          open={notice.open}
          onOpenChange={(open) => setNotice((n) => ({ ...n, open }))}
          className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-lg"
        >
          <Toast.Description className="text-sm">
            {notice.text}
          </Toast.Description>
          <Toast.Close
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
            aria-label="Dismiss notification"
          >
            <X className="size-4" aria-hidden="true" />
          </Toast.Close>
        </Toast.Root>
        <Toast.Viewport className="fixed bottom-4 right-4 z-50 w-[min(380px,calc(100vw-32px))] outline-none" />
      </Toast.Provider>
    ),
  }
}
export function useUnsavedChanges(locked = false) {
  const [dirty, setState] = useState(false),
    current = useRef(false)
  const setDirty = (value: boolean) => {
    current.current = value
    setState(value)
  }
  const canLeave = () => {
    if (locked) return false
    if (current.current && !window.confirm('Discard your unsaved changes?'))
      return false
    setDirty(false)
    return true
  }
  useBlocker({
    shouldBlockFn: () =>
      locked || (current.current && !window.confirm('Discard your unsaved changes?')),
    enableBeforeUnload: dirty || locked,
  })
  return { dirty, setDirty, canLeave }
}
