import type { Transition, Variants } from 'motion/react'

export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const
export const EASE_SMOOTH = [0.22, 1, 0.36, 1] as const

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 32,
  mass: 0.8,
}

export const SPRING_PANEL: Transition = {
  type: 'spring',
  stiffness: 360,
  damping: 30,
  mass: 0.9,
}

export const SPRING_POPOVER: Transition = {
  type: 'spring',
  stiffness: 500,
  damping: 34,
  mass: 0.7,
}

export const sidebarEntrance: Variants = {
  hidden: { opacity: 0, x: -20 },
  visible: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.42, ease: EASE_OUT_EXPO, delay: 0.04 },
  },
}

export const headerEntrance: Variants = {
  hidden: { opacity: 0, y: -12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.38, ease: EASE_OUT_EXPO, delay: 0.1 },
  },
}

export const kpiStaggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.055,
      delayChildren: 0.18,
    },
  },
}

export const kpiCardVariant: Variants = {
  hidden: { opacity: 0, y: 10, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: SPRING_SNAPPY,
  },
}

export const mapRevealVariant: Variants = {
  hidden: { opacity: 0, scale: 0.988 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.55, ease: EASE_OUT_EXPO, delay: 0.2 },
  },
}

export const popoverVariant: Variants = {
  hidden: { opacity: 0, scale: 0.94, y: -6 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: SPRING_POPOVER,
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: -4,
    transition: { duration: 0.14, ease: EASE_SMOOTH },
  },
}

export const detailsCardVariant: Variants = {
  hidden: { opacity: 0, y: 16, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: SPRING_PANEL,
  },
  exit: {
    opacity: 0,
    y: 12,
    scale: 0.97,
    transition: { duration: 0.16, ease: EASE_SMOOTH },
  },
}

export const toastVariant: Variants = {
  hidden: { opacity: 0, x: 24, scale: 0.96 },
  visible: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: SPRING_SNAPPY,
  },
  exit: {
    opacity: 0,
    x: 20,
    scale: 0.96,
    transition: { duration: 0.16, ease: EASE_SMOOTH },
  },
}
