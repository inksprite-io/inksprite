/**
 * @module utils/diagramStyles
 * @description A diagram's styles kept to its drawing while it is drawn.
 *
 * Mermaid measures a drawing in the page, so for as long as it draws, the
 * drawing's stylesheet is one of the page's. Mermaid puts every rule of it
 * under the drawing's own id, but it does that to the stylesheet's text, and
 * the browser reads the text for itself: should the two ever read a diagram's
 * own styles differently, a rule would be the whole page's. So the rules are
 * looked at again here as the browser has them, and one that could style
 * anything but the drawing is taken out of the page's copy.
 *
 * Nothing is lost from the drawing by it. What is taken out is what no
 * honest drawing has, and keyframes, which nothing is measured by; and the
 * drawing is shown as an image made from the stylesheet's text, which stays
 * whole, and is that image's alone.
 *
 * A rule kept can do what it likes to what is inside the drawing. So what
 * Mermaid draws in is made to paint nothing past its own edges, which are
 * below the app's: should a drawing come to hold HTML, a browser may let
 * that be placed anywhere.
 */

/* global MutationObserver, Node */

/** All that Mermaid sets on a drawing's own element: nothing that places it or covers anything. */
const ITS_OWN = new Set(['font-family', 'font-size', 'fill'])

/** A plain rule, a selector and what it sets, as `CSSRule.type` numbers it. */
const STYLE_RULE = 1

/**
 * Whether a rule of a drawing's stylesheet styles the drawing alone: what is
 * inside it, or the drawing itself in the few things Mermaid sets on one.
 *
 * A selector is read as the browser writes it back, in one form whatever was
 * written. Its list is cut at every comma, one inside brackets too: a piece
 * cut short there doesn't start with the drawing's id, and the rule goes,
 * which is the safe way to be wrong.
 *
 * @param {CSSRule} rule
 * @param {string} id - The drawing's
 * @returns {boolean}
 */
export function ofDrawing(rule, id) {
  if (rule.type !== STYLE_RULE) return false
  const { selectorText, style, cssRules } = /** @type {CSSStyleRule} */ (rule)
  // Rules inside a rule choose what they style for themselves.
  if (cssRules?.length) return false
  const own = `#${id}`
  return selectorText.split(',').every(piece => {
    const selector = piece.trim()
    if (selector === own) return Array.from(style).every(property => ITS_OWN.has(property))
    // Inside it: its id, a space, and on from there by anything but a way
    // to what is beside the drawing.
    return (
      selector.startsWith(`${own} `) && /^(?:> )?[^\s~+|>]/.test(selector.slice(own.length + 1))
    )
  })
}

/**
 * Take out of a stylesheet every rule that isn't a drawing's alone.
 *
 * @param {CSSStyleSheet} sheet
 * @param {string} id - The drawing's
 */
export function keepToDrawing(sheet, id) {
  for (let at = sheet.cssRules.length - 1; at >= 0; at--) {
    if (ofDrawing(sheet.cssRules[at], id)) continue
    try {
      sheet.deleteRule(at)
    } catch {
      // A rule a stylesheet won't give up while it has others, which names
      // a namespace and styles nothing. The ones before it still go.
    }
  }
}

/**
 * Whether a change to the page was to a stylesheet's element, or brought one.
 *
 * @param {MutationRecord} record
 * @returns {boolean}
 */
function touchesStyles(record) {
  const { target } = record
  const within = target.nodeType === 1 ? /** @type {Element} */ (target) : target.parentElement
  if (within?.localName === 'style') return true
  for (const node of record.addedNodes) {
    if (node.nodeType !== 1) continue
    const element = /** @type {Element} */ (node)
    if (element.localName === 'style' || element.querySelector('style')) return true
  }
  return false
}

/**
 * Have a drawing look at a stylesheet the moment one is put into it.
 *
 * Mermaid puts a drawing's stylesheet in and goes straight on to draw, and
 * many kinds of diagram measure something before they first wait: by the
 * time the page is told of the stylesheet, it has been laid out by it. So
 * the drawing's own way of taking a child, which is how Mermaid gives it the
 * stylesheet, looks as it takes one.
 *
 * @param {Element} drawing
 * @param {(given: Node) => void} look
 */
function lookAsPutIn(drawing, look) {
  const put = /** @type {(this: Element, node: Node, before: Node|null) => Node} */ (
    Node.prototype.insertBefore
  )
  Object.defineProperty(drawing, 'insertBefore', {
    configurable: true,
    /**
     * @this {Element}
     * @param {Node} node
     * @param {Node|null} before
     */
    value(node, before) {
      const taken = put.call(this, node, before)
      look(node)
      return taken
    },
  })
}

/**
 * Keep a drawing's styles to the drawing for as long as it is being drawn:
 * from before Mermaid is asked for it, until what this returns is called.
 *
 * Mermaid makes the drawing's element, `d` and its id around it, and reads
 * the diagram's text before it puts any stylesheet in, which is when the
 * page is told that the element is there. From then on the drawing looks at
 * a stylesheet as it is given one, before anything is laid out by it. One
 * that comes any other way, or changes, is looked at when the page is told,
 * which is a moment later and before the page is next painted.
 *
 * @param {string} id - The drawing's
 * @returns {() => void} Stop keeping them
 */
export function stylesKept(id) {
  if (typeof MutationObserver === 'undefined') return () => {}
  // A stylesheet is a new one whenever its element's text changes.
  const looked = new WeakSet()
  /** @param {Node} given - A stylesheet's element, if it has a stylesheet */
  const look = given => {
    const { sheet } = /** @type {HTMLStyleElement} */ (given)
    if (!sheet || looked.has(sheet)) return
    looked.add(sheet)
    keepToDrawing(sheet, id)
  }
  let ready = false
  const watch = new MutationObserver(records => {
    const around = document.getElementById(`d${id}`)
    if (!around) return
    const drawing = document.getElementById(id)
    if (!ready && drawing && around.contains(drawing)) {
      ready = true
      around.style.contain = 'paint'
      lookAsPutIn(drawing, look)
    }
    if (records.some(touchesStyles)) around.querySelectorAll('style').forEach(look)
  })
  watch.observe(document.body, { childList: true, subtree: true, characterData: true })
  return () => watch.disconnect()
}
