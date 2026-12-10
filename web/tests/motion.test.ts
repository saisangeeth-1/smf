import { describe, expect, it } from 'vitest'
import {
  detailsCardVariant,
  headerEntrance,
  kpiCardVariant,
  kpiStaggerContainer,
  mapRevealVariant,
  popoverVariant,
  sidebarEntrance,
  SPRING_PANEL,
  SPRING_POPOVER,
  SPRING_SNAPPY,
  toastVariant,
} from '../src/motion/variants'

describe('motion variants and springs', () => {
  it('defines spring physics presets and entrance choreography variants', () => {
    expect(SPRING_SNAPPY).toMatchObject({ type: 'spring' })
    expect(SPRING_PANEL).toMatchObject({ type: 'spring' })
    expect(SPRING_POPOVER).toMatchObject({ type: 'spring' })

    expect(sidebarEntrance).toHaveProperty('hidden')
    expect(sidebarEntrance).toHaveProperty('visible')
    expect(headerEntrance).toHaveProperty('visible')
    expect(kpiStaggerContainer).toHaveProperty('visible')
    expect(kpiCardVariant).toHaveProperty('visible')
    expect(mapRevealVariant).toHaveProperty('visible')
    expect(popoverVariant).toHaveProperty('exit')
    expect(detailsCardVariant).toHaveProperty('exit')
    expect(toastVariant).toHaveProperty('exit')
  })
})
