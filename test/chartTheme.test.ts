import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed } from 'vue'

// DOM mínimo: classe no <html> + tokens por tema + MutationObserver capturado
const TOKENS: Record<'dark' | 'light', Record<string, string>> = {
  dark: { '--ui-text-highlighted': '#ffffff', '--ui-text-muted': '#999999', '--ui-bg-elevated': '#111111' },
  light: { '--ui-text-highlighted': '#000000', '--ui-text-muted': '#555555', '--ui-bg-elevated': '#eeeeee' },
}

function stubDom(initial: 'dark' | 'light') {
  const classes = new Set<string>([initial])
  let observer: (() => void) | undefined
  vi.stubGlobal('document', { documentElement: { classList: { contains: (c: string) => classes.has(c) } } })
  vi.stubGlobal('getComputedStyle', () => ({
    getPropertyValue: (name: string) => TOKENS[classes.has('dark') ? 'dark' : 'light'][name] ?? '',
  }))
  vi.stubGlobal('MutationObserver', class {
    constructor(cb: () => void) {
      observer = cb
    }

    observe() {}
  })
  return (theme: 'dark' | 'light') => {
    classes.clear()
    classes.add(theme)
    observer?.()
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('chartTheme — troca de tema', () => {
  it('invalida o cache e recalcula computeds quando a classe do <html> muda', async () => {
    const setTheme = stubDom('dark')
    const { axisLabel, chartPalette, ct, heatRamp, PALETTE, PALETTE_LIGHT, tooltipBase } = await import('../src/chartTheme')
    const label = computed(() => axisLabel().color)

    expect(label.value).toBe('#999999')
    expect(tooltipBase().textStyle?.color).toBe('#ffffff')
    expect(chartPalette()).toBe(PALETTE)
    expect(heatRamp('primary')[0]).toBe('#111111')

    setTheme('light')
    expect(label.value).toBe('#555555')
    expect(ct.highlighted).toBe('#000000')
    expect(tooltipBase().textStyle?.color).toBe('#000000')
    expect(chartPalette()).toBe(PALETTE_LIGHT)
    expect(heatRamp('primary')[0]).toBe('#eeeeee')
  })

  it('a rampa do heatmap inverte no tema claro (pico = maior contraste com o fundo)', async () => {
    const setTheme = stubDom('dark')
    const { heatRamp } = await import('../src/chartTheme')
    const dark = heatRamp('success')
    setTheme('light')
    const light = heatRamp('success')
    expect(light.slice(1)).toEqual(dark.slice(1).reverse())
  })

  it('a paleta clara espelha as famílias da PALETTE (mesmo tamanho = mesma cor por índice)', async () => {
    stubDom('dark')
    const { PALETTE, PALETTE_LIGHT } = await import('../src/chartTheme')
    expect(PALETTE_LIGHT).toHaveLength(PALETTE.length)
  })
})
