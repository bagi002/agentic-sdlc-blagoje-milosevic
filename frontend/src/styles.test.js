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

// Body of the first @media (prefers-reduced-motion: reduce) block.
function reducedMotionBlock(css) {
  const start = css.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/)
  if (start === -1) return null
  let depth = 0
  for (let index = css.indexOf('{', start); index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    if (css[index] === '}') depth -= 1
    if (depth === 0) return css.slice(start, index + 1)
  }
  return null
}

// ---------------------------------------------------------------------------
// GAME-FE-013.1-S2
// Given: the global stylesheet file
// When:  a Vitest test reads its content
// Then:  it defines card--played, damage-indicator, card--drawn,
//        card--discarded and card--revealed; a @media (prefers-reduced-motion:
//        reduce) block sets animation: none and transition: none (QS-U8)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_1_s2_given_global_stylesheet_when_read_then_animation_classes_defined_and_disabled_under_reduced_motion',
  () => {
    // GIVEN
    const stylesheetPath = './styles.css'

    // WHEN
    const css = readSource(stylesheetPath)

    // THEN
    for (const className of [
      'card--played',
      'damage-indicator',
      'card--drawn',
      'card--discarded',
      'card--revealed',
    ]) {
      expect(css).toMatch(new RegExp(`\\.${className}\\b[^{]*\\{`))
    }
    const block = reducedMotionBlock(css)
    expect(block).not.toBeNull()
    expect(block).toMatch(/animation:\s*none/)
    expect(block).toMatch(/transition:\s*none/)
  }
)

// Innermost rules of the stylesheet whose selector satisfies the predicate.
function rulesWhere(css, matchesSelector) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => ({ selector: selector.trim(), body }))
    .filter(({ selector }) => matchesSelector(selector))
}

// ---------------------------------------------------------------------------
// GAME-FE-016.3-S1
// Given: the global stylesheet src/styles.css
// When:  a Vitest test reads the file
// Then:  it contains rules for the class guide; the guide rules use var(--...)
//        tokens declared on :root and declare no colour literal of their own
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_3_s1_given_global_stylesheet_when_read_then_guide_rules_use_root_tokens_without_colour_literals',
  () => {
    // GIVEN
    const stylesheetPath = './styles.css'

    // WHEN
    const css = readSource(stylesheetPath)

    // THEN
    expect(css).toMatch(/\.guide\s*\{/)
    const guideCss = rulesWhere(css, (selector) => /\.guide\b/.test(selector))
      .map(({ body }) => body)
      .join('\n')
    const rootRule = css.match(/:root\s*\{([^}]*)\}/)[1]
    const usedTokens = [...guideCss.matchAll(/var\((--[\w-]+)/g)].map(([, token]) => token)
    expect(usedTokens).not.toHaveLength(0)
    for (const token of usedTokens) {
      expect(rootRule).toContain(`${token}:`)
    }
    expect(guideCss).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(|\b(white|black)\b/i)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.3-S2
// Given: the global stylesheet src/styles.css
// When:  a Vitest test reads its @media (prefers-reduced-motion: reduce) block
// Then:  the block sets animation: none and transition: none for .guide and
//        its card tiles
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_3_s2_given_global_stylesheet_when_reduced_motion_block_read_then_guide_animation_off',
  () => {
    // GIVEN
    const css = readSource('./styles.css')

    // WHEN
    const block = reducedMotionBlock(css)

    // THEN
    for (const animated of ['.guide', '.guide .card']) {
      const body = rulesWhere(block, (selector) => selector.split(/,\s*/).includes(animated))
        .map((rule) => rule.body)
        .join('\n')
      expect(body).toMatch(/animation:\s*none/)
      expect(body).toMatch(/transition:\s*none/)
    }
  }
)
