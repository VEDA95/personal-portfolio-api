/**
 * Converts Directus Editor.js documents into Payload Lexical rich text JSON.
 *
 * Supported Editor.js blocks: header, paragraph, quote, nestedlist (and list), code, image.
 * Inline HTML inside text (<b>, <strong>, <i>, <em>, <u>, <s>, <code>, <a>, <br>) becomes
 * Lexical text format bits, link nodes, and linebreaks.
 */
import { Parser } from 'htmlparser2'

// ---------------------------------------------------------------------------
// Editor.js input types
// ---------------------------------------------------------------------------

export interface EditorJsListItem {
  content: string
  items?: EditorJsListItem[]
}

export interface EditorJsBlock {
  id?: string
  type: string
  data: {
    text?: string
    level?: number
    alignment?: string
    style?: string
    items?: Array<EditorJsListItem | string>
    code?: string
    caption?: string
    file?: { fileId?: string; url?: string }
  }
  tunes?: { alignment?: { alignment?: string } }
}

export interface EditorJsDocument {
  time?: number
  blocks: EditorJsBlock[]
  version?: string
}

// ---------------------------------------------------------------------------
// Lexical output types (structural subset of Payload's SerializedEditorState)
// ---------------------------------------------------------------------------

type ElementFormat = '' | 'left' | 'center' | 'right' | 'justify'

interface BaseElement {
  type: string
  version: number
  format: ElementFormat
  indent: number
  direction: 'ltr' | null
  children: LexicalNode[]
  [key: string]: unknown
}

interface TextNode {
  type: 'text'
  version: 1
  text: string
  format: number
  detail: 0
  mode: 'normal'
  style: ''
  [key: string]: unknown
}

type LexicalNode = BaseElement | TextNode | { type: string; version: number; [key: string]: unknown }

export interface LexicalDocument {
  root: BaseElement & { type: 'root' }
  [key: string]: unknown
}

// Lexical text format bit flags
const FORMAT = { bold: 1, italic: 2, strikethrough: 4, underline: 8, code: 16 } as const

const TAG_FORMAT: Record<string, number> = {
  b: FORMAT.bold,
  strong: FORMAT.bold,
  i: FORMAT.italic,
  em: FORMAT.italic,
  u: FORMAT.underline,
  s: FORMAT.strikethrough,
  strike: FORMAT.strikethrough,
  del: FORMAT.strikethrough,
  code: FORMAT.code,
}

const element = (type: string, children: LexicalNode[], extra: Record<string, unknown> = {}, format: ElementFormat = ''): BaseElement => ({
  type,
  version: 1,
  format,
  indent: 0,
  direction: 'ltr',
  children,
  ...extra,
})

const text = (value: string, format = 0): TextNode => ({
  type: 'text',
  version: 1,
  text: value,
  format,
  detail: 0,
  mode: 'normal',
  style: '',
})

function alignmentOf(block: EditorJsBlock): ElementFormat {
  const value = block.tunes?.alignment?.alignment ?? block.data.alignment
  return value === 'center' || value === 'right' || value === 'justify' ? value : ''
}

/** Parses inline Editor.js HTML into Lexical inline nodes. */
export function inlineHtmlToLexical(html: string | undefined): LexicalNode[] {
  if (!html) return []

  const root: LexicalNode[] = []
  // Stack of open containers: top-level or a link node's children
  const containers: LexicalNode[][] = [root]
  const formatStack: number[] = [0]
  const tagStack: string[] = []

  const current = () => containers[containers.length - 1]
  const currentFormat = () => formatStack[formatStack.length - 1]

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        tagStack.push(name)
        if (name === 'br') {
          current().push({ type: 'linebreak', version: 1 })
          return
        }
        if (name === 'a') {
          const link = element('link', [], {
            version: 3,
            fields: {
              linkType: 'custom',
              url: attributes.href ?? '',
              newTab: attributes.target === '_blank',
            },
          })
          current().push(link)
          containers.push(link.children)
          formatStack.push(currentFormat())
          return
        }
        formatStack.push(currentFormat() | (TAG_FORMAT[name] ?? 0))
      },
      ontext(data) {
        if (!data) return
        const nodes = current()
        const last = nodes[nodes.length - 1] as TextNode | undefined
        if (last?.type === 'text' && last.format === currentFormat()) {
          last.text += data
        } else {
          nodes.push(text(data, currentFormat()))
        }
      },
      onclosetag(name) {
        tagStack.pop()
        if (name === 'br') return
        if (name === 'a') containers.pop()
        formatStack.pop()
      },
    },
    { decodeEntities: true },
  )
  parser.write(html.replace(/&nbsp;/g, ' '))
  parser.end()

  return root
}

function listItemContent(item: EditorJsListItem | string): EditorJsListItem {
  return typeof item === 'string' ? { content: item } : item
}

function buildList(items: Array<EditorJsListItem | string>, ordered: boolean, indent = 0): BaseElement {
  const children: LexicalNode[] = []
  let value = 1
  for (const raw of items) {
    const item = listItemContent(raw)
    children.push({ ...element('listitem', inlineHtmlToLexical(item.content), { value }), indent })
    value += 1
    if (item.items?.length) {
      // Lexical nests lists inside a dedicated list item.
      children.push({
        ...element('listitem', [buildList(item.items, ordered, indent + 1)], { value }),
        indent,
      })
    }
  }
  return {
    ...element('list', children, {
      listType: ordered ? 'number' : 'bullet',
      tag: ordered ? 'ol' : 'ul',
      start: 1,
    }),
    indent,
  }
}

export interface ConvertOptions {
  /** Directus file ID -> Payload media ID. Image blocks without a mapping are dropped (with a warning). */
  mediaIdFor: (directusFileId: string) => string | undefined
  warn?: (message: string) => void
}

export function editorJsToLexical(doc: EditorJsDocument | null | undefined, options: ConvertOptions): LexicalDocument | null {
  if (!doc?.blocks?.length) return null
  const warn = options.warn ?? ((message: string) => console.warn(message))
  const children: LexicalNode[] = []

  for (const block of doc.blocks) {
    const format = alignmentOf(block)
    switch (block.type) {
      case 'header': {
        const level = Math.min(Math.max(block.data.level ?? 2, 1), 6)
        children.push(element('heading', inlineHtmlToLexical(block.data.text), { tag: `h${level}` }, format))
        break
      }
      case 'paragraph':
        children.push(
          element('paragraph', inlineHtmlToLexical(block.data.text), { textFormat: 0, textStyle: '' }, format),
        )
        break
      case 'quote':
        children.push(element('quote', inlineHtmlToLexical(block.data.text), {}, format))
        break
      case 'list':
      case 'nestedlist':
        children.push(buildList(block.data.items ?? [], block.data.style === 'ordered'))
        break
      case 'code':
        children.push({
          type: 'block',
          version: 2,
          format: '',
          fields: {
            id: block.id ?? Math.random().toString(36).slice(2, 12),
            blockName: '',
            blockType: 'Code',
            language: 'plaintext',
            code: block.data.code ?? '',
          },
        })
        break
      case 'image': {
        const fileId = block.data.file?.fileId ?? block.data.file?.url?.split('/').pop()
        const mediaId = fileId ? options.mediaIdFor(fileId) : undefined
        if (!mediaId) {
          warn(`[editorjs] Skipping image block ${block.id ?? ''}: no media for Directus file ${fileId}`)
          break
        }
        children.push({
          type: 'upload',
          version: 3,
          format: '',
          relationTo: 'media',
          value: mediaId,
          fields: null,
        })
        break
      }
      default:
        warn(`[editorjs] Unsupported block type "${block.type}" (${block.id ?? ''}); converting its text to a paragraph.`)
        if (block.data.text) children.push(element('paragraph', inlineHtmlToLexical(block.data.text)))
    }
  }

  return { root: { ...element('root', children), type: 'root' } }
}

/** Directus file IDs referenced by image blocks inside an Editor.js document. */
export function imageFileIds(doc: EditorJsDocument | null | undefined): string[] {
  if (!doc?.blocks) return []
  return doc.blocks
    .filter((block) => block.type === 'image')
    .map((block) => block.data.file?.fileId ?? block.data.file?.url?.split('/').pop())
    .filter((id): id is string => Boolean(id))
}
