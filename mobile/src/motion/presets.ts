import { Easing, ReduceMotion, type WithSpringConfig } from 'react-native-reanimated'

export const SPRING_SNAPPY: WithSpringConfig = {
  damping: 22,
  stiffness: 340,
  mass: 0.8,
  reduceMotion: ReduceMotion.System,
}

export const SPRING_SHEET: WithSpringConfig = {
  damping: 26,
  stiffness: 280,
  mass: 0.9,
  reduceMotion: ReduceMotion.System,
}

export const EASE_OUT_EXPO = Easing.bezier(0.16, 1, 0.3, 1)
