import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadListPrimitive,
  ThreadPrimitive,
  useAuiState,
} from '@assistant-ui/react'
import { MarkdownTextPrimitive } from '@assistant-ui/react-markdown'
import { ArrowDown, ArrowUp, Check, Copy, RotateCcw, Square } from 'lucide-react'
import { useEffect, useRef } from 'react'
import remarkGfm from 'remark-gfm'
import { MAX_QUESTION_CHARS } from './chat-api'

const SUGGESTIONS = [
  'What are you working on at the moment?',
  'How much experience do you have with AWS?',
  'What did you do at Atlassian?',
  'Have you led engineering teams?',
]

const column = 'mx-auto w-full max-w-2xl px-5'

/** A conversation set like a printed interview: questions as headings, answers as text. */
export function Interview() {
  const started = useAuiState((state) => !state.thread.isEmpty)

  return (
    <ThreadPrimitive.Root asChild>
      <main className="flex min-h-0 flex-1 flex-col lg:h-dvh">
        {/* Without this, small screens open at the bottom of the welcome text. */}
        <ThreadPrimitive.Viewport
          autoScroll={started}
          scrollToBottomOnInitialize={false}
          scrollToBottomOnThreadSwitch={false}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <AuiIf condition={(state) => state.thread.isEmpty}>
            <Welcome />
          </AuiIf>
          <div className={`${column} space-y-10 pt-8 pb-10 empty:hidden lg:pt-14`}>
            <ThreadPrimitive.Messages components={{ UserMessage: Question, AssistantMessage: Answer }} />
          </div>
        </ThreadPrimitive.Viewport>
        <Composer />
      </main>
    </ThreadPrimitive.Root>
  )
}

function Welcome() {
  const root = useRef<HTMLDivElement>(null)

  // After "Start over", the page would otherwise stay scrolled to the end.
  useEffect(() => {
    const frame = requestAnimationFrame(() => root.current?.parentElement?.scrollTo({ top: 0, behavior: 'instant' }))
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div ref={root} className={`${column} pt-8 lg:pt-[16dvh]`}>
      <h2 className="font-display text-3xl leading-tight font-bold tracking-tight text-balance lg:text-5xl">
        Interview me
      </h2>
      <p className="mt-3 max-w-prose text-lg text-muted">
        Ask about my experience, projects or how I work. An AI answers for me, using my résumé and what I’ve written.
      </p>
      <ul className="mt-8 border-t border-line">
        {SUGGESTIONS.map((prompt) => (
          <li key={prompt} className="border-b border-line">
            <ThreadPrimitive.Suggestion
              prompt={prompt}
              send
              className="w-full py-3.5 text-left font-display text-lg font-semibold hover:text-accent"
            >
              {prompt}
            </ThreadPrimitive.Suggestion>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Question() {
  return (
    <MessagePrimitive.Root className="border-t-2 border-accent pt-3">
      <h2 className="font-display text-xl leading-snug font-bold tracking-tight text-pretty wrap-anywhere whitespace-pre-wrap lg:text-2xl">
        <MessagePrimitive.Parts />
      </h2>
    </MessagePrimitive.Root>
  )
}

function Answer() {
  const waiting = useAuiState((state) => state.message.status?.type === 'running' && state.message.content.length === 0)
  const cutOff = useAuiState(
    (state) => state.message.status?.type === 'incomplete' && state.message.status.reason === 'length',
  )

  return (
    <MessagePrimitive.Root className="-mt-6 wrap-anywhere">
      {waiting && <p className="animate-pulse text-muted motion-reduce:animate-none">Thinking…</p>}
      <MessagePrimitive.Parts components={{ Text: AnswerText }} />
      {cutOff && <p className="mt-3 text-muted">This answer was cut short. Try a narrower question.</p>}
      <MessagePrimitive.Error>
        <ErrorPrimitive.Root className="mt-3 border-l-4 border-accent py-1 pl-4">
          <ErrorPrimitive.Message />
        </ErrorPrimitive.Root>
      </MessagePrimitive.Error>
      <ActionBarPrimitive.Root hideWhenRunning className="mt-3 flex gap-5 text-sm text-muted">
        <ActionBarPrimitive.Copy className="group flex items-center gap-1.5 py-1 hover:text-ink disabled:hidden">
          <Copy aria-hidden className="size-3.5 group-data-copied:hidden" />
          <Check aria-hidden className="hidden size-3.5 group-data-copied:block" />
          <span className="group-data-copied:hidden">Copy</span>
          <span className="hidden group-data-copied:inline">Copied</span>
        </ActionBarPrimitive.Copy>
        <AuiIf condition={(state) => state.message.isLast}>
          <ActionBarPrimitive.Reload className="flex items-center gap-1.5 py-1 hover:text-ink">
            <RotateCcw aria-hidden className="size-3.5" />
            Ask again
          </ActionBarPrimitive.Reload>
        </AuiIf>
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  )
}

function AnswerText() {
  return (
    <MarkdownTextPrimitive
      remarkPlugins={[remarkGfm]}
      className="answer"
      components={{
        a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
        // Images in an answer would load from wherever the model was told to point.
        img: () => null,
      }}
    />
  )
}

function Composer() {
  const length = useAuiState((state) => state.composer.text.length)
  const left = MAX_QUESTION_CHARS - length

  return (
    <div className={`${column} relative pb-4`}>
      <AuiIf condition={(state) => !state.thread.isEmpty}>
        <ThreadPrimitive.ScrollToBottom className="absolute -top-12 right-5 grid size-9 place-items-center rounded-full border border-line bg-page shadow-sm disabled:hidden">
          <ArrowDown aria-hidden className="size-4" />
          <span className="sr-only">Go to the latest answer</span>
        </ThreadPrimitive.ScrollToBottom>
      </AuiIf>
      <ComposerPrimitive.Root className="flex items-end gap-2 rounded-xl border-2 border-ink bg-page p-1.5 focus-within:border-accent">
        <ComposerPrimitive.Input
          autoFocus={window.matchMedia('(pointer: fine)').matches}
          aria-label="Your question"
          placeholder="Ask me a question"
          maxLength={MAX_QUESTION_CHARS}
          maxRows={6}
          className="min-h-10 flex-1 resize-none bg-transparent px-2.5 py-2 text-base outline-none placeholder:text-muted"
        />
        <AuiIf condition={(state) => !state.thread.isRunning}>
          <ComposerPrimitive.Send className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-on-accent disabled:bg-line disabled:text-muted">
            <ArrowUp aria-hidden className="size-5" />
            <span className="sr-only">Ask</span>
          </ComposerPrimitive.Send>
        </AuiIf>
        <AuiIf condition={(state) => state.thread.isRunning}>
          <ComposerPrimitive.Cancel className="grid size-10 shrink-0 place-items-center rounded-lg bg-ink text-page">
            <Square aria-hidden className="size-4 fill-current" />
            <span className="sr-only">Stop</span>
          </ComposerPrimitive.Cancel>
        </AuiIf>
      </ComposerPrimitive.Root>
      <div className="mt-2 flex items-baseline justify-between gap-4 text-sm text-muted">
        <p>
          AI answers can be wrong. Questions are kept for 14 days.
          {left <= 100 && <span className="text-ink"> {left} characters left.</span>}
        </p>
        <AuiIf condition={(state) => !state.thread.isEmpty}>
          <ThreadListPrimitive.New className="shrink-0 underline underline-offset-3 hover:text-ink">
            Start over
          </ThreadListPrimitive.New>
        </AuiIf>
      </div>
    </div>
  )
}
