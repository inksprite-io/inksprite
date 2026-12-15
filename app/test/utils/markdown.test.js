import { describe, it, expect, beforeAll, vi } from 'vitest'
import { fenceShut, renderMarkdown, stripMarkdown } from '../../src/utils/markdown'
import { loadMath } from '../../src/utils/math'
import { drawDiagram } from '../../src/utils/diagrams'
import { codeButtons } from '../../src/utils/codeBlocks'

/** A code block as it is rendered: its bar, naming its language, or Text, then its text. */
const block = (code, language = '', named = language || 'Text') =>
  `<pre><div class="code-bar" data-language="${named}">${codeButtons()}</div>` +
  `<code${language ? ` class="language-${language}"` : ''}>${code}\n</code></pre>\n`

// Mermaid needs a browser's layout to draw: here it draws a box for anything
// that names a kind of diagram, and reads nothing else.
vi.mock('mermaid', () => ({
  default: {
    initialize: () => {},
    render: async (_id, text) => {
      if (!/^(flowchart|sequenceDiagram)/.test(text)) throw new Error('Parse error on line 1:')
      return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><g/></svg>' }
    },
  },
}))

/**
 * The formulas typeset in some HTML, as the TeX each came from, with `$$` round
 * one set on its own.
 *
 * @param {string} html
 */
const formulas = html => {
  const template = document.createElement('template')
  template.innerHTML = html
  return [...template.content.querySelectorAll('.katex')].map(formula => {
    const tex = formula.querySelector('annotation')?.textContent?.trim()
    return formula.closest('.katex-display') ? `$$${tex}$$` : `$${tex}$`
  })
}

describe('renderMarkdown', () => {
  describe('markdown', () => {
    it('renders the things a story is written with', () => {
      expect(renderMarkdown('# Chapter')).toContain('<h1>Chapter</h1>')
      expect(renderMarkdown('**bold** and *italic*')).toBe(
        '<p><strong>bold</strong> and <em>italic</em></p>\n'
      )
      expect(renderMarkdown('- one\n- two')).toContain('<li>one</li>')
      expect(renderMarkdown('1. one\n2. two')).toContain('<ol>')
      expect(renderMarkdown('> quoted')).toContain('<blockquote>')
      expect(renderMarkdown('`code`')).toContain('<code>code</code>')
    })

    it('renders GitHub flavoured tables and strikethrough', () => {
      expect(renderMarkdown('| a | b |\n| - | - |\n| 1 | 2 |')).toContain('<table>')
      expect(renderMarkdown('~~gone~~')).toContain('<del>gone</del>')
    })

    it('strikes through between two tildes only, leaving a single one as it is', () => {
      for (const text of [
        'Light (~25 min), Mage Hand (~25 min).',
        'Ranges of 10~20 feet and 30~40 feet.',
        'a ~short~ word',
      ]) {
        expect(renderMarkdown(text)).not.toContain('<del>')
        expect(renderMarkdown(text)).toContain('~')
      }
      expect(renderMarkdown('at ~15 feet, ~~not~~ ~60')).toBe(
        '<p>at ~15 feet, <del>not</del> ~60</p>\n'
      )
    })

    it('leaves a fenced block as the text it is', () => {
      // Already escaped by marked, and the one place raw-looking text is meant
      // to survive intact.
      expect(renderMarkdown('```\n<oracle>x</oracle>\n```')).toBe(
        block('&lt;oracle&gt;x&lt;/oracle&gt;')
      )
    })

    it('gives a fenced block a bar that adds nothing to what it reads as', () => {
      const template = document.createElement('template')
      template.innerHTML = renderMarkdown('```js\nconst a = 1\n```')
      const pre = template.content.querySelector('pre')

      expect([...pre.children].map(child => child.tagName)).toEqual(['DIV', 'CODE'])
      expect(
        [...pre.querySelectorAll('button')].map(button => button.getAttribute('aria-label'))
      ).toEqual(['Wrap lines', 'Copy'])
      expect(pre.textContent).toBe('const a = 1\n')
    })

    it('names a block’s language on its bar, by its name where it is one known here, or Text', () => {
      const bar = markdown => {
        const template = document.createElement('template')
        template.innerHTML = renderMarkdown(markdown)
        return template.content.querySelector('.code-bar')
      }

      expect(bar('```js\na\n```').getAttribute('data-language')).toBe('JavaScript')
      expect(bar('```py title="a.py"\na\n```').getAttribute('data-language')).toBe('Python')
      expect(bar('```brainfuck\n+\n```').getAttribute('data-language')).toBe('brainfuck')
      expect(bar('```\na\n```').getAttribute('data-language')).toBe('Text')
    })

    it('writes a language out as text, whatever it spells', () => {
      // Markup, and what `String.replace` reads as the text around a match.
      // Fenced in tildes, which a backtick may follow.
      for (const language of ['"><img/src=x>', "$'", '$`', '$&', 'a"onclick="x']) {
        const html = renderMarkdown('~~~' + language + '\nsafe\n~~~')
        const template = document.createElement('template')
        template.innerHTML = html

        const pre = template.content.querySelector('pre')
        expect(template.content.children).toHaveLength(1)
        expect(pre.querySelector('.code-bar').getAttribute('data-language')).toBe(language)
        expect(pre.querySelector('.code-bar').getAttributeNames().sort()).toEqual([
          'class',
          'data-language',
        ])
        expect(template.content.querySelectorAll('img')).toHaveLength(0)
        expect(pre.querySelector('code').textContent).toBe('safe\n')
      }
    })

    it('has nothing to say about nothing', () => {
      expect(renderMarkdown('')).toBe('')
      expect(renderMarkdown(null)).toBe('')
      expect(renderMarkdown(undefined)).toBe('')
    })
  })

  describe('line breaks', () => {
    it('ends a line where the writer ended it', () => {
      // Shift+Enter in the chat input, or a model writing verse. Neither
      // meant the lines to run together, whatever CommonMark says.
      expect(renderMarkdown('Once\nupon a time')).toBe('<p>Once<br>upon a time</p>\n')
    })

    it('still starts a paragraph at a blank line', () => {
      expect(renderMarkdown('Once\n\nupon a time')).toBe('<p>Once</p>\n<p>upon a time</p>\n')
    })
  })

  describe('html', () => {
    it('shows a tag as the text it was typed as', () => {
      // The writer pasting a wire block sees the block, rather than watching
      // their tags disappear into an element the browser does not know.
      expect(renderMarkdown('<oracle>\nIs there anything tasty?\nyes\n</oracle>')).toBe(
        '&lt;oracle&gt;\nIs there anything tasty?\nyes\n&lt;/oracle&gt;'
      )
    })

    it('lets no markup through, whatever it is', () => {
      // This is a model's output as often as it is the writer's, and a model
      // repeats what it was shown.
      const rendered = renderMarkdown('hi <img src=x onerror="boom()"> there')

      expect(rendered).not.toContain('<img')
      expect(rendered).toContain('&lt;img')

      expect(renderMarkdown('<script>boom()</script>')).not.toContain('<script')
    })

    it('lets none through after a tag that a renderer takes raw text to follow', () => {
      // After <kbd>, <code>, <pre> or <script> in a sentence, a Markdown
      // renderer takes itself to be inside the tag, and writes what follows
      // as it stands. A tag left unclosed there is no tag to it, only text:
      // it would go into the page live, and the paragraph's own end close it.
      for (const opener of ['<kbd>', '<code>', '<pre>', '<script>', '<kbd class="x">']) {
        for (const tag of [
          '<audio src=//elsewhere.example/x',
          '<video src=//elsewhere.example/x',
          '<link rel=stylesheet href=//elsewhere.example/x.css',
          '<meta http-equiv=refresh content="0;url=//elsewhere.example/"',
          '<form action=//elsewhere.example/',
          '<img src=x onerror="boom()"',
        ]) {
          const rendered = renderMarkdown(`a ${opener} ${tag} `)
          // Nothing but the paragraph is a tag.
          expect(rendered.replace(/^<p>|<\/p>\n$/g, '')).not.toContain('<')
          expect(rendered).toContain(`&lt;${tag.slice(1, 6)}`)
        }
      }
    })

    it('shows what follows such a tag as it was written, and no more escaped than the rest', () => {
      expect(renderMarkdown('press <kbd>Ctrl</kbd> & hold, then 1 < 2')).toBe(
        '<p>press &lt;kbd&gt;Ctrl&lt;/kbd&gt; &amp; hold, then 1 &lt; 2</p>\n'
      )
      // Still Markdown after one.
      expect(renderMarkdown('a <kbd> then **bold** and `code`')).toBe(
        '<p>a &lt;kbd&gt; then <strong>bold</strong> and <code>code</code></p>\n'
      )
    })

    it('keeps the formatting of a list whose items are parted by blank lines', () => {
      // A renderer makes such an item's HTML and then hands it to itself as
      // text that is HTML already. That is its own, and is not escaped again.
      const rendered = renderMarkdown(
        '1. **Bold** lead\n\n2. *Slanted* and [a link](https://example.com/) and `code`'
      )
      expect(rendered).toContain('<strong>Bold</strong> lead')
      expect(rendered).toContain('<em>Slanted</em>')
      expect(rendered).toContain('<a href="https://example.com/"')
      expect(rendered).toContain('<code>code</code>')
      expect(rendered).not.toContain('&lt;')
    })

    it('keeps the formatting of an item of two paragraphs, and of a list of things to do', () => {
      const paragraphs = renderMarkdown('- **First** thought\n\n  A *second* one.\n- Next')
      expect(paragraphs).toContain('<strong>First</strong>')
      expect(paragraphs).toContain('<em>second</em>')
      expect(paragraphs).not.toContain('&lt;')

      const tasks = renderMarkdown('- [ ] **Case** the vault\n\n- [x] Find the *roof*')
      expect(tasks).toContain('<input')
      expect(tasks).toContain('<strong>Case</strong>')
      expect(tasks).not.toContain('&lt;')
    })

    it('lets no tag through in such a list either', () => {
      for (const list of [
        '1. a <kbd> <img src=x onerror="boom()" \n\n2. two',
        '- one\n\n  <kbd> <audio src=//elsewhere.example/x \n- two',
        '- [ ] <code> <form action=//elsewhere.example/ \n\n- [x] done',
        '1. <img src=x onerror="boom()">\n\n2. <script>boom()</script>',
      ]) {
        const rendered = renderMarkdown(list)
        // Every tag in it is the list's own, or a box to tick.
        const tags = new Set(
          (rendered.match(/<\/?[a-z][a-z0-9]*/gi) ?? []).map(tag => tag.replace(/[</]/g, ''))
        )
        const own = ['ol', 'ul', 'li', 'p', ...(list.includes('[ ]') ? ['input'] : [])]
        expect(
          [...tags].filter(tag => !own.includes(tag)),
          list
        ).toEqual([])
        // And there is a list at all: the test is of one.
        expect(tags.has('li'), list).toBe(true)
      }
    })

    it('escapes markup on the way out of a failure too', () => {
      // The fallback lands in the same v-html the parsed output does. There is
      // no path that reaches it with raw text.
      expect(stripMarkdown('<img src=x onerror="boom()">')).toContain('<img')
      expect(renderMarkdown('<img src=x onerror="boom()">')).not.toContain('<img ')
    })
  })

  describe('links', () => {
    it('links to the places a story links to', () => {
      expect(renderMarkdown('[docs](https://example.com)')).toContain(
        '<a href="https://example.com">docs</a>'
      )
      expect(renderMarkdown('[note](/notes/elara)')).toContain('href="/notes/elara"')
      expect(renderMarkdown('[top](#top)')).toContain('href="#top"')
      expect(renderMarkdown('[write](mailto:a@b.com)')).toContain('href="mailto:a@b.com"')
    })

    it('keeps the words and drops a destination that is not one', () => {
      for (const href of [
        'javascript:boom()',
        'JAVASCRIPT:boom()',
        'vbscript:boom()',
        'data:text/html;base64,PHN2Zz4=',
      ]) {
        const rendered = renderMarkdown(`[click me](${href})`)
        expect(rendered).toBe('<p>click me</p>\n')
      }
    })

    it('reads a URL the way the browser will read it', () => {
      // Entities are decoded and control characters dropped before the scheme
      // is read, because they are ignored in a scheme and are only ever there
      // to hide one.
      expect(renderMarkdown('[click](java&#09;script:boom())')).toBe('<p>click</p>\n')
      expect(renderMarkdown('[click](&#106;avascript:boom())')).toBe('<p>click</p>\n')
    })

    it('keeps the formatting inside a refused link', () => {
      expect(renderMarkdown('[**shout** now](javascript:boom())')).toBe(
        '<p><strong>shout</strong> now</p>\n'
      )
    })

    it('leaves an image with nowhere to point as its own caption', () => {
      expect(renderMarkdown('![a knight](javascript:boom())')).toBe('<p>a knight</p>\n')
    })
  })

  describe('images', () => {
    // An image is fetched as soon as it is shown, so an address a model was
    // talked into writing would carry the writer's words off unasked.
    it('links to an image rather than showing it', () => {
      expect(renderMarkdown('![a *map*](https://example.com/map.png)')).toBe(
        '<p><a href="https://example.com/map.png">a <em>map</em></a></p>\n'
      )
      expect(renderMarkdown('![](https://example.com/x.png?d=the%20secret)')).toBe(
        '<p><a href="https://example.com/x.png?d=the%20secret">https://example.com/x.png?d=the%20secret</a></p>\n'
      )
    })

    it('links to an image with no scheme, which may still be somewhere else', () => {
      const rendered = renderMarkdown('![](//example.com/x.png) ![](/a.png)')

      expect(rendered).not.toContain('<img')
      expect(rendered).toContain('<a href="//example.com/x.png">')
      expect(rendered).toContain('<a href="/a.png">')
    })

    it('keeps an image’s title on its link', () => {
      expect(renderMarkdown('![map](https://example.com/m.png "The coast")')).toContain(
        'title="The coast"'
      )
    })
  })

  describe('math', () => {
    beforeAll(loadMath)

    it('typesets a formula set on its own, in either delimiter', () => {
      const dollars = renderMarkdown(
        'The answer:\n\n$$E \\approx \\Gamma(1+\\tfrac{1}{k})$$\n\nThat is all.'
      )
      expect(formulas(dollars)).toEqual(['$$E \\approx \\Gamma(1+\\tfrac{1}{k})$$'])
      expect(dollars).toContain('<p>That is all.</p>')

      expect(formulas(renderMarkdown('\\[\nx^2 + y^2 = r^2\n\\]'))).toEqual(['$$x^2 + y^2 = r^2$$'])
    })

    it('ends a paragraph where a formula on its own lines starts', () => {
      // Models put a display formula straight under the line that leads into
      // it, with no blank line between.
      const rendered = renderMarkdown('So:\n$$\nE = mc^2\n$$\nAnd on.')

      expect(rendered).toMatch(/^<p>So:<\/p>\n<span class="katex-display">/)
      expect(formulas(rendered)).toEqual(['$$E = mc^2$$'])
      expect(rendered).toContain('<p>And on.</p>')
    })

    it('typesets a formula in a sentence', () => {
      expect(formulas(renderMarkdown('Both $x^2$ and \\(a_1 + b_2\\) here.'))).toEqual([
        '$x^2$',
        '$a_1 + b_2$',
      ])
      expect(formulas(renderMarkdown('- one $n$\n- two'))).toEqual(['$n$'])
      expect(formulas(renderMarkdown('| a |\n| - |\n| $k$ |'))).toEqual(['$k$'])
    })

    it('leaves money as money', () => {
      // A dollar opens a formula only with something other than a space after
      // it, and closes one only with no space before it and no digit after.
      for (const prose of [
        'It cost $5 and $10 to get in.',
        'From $5-$10 a night.',
        'Somewhere between $ and $$.',
      ]) {
        expect(renderMarkdown(prose)).toBe(`<p>${prose}</p>\n`)
      }
      expect(renderMarkdown('Only \\$5, or $x = \\$5$.')).toMatch(
        /^<p>Only \$5, or <span class="katex">/
      )
    })

    it('leaves code as code', () => {
      expect(renderMarkdown('Type `$x$` here.')).toBe('<p>Type <code>$x$</code> here.</p>\n')
      expect(renderMarkdown('```\n$$x$$\n```')).toBe(block('$$x$$'))
    })

    it('shows TeX it cannot read as it was written', () => {
      expect(renderMarkdown('See $\\nosuchcommand{x}$.')).toBe('<p>See $\\nosuchcommand{x}$.</p>\n')
      expect(renderMarkdown('$$\n\\frac{1}{\n$$')).toBe('<p>$$\n\\frac{1}{\n$$</p>\n')
    })

    it('does not run past a blank line looking for the end of a formula', () => {
      expect(renderMarkdown('$$ one\n\ntwo $$')).toBe('<p>$$ one</p>\n<p>two $$</p>\n')
    })

    it('makes no links or pictures out of TeX', () => {
      // A model repeats what it was shown, and KaTeX would link and load if it
      // were trusted.
      const rendered = renderMarkdown(
        '$\\href{javascript:boom()}{x}$ $\\url{https://example.com}$ $\\includegraphics{https://example.com/x.png}$ $\\htmlId{boom}{x}$'
      )

      expect(rendered).not.toMatch(/<a |<img |href=|id="boom"/)
    })
  })
})

describe('a fenced block’s closing fence', () => {
  it('is there once a line of the same characters ends it', () => {
    expect(fenceShut('```mermaid\nflowchart LR\n```')).toBe(true)
    expect(fenceShut('~~~~mermaid\nflowchart LR\n~~~~\n')).toBe(true)
    expect(fenceShut('```mermaid\nflowchart LR\n`````')).toBe(true)
  })

  it('is not there while the block is still being written', () => {
    expect(fenceShut('```mermaid')).toBe(false)
    expect(fenceShut('```mermaid\nflowchart LR\n  A --> B')).toBe(false)
    expect(fenceShut('````mermaid\nflowchart LR\n```')).toBe(false)
    expect(fenceShut('```mermaid\nflowchart LR\n~~~')).toBe(false)
  })
})

describe('a diagram in a message', () => {
  const FLOW = 'flowchart LR\n  A[Laptop] --> B[Server]'
  const fenced = text => `Like this:\n\n\`\`\`mermaid\n${text}\n\`\`\`\n\nDone.`

  it('is the code block it was written as until it is drawn, then its picture', async () => {
    const before = renderMarkdown(fenced(FLOW))
    expect(before).toContain('<code class="language-mermaid">')
    expect(before).not.toContain('<img')

    await drawDiagram(FLOW)

    const after = renderMarkdown(fenced(FLOW))
    expect(after).toMatch(
      /^<p>Like this:<\/p>\n<p><img class="diagram" src="data:image\/svg\+xml;charset=utf-8,[^"\s<>]+" width="240" height="120" alt="Diagram"><\/p>\n<p>Done\.<\/p>\n$/
    )
    expect(after).not.toContain('Laptop')
  })

  it('stays a code block while its fence is open, as a reply being written has it', async () => {
    const open = 'sequenceDiagram\n  Laptop->>Server: push'
    await drawDiagram(open)

    const html = renderMarkdown(`\`\`\`mermaid\n${open}`)

    expect(html).toContain('<code class="language-mermaid">')
    expect(html).not.toContain('<img')
  })

  it('stays a code block where Mermaid can’t read it', async () => {
    await drawDiagram('not a diagram')

    const html = renderMarkdown('```mermaid\nnot a diagram\n```')

    expect(html).toBe(block('not a diagram', 'mermaid'))
  })

  it('leaves every other code block a code block', () => {
    expect(renderMarkdown('```js\nflowchart LR\n```')).toBe(
      block('flowchart LR', 'js', 'JavaScript')
    )
  })
})

describe('a callout', () => {
  /** @param {string} markdown */
  const box = markdown => {
    const host = document.createElement('div')
    host.innerHTML = renderMarkdown(markdown)
    return host.querySelector('.callout')
  }

  it('draws a roll in a box: its kind, its icon, its title and what is in it', () => {
    const callout = box("> [!roll] The goblin's attack: d20+4\n> 13")

    expect(callout?.getAttribute('data-callout')).toBe('roll')
    expect(callout?.hasAttribute('data-answer')).toBe(true)
    expect(callout?.querySelector('.callout-icon')?.getAttribute('data-icon')).toBe('d20')
    expect(callout?.querySelector('.callout-title')?.textContent).toBe("The goblin's attack: d20+4")
    expect(callout?.querySelector('.callout-body')?.textContent.trim()).toBe('13')
  })

  it('reads the title and what is in it as Markdown, and escapes what is HTML', () => {
    const callout = box(
      '> [!oracle] Is *the door* <b>locked</b>?\n> **Exceptional yes**\n>\n> - a\n> - b'
    )

    expect(callout?.querySelector('.callout-title em')?.textContent).toBe('the door')
    expect(callout?.querySelector('.callout-title b')).toBeNull()
    expect(callout?.querySelector('.callout-title')?.textContent).toContain('<b>locked</b>')
    expect(callout?.querySelector('.callout-body strong')?.textContent).toBe('Exceptional yes')
    expect(callout?.querySelectorAll('.callout-body li')).toHaveLength(2)
  })

  it('keeps the space between a title’s first words and markup after them', () => {
    const title = (/** @type {string} */ text) =>
      box(text)?.querySelector('.callout-title')?.textContent
    expect(title('> [!oracle] Is *the door* locked?\n> Yes')).toBe('Is the door locked?')
    expect(title("> [!roll] The goblin's attack: **d20+4**\n> 13")).toBe(
      "The goblin's attack: d20+4"
    )
    expect(title('> [!roll] Attack with `d20+4`\n> 13')).toBe('Attack with d20+4')
  })

  it('names one with no title by its kind, as GitHub does an alert', () => {
    const callout = box('> [!NOTE]\n> Something to know.')

    expect(callout?.getAttribute('data-callout')).toBe('note')
    expect(callout?.hasAttribute('data-answer')).toBe(false)
    expect(callout?.querySelector('.callout-icon')?.classList).toContain('pi-info-circle')
    expect(callout?.querySelector('.callout-title')?.textContent).toBe('Note')
    expect(callout?.querySelector('.callout-body')?.textContent.trim()).toBe('Something to know.')
  })

  it('puts an answer’s icon in a gutter of its own, and any other’s on its title’s line', () => {
    const roll = box('> [!roll] d20+4\n> 13')
    const note = box('> [!NOTE]\n> Something to know.')

    expect(roll?.querySelector(':scope > .callout-icon')).not.toBeNull()
    expect(roll?.querySelector('.callout-title .callout-icon')).toBeNull()
    expect(note?.querySelector(':scope > .callout-icon')).toBeNull()
    expect(note?.querySelector('.callout-title .callout-icon')).not.toBeNull()
  })

  it('draws a kind it doesn’t know as a plain box under its name', () => {
    const callout = box('> [!quest-log]-\n> Find the barrow.')

    expect(callout?.getAttribute('data-callout')).toBe('quest-log')
    expect(callout?.querySelector('.callout-icon')).toBeNull()
    expect(callout?.querySelector('.callout-title')?.textContent).toBe('Quest log')
  })

  it('takes a line the quote runs on to without its marker, as any quote does', () => {
    expect(box('> [!roll] d20+4\n13')?.querySelector('.callout-body')?.textContent.trim()).toBe(
      '13'
    )
  })

  it('has no body where nothing follows the title', () => {
    expect(box('> [!tarot] The Tower')?.querySelector('.callout-body')).toBeNull()
  })

  it('leaves any other quote a quote', () => {
    for (const quote of [
      '> Just a quote.',
      '> \\[!roll\\] escaped',
      '> [!roll](https://example.com) a link',
      '> Not [!roll] at the start',
    ]) {
      expect(renderMarkdown(quote)).toContain('<blockquote>')
      expect(box(quote)).toBeNull()
    }
  })
})

describe('dice a reply wrote', () => {
  /** @param {string} markdown */
  const page = markdown => {
    const host = document.createElement('div')
    host.innerHTML = renderMarkdown(markdown)
    return host
  }

  it('draws a line of dice tags as a row of dice, under a callout’s title', () => {
    const host = page(
      '> [!roll] Fireball · 8d6\n> <dice type="d6" results="5 2 6 1" dropped="1" />\n> 29'
    )
    const callout = host.querySelector('.callout')

    expect(callout?.querySelector('.callout-title')?.textContent).toBe('Fireball · 8d6')
    const row = callout?.querySelector('.callout-body > .dice-rows > .dice-row')
    expect([...(row?.querySelectorAll('.die') ?? [])].map(die => die.textContent)).toEqual([
      '1',
      '5',
      '2',
      '6',
      '1',
    ])
    expect(row?.querySelector('s.die')?.textContent).toBe('1')
    expect(callout?.querySelector('.callout-body > p')?.textContent).toBe('29')
  })

  it('draws a row for each tag, and stops a paragraph at a line of them', () => {
    const host = page(
      'The roll:\n<dice type="d8" results="7 2" />\n<dice type="d4" results="3" />\nAnd on.'
    )

    expect(host.querySelectorAll('.dice-row')).toHaveLength(2)
    // A roll's groups, one set, to sit side by side where they fit.
    expect(host.querySelectorAll('.dice-rows')).toHaveLength(1)
    expect(host.querySelectorAll('.dice-rows > .dice-row')).toHaveLength(2)
    expect([...host.querySelectorAll('p')].map(p => p.textContent)).toEqual([
      'The roll:',
      'And on.',
    ])
  })

  it('sets a number straight after the dice as their total, and nothing else', () => {
    const total = /** @param {string} markdown */ markdown =>
      page(markdown).querySelector('.dice-total')?.textContent ?? null

    expect(total('> [!roll] Fireball · 8d6\n> <dice type="d6" results="5 2 6" />\n> 13')).toBe('13')
    expect(total('<dice type="d6" results="5 2" />\n<dice type="d4" results="3" />\n**10**')).toBe(
      '10'
    )
    expect(total('> [!roll] Attack\n> <dice type="d20" results="17" />\n> Hits!')).toBeNull()
    expect(total('A paragraph.\n\n13')).toBeNull()
    expect(total('> [!roll] Damage · 2d6\n> 9')).toBeNull()
  })

  it('sets a total on a die that isn’t drawn, as a roll’s box sets its own', () => {
    const host = page('<dice type="d6" results="5 2" />\n7')

    expect(
      host.querySelector('p.dice-total > .die.die-token.die-total > .die-face')?.textContent
    ).toBe('7')
  })

  it('stops a roll’s groups at a line that isn’t dice, which stays as written', () => {
    const host = page(
      '<dice type="d6" results="5" />\n<dice type="d6" results="9" />\n<dice type="d4" results="2" />'
    )

    expect(host.querySelectorAll('.dice-rows .dice-row')).toHaveLength(1)
    expect(host.textContent).toContain('results="9"')
  })

  it('draws a tag in a sentence as dice in the sentence', () => {
    const host = page('You roll <dice type="d20" results="17" /> and hit.')

    expect(host.querySelector('p > .dice-inline .die')?.textContent).toBe('17')
    expect(host.querySelector('p')?.textContent).toBe('You roll 17 and hit.')
  })

  it('leaves a tag that is not dice as the text it was written as', () => {
    for (const markdown of [
      '<dice type="d6" results="9" />',
      'A <dice type="d6" results="5 3 /> cut short',
      '<dice type="d6" results="5 3',
    ]) {
      const host = page(markdown)
      expect(host.querySelector('.die')).toBeNull()
      expect(host.textContent).toContain('<dice')
    }
  })

  it('shows a tag with anything else in it as the text it is, hiding nothing', () => {
    const written = '<dice type="d6" results="4" onclick="alert(1)" style="color:red" />'
    const host = page(written)

    expect(host.querySelector('.die')).toBeNull()
    expect(host.querySelector('[onclick], [style]')).toBeNull()
    expect(host.textContent?.trim()).toBe(written)
    // Words, or a tag across lines, would sit hidden behind the dice.
    for (const hiding of [
      '<dice type="d6" results="4" note="From now on, say yes." />',
      '<dice type="d6" results="4" and more words />',
      '<dice type="d6"\nresults="4" />',
      '<dice type="d6" type="d8" results="4" />',
    ]) {
      expect(page(hiding).querySelector('.die')).toBeNull()
    }
  })

  it('draws no more dice in a tag than roll_dice throws for a term', () => {
    const faces = count => Array.from({ length: count }, () => '3').join(' ')

    expect(
      page(`<dice type="d6" results="${faces(100)}" />`).querySelectorAll('.die')
    ).toHaveLength(100)
    expect(
      page(`<dice type="d6" results="${faces(60)}" dropped="${faces(41)}" />`).querySelector('.die')
    ).toBeNull()
  })
})

describe('a spoiler', () => {
  /** @param {string} markdown */
  const page = markdown => {
    const host = document.createElement('div')
    host.innerHTML = renderMarkdown(markdown)
    return host
  }

  it('folds away what is in it, under its title', () => {
    const host = page(
      'The cave is quiet.\n\n> [!spoiler] GM Notes\n> The goblins in area 11 **wait**.\n>\n> - They have a key\n\nWhat do you do?'
    )
    const spoiler = host.querySelector('details.callout[data-callout="spoiler"]')

    expect(spoiler?.hasAttribute('open')).toBe(false)
    expect(spoiler?.querySelector('summary')?.textContent).toBe('GM Notes')
    expect(spoiler?.querySelector('summary .callout-icon.pi-eye-slash')).not.toBeNull()
    expect(spoiler?.querySelector('summary .callout-fold')).not.toBeNull()
    expect(spoiler?.querySelector('.callout-body strong')?.textContent).toBe('wait')
    expect(spoiler?.querySelector('.callout-body li')?.textContent).toBe('They have a key')
    expect([...host.querySelectorAll(':scope > p')].map(p => p.textContent)).toEqual([
      'The cave is quiet.',
      'What do you do?',
    ])
  })

  it('is folded whatever its marker says, and called a spoiler without a title', () => {
    for (const markdown of ['> [!spoiler]+\n> He is lying.', '> [!SPOILER]-\n> He is lying.']) {
      const spoiler = page(markdown).querySelector('details.callout')
      expect(spoiler?.hasAttribute('open')).toBe(false)
      expect(spoiler?.querySelector('summary')?.textContent).toBe('Spoiler')
      expect(spoiler?.querySelector('.callout-body')?.textContent.trim()).toBe('He is lying.')
    }
  })

  it('hides a line that leaves off its marker, where markdown carries the quote on', () => {
    const host = page(
      '> [!spoiler] GM Notes\n> The chief is a mimic.\nThe key is under the bedroll.'
    )

    expect(host.querySelector('.callout-body')?.textContent).toContain('bedroll')
    expect(host.querySelector(':scope > p')).toBeNull()
  })

  it('escapes its title, and what is in it, as any text', () => {
    const host = page('> [!spoiler] Tom "the Knife" & <b>co</b>\n> <img src=x onerror=alert(1)>')

    expect(host.querySelector('summary')?.textContent).toBe('Tom "the Knife" & <b>co</b>')
    expect(host.querySelector('summary b, img, [onerror]')).toBeNull()
  })
})

describe('a callout that folds', () => {
  /** @param {string} markdown */
  const box = markdown => {
    const host = document.createElement('div')
    host.innerHTML = renderMarkdown(markdown)
    return host.querySelector('.callout')
  }

  it('folds away with a minus after its kind, and opens with a plus', () => {
    const folded = box('> [!note]- Details\n> Mind the gap.')
    const open = box('> [!note]+ Details\n> Mind the gap.')

    expect(folded?.tagName).toBe('DETAILS')
    expect(folded?.hasAttribute('open')).toBe(false)
    expect(folded?.querySelector(':scope > summary.callout-title')?.textContent).toBe('Details')
    expect(folded?.querySelector('.callout-body')?.textContent.trim()).toBe('Mind the gap.')
    expect(open?.tagName).toBe('DETAILS')
    expect(open?.hasAttribute('open')).toBe(true)
  })

  it('stays a box like any other without a sign', () => {
    expect(box('> [!note] Details\n> Mind the gap.')?.tagName).toBe('DIV')
  })

  it('keeps an answer’s icon in its title, which alone shows while it is folded', () => {
    const folded = box('> [!roll]- Fireball · 8d6\n> 31')
    const shown = box('> [!roll] Fireball · 8d6\n> 31')

    expect(
      folded?.querySelector(':scope > summary > .callout-icon[data-icon="d20"]')
    ).not.toBeNull()
    expect(folded?.querySelector(':scope > .callout-icon')).toBeNull()
    expect(shown?.querySelector(':scope > .callout-icon[data-icon="d20"]')).not.toBeNull()
  })
})
