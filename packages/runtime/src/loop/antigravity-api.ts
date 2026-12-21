import { randomUUID } from 'node:crypto'
import type { FinishReason, GenerateContentResponsePromptFeedback, Part } from '@google/genai'
import type { AssistantMessage, JsonObject, Model, ProviderStreams, SimpleStreamOptions, StreamOptions, TextContent, ThinkingContent, ToolCall, TranscriptContext } from '@earendil-works/pi-ai'
import { calculateCost, clampThinkingLevel } from '@earendil-works/pi-ai/models'
import {
  convertMessages,
  convertTools,
  formatGooglePromptBlockError,
  getDisabledGoogleThinkingConfig,
  getGoogleBudget,
  isThinkingPart,
  mapStopReason,
  resolveGoogleFunctionCallingMode,
  resolveGoogleThinkingLevel,
  retainThoughtSignature,
  supportsGoogleStrictToolSampling,
  toGoogleThinkingLevel,
  usesGoogleThinkingLevel,
} from '@earendil-works/pi-ai/api/google-shared'
import { buildBaseOptions } from '@earendil-works/pi-ai/api/simple-options'
import { formatProviderError, normalizeProviderError } from '@earendil-works/pi-ai/utils/error-body'
import { AssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream'
import { sanitizeSurrogates } from '@earendil-works/pi-ai/utils/sanitize-unicode'
import { SseDecoder } from '@earendil-works/pi-ai/utils/sse'
import { getSystemMessageText } from '@earendil-works/pi-ai/utils/text'
import { collapseSystemMessages, getCurrentTools, getInitialSystemMessage } from '@earendil-works/pi-ai/utils/transcript'

type ThinkingChoice = { enabled: boolean; level?: string; budgetTokens?: number }
type AntigravityOptions = StreamOptions & { thinking?: ThinkingChoice; toolChoice?: string }

type ChunkResponse = {
  responseId?: string
  promptFeedback?: GenerateContentResponsePromptFeedback
  candidates?: Array<{
    content?: { parts?: Part[] }
    finishReason?: FinishReason
  }>
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    cachedContentTokenCount?: number
    thoughtsTokenCount?: number
    totalTokenCount?: number
  }
}

type SseEnvelope = { response?: ChunkResponse } & ChunkResponse

let toolCallCounter = 0

export function antigravityApi({ token, fetch: fetchImpl = globalThis.fetch }: { token: string; fetch?: typeof globalThis.fetch }): ProviderStreams {
  const stream = (model: Model<string>, context: TranscriptContext, options?: AntigravityOptions): AssistantMessageEventStream => {
    const out = new AssistantMessageEventStream()
    const normalized = collapseSystemMessages(context)
    void runStream({ model, context: normalized, options, token, fetchImpl, out })
    return out
  }

  const streamSimple = (model: Model<string>, context: TranscriptContext, options?: SimpleStreamOptions): AssistantMessageEventStream => {
    const base = { ...buildBaseOptions(model, context, options, options?.apiKey ?? token), toolChoice: options?.toolChoice }
    if (!options?.reasoning) return stream(model, context, { ...base, thinking: { enabled: false } })
    const clamped = clampThinkingLevel(model, options.reasoning)
    if (clamped === 'off') return stream(model, context, { ...base, thinking: { enabled: false } })
    const googleModel = model as unknown as Model<'google-generative-ai'>
    const resolved = resolveGoogleThinkingLevel(googleModel, clamped)
    if (usesGoogleThinkingLevel(googleModel)) {
      return stream(model, context, { ...base, thinking: { enabled: true, level: toGoogleThinkingLevel(resolved) } })
    }
    return stream(model, context, { ...base, thinking: { enabled: true, budgetTokens: getGoogleBudget(googleModel, resolved, options.thinkingBudgets) } })
  }

  return { stream: stream as ProviderStreams['stream'], streamSimple: streamSimple as ProviderStreams['streamSimple'] }
}

async function runStream({ model, context, options, token, fetchImpl, out }: {
  model: Model<string>
  context: TranscriptContext
  options?: AntigravityOptions
  token: string
  fetchImpl: typeof globalThis.fetch
  out: AssistantMessageEventStream
}): Promise<void> {
  const output: AssistantMessage = {
    role: 'assistant',
    content: [],
    api: 'google-antigravity',
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp: Date.now(),
  }
  let finished = false
  try {
    if (options?.signal?.aborted) throw new Error('Request was aborted')
    let payload: unknown = buildEnvelope({ model, context, options })
    const next = await options?.onPayload?.(payload, model)
    if (next !== undefined) payload = next
    const url = `${model.baseUrl.replace(/\/$/, '')}/v1internal:streamGenerateContent?alt=sse`
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        authorization: `Agent ${token}`,
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal: options?.signal,
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(detail ? `Antigravity HTTP ${response.status}: ${detail}` : `Antigravity HTTP ${response.status}`)
    }
    if (!response.body) throw new Error('Antigravity returned an empty stream.')
    out.push({ type: 'start', partial: output })
    let currentBlock: TextContent | ThinkingContent | null = null
    let chunks = 0
    let blockError: string | undefined
    const blocks = output.content
    const blockIndex = () => blocks.length - 1
    const closeBlock = () => {
      if (!currentBlock) return
      if (currentBlock.type === 'text') out.push({ type: 'text_end', contentIndex: blockIndex(), content: currentBlock.text, partial: output })
      else out.push({ type: 'thinking_end', contentIndex: blockIndex(), content: currentBlock.thinking, partial: output })
      currentBlock = null
    }
    const handleChunk = (chunk: ChunkResponse) => {
      chunks++
      if (chunk.promptFeedback?.blockReason) blockError ??= formatGooglePromptBlockError('Antigravity', chunk.promptFeedback)
      output.responseId ||= chunk.responseId
      const candidate = chunk.candidates?.[0]
      for (const part of candidate?.content?.parts ?? []) {
        if (part.text !== undefined) {
          const thinking = isThinkingPart(part)
          if (!currentBlock || (thinking && currentBlock.type !== 'thinking') || (!thinking && currentBlock.type !== 'text')) {
            closeBlock()
            if (thinking) {
              currentBlock = { type: 'thinking', thinking: '', thinkingSignature: undefined }
              blocks.push(currentBlock)
              out.push({ type: 'thinking_start', contentIndex: blockIndex(), partial: output })
            } else {
              currentBlock = { type: 'text', text: '' }
              blocks.push(currentBlock)
              out.push({ type: 'text_start', contentIndex: blockIndex(), partial: output })
            }
          }
          if (currentBlock.type === 'thinking') {
            currentBlock.thinking += part.text
            currentBlock.thinkingSignature = retainThoughtSignature(currentBlock.thinkingSignature, part.thoughtSignature)
            out.push({ type: 'thinking_delta', contentIndex: blockIndex(), delta: part.text, partial: output })
          } else {
            currentBlock.text += part.text
            currentBlock.textSignature = retainThoughtSignature(currentBlock.textSignature, part.thoughtSignature)
            out.push({ type: 'text_delta', contentIndex: blockIndex(), delta: part.text, partial: output })
          }
        }
        if (part.functionCall) {
          closeBlock()
          const provided = part.functionCall.id
          const duplicate = !provided || blocks.some((block) => block.type === 'toolCall' && block.id === provided)
          const callId = duplicate ? `${part.functionCall.name}_${Date.now()}_${++toolCallCounter}` : provided
          const toolCall: ToolCall = {
            type: 'toolCall',
            id: callId,
            name: part.functionCall.name || '',
            arguments: (part.functionCall.args ?? {}) as JsonObject,
            ...(part.thoughtSignature && { thoughtSignature: part.thoughtSignature }),
          }
          blocks.push(toolCall)
          out.push({ type: 'toolcall_start', contentIndex: blockIndex(), partial: output })
          out.push({ type: 'toolcall_delta', contentIndex: blockIndex(), delta: JSON.stringify(toolCall.arguments), partial: output })
          out.push({ type: 'toolcall_end', contentIndex: blockIndex(), toolCall, partial: output })
        }
      }
      if (candidate?.finishReason) {
        finished = true
        output.stopReason = mapStopReason(candidate.finishReason)
        if (blocks.some((block) => block.type === 'toolCall') && output.stopReason === 'stop') output.stopReason = 'toolUse'
      }
      if (chunk.usageMetadata) {
        const u = chunk.usageMetadata
        output.usage = {
          input: (u.promptTokenCount ?? 0) - (u.cachedContentTokenCount ?? 0),
          output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
          cacheRead: u.cachedContentTokenCount ?? 0,
          cacheWrite: 0,
          reasoning: u.thoughtsTokenCount ?? 0,
          totalTokens: u.totalTokenCount ?? 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        }
        calculateCost(model, output.usage)
      }
    }
    const decoder = new SseDecoder()
    for await (const rawChunk of response.body) {
      for (const event of decoder.push(rawChunk instanceof Uint8Array ? rawChunk : new Uint8Array(rawChunk))) {
        const parsed = parseSseData(event.data)
        if (parsed) handleChunk(parsed)
      }
    }
    for (const event of decoder.end()) {
      const parsed = parseSseData(event.data)
      if (parsed) handleChunk(parsed)
    }
    closeBlock()
    if (options?.signal?.aborted) throw new Error('Request was aborted')
    if (!finished) {
      if (blockError) throw new Error(blockError)
      throw new Error(`Antigravity stream ended without a finish reason after ${chunks} chunks.`)
    }
    if (output.stopReason === 'aborted' || output.stopReason === 'error' || output.stopReason === 'pending') throw new Error('Antigravity stopped with an error.')
    out.push({ type: 'done', reason: output.stopReason, message: output })
    out.end()
  } catch (error: unknown) {
    output.stopReason = options?.signal?.aborted ? 'aborted' : 'error'
    output.errorMessage = formatProviderError(normalizeProviderError(error))
    out.push({ type: 'error', reason: output.stopReason, error: output })
    out.end()
  }
}

export function buildEnvelope({ model, context, options = {} }: { model: Model<string>; context: TranscriptContext; options?: AntigravityOptions }): Record<string, unknown> {
  const googleModel = model as unknown as Model<'google-generative-ai'>
  const contents = convertMessages(googleModel, context)
  const initialSystem = getInitialSystemMessage(context.messages)
  const currentTools = getCurrentTools(context.messages)
  const isClaude = model.id.toLowerCase().includes('claude')
  const strict = !isClaude && supportsGoogleStrictToolSampling(googleModel)
  const generationConfig: Record<string, unknown> = {}
  if (options.temperature !== undefined) generationConfig.temperature = options.temperature
  if (options.maxTokens !== undefined) generationConfig.maxOutputTokens = options.maxTokens
  if (options.thinking?.enabled && model.reasoning) {
    const thinkingConfig: Record<string, unknown> = { includeThoughts: true }
    if (options.thinking.level !== undefined) thinkingConfig.thinkingLevel = options.thinking.level
    else if (options.thinking.budgetTokens !== undefined) thinkingConfig.thinkingBudget = options.thinking.budgetTokens
    generationConfig.thinkingConfig = thinkingConfig
  } else if (model.reasoning && options.thinking && !options.thinking.enabled) {
    generationConfig.thinkingConfig = getDisabledGoogleThinkingConfig(googleModel)
  }
  const systemText = initialSystem ? sanitizeSurrogates(getSystemMessageText(initialSystem)) : ''
  const request: Record<string, unknown> = { contents }
  if (Object.keys(generationConfig).length) request.generationConfig = generationConfig
  if (systemText) request.systemInstruction = { role: 'user', parts: [{ text: systemText }] }
  if (currentTools.length) {
    const tools = convertTools(currentTools, isClaude, strict)
    if (tools) request.tools = tools
    const mode = resolveGoogleFunctionCallingMode(currentTools, options.toolChoice, strict)
    if (mode !== undefined) request.toolConfig = { functionCallingConfig: { mode } }
  }
  return {
    model: model.id,
    userAgent: 'antigravity',
    requestType: 'agent',
    requestId: `agent-${randomUUID()}`,
    request,
  }
}

function parseSseData(data: string): ChunkResponse | undefined {
  const trimmed = data.trim()
  if (!trimmed || trimmed === '[DONE]') return undefined
  let parsed: SseEnvelope
  try { parsed = JSON.parse(trimmed) as SseEnvelope } catch { return undefined }
  return parsed.response ?? parsed
}
