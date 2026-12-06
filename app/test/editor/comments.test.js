import { describe, it, expect } from 'vitest'
import { parseMarkdown, serializeMarkdown, settleMarkdown } from '@/editor/markdown.js'
import { schema } from '@/editor/schema.js'
import { createEditorState } from '@/editor/state.js'
import { layOut } from '@/editor/suggestions.js'
import {
  authorOf,
  suggesterOf,
  threadIn,
  cleanComment,
  closeMarkup,
  commentAround,
  commentRanges,
  commentsGone,
  commentsInDoc,
  commentsInMarkdown,
  countComments,
  countOpen,
  commentOn,
  editAroundComments,
  editPlacesAroundComments,
  findComments,
  dropMoves,
  keepMarkers,
  removeStrayComments,
  STRAYS_MOST,
  takesComment,
  liftThreads,
  newCommentId,
  newPost,
  newThread,
  passageInText,
  placeThread,
  placedIds,
  plainPassage,
  quoteWithoutComments,
  readableText,
  sameThread,
  settleThreads,
  threadState,
  isResolved,
  asOpen,
  asResolved,
  holdsMarkerOf,
  resolvedIds,
  shownIn,
  withShownOnly,
  withoutComment,
  withoutComments,
  withThreadsOnly,
  rewriteAroundComments,
} from '@/editor/comments.js'

const MD = 'We had a {==cold and narrow==}{>>c7k2m1<<} attic.'

/** A thread with one post of the writer's, as of a fixed time. */
const thread = (text, quote, extra = {}) => ({
  ...newThread(newPost('writer', text, 1000), quote),
  ...extra,
})

describe('comments in markdown', () => {
  it('reads the markup as a mark on the passage, with the id', () => {
    const doc = parseMarkdown(MD)
    const paragraph = doc.firstChild
    expect(paragraph.textContent).toBe('We had a cold and narrow attic.')

    const marked = paragraph.child(1)
    expect(marked.text).toBe('cold and narrow')
    expect(marked.marks.map(m => m.type.name)).toEqual(['comment'])
    expect(marked.marks[0].attrs).toEqual({ id: 'c7k2m1' })
    expect(paragraph.child(0).marks).toEqual([])
  })

  it('writes the mark back as the same markup', () => {
    expect(serializeMarkdown(parseMarkdown(MD))).toBe(MD)
    expect(settleMarkdown(MD)).toBe(MD)
  })

  it('reads the form from before, and writes it as the id alone', () => {
    const md = 'We had a {==cold and narrow==}{>>c7k2m1: reword this<br>and the tense<<} attic.'
    expect(commentRanges(parseMarkdown(md))[0].id).toBe('c7k2m1')
    expect(settleMarkdown(md)).toBe(MD)
  })

  it('keeps a comment on text that carries other marks', () => {
    const md = 'She {==*ran* to the **door**==}{>>cabcd<<} at last.'
    expect(settleMarkdown(md)).toBe(md)
    const ranges = commentRanges(parseMarkdown(md))
    expect(ranges).toHaveLength(1)
    expect(ranges[0]).toMatchObject({ id: 'cabcd' })
  })

  it('keeps a picture in a commented passage as part of it', () => {
    const md = 'The {==gate ![](.images/doc_a1/gate.png) stood==}{>>cabcd<<} open.'
    expect(settleMarkdown(md)).toBe(md)
    const doc = parseMarkdown(md)
    const ranges = commentRanges(doc)
    expect(ranges).toHaveLength(1)
    expect(doc.textBetween(ranges[0].from, ranges[0].to, '', '[picture]')).toBe(
      'gate [picture] stood'
    )
  })

  it('leaves the markup alone when it is not a whole comment', () => {
    for (const md of ['a {==loose==} highlight', 'a {>>cabcd<<} on its own', '{== unclosed']) {
      const doc = parseMarkdown(md)
      expect(doc.textContent).toBe(md)
      expect(commentRanges(doc)).toEqual([])
    }
  })

  it('reads a comment inside another as both marks on its words', () => {
    const md = '{==outer {==inner==}{>>cinner<<} rest==}{>>couter<<}'
    expect(commentRanges(parseMarkdown(md))).toEqual([
      { id: 'couter', from: 1, to: 17 },
      { id: 'cinner', from: 7, to: 12 },
    ])
    expect(settleMarkdown(md)).toBe(md)
  })

  it('reads a comment written in pieces around another as one run', () => {
    const md =
      'We had a {==cold {==and narrow==}{>>ctwo22<<}==}{>>cone11<<}{== attic==}{>>ctwo22<<}.'
    expect(commentRanges(parseMarkdown(md))).toEqual([
      { id: 'cone11', from: 10, to: 25 },
      { id: 'ctwo22', from: 15, to: 31 },
    ])
    expect(settleMarkdown(md)).toBe(md)
  })

  it('leaves a close with no open of its id as text', () => {
    const md = '{==a {==b `x==}{>>cinner<<}` ==}{>>couter<<} c ==}{>>cloose<<} d'
    const doc = parseMarkdown(md)
    expect(commentRanges(doc).map(range => range.id)).toEqual(['couter'])
    expect(doc.textContent).toContain('==}{>>cloose<<}')
  })

  it('keeps the spaces at the edges of a comment in it', () => {
    const md = 'A {==cold ==}{>>cabcd<<}day.'
    expect(settleMarkdown(md)).toBe(md)
  })

  it("reads a comment inside a link's text, where a ] in the old form does not end the link", () => {
    const md = 'A [{==link==}{>>cabcd: a ] b<<}](https://example.com) here.'
    const doc = parseMarkdown(md)
    const marked = doc.firstChild.child(1)
    expect(marked.text).toBe('link')
    expect(marked.marks.map(m => m.type.name)).toEqual(['comment', 'link'])
    // Written back outermost, as the editor writes every comment.
    expect(settleMarkdown(md)).toBe('A {==[link](https://example.com)==}{>>cabcd<<} here.')
  })

  it('leaves a comment whose close a code span took as text, not open to the end', () => {
    const md = '{==a `code==}{>>cabcd<<} b` c\n\nnext ==}{>>cabcd2<<} end'
    const doc = parseMarkdown(md)
    expect(commentRanges(doc)).toEqual([])
    expect(doc.firstChild.textContent).toBe('{==a code==}{>>cabcd<<} b c')
    expect(settleMarkdown(md)).toBe(md)
  })

  it('keeps a comment whole in a list, a quote and a table', () => {
    const passage = schema.text('passage', [schema.marks.comment.create({ id: 'cabcd' })])
    const paragraph = schema.node('paragraph', null, [passage])
    const doc = schema.node('doc', null, [
      schema.node('bullet_list', null, [schema.node('list_item', null, [paragraph])]),
      schema.node('blockquote', null, [paragraph]),
      schema.node('table', null, [
        schema.node('table_row', null, [schema.node('table_cell', null, [passage])]),
      ]),
    ])
    expect(parseMarkdown(serializeMarkdown(doc)).eq(doc)).toBe(true)
  })

  it('reads a comment in a table cell', () => {
    const md = '| a | b |\n| --- | --- |\n| {==cell==}{>>cabcd<<} | two |'
    const [range] = commentRanges(parseMarkdown(md))
    expect(range).toMatchObject({ id: 'cabcd' })
    expect(settleMarkdown(md)).toBe(md)
  })
})

describe('takesComment', () => {
  it('is words, and a picture, but not white space alone or the break between two blocks or lines', () => {
    const doc = parseMarkdown(
      'One two.\n\nThree  four.\n\n```\nfive\nsix\n```\n\n![a kiln](kiln.png)'
    )
    /** Where a piece of the text starts in the document. */
    const at = piece => {
      let found = -1
      doc.descendants((node, pos) => {
        if (found < 0 && node.isText && node.text.includes(piece))
          found = pos + node.text.indexOf(piece)
      })
      return found
    }
    expect(takesComment(doc, at('two'), at('two') + 3)).toBe(true)
    // From the first paragraph's end to the second's start.
    expect(takesComment(doc, at('two.') + 4, at('Three'))).toBe(false)
    expect(takesComment(doc, at('two.') + 4, at('Three') + 1)).toBe(true)
    // The two spaces between words, and the line's end in code.
    expect(takesComment(doc, at('Three') + 5, at('four'))).toBe(false)
    expect(takesComment(doc, at('five') + 4, at('six'))).toBe(false)
    expect(takesComment(doc, at('five'), at('six'))).toBe(true)
    // Nothing selected.
    expect(takesComment(doc, at('two'), at('two'))).toBe(false)
    // A picture alone.
    let picture = -1
    doc.descendants((node, pos) => {
      if (node.type.name === 'image') picture = pos
    })
    expect(picture).toBeGreaterThan(0)
    expect(takesComment(doc, picture, picture + 1)).toBe(true)
  })

  it('is not a line break in a paragraph alone', () => {
    const doc = parseMarkdown('One\\\nTwo')
    let line = -1
    doc.descendants((node, pos) => {
      if (node.type.name === 'hard_break') line = pos
    })
    expect(line).toBeGreaterThan(0)
    expect(takesComment(doc, line, line + 1)).toBe(false)
    expect(takesComment(doc, line - 1, line + 1)).toBe(true)
  })

  it('is not a rule between two paragraphs, which a mark cannot go on', () => {
    const doc = parseMarkdown('One.\n\n---\n\nTwo.')
    let rule = -1
    doc.descendants((node, pos) => {
      if (node.type.name === 'horizontal_rule') rule = pos
    })
    expect(rule).toBeGreaterThan(0)
    expect(takesComment(doc, rule, rule + 1)).toBe(false)
    // From the end of the paragraph before it to the start of the one after.
    expect(takesComment(doc, rule - 1, rule + 2)).toBe(false)
    expect(takesComment(doc, rule - 2, rule + 2)).toBe(true)
  })
})

describe('comments in a code block', () => {
  const CODE = '```\nYou are an {==AI agent==}{>>c7k2m1<<} in a writing app.\n```'

  /** A code block of some text, with a comment on a stretch of it. */
  const commented = (text, from, to, id = 'c7k2m1') => {
    const mark = schema.marks.comment.create({ id })
    return schema.node('doc', null, [
      schema.node(
        'code_block',
        null,
        [
          text.slice(0, from) && schema.text(text.slice(0, from)),
          schema.text(text.slice(from, to), [mark]),
          text.slice(to) && schema.text(text.slice(to)),
        ].filter(Boolean)
      ),
    ])
  }

  it('reads the markup as a mark on the code, and writes it back', () => {
    const doc = parseMarkdown(CODE)
    const block = doc.firstChild
    expect(block.type.name).toBe('code_block')
    expect(block.textContent).toBe('You are an AI agent in a writing app.')
    expect(block.child(1).text).toBe('AI agent')
    expect(block.child(1).marks.map(mark => mark.attrs.id)).toEqual(['c7k2m1'])
    expect(() => doc.check()).not.toThrow()
    expect(serializeMarkdown(doc)).toBe(CODE)
  })

  it('finds the comment where the text is read without the editor', () => {
    expect(findComments(CODE)).toMatchObject([{ id: 'c7k2m1', text: 'AI agent' }])
    expect(withoutComments(CODE)).toBe('```\nYou are an AI agent in a writing app.\n```')
    expect(commentsInDoc(parseMarkdown(CODE))).toEqual(commentsInMarkdown(CODE))
  })

  it('keeps the language, and a block that was indented', () => {
    const md = '```js\nconst {==answer==}{>>cabcd<<} = 42\n```'
    expect(settleMarkdown(md)).toBe(md)
    expect(parseMarkdown(md).firstChild.attrs.params).toBe('js')
    expect(settleMarkdown('    const {==answer==}{>>cabcd<<} = 42')).toBe(
      '```\nconst {==answer==}{>>cabcd<<} = 42\n```'
    )
  })

  it('writes a comment over several lines a line at a time', () => {
    const doc = commented('one\n  two\n\nthree', 1, 15)
    const md = serializeMarkdown(doc)
    expect(md).toBe(
      '```\no{==ne==}{>>c7k2m1<<}\n{==  two==}{>>c7k2m1<<}\n\n{==thre==}{>>c7k2m1<<}e\n```'
    )
    const back = parseMarkdown(md)
    expect(back.textContent).toBe(doc.textContent)
    const ranges = commentRanges(back)
    expect(ranges.map(range => back.textBetween(range.from, range.to))).toEqual([
      'ne',
      '  two',
      'thre',
    ])
    expect(settleMarkdown(md)).toBe(md)
  })

  it('keeps a line start of a quote or a list out of the markup', () => {
    for (const md of [
      '> ```\n> {==one==}{>>cabcd<<}\n> {==two==}{>>cabcd<<}\n> ```',
      '- item\n\n  ```\n  {==one==}{>>cabcd<<}\n  {==two==}{>>cabcd<<}\n  ```',
    ]) {
      expect(settleMarkdown(md)).toBe(md)
      expect(findComments(md).map(run => run.text)).toEqual(['one', 'two'])
    }
  })

  it('reads comments that overlap as the text outside the editor does', () => {
    const md = '```\n{==one {==two==}{>>caaaa<<}==}{>>cbbbb<<} {==three==}{>>caaaa<<}\n```'
    const doc = parseMarkdown(md)
    expect(doc.firstChild.textContent).toBe('one two three')
    expect(
      commentRanges(doc).map(range => [range.id, doc.textBetween(range.from, range.to)])
    ).toEqual([
      ['cbbbb', 'one two'],
      ['caaaa', 'two'],
      ['caaaa', 'three'],
    ])
    expect(settleMarkdown(md)).toBe(md)
  })

  /** Code with comments one inside another, `deep` of them, each with an id of its own. */
  const nested = deep => {
    const ids = Array.from({ length: deep }, (_, i) => `c${(i + 1e5).toString(36)}`)
    return '```\n' + '{==a'.repeat(deep) + ids.map(id => `b==}{>>${id}<<}`).join('') + '\n```'
  }

  it('reads comments nested as deep as a paragraph takes them, the same marks as before', () => {
    const doc = parseMarkdown(nested(100))
    expect(() => doc.check()).not.toThrow()
    expect(doc.firstChild.textContent).toBe('a'.repeat(100) + 'b'.repeat(100))
    expect(new Set(commentRanges(doc).map(range => range.id)).size).toBe(100)
    // The innermost is on the `a` and the `b` at the middle, under them all.
    expect(doc.firstChild.child(99).text).toBe('ab')
    expect(doc.firstChild.child(99).marks).toHaveLength(100)
    expect(doc.firstChild.child(100).marks).toHaveLength(99)
    expect(serializeMarkdown(doc)).toBe(nested(100))
  })

  it('reads a block of comments nested deeper as the text it is written as, at once', () => {
    const md = nested(800)
    const started = Date.now()
    const doc = parseMarkdown(md)
    expect(Date.now() - started).toBeLessThan(2000)
    expect(commentRanges(doc)).toEqual([])
    expect(doc.firstChild.textContent).toBe(md.slice(4, -4))
    expect(serializeMarkdown(doc)).toBe(md)
  })

  it('is not held by many blocks of comments nested as deep as they may be', () => {
    const md = Array.from({ length: 150 }, () => nested(100)).join('\n\n')
    const started = Date.now()
    const doc = parseMarkdown(md)
    expect(Date.now() - started).toBeLessThan(3000)
    expect(doc.childCount).toBe(150)
  })

  /**
   * Code of so many lines with `deep` comments on it, one inside another:
   * each starts a line after the one around it, and all end with the code.
   */
  const over = (deep, lines) => {
    const ids = Array.from({ length: deep }, (_, i) => `c${(i + 1e5).toString(36)}`)
    const code = Array.from({ length: lines }, (_, i) => (i < deep ? `{==x${i}` : `x${i}`))
    return '```\n' + code.join('\n') + ids.map(id => `==}{>>${id}<<}`).join('') + '\n```'
  }

  it('writes a comment over lines of code a line at a time', () => {
    const md = over(2, 3)
    expect(new Set(commentRanges(parseMarkdown(md)).map(range => range.id)).size).toBe(2)
    const written = settleMarkdown(md)
    // Three lines under the first and two under the second.
    expect(written.match(/\{==/g)).toHaveLength(5)
    expect(settleMarkdown(written)).toBe(written)
  })

  it('reads code as the text it is written as once its comments would be written as more markers than a document takes', () => {
    // A hundred comments over two thousand lines: near two hundred thousand
    // markers a line at a time, and megabytes.
    const md = over(100, 2000)
    const started = Date.now()
    expect(commentRanges(parseMarkdown(md))).toEqual([])
    const written = settleMarkdown(md)
    expect(written).toHaveLength(md.length)
    expect(settleMarkdown(written)).toBe(written)
    expect(Date.now() - started).toBeLessThan(3000)

    // Only the block that would pass the most: one before it keeps its
    // comments, and so does one after it that still fits.
    const both = parseMarkdown(`${over(2, 3)}\n\n${over(100, 2000)}\n\n${over(1, 2)}`)
    const commented = at => commentRanges(schema.node('doc', null, [both.child(at)])).length > 0
    expect([commented(0), commented(1), commented(2)]).toEqual([true, false, true])

    // The most is the document's: each of these is under it, and the three
    // together are past it.
    const three = [over(60, 110), over(60, 110), over(60, 110)].join('\n\n')
    expect(settleMarkdown(three).match(/\{==/g).length).toBeLessThanOrEqual(10000)
  })

  it('reads a comment back whose words end with an open brace, in code and in a paragraph', () => {
    for (const md of [
      '```js\nfunction {==greet(name) {==}{>>c7k2m1<<}\n  return name\n}\n```',
      '```json\n{==[{==}{>>c7k2m1<<}"name": 1}]\n```',
      'The call {==greet(name) {==}{>>c7k2m1<<} opens it.',
    ]) {
      const doc = parseMarkdown(md)
      const [range] = commentRanges(doc)
      expect(range?.id, md).toBe('c7k2m1')
      expect(findComments(md).map(run => run.text)).toEqual([doc.textBetween(range.from, range.to)])
      expect(settleMarkdown(md)).toBe(md)
    }
  })

  it('leaves half a comment in code as the characters it is', () => {
    for (const text of ['a {==loose==} highlight', 'x = {>>cabcd<<}', '{== unclosed']) {
      const md = '```\n' + text + '\n```'
      const doc = parseMarkdown(md)
      expect(doc.firstChild.textContent).toBe(text)
      expect(commentRanges(doc)).toEqual([])
      expect(serializeMarkdown(doc)).toBe(md)
    }
  })

  it('takes a comment made on a paragraph into the code block it becomes', () => {
    const state = createEditorState(MD)
    const tr = state.tr.setBlockType(1, 1, schema.nodes.code_block)
    expect(serializeMarkdown(tr.doc)).toBe(
      '```\nWe had a {==cold and narrow==}{>>c7k2m1<<} attic.\n```'
    )
  })

  it('places a comment the model makes on code', () => {
    const plain = '```\nYou are an AI agent.\n```'
    const at = plain.indexOf('AI agent')
    const next = commentOn(plain, at, at + 'AI agent'.length, 'cabcd')
    expect(commentsInDoc(parseMarkdown(next))).toEqual([{ id: 'cabcd', passage: 'AI agent' }])
  })
})

describe('comment helpers', () => {
  it('finds every comment with where it sits', () => {
    const md = `${MD}\n\nAnd {==another==}{>>cabcd2: shorter<<}.`
    const found = findComments(md)
    expect(found.map(c => [c.id, c.text, c.comment, c.legacy])).toEqual([
      ['c7k2m1', 'cold and narrow', '', false],
      ['cabcd2', 'another', 'shorter', true],
    ])
    const text = withoutComments(md)
    expect(found.map(c => text.slice(c.start, c.end))).toEqual(['cold and narrow', 'another'])
    expect(countComments(md)).toBe(2)
    expect(countComments('')).toBe(0)
    expect([...placedIds(md)]).toEqual(['c7k2m1', 'cabcd2'])
  })

  it("keeps a post's lines, tidied, and closes the markup with the id", () => {
    expect(cleanComment('  two  \n  lines <<} \t early ')).toBe('two\nlines <<} early')
    expect(cleanComment('one\r\n\r\ntwo')).toBe('one\n\ntwo')
    expect(closeMarkup('cabcd')).toBe('==}{>>cabcd<<}')
  })

  it('finds an old comment with its breaks as new lines', () => {
    const [found] = findComments('A {==b==}{>>cabcd: one<br>two<BR />three<<} c.')
    expect(found.comment).toBe('one\ntwo\nthree')
  })

  it('makes ids that read as handles', () => {
    const id = newCommentId()
    expect(id).toMatch(/^c[a-z0-9]{5}$/)
    expect(newCommentId()).not.toBe(id)
  })

  it('finds the ranges a comment covers in a document', () => {
    const doc = parseMarkdown('One {==two==}{>>cabcd<<} three.')
    const [range] = commentRanges(doc)
    expect(doc.textBetween(range.from, range.to)).toBe('two')
  })
})

describe('commentAround', () => {
  // "We had a " is nine characters, after the paragraph's opening at 0.
  const doc = parseMarkdown(`${MD}\n\nAnd **then {==it==}{>>cabcd2<<} ended**.`)
  const at = pos => commentAround(doc.resolve(pos))
  const ON = { id: 'c7k2m1', from: 10, to: 25 }

  it('finds the comment the position is in, or against at either end', () => {
    expect(at(15)).toEqual(ON)
    expect(at(10)).toEqual(ON)
    expect(at(25)).toEqual(ON)
  })

  it('finds nothing outside one', () => {
    expect(at(5)).toBe(null)
    expect(at(28)).toBe(null)
  })

  it('takes the run of its mark, whatever else is marked there', () => {
    const second = doc.child(1)
    const start = doc.child(0).nodeSize + 1
    const from = start + second.textContent.indexOf('it')
    expect(at(from + 1)).toEqual({ id: 'cabcd2', from, to: from + 2 })
  })
})

describe('comments for a list', () => {
  const md =
    'She {==*ran* to the **door**==}{>>cabcd1<<} and {==[out](https://example.com)==}{>>cabcd2<<}.\n\n' +
    'A {==first==}{>>cabcd3<<} line.'

  it('gives each comment once, with its passage as it reads', () => {
    const expected = [
      { id: 'cabcd1', passage: 'ran to the door' },
      { id: 'cabcd2', passage: 'out' },
      { id: 'cabcd3', passage: 'first' },
    ]
    expect(commentsInDoc(parseMarkdown(md))).toEqual(expected)
    // The same from the markdown, without parsing it.
    expect(commentsInMarkdown(md)).toEqual(expected)
  })

  it('joins the runs of a comment that spans paragraphs', () => {
    const mark = schema.marks.comment.create({ id: 'cabcd1' })
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('end of one', [mark])]),
      schema.node('paragraph', null, [schema.text('start of two', [mark]), schema.text(' rest')]),
    ])
    const expected = [{ id: 'cabcd1', passage: 'end of one start of two' }]
    expect(commentsInDoc(doc)).toEqual(expected)
    expect(commentsInMarkdown(serializeMarkdown(doc))).toEqual(expected)
  })

  it('has nothing to say of text with no comments', () => {
    expect(commentsInMarkdown('Plain {== text')).toEqual([])
    expect(commentsInMarkdown(null)).toEqual([])
    expect(commentsInDoc(parseMarkdown('Plain text.'))).toEqual([])
  })

  it('reads a passage without its markdown', () => {
    expect(plainPassage('*ran* to the **door**')).toBe('ran to the door')
    expect(plainPassage('the `code` and ~~gone~~')).toBe('the code and gone')
    expect(plainPassage('[a link](https://example.com/x_y)')).toBe('a link')
    expect(plainPassage('2 \\* 3 and snake\\_case')).toBe('2 * 3 and snake_case')
  })
})

describe('edits around comments', () => {
  const LINE = 'The ferry {==left at noon==}{>>cabcd1<<} for the island.'

  it('reads the text without the markup, and a quote cut from inside a comment too', () => {
    expect(withoutComments(LINE)).toBe('The ferry left at noon for the island.')
    expect(quoteWithoutComments('at noon==}{>>cabcd1<<} for')).toBe('at noon for')
    expect(quoteWithoutComments('at noon==}{>>cabcd1: Check the time.<<} for')).toBe('at noon for')
    expect(quoteWithoutComments('The ferry {==left')).toBe('The ferry left')
  })

  it('leaves an edit that reaches no comment as it is', () => {
    expect(editAroundComments(LINE, 'for the island', 'for the mainland')).toEqual({
      count: 1,
      old: 'for the island',
      new: 'for the mainland',
      resolved: [],
    })
  })

  it('keeps a comment whose words the edit leaves alone', () => {
    const edit = editAroundComments(LINE, 'The ferry left at noon', 'The old ferry left at noon')
    expect(edit.old).toBe('The ferry {==left at noon==}{>>cabcd1<<}')
    expect(edit.new).toBe('The old ferry {==left at noon==}{>>cabcd1<<}')
    expect(edit.resolved).toEqual([])
  })

  it('resolves a comment whose words the edit changes, even half of them', () => {
    const edit = editAroundComments(LINE, 'ferry left', 'boat sailed')
    expect(edit.old).toBe('ferry {==left at noon==}{>>cabcd1<<}')
    expect(edit.new).toBe('boat sailed at noon')
    expect(edit.resolved.map(comment => comment.id)).toEqual(['cabcd1'])
  })

  it('resolves a comment cut off mid-word when the sentence around it is rewritten', () => {
    const content = 'Some parts {==are built, some are pla==}{>>cabcd2<<}nned.'
    const edit = editAroundComments(
      content,
      'Some parts are built, some are planned.',
      'Half is built.'
    )
    expect(edit.old).toBe(content)
    expect(edit.new).toBe('Half is built.')
    expect(edit.resolved.map(comment => comment.id)).toEqual(['cabcd2'])
  })

  it('says how many times the quote is there, and makes no edit unless once', () => {
    expect(editAroundComments(LINE, 'the', 'a').count).toBe(1)
    expect(editAroundComments(`${LINE} ${LINE}`, 'ferry', 'boat').count).toBe(2)
    expect(editAroundComments(LINE, 'a bus', 'a car').count).toBe(0)
  })

  describe('by where the passage is, for one that is there more than once', () => {
    // "noon" twice: once under the comment, once after it.
    const TWICE = 'The ferry {==left at noon==}{>>cabcd1<<} and was back by noon.'
    const text = withoutComments(TWICE)
    const [first, second] = [text.indexOf('noon'), text.lastIndexOf('noon')]
    /** A change to "noon" where it starts. */
    const dusk = at => ({ from: at, to: at + 4, new: 'dusk' })
    /** The markdown with a change at every place a passage is, the last first. */
    const every = (content, passage, replacement) => {
      const plain = withoutComments(content)
      /** @type {Array<{from: number, to: number, new: string}>} */
      const changes = []
      for (
        let at = plain.indexOf(passage);
        at !== -1;
        at = plain.indexOf(passage, at + passage.length)
      ) {
        changes.unshift({ from: at, to: at + passage.length, new: replacement })
      }
      return editPlacesAroundComments(content, changes)
    }
    const ids = edit => edit.resolved.map(comment => comment.id)

    it('changes the place named and no other, where no comment is reached', () => {
      const edit = editPlacesAroundComments(TWICE, [dusk(second)])

      expect(edit.content).toBe('The ferry {==left at noon==}{>>cabcd1<<} and was back by dusk.')
      expect(edit.resolved).toEqual([])
    })

    it('resolves the comment whose words the place is in, and takes its markup', () => {
      const edit = editPlacesAroundComments(TWICE, [dusk(first)])

      expect(edit.content).toBe('The ferry left at dusk and was back by noon.')
      expect(ids(edit)).toEqual(['cabcd1'])
    })

    it('is where it says in text with no comments, with nothing to work out', () => {
      expect(editPlacesAroundComments('noon, and noon again', [dusk(10)])).toEqual({
        content: 'noon, and dusk again',
        resolved: [],
      })
    })

    it('makes each change in the text the ones before it left, in any order', () => {
      const changed = 'The ferry left at dusk and was back by dusk.'
      for (const changes of [
        [dusk(second), dusk(first)],
        [dusk(first), dusk(second)],
      ]) {
        const edit = editPlacesAroundComments(TWICE, changes)
        expect(edit.content).toBe(changed)
        expect(ids(edit)).toEqual(['cabcd1'])
      }
    })

    it('keeps a comment on its words where a change leaves them, for the next change to reach', () => {
      const BOTH = '{==noon, at noon==}{>>cabcd1<<}'
      const last = withoutComments(BOTH).lastIndexOf('noon')

      const once = editPlacesAroundComments(BOTH, [{ from: last, to: last + 4, new: 'noon sharp' }])
      expect(once.content).toBe('{==noon, at noon==}{>>cabcd1<<} sharp')
      expect(once.resolved).toEqual([])

      const twice = every(BOTH, 'noon', 'noon sharp')
      expect(twice.content).toBe('noon sharp, at noon sharp')
      expect(ids(twice)).toEqual(['cabcd1'])
    })

    it('resolves a comment over two paragraphs once its run in each is changed', () => {
      const PARAS = 'The bell at {==noon==}{>>cabcd1<<}.\n\nAnd at {==noon==}{>>cabcd1<<} again.'
      const later = withoutComments(PARAS).lastIndexOf('noon')

      const once = editPlacesAroundComments(PARAS, [dusk(later)])
      expect(once.content).toBe('The bell at {==noon==}{>>cabcd1<<}.\n\nAnd at dusk again.')
      expect(once.resolved).toEqual([])

      const both = every(PARAS, 'noon', 'dusk')
      expect(both.content).toBe('The bell at dusk.\n\nAnd at dusk again.')
      expect(ids(both)).toEqual(['cabcd1'])
    })

    it('reads two runs of a comment as one where a change brings them together', () => {
      // The blank line goes first, and the run before it then goes on into
      // the one after: a change in either takes both.
      const JOINED = 'We {==set out\nat dawn==}{>>cabcd1<<}\n\n{==and rode==}{>>cabcd1<<} west.'
      const edit = every(JOINED, '\n', '')

      expect(edit.content).toBe('We set outat dawnand rode west.')
      expect(ids(edit)).toEqual(['cabcd1'])
    })
  })
})

describe('rewriteAroundComments', () => {
  const content = 'The {==tide==}{>>c1abcd<<} turned at {==noon==}{>>c2abcd<<}.'

  it('puts each comment back where the new body keeps its words', () => {
    expect(rewriteAroundComments(content, 'By noon the tide had turned.')).toEqual({
      body: 'By {==noon==}{>>c2abcd<<} the {==tide==}{>>c1abcd<<} had turned.',
      resolved: [],
    })
  })

  it('resolves a comment whose words are gone, or there twice', () => {
    const { body, resolved } = rewriteAroundComments(content, 'The tide, the tide, at dusk.')

    expect(body).toBe('The tide, the tide, at dusk.')
    expect(resolved.map(comment => comment.id)).toEqual(['c1abcd', 'c2abcd'])
  })

  it('takes out markup the body brings, so only the writer makes comments', () => {
    const { body } = rewriteAroundComments(
      content,
      'The {==tide==}{>>c1abcd<<} turned. {==Gulls==}{>>zz9999<<} cried.'
    )

    expect(body).toBe('The {==tide==}{>>c1abcd<<} turned. Gulls cried.')
  })
})

describe('threads', () => {
  it('stands open on its passage, stale without it, or resolved', () => {
    const open = thread('reword this', 'cold and narrow')
    const resolved = { ...open, status: 'resolved' }
    expect(threadState(open, true)).toBe('open')
    expect(threadState(open, false)).toBe('stale')
    expect(threadState(resolved, false)).toBe('resolved')
    // Its marker says where it is, and only its thread whether it is open.
    expect(threadState(resolved, true)).toBe('resolved')
    expect(isResolved(resolved)).toBe(true)
    expect(isResolved(open)).toBe(false)
    expect(isResolved(undefined)).toBe(false)
  })

  it('stands open with its marker back in the text when it was resolved because its words went', () => {
    const open = thread('reword this', 'cold and narrow')
    const gone = asResolved(open, { gone: true })
    expect(gone).toMatchObject({ status: 'resolved', gone: true })
    // Out of the text it is resolved; back in it, the change was taken back.
    expect(threadState(gone, false)).toBe('resolved')
    expect(threadState(gone, true)).toBe('open')
    expect(isResolved(gone)).toBe(false)

    // Resolved or opened where it stands, it is tied to its words no longer.
    expect(asResolved(gone)).toEqual({ ...open, status: 'resolved' })
    expect(asOpen(gone)).toEqual(open)
    expect(asResolved(open)).toEqual({ ...open, status: 'resolved' })
  })

  it('opens one resolved because its words went once a save finds its marker in the text', () => {
    const MARKED = 'We had a {==cold and narrow==}{>>c7k2m1<<} attic.'
    const open = thread('reword this', 'cold and narrow')
    const byHand = { c7k2m1: asResolved(open) }
    const byEdit = { c7k2m1: asResolved(open, { gone: true }) }

    // With its words out of the text, as the change left it.
    expect(settleThreads('We had a warm loft.', byEdit)).toBe(byEdit)

    const back = settleThreads(MARKED, byEdit)
    expect(back.c7k2m1).toMatchObject({
      status: 'open',
      quote: 'cold and narrow',
      after: ' attic.',
    })
    expect('gone' in back.c7k2m1).toBe(false)

    // One resolved where it stood stays so, its marker in the text all along.
    expect(settleThreads(MARKED, byHand).c7k2m1.status).toBe('resolved')
  })

  it("stands open while a suggestion's marks are in the text, whatever its thread says", () => {
    const settled = { status: 'resolved', quote: 'cold', posts: [], suggestion: { text: 'warm' } }
    expect(threadState(settled, true)).toBe('open')
    expect(threadState(settled, false)).toBe('resolved')
    // Settled, it is not a resolved comment: it has no marker to keep.
    expect(isResolved(settled)).toBe(false)
  })

  it('keeps its passage and the words around it as the text reads now', () => {
    const threads = { c7k2m1: thread('reword this', 'old words') }
    const settled = settleThreads(MD, threads)
    expect(settled.c7k2m1).toMatchObject({
      status: 'open',
      quote: 'cold and narrow',
      before: 'We had a ',
      after: ' attic.',
    })
    // Nothing to change, nothing changed: the same object back.
    expect(settleThreads(MD, settled)).toBe(settled)
  })

  it('cuts the words around a passage back to whole words', () => {
    const md = `${'one two three four five six seven eight '}{==here==}{>>cabcd<<}${' nine ten eleven twelve thirteen fourteen fifteen'}`
    const { cabcd } = settleThreads(md, { cabcd: thread('x', 'here') })
    expect(cabcd.before).toBe('three four five six seven eight ')
    expect(cabcd.after).toBe(' nine ten eleven twelve thirteen')
  })

  it('leaves a resolved thread resolved with its marker in the text, and an unplaced one be', () => {
    const resolved = thread('reword this', 'old words', { status: 'resolved' })
    const stale = thread('gone', 'the old lines')
    const settled = settleThreads(MD, { c7k2m1: resolved, cgone1: stale })
    // Its passage as it reads now, so it is listed by the words it is on.
    expect(settled.c7k2m1).toMatchObject({
      status: 'resolved',
      quote: 'cold and narrow',
      before: 'We had a ',
      after: ' attic.',
    })
    expect(settled.cgone1).toBe(stale)
    expect(settleThreads(MD, settled)).toBe(settled)
  })

  it("reopens a settled suggestion's thread whose marks are back, and only that", () => {
    const md = 'A {--cold--}{>>sabcd1<<}{++warm++}{>>sabcd1<<} night.'
    const settled = {
      status: 'resolved',
      quote: 'cold',
      posts: [],
      suggestion: { text: 'warm', created: 1, chat: 'chat_1', settled: 'accepted', settledAt: 2 },
    }
    const gone = { ...settled, suggestion: { ...settled.suggestion, settled: 'rejected' } }
    const back = settleThreads(md, { sabcd1: settled, sgone1: gone })
    expect(back.sabcd1).toEqual({
      status: 'open',
      quote: 'cold',
      posts: [],
      suggestion: { text: 'warm', created: 1, chat: 'chat_1' },
    })
    expect(back.sgone1).toBe(gone)
    // Open already, nothing to change.
    expect(settleThreads(md, back)).toBe(back)
  })

  it('names the comments a change took the passages of', () => {
    const before = parseMarkdown('A {==cold==}{>>cabcd1<<} night, {==wet==}{>>cabcd2<<} too.')
    const after = parseMarkdown('A night, {==wet==}{>>cabcd2<<} too.')
    expect(commentsGone(before, after)).toEqual(['cabcd1'])
    expect(commentsGone(before, before)).toEqual([])
  })

  it('lifts what the old form said onto threads, the markup left holding the id', () => {
    const md = 'A {==b==}{>>cabcd: one<br>two<<} c and {==d==}{>>cabce<<} e.'
    const { content, threads, lifted } = liftThreads(md, { cabce: thread('kept', 'd') }, 5)
    expect(lifted).toBe(1)
    expect(content).toBe('A {==b==}{>>cabcd<<} c and {==d==}{>>cabce<<} e.')
    expect(threads.cabcd).toMatchObject({
      status: 'open',
      quote: 'b',
      posts: [{ author: 'writer', text: 'one\ntwo', created: 5 }],
    })
    expect(threads.cabce.posts[0].text).toBe('kept')
    expect(liftThreads(content, threads)).toEqual({ content, threads, lifted: 0 })
  })

  it('takes out the markers that have no thread, and counts the ones that do', () => {
    const md = 'A {==b==}{>>cabcd<<} c {==d==}{>>czzzz<<} e.'
    const threads = { cabcd: thread('x', 'b') }
    expect(withThreadsOnly(md, threads)).toBe('A {==b==}{>>cabcd<<} c d e.')
    expect(withThreadsOnly('plain', threads)).toBe('plain')
    expect(countOpen({ ...threads, cdone1: { ...threads.cabcd, status: 'resolved' } })).toBe(1)
    expect(countOpen(undefined)).toBe(0)
  })

  it('takes one comment off, every run of it', () => {
    const md = 'A {==b==}{>>cabcd<<} c\n\n{==d==}{>>cabcd<<} {==e==}{>>cother<<}.'
    expect(withoutComment(md, 'cabcd')).toBe('A b c\n\nd {==e==}{>>cother<<}.')
    expect(withoutComment(md, 'cnone1')).toBe(md)
  })

  it('tells two versions of a thread apart by what was said, not by where', () => {
    const one = thread('reword this', 'cold')
    expect(sameThread(one, { ...one, quote: 'cold and narrow', before: 'x' })).toBe(true)
    expect(sameThread(one, { ...one, status: 'resolved' })).toBe(false)
    expect(sameThread(one, { ...one, posts: [...one.posts, newPost('model', 'done', 2)] })).toBe(
      false
    )
    expect(sameThread(null, undefined)).toBe(true)
    expect(sameThread(one, null)).toBe(false)
    // What a sync keeps of a linked Doc's is not what anyone said.
    const linked = {
      ...one,
      google: { doc: 'd', id: 'x', status: 'open' },
      posts: one.posts.map(post => ({ ...post, google: { id: 'p', text: post.text } })),
    }
    expect(sameThread(one, linked)).toBe(true)
  })
})

describe('overlapping comments', () => {
  const LINE = 'We had a cold and narrow attic.'
  // "cold and narrow", then "and narrow attic" over the end of it.
  const one = commentOn(LINE, 9, 24, 'cone11')
  const both = commentOn(one, 14, 30, 'ctwo22')
  const BOTH =
    'We had a {==cold {==and narrow==}{>>ctwo22<<}==}{>>cone11<<}{== attic==}{>>ctwo22<<}.'

  it('puts a comment on words another is on, in pieces where it only partly is', () => {
    expect(one).toBe('We had a {==cold and narrow==}{>>cone11<<} attic.')
    expect(both).toBe(BOTH)
    expect(commentOn(one, 14, 24, 'cin333')).toBe(
      'We had a {==cold {==and narrow==}{>>cin333<<}==}{>>cone11<<} attic.'
    )
    expect(commentOn(one, 9, 9, 'cnone1')).toBe(null)
  })

  it('writes what the editor makes as the tools write it, whichever was first', () => {
    const mark = id => schema.marks.comment.create({ id })
    // The later comment's mark first on the words they share, as the editor
    // has it when the comment over the end of the other was made first.
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('We had a '),
        schema.text('cold ', [mark('cone11')]),
        schema.text('and narrow', [mark('ctwo22'), mark('cone11')]),
        schema.text(' attic', [mark('ctwo22')]),
        schema.text('.'),
      ]),
    ])
    expect(serializeMarkdown(doc)).toBe(BOTH)
    expect(settleMarkdown(BOTH)).toBe(BOTH)
  })

  it('reads each comment whole, the pieces of one joined', () => {
    expect(findComments(BOTH).map(c => [c.id, c.text])).toEqual([
      ['cone11', 'cold and narrow'],
      ['ctwo22', 'and narrow attic'],
    ])
    const expected = [
      { id: 'cone11', passage: 'cold and narrow' },
      { id: 'ctwo22', passage: 'and narrow attic' },
    ]
    expect(commentsInMarkdown(BOTH)).toEqual(expected)
    expect(commentsInDoc(parseMarkdown(BOTH))).toEqual(expected)
    const settled = settleThreads(BOTH, { ctwo22: thread('x', '') })
    expect(settled.ctwo22).toMatchObject({
      quote: 'and narrow attic',
      before: 'We had a cold ',
      after: '.',
    })
    expect(readableText(BOTH, { ctwo22: thread('x', '') }).placed[0]).toMatchObject({
      start: 14,
      end: 30,
    })
  })

  it('takes one comment off and leaves the other whole', () => {
    expect(withoutComment(BOTH, 'cone11')).toBe(
      'We had a cold {==and narrow==}{>>ctwo22<<}{== attic==}{>>ctwo22<<}.'
    )
    expect(settleMarkdown(withoutComment(BOTH, 'cone11'))).toBe(
      'We had a cold {==and narrow attic==}{>>ctwo22<<}.'
    )
    expect(withoutComment(BOTH, 'ctwo22')).toBe(one)
  })

  it('resolves the comments an edit changes the words of, and keeps the others whole', () => {
    const attic = editAroundComments(BOTH, 'attic', 'loft')
    expect(attic.new).toBe('{==cold and narrow==}{>>cone11<<} loft')
    expect(attic.resolved.map(c => c.id)).toEqual(['ctwo22'])

    const cold = editAroundComments(BOTH, 'cold', 'cool')
    expect(cold.new).toBe('cool {==and narrow attic==}{>>ctwo22<<}')
    expect(cold.resolved.map(c => c.id)).toEqual(['cone11'])

    const narrow = editAroundComments(BOTH, 'narrow', 'wide')
    expect(narrow.new).toBe('cold and wide attic')
    expect(narrow.resolved.map(c => c.id)).toEqual(['cone11', 'ctwo22'])

    // Before them both: the markup is left as it was.
    const before = editAroundComments(BOTH, 'We had', 'They had')
    expect(before).toMatchObject({ old: 'We had', new: 'They had', resolved: [] })
  })

  it('puts overlapping comments back on a new body as they were', () => {
    const { body, resolved } = rewriteAroundComments(BOTH, 'Then we had a cold and narrow attic.')
    expect(body).toBe(`Then w${BOTH.slice(1)}`)
    expect(resolved).toEqual([])
  })

  it('finds the innermost comment at the caret', () => {
    const doc = parseMarkdown('{==outer {==inner==}{>>cinner<<} rest==}{>>couter<<}')
    expect(commentAround(doc.resolve(9))).toEqual({ id: 'cinner', from: 7, to: 12 })
    expect(commentAround(doc.resolve(3))).toEqual({ id: 'couter', from: 1, to: 17 })
    // In both, on as few words: the one that starts later.
    const split = parseMarkdown(BOTH)
    expect(commentAround(split.resolve(20)).id).toBe('cone11')
    expect(commentAround(split.resolve(28)).id).toBe('ctwo22')
  })

  it('finds only a comment that is shown, where it is told which are', () => {
    const doc = parseMarkdown('{==outer {==inner==}{>>cinner<<} rest==}{>>couter<<}')
    // The inner one resolved: its marker is there, and the caret is in the outer.
    const shown = shownIn({
      cinner: thread('done', 'inner', { status: 'resolved' }),
      couter: thread('reword', 'outer inner rest'),
    })
    expect(commentAround(doc.resolve(9), shown)).toEqual({ id: 'couter', from: 1, to: 17 })
    // Both resolved, or neither with a thread: nothing to be in.
    expect(commentAround(doc.resolve(9), () => false)).toBe(null)
    expect(commentAround(doc.resolve(9), shownIn(undefined))).toBe(null)
  })
})

describe('placeThread', () => {
  const resolved = (quote, before, after) =>
    thread('x', quote, { status: 'resolved', before, after })

  it('puts the marker back where the quote is once', () => {
    const md = 'The ferry left at noon for the island.'
    expect(placeThread(md, 'cabcd', resolved('left at noon'))).toBe(
      'The ferry {==left at noon==}{>>cabcd<<} for the island.'
    )
  })

  it('chooses among repeats by the words that were around it', () => {
    const md = 'She said yes. He said no. She said yes.'
    const second = resolved('said', 'He ', ' no.')
    expect(placeThread(md, 'cabcd', second)).toBe(
      'She said yes. He {==said==}{>>cabcd<<} no. She said yes.'
    )
    // Two places the words around it fit as well: nothing to choose by.
    expect(placeThread(md, 'cabcd', resolved('said yes', 'She ', '.'))).toBe(null)
  })

  it('places nothing for an id or a quote that only a row from outside could hold', () => {
    const md = 'The ferry left at noon for the island.'
    for (const id of ['Not An Id', 'ab', 'abcd\n\n# x', '']) {
      expect(placeThread(md, id, resolved('left at noon'))).toBe(null)
    }
    expect(placeThread(md, 'cabcd', resolved(12))).toBe(null)
  })

  it('places it on words another comment is on, nested in it or around it', () => {
    const md = 'One {==two three==}{>>cother<<} four.'
    expect(placeThread(md, 'cabcd', resolved('three'))).toBe(
      'One {==two {==three==}{>>cabcd<<}==}{>>cother<<} four.'
    )
    expect(placeThread(md, 'cabcd', resolved('One two three four'))).toBe(
      '{==One {==two three==}{>>cother<<} four==}{>>cabcd<<}.'
    )
    expect(placeThread(md, 'cabcd', resolved('three four'))).toBe(
      'One {==two {==three==}{>>cabcd<<}==}{>>cother<<}{== four==}{>>cabcd<<}.'
    )
  })

  it('gives up on words that are gone, or a passage over paragraphs', () => {
    expect(placeThread('Nothing here.', 'cabcd', resolved('left at noon'))).toBe(null)
    expect(placeThread('a\n\nb', 'cabcd', resolved('a\n\nb'))).toBe(null)
  })
})

describe('reads', () => {
  it('reads the text without markup, with each thread it places', () => {
    const md = 'A {==b==}{>>cabcd<<} c\n\nd {==e==}{>>cabcd<<} f {==g==}{>>cnone1<<}.'
    const threads = { cabcd: thread('x', 'b') }
    const { text, placed } = readableText(md, threads)
    expect(text).toBe('A b c\n\nd e f g.')
    expect(placed).toEqual([{ id: 'cabcd', thread: threads.cabcd, start: 2, end: 10 }])
  })

  it('gives no resolved comment among those the text places, its marker out with the rest', () => {
    const md = 'A {==b==}{>>cabcd<<} c {==d==}{>>cdone1<<}.'
    const threads = { cabcd: thread('x', 'b'), cdone1: thread('y', 'd', { status: 'resolved' }) }
    const { text, placed } = readableText(md, threads)
    expect(text).toBe('A b c d.')
    expect(placed.map(each => each.id)).toEqual(['cabcd'])
  })

  it('tells a passage apart from its repeats by what is around it', () => {
    const text = 'She said yes. He said no. She said yes.'
    expect(passageInText(text, 14, 25)).toEqual({ passage: 'He said no.' })
    // As far as it takes: here the whole of the line.
    expect(passageInText(text, 17, 21)).toEqual({ passage: 'said', in: text })
  })

  it('says which of its repeats it is past a paragraph of the same words', () => {
    const text = 'word '.repeat(300)
    expect(passageInText(text, 700, 704)).toEqual({ passage: 'word', occurrence: '141 of 300' })
  })
})

describe('what shows as a comment', () => {
  const threads = {
    copen1: thread('reword', 'cold'),
    cdone1: thread('done', 'narrow', { status: 'resolved' }),
    sabcd1: { status: 'resolved', quote: 'x', posts: [], suggestion: { text: 'y' } },
    'Not An Id': thread('from outside', 'attic', { status: 'resolved' }),
  }

  it('is one with a thread that is not resolved', () => {
    const shown = shownIn(threads)
    expect(shown('copen1')).toBe(true)
    expect(shown('cdone1')).toBe(false)
    expect(shown('cnone1')).toBe(false)
    expect(shown('constructor')).toBe(false)
    expect(shownIn(undefined)('copen1')).toBe(false)
  })

  it('names the resolved comments a marker can carry', () => {
    // Not the suggestion, which keeps no marker, nor an id no marker could be under.
    expect(resolvedIds(threads)).toEqual(['cdone1'])
    expect(resolvedIds(undefined)).toEqual([])
  })

  it('shows one resolved because its words went, its marker being back', () => {
    const back = { ...threads, cgone1: asResolved(thread('fix', 'attic'), { gone: true }) }
    expect(shownIn(back)('cgone1')).toBe(true)
    expect(resolvedIds(back)).toEqual(['cdone1'])
  })

  it('finds the marker of any of some comments in one pass over the text', () => {
    const md = 'A {==cold==}{>>copen1<<} and {==narrow==}{>>cdone1<<} attic.'
    expect(holdsMarkerOf(md, ['cdone1'])).toBe(true)
    expect(holdsMarkerOf(md, ['cnone1', 'copen1'])).toBe(true)
    expect(holdsMarkerOf(md, ['cnone1'])).toBe(false)
    expect(holdsMarkerOf(md, [])).toBe(false)
    // An id alone is no marker, nor is a suggestion's.
    expect(holdsMarkerOf('See cdone1, {--x--}{>>cdone1<<}.', ['cdone1'])).toBe(false)
    // As `closeMarkup` writes it, for every id it can.
    for (const id of ['abcd', 'c7k2m1', 'z9z9z9z9z9z9']) {
      expect(holdsMarkerOf(`a${closeMarkup(id)}`, [id])).toBe(true)
    }
  })

  it('leaves in only the markers that show, and the words of the rest', () => {
    const md = 'A {==cold==}{>>copen1<<} and {==narrow==}{>>cdone1<<} {==attic==}{>>cnone1<<}.'
    expect(withShownOnly(md, shownIn(threads))).toBe('A {==cold==}{>>copen1<<} and narrow attic.')
    expect(withShownOnly('No markup.', () => false)).toBe('No markup.')
  })
})

describe('dropMoves', () => {
  it('is by the key held as it is dropped: Option on a Mac, Control elsewhere', () => {
    const drop = (altKey, ctrlKey) => ({ altKey, ctrlKey })
    expect(dropMoves(drop(false, false), true)).toBe(true)
    expect(dropMoves(drop(true, false), true)).toBe(false)
    expect(dropMoves(drop(false, true), true)).toBe(true)
    expect(dropMoves(drop(false, false), false)).toBe(true)
    expect(dropMoves(drop(false, true), false)).toBe(false)
    expect(dropMoves(drop(true, false), false)).toBe(true)
  })
})

describe('keepMarkers', () => {
  /** The ids of the marks of some kinds in a slice, in order. */
  const idsIn = (slice, ...names) => {
    const ids = []
    slice.content.descendants(node => {
      for (const mark of node.marks) if (names.includes(mark.type.name)) ids.push(mark.attrs.id)
    })
    return ids
  }

  it('takes off the comment marks a paste may not keep, wherever they are in it', () => {
    const doc = parseMarkdown(
      'A {==b==}{>>cabcd1<<} c {==d==}{>>cabcd2<<}.\n\n- e {==f==}{>>cabcd2<<}'
    )
    const slice = doc.slice(0, doc.content.size)
    const kept = keepMarkers(slice, id => id === 'cabcd1')
    expect(idsIn(kept, 'comment')).toEqual(['cabcd1'])
    expect(kept.openStart).toBe(slice.openStart)
    // Nothing to take off: the slice as it was.
    expect(keepMarkers(slice, () => true)).toBe(slice)
  })

  it("takes off a suggestion's marks and leaves both its halves as they are shown", () => {
    const doc = parseMarkdown(
      'She could charge {--more--}{>>s4k2m1<<}{++twice as much++}{>>s4k2m1<<}, and {++did++}{>>s4k2m2<<}.'
    )
    const slice = doc.slice(0, doc.content.size)
    const asked = []

    const kept = keepMarkers(slice, (id, suggestion) => {
      asked.push([id, suggestion])
      return id === 's4k2m2'
    })

    expect(idsIn(kept, 'insertion', 'deletion')).toEqual(['s4k2m2'])
    expect(kept.content.textBetween(0, kept.content.size)).toBe(
      'She could charge moretwice as much, and did.'
    )
    expect(asked).toEqual([
      ['s4k2m1', true],
      ['s4k2m1', true],
      ['s4k2m2', true],
    ])
    // Three runs now: the two halves and the words either side as one, the
    // suggestion that was kept, and the full stop.
    expect(kept.content.firstChild.childCount).toBe(3)
  })

  it("takes a suggestion's marks off a block it puts in whole", () => {
    const after = 'One.\n\n---\n\n```\ncode\n```'
    const laid = layOut(parseMarkdown('One.'), parseMarkdown(after), 's4k2m1')
    const slice = laid.slice(0, laid.content.size)
    // The rule and the code block carry the mark themselves.
    expect(idsIn(slice, 'insertion')).toEqual(['s4k2m1', 's4k2m1'])

    const kept = keepMarkers(slice, () => false)

    expect(idsIn(kept, 'insertion', 'deletion')).toEqual([])
    expect(serializeMarkdown(schema.topNodeType.create(null, kept.content))).toBe(after)
  })
})

describe('threadIn', () => {
  const threads = { cabcd1: thread('reword', 'cold') }

  it('is the thread a row holds under an id, or nothing', () => {
    expect(threadIn(threads, 'cabcd1')).toBe(threads.cabcd1)
    expect(threadIn(threads, 'cabcd9')).toBeUndefined()
    expect(threadIn(undefined, 'cabcd1')).toBeUndefined()
    expect(threadIn(null, 'cabcd1')).toBeUndefined()
  })

  it('is nothing for an id that is the name of an inherited property', () => {
    for (const id of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
      expect(threadIn(threads, id)).toBeUndefined()
    }
  })

  it("is nothing for what is no thread, or is held by what is no row's threads", () => {
    // A string and an array hold a `length` themselves.
    expect(threadIn('xyz', 'length')).toBeUndefined()
    expect(threadIn([{}, {}], 'length')).toBeUndefined()
    expect(threadIn({ cabcd1: 'reword', cabcd2: null, cabcd3: 3 }, 'cabcd1')).toBeUndefined()
    expect(threadIn({ cabcd2: null }, 'cabcd2')).toBeUndefined()
  })

  // `constructor` is the one such name the markup's ids can spell.
  const MARKED = 'A {==b==}{>>constructor<<} c {==d==}{>>cabcd1<<} e.'

  it('reads a marker under such an id as no comment, when the text is opened and when it is read', () => {
    expect(withThreadsOnly(MARKED, threads)).toBe('A b c {==d==}{>>cabcd1<<} e.')
    expect(withThreadsOnly(MARKED, {})).toBe('A b c d e.')
    expect(readableText(MARKED, threads).placed.map(placed => placed.id)).toEqual(['cabcd1'])
  })

  it('gives the old form under such an id a thread of its own', () => {
    const { threads: lifted } = liftThreads('A {==b==}{>>constructor: why<<} c.', {}, 5)
    expect(Object.hasOwn(lifted, 'constructor')).toBe(true)
    expect(lifted.constructor.posts).toEqual([{ author: 'writer', text: 'why', created: 5 }])
  })
})

describe('removeStrayComments', () => {
  it('takes off the marks a document may not keep and leaves their passages', () => {
    const state = createEditorState(
      'A {==b==}{>>cabcd1<<} c {==d==}{>>cabcd2<<}.\n\n- e {==f==}{>>cabcd2<<}'
    )
    const tr = removeStrayComments(state, id => id === 'cabcd1')
    expect(serializeMarkdown(tr.doc)).toBe('A {==b==}{>>cabcd1<<} c d.\n\n- e f')
    // As deleting the comment was: not a step for an undo to take back.
    expect(tr.getMeta('addToHistory')).toBe(false)
  })

  it('leaves another comment on the same words', () => {
    const state = createEditorState('A {=={==b==}{>>cabcd2<<} c==}{>>cabcd1<<}.')
    const tr = removeStrayComments(state, id => id === 'cabcd1')
    expect(serializeMarkdown(tr.doc)).toBe('A {==b c==}{>>cabcd1<<}.')
  })

  it('leaves them all where there are more than an undo takes off at once', () => {
    const marked = (/** @type {number} */ count) =>
      Array.from({ length: count }, (_, i) => `{==w==}{>>c${String(i).padStart(5, '0')}<<}`).join(
        ' '
      )
    const most = removeStrayComments(createEditorState(marked(STRAYS_MOST)), () => false)
    expect(serializeMarkdown(most.doc)).toBe(Array(STRAYS_MOST).fill('w').join(' '))
    expect(removeStrayComments(createEditorState(marked(STRAYS_MOST + 1)), () => false)).toBeNull()
  })

  it('is nothing to do when every mark stays', () => {
    expect(removeStrayComments(createEditorState(MD), () => true)).toBeNull()
    expect(removeStrayComments(createEditorState('No comments.'), () => false)).toBeNull()
  })
})

describe('authorOf', () => {
  it('names the writer You, the model the Assistant, and a person by their name', () => {
    expect(authorOf({ author: 'writer' })).toBe('You')
    expect(authorOf({ author: 'model' })).toBe('Assistant')
    expect(authorOf({ author: 'person', name: 'Ana Marsh' })).toBe('Ana Marsh')
    expect(authorOf({ author: 'person' })).toBe('Someone')
  })

  it('names a connected app by its connection’s name', () => {
    expect(authorOf({ author: 'model', name: 'Claude Code' })).toBe('Claude Code')
  })
})

describe('suggesterOf', () => {
  it('names who suggested a change in a linked Doc, and no one for the model', () => {
    expect(suggesterOf({ text: 'x', created: 1, author: 'person', name: 'Ana Marsh' })).toBe(
      'Ana Marsh'
    )
    expect(suggesterOf({ text: 'x', created: 1, author: 'writer' })).toBe('You')
    expect(suggesterOf({ text: 'x', created: 1, chat: 'chat_1' })).toBe('')
    expect(suggesterOf(undefined)).toBe('')
  })

  it('names a connected app that suggested a change, by its connection’s name', () => {
    expect(suggesterOf({ text: 'x', created: 1, chat: 'app:app_1', name: 'Claude Code' })).toBe(
      'Claude Code'
    )
  })
})
