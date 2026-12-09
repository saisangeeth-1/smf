import type { HTMLAttributes } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  className?: string
}

export function Card({ className = '', ...props }: CardProps) {
  return (
    <div
      className={`rounded-lg border border-slate-200 bg-brand-card shadow-xs dark:border-slate-800 dark:bg-slate-900 ${className}`}
      {...props}
    />
  )
}
