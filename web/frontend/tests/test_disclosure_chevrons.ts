import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const styles = resolve(process.cwd(), 'src/styles/tokens.css')
const jsonTree = resolve(process.cwd(), 'src/components/json_tree.vue')
const compactSelect = resolve(process.cwd(), 'src/components/compact_select.vue')

describe('disclosure chevrons', () => {
  it('uses one CSS-drawn indicator and suppresses native summary markers globally', () => {
    const css = readFileSync(styles, 'utf8')
    expect(css).toContain('summary::-webkit-details-marker { display: none; }')
    expect(css).toContain("summary::marker { content: ''; }")
    expect(css).toContain('details:not(.config-collapse) > summary::after')
    expect(css).toContain('border-right: 2px solid currentColor;')
    expect(css).toContain('border-bottom: 2px solid currentColor;')
  })

  it('does not add a second local chevron to JSON tree summaries', () => {
    const component = readFileSync(jsonTree, 'utf8')
    expect(component).not.toContain('summary::before')
    expect(component).not.toContain('summary::-webkit-details-marker')
  })

  it('draws the compact select chevron with the same border geometry', () => {
    const component = readFileSync(compactSelect, 'utf8')
    expect(component).toContain('.compact-select-chevron')
    expect(component).toContain('border-right:2px solid currentColor')
    expect(component).toContain('border-bottom:2px solid currentColor')
    expect(component).not.toContain('background:var(--chevron)')
  })
})
