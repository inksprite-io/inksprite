import { describe, it, expect } from 'vitest'
import { ancestorsOf } from '@/utils/ancestors.js'

/** @param {Array<{id: string, parentId?: string}>} rows */
const treeOf = rows => {
  const byId = new Map(rows.map(row => [row.id, row]))
  return (/** @type {string} */ id) => byId.get(id)
}
const ids = (get, id) => [...ancestorsOf(get, get(id))].map(row => row.id)

describe('ancestorsOf', () => {
  const get = treeOf([
    { id: 'root', parentId: 'story' },
    { id: 'part', parentId: 'root' },
    { id: 'scene', parentId: 'part' },
    { id: 'lost', parentId: 'gone' },
  ])

  it('lists the documents above one, nearest first, up to the top', () => {
    expect(ids(get, 'scene')).toEqual(['part', 'root'])
    expect(ids(get, 'root')).toEqual([])
  })

  it('stops at a parent that is not there', () => {
    expect(ids(get, 'lost')).toEqual([])
  })

  it('has nothing above nothing', () => {
    expect([...ancestorsOf(get, undefined)]).toEqual([])
  })

  it('comes to an end where two folders are each in the other', () => {
    const looped = treeOf([
      { id: 'a', parentId: 'b' },
      { id: 'b', parentId: 'a' },
      { id: 'doc', parentId: 'a' },
    ])
    expect(ids(looped, 'doc')).toEqual(['a', 'b'])
    expect(ids(looped, 'a')).toEqual(['b'])
  })

  it('comes to an end where a root is under a document of its own', () => {
    const looped = treeOf([
      { id: 'root', parentId: 'part' },
      { id: 'part', parentId: 'root' },
      { id: 'scene', parentId: 'part' },
    ])
    expect(ids(looped, 'scene')).toEqual(['part', 'root'])
  })
})
