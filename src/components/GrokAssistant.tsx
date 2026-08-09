import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { ArrowUp, X } from "lucide-react";

import type { GrokContext } from "@/routes/api/grok";

/** Abstract monochrome xAI-style mark — no mascots, no illustrations. */
function XMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
      <path d="M3 3l18 18M21 3L3 21" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
    </svg>
  );
}

const SUGGESTIONS = [
  "Roast my portfolio.",
  "What's driving my P/L right now?",
  "Am I too concentrated?",
];

export function GrokAssistant({ context }: { context: GrokContext }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Keep the latest portfolio snapshot available to the transport without
  // rebuilding the chat on every market tick.
  const ctxRef = useRef(context);
  ctxRef.current = context;

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/grok",
        prepareSendMessagesRequest: ({ messages }) => ({
          body: { messages, context: ctxRef.current },
        }),
      }),
    [],
  );

  const { messages, sendMessage, status } = useChat({
    transport,
    onError: () => setErrorText("Signal lost. Try again, or call support at +1 (956) 572-4292."),
  });

  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 80);
  }, [open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status, errorText]);

  const send = (text?: string) => {
    const value = (text ?? input).trim();
    if (!value || busy) return;
    setErrorText(null);
    setInput("");
    void sendMessage({ text: value });
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label="Open AI assistant"
          className="fixed bottom-24 right-6 z-[70] flex items-center gap-2 border border-white/20 bg-neutral-950/90 px-4 py-3 text-xs font-semibold uppercase tracking-[0.2em] text-neutral-200 backdrop-blur transition hover:border-white/50 hover:text-white"
        >
          <XMark className="h-3.5 w-3.5" />
          Ask OMNI
        </button>
      )}

      {open && (
        <div className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-[420px] flex-col border-l border-white/10 bg-[#0a0a0b] text-neutral-100 shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center border border-white/25 text-neutral-200">
                <XMark className="h-3.5 w-3.5" />
              </div>
              <div>
                <div className="text-sm font-semibold tracking-tight">OMNI ASSISTANT</div>
                <div className="text-[10px] uppercase tracking-[0.25em] text-neutral-500">
                  Portfolio-aware
                </div>
              </div>
            </div>
            <button
              onClick={() => setOpen(false)}
              aria-label="Close assistant"
              className="p-1.5 text-neutral-500 transition hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Context strip */}
          <div className="grid grid-cols-2 gap-px border-b border-white/10 bg-white/10">
            <div className="bg-[#0a0a0b] px-5 py-3">
              <div className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">Value</div>
              <div className="mt-1 font-mono text-sm">
                {context.totalPortfolioValue.toLocaleString("en-US", {
                  style: "currency",
                  currency: "USD",
                  maximumFractionDigits: 2,
                })}
              </div>
            </div>
            <div className="bg-[#0a0a0b] px-5 py-3">
              <div className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">P/L</div>
              <div
                className="mt-1 font-mono text-sm"
                style={{ color: context.totalReturns >= 0 ? "#34D399" : "#EF4444" }}
              >
                {context.totalReturns >= 0 ? "+" : "-"}
                {Math.abs(context.totalReturns).toLocaleString("en-US", {
                  style: "currency",
                  currency: "USD",
                  maximumFractionDigits: 2,
                })}{" "}
                ({context.returnPercentage.toFixed(2)}%)
              </div>
            </div>
          </div>

          {/* Transcript */}
          <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
            {messages.length === 0 && (
              <div className="space-y-4">
                <p className="text-sm leading-relaxed text-neutral-400">
                  I can see your live positions. Ask me anything about them — I'll be honest, even
                  when it stings.
                </p>
                <div className="flex flex-col items-start gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s)}
                      className="border border-white/15 px-3 py-1.5 text-xs text-neutral-300 transition hover:border-white/40 hover:text-white"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
              if (!text) return null;
              return m.role === "user" ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] whitespace-pre-wrap border border-white/15 bg-white/[0.06] px-3.5 py-2 text-sm leading-relaxed text-neutral-100">
                    {text}
                  </div>
                </div>
              ) : (
                <div key={m.id} className="flex gap-3">
                  <div className="mt-1 text-neutral-600">
                    <XMark className="h-3 w-3" />
                  </div>
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-200">
                    {text}
                  </div>
                </div>
              );
            })}

            {status === "submitted" && (
              <div className="flex gap-3 text-sm text-neutral-500">
                <XMark className="mt-1 h-3 w-3 animate-pulse" />
                <span className="animate-pulse">Thinking…</span>
              </div>
            )}

            {errorText && (
              <div className="border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-sm text-amber-200">
                {errorText}
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-white/10 p-4">
            <div className="flex items-end gap-2 border border-white/15 bg-white/[0.03] px-3 py-2 focus-within:border-white/40">
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="Ask about your positions…"
                className="max-h-32 flex-1 resize-none bg-transparent py-1 text-sm text-white placeholder:text-neutral-600 focus:outline-none"
              />
              <button
                onClick={() => send()}
                disabled={!input.trim() || busy}
                aria-label="Send"
                className="flex h-7 w-7 shrink-0 items-center justify-center bg-white text-neutral-900 transition disabled:opacity-30"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-[10px] uppercase tracking-[0.2em] text-neutral-600">
              Commentary only — not financial advice
            </p>
          </div>
        </div>
      )}
    </>
  );
}
