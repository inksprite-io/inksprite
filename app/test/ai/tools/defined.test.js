import { describe, it, expect } from 'vitest'
import { defineTool, describedSchema } from '@/ai/tools/defined.js'
import { partsOf, promptText } from '@/ai/prompts/text.js'
import { getToolDefinitions } from '@/ai/tools/index.js'
import { toolsFor } from '@/apps/tools.js'

/** The oracle's parameters, as its code has them. */
const ORACLE = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    likelihood: { type: 'string', enum: ['likely', 'unlikely'] },
  },
  required: ['question'],
}

describe('defineTool', () => {
  it('describes a tool and each of its parameters from its prompt file', () => {
    const { parts } = partsOf(promptText('tools/rpg/oracle'))
    const tool = defineTool('tools/rpg/oracle', 'oracle', ORACLE)

    expect(tool.type).toBe('function')
    expect(tool.function.name).toBe('oracle')
    expect(tool.function.description).toBe(partsOf(promptText('tools/rpg/oracle')).body)
    expect(tool.function.parameters).toEqual({
      type: 'object',
      properties: {
        question: { type: 'string', description: parts.get('question') },
        likelihood: {
          type: 'string',
          enum: ['likely', 'unlikely'],
          description: parts.get('likelihood'),
        },
      },
      required: ['question'],
    })
  })

  it('fills in the values a file names', () => {
    const tool = defineTool(
      'tools/rpg/tarot',
      'draw_tarot',
      {
        type: 'object',
        properties: {
          count: { type: 'integer' },
          deck: { type: 'string' },
          question: { type: 'string' },
        },
      },
      { MAX_TAROT_CARDS: 9, TAROT_SPREAD: 4 }
    )
    expect(tool.function.parameters.properties.count.description).toMatch(/1 to 9\b.*\b4\b/)
  })

  it('refuses a parameter its file says nothing of', () => {
    expect(() =>
      defineTool('tools/rpg/oracle', 'oracle', {
        type: 'object',
        properties: { ...ORACLE.properties, odds: { type: 'number' } },
      })
    ).toThrow('tools/rpg/oracle.md says nothing of the parameter odds')
  })

  it('refuses a file that describes a parameter the tool does not take', () => {
    expect(() =>
      defineTool('tools/rpg/oracle', 'oracle', {
        type: 'object',
        properties: { question: { type: 'string' } },
      })
    ).toThrow("tools/rpg/oracle.md describes what oracle doesn't take: likelihood")
  })

  it('takes a parameter it is told of elsewhere, for one its file says nothing of', () => {
    const tool = defineTool(
      'tools/rpg/oracle',
      'oracle',
      { type: 'object', properties: { project: { type: 'string' }, ...ORACLE.properties } },
      {},
      new Map([['project', 'The project.']])
    )
    expect(tool.function.parameters.properties.project.description).toBe('The project.')
  })
})

describe('describedSchema', () => {
  it('describes a list’s items as the file says, or as the parameter of their name', () => {
    const schema = describedSchema(
      {
        type: 'object',
        properties: {
          old: { type: 'string' },
          edits: {
            type: 'array',
            items: {
              type: 'object',
              properties: { old: { type: 'string' }, all: { type: 'boolean' } },
            },
          },
        },
      },
      new Map([
        ['old', 'The passage.'],
        ['edits', 'Several.'],
        ['edits.all', 'Every place.'],
      ]),
      'tools/test'
    )
    expect(schema.properties.edits.description).toBe('Several.')
    expect(schema.properties.edits.items.properties).toEqual({
      old: { type: 'string', description: 'The passage.' },
      all: { type: 'boolean', description: 'Every place.' },
    })
  })
})

describe('every tool there is', () => {
  it('has a description, and one for each of its parameters', () => {
    const app = { id: 'app', name: 'An app', projects: [], readOnly: false, address: '' }
    const tools = [
      ...getToolDefinitions().map(definition => definition.function),
      ...toolsFor(app).map(tool => ({ ...tool, parameters: tool.inputSchema })),
    ]
    expect(tools.length).toBeGreaterThan(40)
    for (const tool of tools) {
      expect(tool.description.trim(), tool.name).not.toBe('')
      for (const [name, property] of Object.entries(tool.parameters.properties ?? {})) {
        expect(property.description?.trim(), `${tool.name}.${name}`).toBeTruthy()
      }
    }
  })

  it('has no app prompt file for a tool an app is not offered', () => {
    const files = Object.keys(
      import.meta.glob('/src/ai/prompts/apps/tools/*.md', { query: '?raw', eager: true })
    ).map(path => path.replace(/^.*\//, '').replace(/\.md$/, ''))
    const app = { id: 'app', name: 'An app', projects: [], readOnly: false, address: '' }
    const offered = new Set(toolsFor(app).map(tool => tool.name))
    expect(files.filter(name => !offered.has(name))).toEqual([])
  })
})
