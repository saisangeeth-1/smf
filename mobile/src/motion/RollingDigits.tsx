import { useEffect } from 'react'
import { StyleSheet, Text, View, type TextStyle } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { SPRING_SNAPPY } from './presets'

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']
const DIGIT_HEIGHT = 22

function DigitColumn({
  digit,
  style,
}: {
  digit: number
  style?: TextStyle
}) {
  const translateY = useSharedValue(-digit * DIGIT_HEIGHT)

  useEffect(() => {
    translateY.set(withSpring(-digit * DIGIT_HEIGHT, SPRING_SNAPPY))
  }, [digit, translateY])

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }))

  return (
    <View style={styles.slot}>
      <Animated.View style={animStyle}>
        {DIGITS.map((d) => (
          <Text key={d} style={[styles.digitText, style]}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </View>
  )
}

export function RollingDigits({
  value,
  style,
}: {
  value: number
  style?: TextStyle
}) {
  const reduced = useReducedMotion()
  const formatted = String(Math.max(0, Math.round(value)))

  if (reduced) {
    return (
      <Text style={[styles.digitText, style]} accessibilityLabel={formatted}>
        {formatted}
      </Text>
    )
  }

  return (
    <View style={styles.row} accessibilityLabel={formatted}>
      {formatted.split('').map((char, idx) => {
        const placeKey = formatted.length - idx
        const num = Number(char)
        return Number.isNaN(num) ? (
          <Text key={`sep-${placeKey}`} style={[styles.digitText, style]}>
            {char}
          </Text>
        ) : (
          <DigitColumn key={`d-${placeKey}`} digit={num} style={style} />
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  slot: {
    height: DIGIT_HEIGHT,
    width: 12,
    overflow: 'hidden',
  },
  digitText: {
    height: DIGIT_HEIGHT,
    lineHeight: DIGIT_HEIGHT,
    fontSize: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
})
