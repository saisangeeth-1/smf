import { motion, useReducedMotion } from 'motion/react'
import { SPRING_SNAPPY } from './variants'

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']

function DigitColumn({ digit }: { digit: number }) {
  return (
    <span
      className="relative inline-flex h-[1.15em] w-[0.62em] items-start overflow-hidden align-top"
      aria-hidden="true"
    >
      <motion.span
        className="flex h-[11.5em] w-full flex-col leading-[1.15em]"
        initial={false}
        animate={{ y: `${-digit * 1.15}em` }}
        transition={SPRING_SNAPPY}
      >
        {DIGITS.map((d) => (
          <span key={d} className="block h-[1.15em] text-center">
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  )
}

export function RollingDigits({ value }: { value: number }) {
  const prefersReduced = useReducedMotion()
  const formatted = String(Math.max(0, Math.round(value)))

  if (prefersReduced) {
    return <span className="tabular-nums">{formatted}</span>
  }

  return (
    <span className="inline-flex items-baseline tabular-nums" aria-label={formatted}>
      {formatted.split('').map((char, idx) => {
        const num = Number(char)
        // Key from right so units/tens columns stay anchored when digit count grows
        const placeKey = formatted.length - idx
        return Number.isNaN(num) ? (
          <span key={`sep-${placeKey}`}>{char}</span>
        ) : (
          <DigitColumn key={`d-${placeKey}`} digit={num} />
        )
      })}
    </span>
  )
}
