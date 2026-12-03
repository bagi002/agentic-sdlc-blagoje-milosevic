import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// GAME-FE-013.1: jsdom does not apply CSS, so the stylesheet rules are
// checked by reading the files (GAME-STORY-013 test note).
function readSource(relativePath) {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8')
}

// ---------------------------------------------------------------------------
// GAME-FE-013.1-S1
// Given: the global stylesheet file
// When:  a Vitest test reads its content
// Then:  a :root rule declares at least one --color-, one --space- and one
//        --radius- custom property; src/main.jsx imports the stylesheet once
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_1_s1_given_global_stylesheet_when_read_then_root_declares_tokens_and_main_imports_it_once',
  () => {
    // GIVEN
    const stylesheetPath = './styles.css'

    // WHEN
    const css = readSource(stylesheetPath)
    const main = readSource('./main.jsx')

    // THEN
    const rootRule = css.match(/:root\s*\{([^}]*)\}/)
    expect(rootRule).not.toBeNull()
    expect(rootRule[1]).toMatch(/--color-[\w-]+\s*:/)
    expect(rootRule[1]).toMatch(/--space-[\w-]+\s*:/)
    expect(rootRule[1]).toMatch(/--radius-[\w-]+\s*:/)
    expect(main.match(/import\s+['"]\.\/styles\.css['"]/g)).toHaveLength(1)
  }
)
