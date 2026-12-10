import { AlertTriangle, WifiOff, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { toastVariant } from '../motion/variants'
import { useFleetStore } from '../stores/fleetStore'

export function AlertToasts() {
  const toasts = useFleetStore((state) => state.toasts)
  const dismissToast = useFleetStore((state) => state.dismissToast)

  return (
    <div
      aria-live="polite"
      aria-label="Alert notifications"
      className="pointer-events-none fixed bottom-4 left-4 z-40 flex max-w-xs flex-col gap-2"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const isOffline = toast.type === 'offline'
          const Icon = isOffline ? WifiOff : AlertTriangle

          return (
            <motion.div
              key={toast.id}
              variants={toastVariant}
              initial="hidden"
              animate="visible"
              exit="exit"
              layout
              role="status"
              className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-slate-200 bg-brand-card px-3 py-2.5 text-xs font-medium text-brand-text shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isOffline
                    ? 'text-slate-600 dark:text-slate-400'
                    : 'text-orange-600 dark:text-orange-400'
                }`}
                aria-hidden="true"
              />
              <span className="flex-1">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-brand-text dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
