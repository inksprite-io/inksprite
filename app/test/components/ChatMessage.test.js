/* global structuredClone */
import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest'
import { ref, computed, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ChatMessage from '../../src/components/writer/chats/ChatMessage.vue'
import { setTrialSkills } from '@/ai/skills/index.js'
import { TRIAL_SKILLS } from '../../harness/skills/trials.js'

// The harness's skills, Interpret among them, for the turns that consulted one.
beforeAll(() => setTrialSkills(TRIAL_SKILLS))
afterAll(() => setTrialSkills([]))

/** The message being shown, as the mocked chats API holds it. */
const stored = ref(null)

vi.mock('../../src/composables/useChats', () => ({
  useChats: () => ({
    getMessageById: () => computed(() => stored.value),
    getChatById: () => null,
  }),
}))

/** The project's documents, for a result saved into them. */
const savedDocuments = vi.hoisted(() => ({
  open: vi.fn(),
  createTextDocument: vi.fn((parentId, title) => ({ id: 'd_saved', parentId, title })),
  present: new Set(['d_saved', 'd_chapter']),
}))
vi.mock('../../src/composables/useDocuments.js', () => ({
  useDocuments: () => ({
    root: { value: { title: 'Design docs' } },
    childrenOf: () => [],
    uniqueTitle: (parentId, title) => title,
    createTextDocument: savedDocuments.createTextDocument,
    pathOf: id => ({ d_saved: 'References/ENG-123', d_chapter: 'Manuscript/Chapter 2' })[id] || '',
    get: id => (savedDocuments.present.has(id) ? { id } : null),
    open: savedDocuments.open,
  }),
}))

/**
 * Show a message part-way through a turn that called tools: it thought, stopped
 * thinking once, and has written something.
 *
 * @param {Object} fields - What else the message holds
 * @param {'running'|'waiting'|'thinking'|'writing'|null} phase - What the turn is doing
 */
const show = (fields = {}, phase = null) => {
  stored.value = {
    id: 'm1',
    chatId: 'chat_1',
    role: 'assistant',
    content: 'I will read the notes.',
    reasoningContent: 'The writer wants a review.',
    streamingStartTime: 1000,
    thinkingFinishTime: 3700,
    ...fields,
  }
  return mount(ChatMessage, {
    props: {
      messageId: 'm1',
      storyId: 'story_1',
      activity: phase ? { messageId: 'm1', phase, since: Date.now() } : null,
    },
    global: { plugins: [PrimeVue], directives: { tooltip: {} } },
  })
}

describe('ChatMessage while its turn runs', () => {
  it('says it is thinking when the turn thinks again after its first thought', () => {
    // Thinking first stopped at 3700, and the turn is thinking once more.
    const wrapper = show({}, 'thinking')

    expect(wrapper.text()).toContain('Thinking…')
    expect(wrapper.text()).not.toContain('Thought for')
  })

  it('says how long it thought once the turn is not thinking', () => {
    const wrapper = show({}, 'writing')

    expect(wrapper.text()).not.toContain('Thinking…')
    expect(wrapper.text()).toContain('Thought for')
  })

  it('shows every stretch thought for, added up', () => {
    const wrapper = show({ thinkingTime: 12000 })

    expect(wrapper.text()).toContain('Thought for 12')
  })

  it('reads a turn from before the total was kept by when thinking first stopped', () => {
    const wrapper = show()

    expect(wrapper.text()).toContain('Thought for 2.7')
  })

  const box = wrapper => wrapper.find('[data-thinking-box]')

  it('shows the status in the thinking box while the turn waits, in place of the time', () => {
    for (const phase of ['running', 'waiting']) {
      const wrapper = show({}, phase)
      expect(box(wrapper).find('[data-chat-status]').exists()).toBe(true)
      expect(box(wrapper).text()).not.toContain('Thought for')
    }
    expect(show({}, 'writing').find('[data-chat-status]').exists()).toBe(false)
    expect(show({}, null).find('[data-chat-status]').exists()).toBe(false)
  })

  it('shows the status nowhere else in the message', () => {
    const wrapper = show({}, 'waiting')

    expect(wrapper.findAll('[data-chat-status]')).toHaveLength(1)
  })

  it('gives a model that does not think the box only while it waits', async () => {
    const waiting = show({ reasoningContent: null, thinkingFinishTime: null }, 'waiting')
    expect(box(waiting).exists()).toBe(true)
    // Nothing to open onto: the box is only a status.
    await box(waiting).find('button').trigger('click')
    expect(box(waiting).find('.prose').exists()).toBe(false)

    expect(box(show({ reasoningContent: null }, 'writing')).exists()).toBe(false)
  })

  it('shows the status line in place of the empty state, not beside it', () => {
    const wrapper = show({ content: '', reasoningContent: null }, 'waiting')

    expect(box(wrapper).find('[data-chat-status]').exists()).toBe(true)
    expect(wrapper.findAll('.typing-dot')).toHaveLength(0)
  })

  it('grows only the calls with prose in the message, and says the rest in the status', () => {
    const wrapper = show(
      {
        pendingToolCalls: [
          { id: 'c1', name: 'search_documents', arguments: '{"query": "night"}' },
          { id: 'c2', name: 'create_document', arguments: '{"path": "Notes", "content": "The' },
        ],
      },
      'calling'
    )

    // A chip that came and went with every search made the turn jump.
    expect(wrapper.text()).not.toContain('search_documents')
    expect(wrapper.text()).toContain('Creating')
  })

  it('shows no dots under the box while it thinks with nothing written yet', () => {
    // They came back with every thought and went with every call, and the
    // turn jumped each time.
    const wrapper = show({ content: '', thinkingFinishTime: null }, 'thinking')

    expect(box(wrapper).text()).toContain('Thinking…')
    expect(wrapper.findAll('.typing-dot')).toHaveLength(0)
  })

  it('shows the empty state while the turn has yet to say anything', () => {
    const wrapper = show({ content: '', reasoningContent: null }, 'writing')

    expect(wrapper.findAll('.typing-dot')).toHaveLength(3)
  })

  it('closes its editor when a turn starts writing into it', async () => {
    const wrapper = show()
    wrapper.vm.startEditing()
    await nextTick()
    expect(wrapper.find('textarea').exists()).toBe(true)

    await wrapper.setProps({ activity: { messageId: 'm1', phase: 'waiting', since: Date.now() } })

    expect(wrapper.find('textarea').exists()).toBe(false)
  })

  it('shows nothing waiting on an empty message no turn is writing into', () => {
    // A page reloaded mid-turn has no turn running, and nothing left over
    // should say it has.
    const wrapper = show({ content: '', reasoningContent: null })

    expect(wrapper.find('[data-chat-status]').exists()).toBe(false)
    expect(wrapper.findAll('.typing-dot')).toHaveLength(0)
  })
})

describe('ChatMessage whose turn failed', () => {
  const failed = (fields = {}, phase = null) =>
    show(
      { content: '', reasoningContent: null, metadata: { error: 'Server error' }, ...fields },
      phase
    )

  it('says why, where the reply would have been, instead of waiting', () => {
    const wrapper = failed()

    expect(wrapper.find('[data-answer-error]').text()).toContain('No reply came. Server error')
    expect(wrapper.findAll('.typing-dot')).toHaveLength(0)
  })

  it('says it under what the turn had written before it failed', () => {
    const wrapper = failed({ content: 'Half a' })

    expect(wrapper.text()).toContain('Half a')
    expect(wrapper.find('[data-answer-error]').text()).toContain(
      'The reply was cut off. Server error'
    )
  })

  it('asks again from the message', async () => {
    const wrapper = failed()

    await wrapper.find('[data-answer-error] button').trigger('click')

    expect(wrapper.emitted('regenerate')).toEqual([[null]])
  })

  it('says nothing of the old failure while it is being asked again', () => {
    const wrapper = failed({}, 'waiting')

    expect(wrapper.find('[data-answer-error]').exists()).toBe(false)
  })

  it('offers what fixes it beside Retry, where something does', async () => {
    const fix = { kind: 'connection', providerId: 'p_or' }
    const wrapper = failed({
      metadata: { error: "OpenRouter didn't accept the key.", errorFix: fix },
    })

    const offered = wrapper.find('[data-action="fix-connection"]')
    expect(offered.text()).toBe('Connection settings')
    await offered.trigger('click')
    expect(wrapper.emitted('fix')).toEqual([[fix]])
    expect(failed().find('[data-action^="fix-"]').exists()).toBe(false)
  })
})

describe('ChatMessage with the request that opened its turn', () => {
  const context = [
    { role: 'system', content: 'You are a writing partner.' },
    { role: 'user', content: 'Read the notes.' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c1', function: { name: 'read_document', arguments: '{}' } }],
    },
    { role: 'tool', tool_call_id: 'c1', content: 'The notes.' },
  ]

  /** @param {import('@vue/test-utils').VueWrapper} wrapper */
  const header = wrapper =>
    wrapper.findAll('button').find(button => button.text().includes('Context sent'))

  it('says how much was sent without opening it', () => {
    const wrapper = show({ metadata: { context } })
    const calls = JSON.stringify(context[2].tool_calls, null, 2).length
    const characters = 26 + 15 + calls + 10

    expect(header(wrapper).text()).toContain(`4 messages · ${characters} characters`)
  })

  it('leaves the request out of the page until it is opened', async () => {
    // A long chat keeps one of these on every turn, and all of them in the
    // page at once came to tens of megabytes of text nobody was reading.
    const wrapper = show({ metadata: { context } })
    expect(wrapper.findAll('pre')).toHaveLength(0)

    await header(wrapper).trigger('click')

    const shown = wrapper.findAll('pre').map(pre => pre.text())
    expect(shown).toContain('You are a writing partner.')
    expect(shown).toContain('The notes.')
    expect(wrapper.text()).toContain('tool (c1)')
  })

  it('shows no panel for a turn that kept no request', () => {
    const wrapper = show({ metadata: {} })

    expect(header(wrapper)).toBeUndefined()
  })
})

describe('ChatMessage with the skills its turn consulted', () => {
  const call = (id, name, args = '{}') => ({
    id,
    type: 'function',
    function: { name, arguments: args },
  })

  /** A turn that asked the Director, and then the oracle itself. */
  const consulted = (directorResult = {}) => ({
    metadata: {
      apiTrajectory: [
        { role: 'assistant', content: null, tool_calls: [call('call_d', 'director')] },
        {
          role: 'tool',
          tool_call_id: 'call_d',
          content: '{"direction":"Have it open."}',
          _consultation: {
            thinking: 'Is the door locked?',
            calls: [
              { name: 'oracle', arguments: '{"question":"Locked?"}', result: '{"answer":"No"}' },
            ],
          },
          ...directorResult,
        },
        {
          role: 'assistant',
          content: null,
          tool_calls: [call('call_o', 'oracle', '{"question":"Is anyone home?"}')],
        },
        { role: 'tool', tool_call_id: 'call_o', content: '{"answer":"Yes"}' },
      ],
    },
  })

  const blocks = wrapper => wrapper.findAll('[data-consultation]')

  it('shows each skill as a block of its own, with the gist of its answer, folded', () => {
    const wrapper = show(consulted())

    expect(blocks(wrapper)).toHaveLength(1)
    expect(blocks(wrapper)[0].text()).toContain('Director')
    expect(blocks(wrapper)[0].find('[data-consultation-summary]').text()).toBe('Have it open.')
    expect(blocks(wrapper)[0].find('[data-consultation-body]').attributes('style')).toContain(
      'display: none'
    )
  })

  it('leaves the skills out of the tool calls', () => {
    const wrapper = show(consulted())

    expect(wrapper.text()).toContain('1 tool call')
    expect(wrapper.text()).not.toContain('2 tool calls')
  })

  it('opens onto what the skill thought, the tools it called and what it answered', async () => {
    const wrapper = show(consulted())

    await blocks(wrapper)[0].find('button').trigger('click')

    const body = blocks(wrapper)[0].find('[data-consultation-body]')
    expect(body.attributes('style') || '').not.toContain('display: none')
    expect(body.text()).toContain('Is the door locked?')
    expect(body.text()).toContain('oracle')
    expect(body.text()).toContain('Locked?')
    expect(body.text()).toContain('Have it open.')
  })

  it('shows what a skill that takes an argument was asked', async () => {
    const wrapper = show({
      metadata: {
        apiTrajectory: [
          {
            role: 'assistant',
            content: null,
            tool_calls: [call('call_i', 'interpret', '{"question":"What does she fear?"}')],
          },
          {
            role: 'tool',
            tool_call_id: 'call_i',
            content: '{"interpretation":"Being found out."}',
            _consultation: { calls: [] },
          },
        ],
      },
    })

    await blocks(wrapper)[0].find('button').trigger('click')

    expect(blocks(wrapper)[0].text()).toContain('Interpret')
    expect(blocks(wrapper)[0].text()).toContain('What does she fear?')
    expect(blocks(wrapper)[0].text()).toContain('Being found out.')
  })

  it('shows a skill the skill called as a block inside its own', async () => {
    const wrapper = show(
      consulted({
        _consultation: {
          calls: [
            {
              name: 'interpret',
              arguments: '{"question":"Who is inside?"}',
              result: '{"interpretation":"A stranger."}',
              consultation: { calls: [] },
            },
          ],
        },
      })
    )

    await blocks(wrapper)[0].find('button').trigger('click')

    expect(blocks(wrapper)).toHaveLength(2)
    expect(blocks(wrapper)[1].find('[data-consultation-summary]').text()).toBe('A stranger.')
  })

  it('says a skill wrote the reply rather than showing the reply twice', () => {
    const wrapper = show({
      content: 'The door opens on a hall.',
      metadata: {
        apiTrajectory: [
          { role: 'assistant', content: null, tool_calls: [call('call_s', 'scene')] },
          {
            role: 'tool',
            tool_call_id: 'call_s',
            content: '{"reply":"Written as the reply."}',
            _consultation: { calls: [], reply: true },
          },
        ],
      },
    })

    expect(blocks(wrapper)).toHaveLength(1)
    expect(blocks(wrapper)[0].text()).toContain('Scene')
    expect(blocks(wrapper)[0].find('[data-consultation-summary]').text()).toBe('Wrote the reply')
  })

  it('shows a skill still running by its name, before there is any answer', () => {
    const wrapper = show({
      pendingToolCalls: [{ id: 'call_i', name: 'interpret', arguments: '{}' }],
    })

    expect(blocks(wrapper)).toHaveLength(1)
    expect(blocks(wrapper)[0].text()).toContain('Interpret…')
  })

  it('shows the note a turn from before kept for the Director as the same block', () => {
    const wrapper = show({ metadata: { director: { direction: 'Cut to the docks.' } } })

    expect(blocks(wrapper)).toHaveLength(1)
    expect(blocks(wrapper)[0].find('[data-consultation-summary]').text()).toBe('Cut to the docks.')
  })
})

describe('ChatMessage with a server’s tool waiting on the writer', () => {
  const wiki = {
    id: 'mcp_wiki',
    name: 'Wiki',
    prefix: 'wiki',
    url: 'https://wiki.example/mcp',
    tools: [{ name: 'edit', title: 'Edit a page', exposed: 'wiki__edit', inputSchema: {} }],
    prompts: [],
    profiles: [],
    allowed: [],
    created: 1,
    updated: 1,
  }

  const call = {
    id: 'c1',
    type: 'function',
    function: { name: 'wiki__edit', arguments: '{"page":"Kenning"}' },
  }

  afterEach(async () => {
    const { setServers } = await import('../../src/mcp/servers.js')
    const { denyWaiting } = await import('../../src/composables/useToolApprovals.js')
    denyWaiting()
    setServers([])
  })

  it('names the server and the tool, shows what it was asked, and runs it on Allow', async () => {
    const { setServers } = await import('../../src/mcp/servers.js')
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    setServers([wiki])
    const decided = askApproval('m1', call)

    const wrapper = show()
    await nextTick()
    const block = wrapper.find('[data-approval]')
    expect(block.text()).toContain('Wiki wants to run')
    expect(block.text()).toContain('Edit a page')
    expect(block.text()).toContain('"page": "Kenning"')

    await block.find('[data-action="allow"]').trigger('click')

    expect(await decided).toBe('allow')
    expect(wrapper.find('[data-approval]').exists()).toBe(false)
  })

  it('offers to always allow the tool, or everything from the server', async () => {
    const { setServers } = await import('../../src/mcp/servers.js')
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    setServers([wiki])
    const decided = askApproval('m1', call)
    const wrapper = show()
    await nextTick()

    await wrapper.find('[data-approval] [data-action="always"]').trigger('click')
    const choices = wrapper.findComponent({ name: 'Menu' }).props('model')

    expect(choices.map(choice => choice.label)).toEqual(['This tool', 'Everything from Wiki'])
    choices[1].command()
    expect(await decided).toBe('always-server')
  })

  it('shows nothing for a call another message is waiting on', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    askApproval('m2', call)

    expect(show().find('[data-approval]').exists()).toBe(false)
  })

  it('asks to save a page by its address and folder, and always allows every one', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    const decided = askApproval('m1', {
      id: 'c2',
      type: 'function',
      function: {
        name: 'save_web_page',
        arguments: JSON.stringify({
          url: 'https://example.org/standards.pdf',
          folder: 'References/',
          title: 'Maths standards',
        }),
      },
    })
    const wrapper = show()
    await nextTick()

    const block = wrapper.find('[data-approval]')
    expect(block.text().replace(/\s+/g, ' ')).toContain(
      'Save https://example.org/standards.pdf to References as Maths standards'
    )
    expect(block.find('pre').exists()).toBe(false)

    await block.find('[data-action="always"]').trigger('click')
    expect(await decided).toBe('always')
  })

  it('asks to save a page to the top of the project when it names no folder', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    askApproval('m1', {
      id: 'c3',
      type: 'function',
      function: { name: 'save_web_page', arguments: '{"url":"https://example.org/games"}' },
    })
    const wrapper = show()
    await nextTick()

    expect(wrapper.find('[data-approval]').text().replace(/\s+/g, ' ')).toContain(
      'Save https://example.org/games to the project'
    )
  })
  it('asks a tool’s own question, and lets it be allowed always', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    const decided = askApproval(
      'm1',
      { id: 'c4', type: 'function', function: { name: 'explore_documents', arguments: '{}' } },
      'Explore the project (~1.5M tokens)?'
    )
    const wrapper = show()
    await nextTick()

    const block = wrapper.find('[data-approval]')
    expect(block.find('[data-question]').text()).toBe('Explore the project (~1.5M tokens)?')
    expect(block.find('pre').exists()).toBe(false)

    await block.find('[data-action="always"]').trigger('click')
    expect(await decided).toBe('always')
  })

  it('asks the question of a page that turned out to be on the writer’s network, not the read', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    const asked = 'http://shelf.example:8080/admin is on this computer or its network. Read it?'
    const decided = askApproval(
      'm1',
      {
        id: 'c9',
        type: 'function',
        function: {
          name: 'read_web_page',
          arguments: '{"url":"http://shelf.example:8080/admin"}',
        },
      },
      asked,
      'shelf.example:8080'
    )
    const wrapper = show()
    await nextTick()

    const block = wrapper.find('[data-approval]')
    expect(block.find('[data-question]').text()).toBe(asked)
    expect(block.find('[data-action="always"]').text()).toBe('Always allow shelf.example:8080')

    await block.find('[data-action="allow"]').trigger('click')
    expect(await decided).toBe('allow')
  })

  it('asks to read a page by its address, spelled out, and always allows its site', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    const decided = askApproval(
      'm1',
      {
        id: 'c5',
        type: 'function',
        function: {
          name: 'read_web_page',
          arguments: '{"url":"https://tides.example/tables?port=North%20Quay&note=%C3%A9bb"}',
        },
      },
      undefined,
      'tides.example'
    )
    const wrapper = show()
    await nextTick()

    const block = wrapper.find('[data-approval]')
    expect(block.text().replace(/\s+/g, ' ')).toContain(
      'Read https://tides.example/tables?port=North Quay&note=ébb'
    )
    expect(block.find('[data-question]').exists()).toBe(false)
    expect(block.find('pre').exists()).toBe(false)
    expect(block.findAll('button').map(button => button.text())).toEqual([
      'Deny',
      'Always allow tides.example',
      'Allow',
    ])

    await block.find('[data-action="always"]').trigger('click')
    expect(await decided).toBe('always')
    expect(wrapper.find('[data-approval]').exists()).toBe(false)
  })

  it('shows an address that can’t be spelled out as the model wrote it', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    askApproval(
      'm1',
      {
        id: 'c6',
        type: 'function',
        function: { name: 'read_web_page', arguments: '{"url":"https://tides.example/100%"}' },
      },
      undefined,
      'tides.example'
    )
    const wrapper = show()
    await nextTick()

    expect(wrapper.find('[data-approval]').text()).toContain('Read https://tides.example/100%')
  })

  it('names the site to always allow for a page to keep at an address the model made', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    askApproval(
      'm1',
      {
        id: 'c7',
        type: 'function',
        function: { name: 'save_web_page', arguments: '{"url":"https://tides.example/tables"}' },
      },
      undefined,
      'tides.example'
    )
    const wrapper = show()
    await nextTick()

    expect(wrapper.find('[data-approval] [data-action="always"]').text()).toBe(
      'Always allow tides.example'
    )
  })

  it('reads a page once on Allow, and not at all on Deny', async () => {
    const { askApproval } = await import('../../src/composables/useToolApprovals.js')
    const read = id =>
      askApproval(
        'm1',
        {
          id,
          type: 'function',
          function: { name: 'read_web_page', arguments: '{"url":"https://tides.example/tables"}' },
        },
        undefined,
        'tides.example'
      )
    const first = read('c8')
    const second = read('c9')
    const wrapper = show()
    await nextTick()
    expect(wrapper.findAll('[data-approval]')).toHaveLength(2)

    await wrapper.find('[data-approval] [data-action="allow"]').trigger('click')
    await wrapper.find('[data-approval] [data-action="deny"]').trigger('click')

    expect(await first).toBe('allow')
    expect(await second).toBe('deny')
  })
})

describe('ChatMessage with a change put to the writer', () => {
  /** A move the model proposed in a chat that asks first. */
  const move = {
    id: 'e1',
    documentId: 'd_chapter',
    path: 'Notes/Tide tables',
    tool: 'move_document',
    old: 'Notes/Tide tables',
    new: 'Manuscript/Part one/Tide tables',
    status: 'proposed',
  }

  /** The card of the first change put to the writer. */
  const card = wrapper => wrapper.find('pre.line-through').element.parentElement.parentElement

  it('shows a move as where the document was, struck through, over where it goes', () => {
    const wrapper = show({ metadata: { documentEdits: [move] } })

    expect(wrapper.text()).toContain('Moving')
    const lines = [...card(wrapper).querySelectorAll('pre')]
    expect(lines.map(line => line.textContent)).toEqual([
      'Notes/Tide tables',
      'Manuscript/Part one/Tide tables',
    ])
    expect(lines.map(line => line.classList.contains('line-through'))).toEqual([true, false])
  })

  it('accepts or rejects it from its card, by where it stands among the turn’s changes', async () => {
    const wrapper = show({
      metadata: {
        documentEdits: [
          // One that went straight in is the tool panel's to show.
          { ...move, id: 'e0', status: undefined },
          move,
        ],
      },
    })
    expect(wrapper.findAll('pre.line-through')).toHaveLength(1)
    const buttons = [...card(wrapper).querySelectorAll('button')]
    expect(buttons.map(button => button.textContent)).toEqual(['Reject', 'Accept'])

    buttons[1].click()
    buttons[0].click()

    expect(wrapper.emitted('accept')).toEqual([[1]])
    expect(wrapper.emitted('reject')).toEqual([[1]])
  })

  it('says how a move was decided in place of its buttons', () => {
    const wrapper = show({ metadata: { documentEdits: [{ ...move, status: 'rejected' }] } })

    expect(card(wrapper).querySelector('button')).toBeNull()
    expect(card(wrapper).textContent).toContain('rejected')
  })
})

describe('ChatMessage with an answer a tool showed the writer', () => {
  const explored = {
    metadata: {
      apiTrajectory: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'c1',
              type: 'function',
              function: { name: 'explore_documents', arguments: '{"path":"Notes"}' },
            },
          ],
        },
        {
          role: 'tool',
          tool_call_id: 'c1',
          content: '{"path":"Notes/","about":"The cast, one entry each."}',
          _shown: {
            title: 'Explored Notes/',
            icon: 'pi-compass',
            text: 'The cast, **one entry each**.',
            more: { title: 'Listing', text: 'Notes/Elara — 5 words\n  A knight.' },
          },
        },
      ],
    },
  }

  it('shows it open where the call was made, with the listing folded under it', async () => {
    const wrapper = show(explored)
    const block = wrapper.find('[data-shown]')

    expect(block.find('[data-shown-title]').text()).toBe('Explored Notes/')
    expect(block.find('[data-find-text]').html()).toContain('<strong>one entry each</strong>')
    expect(block.find('[data-shown-more]').attributes('style')).toContain('display: none')

    await block.find('[data-shown-toggle]').trigger('click')
    expect(block.find('[data-shown-more]').text()).toContain('Notes/Elara — 5 words')
  })

  it('shows nothing of the kind for a call that showed nothing', () => {
    const plain = structuredClone(explored)
    delete plain.metadata.apiTrajectory[1]._shown
    expect(show(plain).find('[data-shown]').exists()).toBe(false)
  })
})

describe('ChatMessage with a server’s answer to keep', () => {
  const linear = {
    id: 'mcp_linear',
    name: 'Linear',
    prefix: 'linear',
    url: 'https://mcp.linear.app/mcp',
    tools: [{ name: 'get_issue', exposed: 'linear__get_issue', inputSchema: {} }],
    prompts: [],
    profiles: [],
    allowed: [],
    created: 1,
    updated: 1,
  }

  /** A turn that called these tools and got these answers. */
  const called = calls => ({
    metadata: {
      apiTrajectory: calls.flatMap(([id, name, content]) => [
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id, type: 'function', function: { name, arguments: '{"id":"ENG-123"}' } }],
        },
        { role: 'tool', tool_call_id: id, content },
      ]),
    },
  })

  const rows = wrapper => wrapper.findAll('[data-saved-result]')

  afterEach(async () => {
    const { setServers } = await import('../../src/mcp/servers.js')
    setServers([])
    savedDocuments.open.mockClear()
  })

  it('offers to save a server’s answer, and not the app’s tools or a failure', async () => {
    const { setServers } = await import('../../src/mcp/servers.js')
    setServers([linear])

    const wrapper = show(
      called([
        ['c1', 'linear__get_issue', 'ENG-123: Auth rework'],
        ['c2', 'read_document', '{"content":"x"}'],
        ['c3', 'linear__get_issue', '{"error":"It needs you to sign in."}'],
      ])
    )

    expect(rows(wrapper)).toHaveLength(1)
    expect(rows(wrapper)[0].find('[data-action="save-to-project"]').exists()).toBe(true)
  })

  it('still offers it for a server since removed, by its tools’ prefix', () => {
    const wrapper = show(called([['c1', 'linear__get_issue', 'ENG-123: Auth rework']]))

    expect(rows(wrapper)).toHaveLength(1)
  })

  it('saves it from the dialog, then says where it went and opens it', async () => {
    const { setServers } = await import('../../src/mcp/servers.js')
    setServers([linear])
    const wrapper = show(called([['c1', 'linear__get_issue', 'ENG-123: Auth rework']]))

    await rows(wrapper)[0].find('[data-action="save-to-project"]').trigger('click')
    await nextTick()
    // The dialog is teleported to the page, outside the message.
    document.body.querySelector('[data-action="save-result"]').click()
    await flushPromises()

    expect(savedDocuments.createTextDocument).toHaveBeenCalled()
    expect(rows(wrapper)[0].text()).toContain('Saved as References/ENG-123')
    await rows(wrapper)[0].find('[data-action="open-saved"]').trigger('click')
    expect(savedDocuments.open).toHaveBeenCalledWith('d_saved')
  })
})

describe('ChatMessage with a command of its own', () => {
  const summary = (command, content = 'They reached the lighthouse.') =>
    show({
      content,
      reasoningContent: null,
      metadata: { command: { name: 'compact', ...command } },
    })

  it('shows no box over a summary asked with nothing to favour', () => {
    expect(summary({ input: '', keep: 2 }).find('[data-command-box]').exists()).toBe(false)
  })

  it('shows what a summary was told to favour', () => {
    const wrapper = summary({ input: 'Keep the names', keep: 2 })
    const box = wrapper.find('[data-command-box]')

    expect(box.text()).toContain('Keep the names')
    expect(box.classes()).toContain('callout')
    expect(box.attributes('data-callout')).toBe('command')
  })

  it('shows the box while the summary has not started', () => {
    const wrapper = summary({ input: '', pending: true }, '')

    expect(wrapper.find('[data-command-box]').findAll('.typing-dot')).toHaveLength(3)
  })
})

describe('ChatMessage with the tools its turn called', () => {
  /** A round that said something, called a tool, and what the tool said. */
  const round = (said, name, args, result, id = 'call_1') => [
    {
      role: 'assistant',
      content: said,
      tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
    },
    { role: 'tool', tool_call_id: id, content: result },
  ]

  const turn = (content, trajectory, extra = {}) =>
    show({ content, reasoningContent: null, metadata: { apiTrajectory: trajectory, ...extra } })

  it('shows what it said before its tools above them, and its answer under them', () => {
    const wrapper = turn('Let me look.\n\nThe keeper is in chapter two.', [
      ...round('Let me look.', 'search_documents', { query: 'keeper' }, '{"results":[]}'),
      { role: 'assistant', content: 'The keeper is in chapter two.' },
    ])

    const html = wrapper.html()
    const lead = wrapper.find('[data-lead]')
    expect(lead.text()).toBe('Let me look.')
    expect(html.indexOf('data-lead')).toBeLessThan(html.indexOf('tool call'))
    expect(html.indexOf('tool call')).toBeLessThan(html.indexOf('The keeper is in chapter two.'))
  })

  it("keeps every round's words before its calls together above them", () => {
    const wrapper = turn('Let me look.\n\nAnd the other one.\n\nBoth agree.', [
      ...round('Let me look.', 'search_documents', { query: 'a' }, '{}', 'call_1'),
      ...round('And the other one.', 'search_documents', { query: 'b' }, '{}', 'call_2'),
      { role: 'assistant', content: 'Both agree.' },
    ])

    expect(wrapper.find('[data-lead]').text()).toContain('And the other one.')
    expect(wrapper.find('[data-lead]').text()).not.toContain('Both agree.')
  })

  it('shows a message edited since whole, under the tools', () => {
    const wrapper = turn('Something else entirely.', [
      ...round('Let me look.', 'search_documents', { query: 'keeper' }, '{}'),
    ])

    expect(wrapper.find('[data-lead]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Something else entirely.')
  })

  it('marks a failed call before the block is opened, and the call in it', () => {
    const wrapper = turn('Done.', [
      ...round('', 'read_document', { path: 'Gone' }, '{"error":"No document at Gone"}', 'call_1'),
      ...round('', 'search_documents', { query: 'a' }, '{"results":[]}', 'call_2'),
    ])

    expect(wrapper.find('[data-failed-calls]').exists()).toBe(true)
    expect(wrapper.text()).toContain('1 failed')
    expect(wrapper.findAll('[data-failed]')).toHaveLength(1)
  })

  it('leaves the block unmarked when the model made the failed call again and got it done', () => {
    const wrapper = turn('Done.', [
      ...round('', 'edit_document', { path: 'Notes', old: 'a', new: 'a' }, '{"error":"Same"}'),
      ...round(
        '',
        'edit_document',
        { path: 'notes', old: 'a', new: 'b' },
        '{"success":true}',
        'c2'
      ),
    ])

    expect(wrapper.find('[data-failed-calls]').exists()).toBe(false)
    expect(wrapper.findAll('[data-failed]')).toHaveLength(1)
  })

  it('marks a failed call when what came after was on another document', () => {
    const wrapper = turn('Done.', [
      ...round('', 'edit_document', { path: 'Notes', old: 'a', new: 'b' }, '{"error":"No"}'),
      ...round('', 'edit_document', { path: 'Plan', old: 'a', new: 'b' }, '{"success":true}', 'c2'),
    ])

    expect(wrapper.find('[data-failed-calls]').exists()).toBe(true)
  })

  it('marks no failed call while the turn runs', () => {
    const wrapper = show(
      {
        content: '',
        metadata: {
          apiTrajectory: round('', 'read_document', { path: 'Gone' }, '{"error":"No document"}'),
        },
      },
      'thinking'
    )

    expect(wrapper.text()).toContain('1 tool call')
    expect(wrapper.find('[data-failed-calls]').exists()).toBe(false)
  })

  it('shows a run of Python as its code and what it printed, not as JSON', () => {
    const code = 'for gap in range(2):\n    print(gap)'
    const wrapper = turn('Done.', [
      ...round('', 'run_python', { code }, JSON.stringify({ stdout: '0\n1\n', value: '2' })),
    ])

    expect(wrapper.find('[data-python-code]').text()).toBe(code)
    expect(wrapper.text()).not.toContain('code: ')
    expect(wrapper.find('pre:not([data-python-code])').text()).toBe('0\n1\n2')
  })

  it('shows a run of a script by its path, and what it printed', () => {
    const wrapper = turn('Done.', [
      ...round('', 'run_python', { file: 'Sims/d20.py' }, JSON.stringify({ stdout: '0.5\n' })),
    ])

    expect(wrapper.find('[data-python-code]').exists()).toBe(false)
    expect(wrapper.text()).toContain('file: "Sims/d20.py"')
    expect(wrapper.find('[data-python-output]').text()).toBe('0.5')
    expect(wrapper.find('[data-python-output]').classes()).toContain('whitespace-pre')
  })

  it('marks nothing when every call answered', () => {
    const wrapper = turn('Done.', [
      ...round('', 'search_documents', { query: 'a' }, '{"results":[]}'),
    ])

    expect(wrapper.find('[data-failed-calls]').exists()).toBe(false)
  })

  it('opens the document a call wrote from its row', async () => {
    savedDocuments.open.mockClear()
    const wrapper = turn(
      'Written.',
      round(
        '',
        'create_document',
        { path: 'Manuscript/Chapter 2', content: 'It rained.' },
        '{"success":true}'
      ),
      {
        documentEdits: [
          {
            id: 'e1',
            documentId: 'd_chapter',
            path: 'Manuscript/Chapter 2',
            tool: 'create_document',
            old: '',
            new: 'It rained.',
          },
        ],
      }
    )

    const link = wrapper.find('[data-action="open-written"]')
    expect(link.text()).toBe('Manuscript/Chapter 2')
    await link.trigger('click')
    expect(savedDocuments.open).toHaveBeenCalledWith('d_chapter')
  })

  it('offers nothing to open for a document that is gone', () => {
    const wrapper = turn(
      'Written.',
      round('', 'create_document', { path: 'Notes' }, '{"success":true}'),
      {
        documentEdits: [
          {
            id: 'e1',
            documentId: 'd_deleted',
            path: 'Notes',
            tool: 'create_document',
            old: '',
            new: '',
          },
        ],
      }
    )

    expect(wrapper.find('[data-action="open-written"]').exists()).toBe(false)
  })
})
