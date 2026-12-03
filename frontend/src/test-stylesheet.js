import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Test helpers that read the stylesheet, because jsdom does not apply CSS.

export function readSource(relativePath) {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8')
}

// Body of the first @media (prefers-reduced-motion: reduce) block.
export function reducedMotionBlock(css) {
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

// Innermost rules of the stylesheet whose selector satisfies the predicate.
export function rulesWhere(css, matchesSelector) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => ({ selector: selector.trim(), body }))
    .filter(({ selector }) => matchesSelector(selector))
}

// The reduced-motion block switches the guide and its card tiles off (QS-U8).
export function expectGuideMotionOff(block) {
  for (const animated of ['.guide', '.guide .card']) {
    const body = rulesWhere(block, (selector) => selector.split(/,\s*/).includes(animated))
      .map((rule) => rule.body)
      .join('\n')
    expect(body).toMatch(/animation:\s*none/)
    expect(body).toMatch(/transition:\s*none/)
  }
}
