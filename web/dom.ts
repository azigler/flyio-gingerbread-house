// Small helpers. Words go into the page as text, never as HTML.
export function need<T extends Element>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error(`the page has no ${selector}`)
  return found
}

type Kid = Node | string | null | undefined | false

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string | boolean | ((e: Event) => void)> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'function') el.addEventListener(key, value)
    else if (value === true) el.setAttribute(key, '')
    else if (value !== false) el.setAttribute(key, value)
  }
  el.append(...kids.filter((kid): kid is Node | string => Boolean(kid)))
  return el
}

/** A gumdrop, drawn. */
export function gumdrop(kind: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 32 26')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', `gumdrop ${kind}`)
  const body = document.createElementNS(ns, 'path')
  body.setAttribute('d', 'M2 23C1 11 7 2 16 2s15 9 14 21c0 2-28 2-28 0Z')
  svg.append(body)
  for (const [x, y] of [[9, 9], [15, 5], [21, 9], [7, 15], [13, 12], [19, 14], [25, 16], [10, 20], [16, 19], [22, 21], [17, 9]]) {
    const grain = document.createElementNS(ns, 'circle')
    grain.setAttribute('cx', String(x))
    grain.setAttribute('cy', String(y))
    grain.setAttribute('r', '1')
    svg.append(grain)
  }
  return svg
}
