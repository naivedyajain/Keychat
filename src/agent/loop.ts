import type {
  ChatToggles,
  Citation,
  ContentBlock,
  EmbeddingProviderId,
  LLMProviderId,
  NeutralMessage,
  NormalizedError,
  ToolStepRecord,
} from '../types';
import { getProviderAdapter } from '../providers';
import { normalizeNetworkError } from '../utils/errors';
import { buildSystemPrompt } from './systemPrompt';
import {
  executeLocalTool,
  formatToolActivityLabel,
  getEnabledToolSpecs,
} from './tools';

const MAX_TOOL_ROUNDS = 6;

export interface AgentLoopParams {
  providerId: LLMProviderId;
  modelId: string;
  apiKey: string;
  history: NeutralMessage[];
  toggles: ChatToggles;
  supportsTools: boolean;
  embeddingProvider?: EmbeddingProviderId;
  serverGeminiAvailable?: boolean;
  docFilter?: string[];
  signal: AbortSignal;
  onTextUpdate: (fullText: string) => void;
  onToolStepsUpdate: (steps: ToolStepRecord[]) => void;
  onCitationsUpdate: (citations: Citation[]) => void;
  onUsageUpdate: (usage: { in: number; out: number }) => void;
  onGmailExpired?: () => void;
}

export interface AgentLoopResult {
  text: string;
  toolSteps: ToolStepRecord[];
  citations: Citation[];
  toolsUsed: Array<'web' | 'docs' | 'gmail'>;
  usage?: { in: number; out: number };
  error?: NormalizedError;
}

function dedupeCitations(existing: Citation[], incoming: Citation[]): Citation[] {
  const seen = new Set(
    existing.map((c) =>
      c.type === 'web'
        ? `web:${c.url}`
        : c.type === 'document'
        ? `doc:${c.docId}:${c.page}`
        : `gmail:${c.messageId}`
    )
  );
  const next = [...existing];
  for (const c of incoming) {
    const key =
      c.type === 'web'
        ? `web:${c.url}`
        : c.type === 'document'
        ? `doc:${c.docId}:${c.page}`
        : `gmail:${c.messageId}`;
    if (!seen.has(key)) {
      seen.add(key);
      next.push(c);
    }
  }
  return next;
}

export async function runAgentLoop(params: AgentLoopParams): Promise<AgentLoopResult> {
  const adapter = getProviderAdapter(params.providerId);
  const effectiveToggles: ChatToggles = params.supportsTools
    ? params.toggles
    : { web: false, docs: false, gmail: false };
  const tools = getEnabledToolSpecs(effectiveToggles);
  const system = buildSystemPrompt(effectiveToggles);

  const workingMessages: NeutralMessage[] = [...params.history];
  const toolSteps: ToolStepRecord[] = [];
  let citations: Citation[] = [];
  const toolsUsedSet = new Set<'web' | 'docs' | 'gmail'>();
  let totalIn = 0;
  let totalOut = 0;
  let hasUsage = false;
  let finalText = '';

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    if (params.signal.aborted) break;

    const roundTools = round < MAX_TOOL_ROUNDS ? tools : [];
    let roundText = '';
    const roundToolCalls: Array<{
      id: string;
      name: string;
      input: Record<string, unknown>;
    }> = [];
    let roundIn = 0;
    let roundOut = 0;
    let roundError: NormalizedError | undefined;

    for await (const evt of adapter.stream({
      key: params.apiKey,
      model: params.modelId,
      system,
      messages: workingMessages,
      tools: roundTools.length > 0 ? roundTools : undefined,
      signal: params.signal,
    })) {
      if (params.signal.aborted) break;

      if (evt.type === 'text_delta') {
        roundText += evt.text;
        params.onTextUpdate(roundText);
      } else if (evt.type === 'tool_call') {
        roundToolCalls.push({
          id: evt.id,
          name: evt.name,
          input: evt.input,
        });
      } else if (evt.type === 'usage') {
        if (evt.inputTokens != null) {
          roundIn = evt.inputTokens;
          hasUsage = true;
        }
        if (evt.outputTokens != null) {
          roundOut = evt.outputTokens;
          hasUsage = true;
        }
        params.onUsageUpdate({ in: totalIn + roundIn, out: totalOut + roundOut });
      } else if (evt.type === 'error') {
        roundError = evt.error;
        break;
      }
    }

    totalIn += roundIn;
    totalOut += roundOut;
    if (hasUsage) {
      params.onUsageUpdate({ in: totalIn, out: totalOut });
    }

    if (roundError) {
      return {
        text: roundText || finalText,
        toolSteps,
        citations,
        toolsUsed: Array.from(toolsUsedSet),
        usage: hasUsage ? { in: totalIn, out: totalOut } : undefined,
        error: roundError,
      };
    }

    if (params.signal.aborted) {
      finalText = roundText || finalText;
      break;
    }

    if (roundToolCalls.length === 0 || round >= MAX_TOOL_ROUNDS) {
      finalText = roundText;
      break;
    }

    // Record assistant tool_use turn in working history
    const assistantBlocks: ContentBlock[] = [];
    if (roundText.trim()) {
      assistantBlocks.push({ type: 'text', text: roundText });
    }
    for (const tc of roundToolCalls) {
      assistantBlocks.push({
        type: 'tool_use',
        id: tc.id,
        name: tc.name,
        input: tc.input,
      });
    }
    workingMessages.push({ role: 'assistant', content: assistantBlocks });

    // Execute each requested tool locally
    const toolResultBlocks: ContentBlock[] = [];
    for (const tc of roundToolCalls) {
      if (params.signal.aborted) break;

      const typedName = tc.name as ToolStepRecord['toolName'];
      const step: ToolStepRecord = {
        id: tc.id,
        toolName: typedName,
        label: formatToolActivityLabel(typedName, tc.input),
        input: tc.input,
        status: 'running',
        startedAt: Date.now(),
      };
      toolSteps.push(step);
      params.onToolStepsUpdate([...toolSteps]);

      try {
        const res = await executeLocalTool(tc.name, tc.input, {
          embeddingProvider: params.embeddingProvider,
          serverGeminiAvailable: params.serverGeminiAvailable,
          docFilter: params.docFilter,
          signal: params.signal,
          onGmailExpired: params.onGmailExpired,
        });

        toolsUsedSet.add(res.sourceKind);
        step.status = res.isError ? 'error' : 'done';
        step.summary = res.summary;
        step.resultPreview = res.preview;
        step.citations = res.citations;
        step.finishedAt = Date.now();

        if (res.citations.length > 0) {
          citations = dedupeCitations(citations, res.citations);
          params.onCitationsUpdate(citations);
        }

        toolResultBlocks.push({
          type: 'tool_result',
          toolUseId: tc.id,
          name: tc.name,
          content: res.content,
          isError: res.isError,
        });
      } catch (err) {
        const norm = normalizeNetworkError(err);
        step.status = 'error';
        step.summary = norm.message;
        step.finishedAt = Date.now();
        toolResultBlocks.push({
          type: 'tool_result',
          toolUseId: tc.id,
          name: tc.name,
          content: `Tool execution failed: ${norm.message}`,
          isError: true,
        });
      }

      params.onToolStepsUpdate([...toolSteps]);
    }

    workingMessages.push({ role: 'tool', content: toolResultBlocks });
    // Clear intermediate preamble before streaming the next round's final answer
    params.onTextUpdate('');
  }

  return {
    text: finalText,
    toolSteps,
    citations,
    toolsUsed: Array.from(toolsUsedSet),
    usage: hasUsage ? { in: totalIn, out: totalOut } : undefined,
  };
}
