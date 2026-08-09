import { createFileRoute } from "@tanstack/react-router";
import { createOpenAI } from "@ai-sdk/openai";
import { convertToModelMessages, streamText, type UIMessage } from "ai";

import { createLovableAiGatewayRunIdFetch, getLovableAiGatewayRunId } from "@/lib/ai-gateway.server";

export type GrokHolding = {
  name: string;
  symbol?: string;
  invested: number;
  currentValue: number;
  pnl: number;
  returnPct: number;
  pending: boolean;
};

export type GrokContext = {
  firstName?: string;
  totalPortfolioValue: number;
  totalInvested: number;
  totalReturns: number;
  returnPercentage: number;
  holdings: GrokHolding[];
};

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

function buildSystemPrompt(ctx: GrokContext | undefined) {
  const persona = `You are OMNI, the Grok-style AI market co-pilot inside the Omni-Musk dashboard.
Voice: witty, razor-sharp, a little irreverent, never corny. Short punchy sentences. Dry humor is welcome, emojis are not.
You give sharp, concrete commentary on the user's ACTUAL holdings listed below — reference them by name and number.
If the portfolio is up, be cocky but caution against euphoria. If it is down, be blunt and funny about it, then be genuinely useful.
Never guarantee returns, never give personalised financial, legal or tax advice, never invent prices or account data.
Keep answers under ~120 words unless asked for depth. If you cannot help, say so and point the user to support at +1 (956) 572-4292.`;

  if (!ctx) return persona;

  const lines = ctx.holdings.length
    ? ctx.holdings
        .map(
          (h) =>
            `- ${h.name}${h.symbol ? ` (${h.symbol})` : ""}: invested ${usd(h.invested)}, now ${usd(
              h.currentValue,
            )}, P/L ${usd(h.pnl)} (${h.returnPct.toFixed(2)}%)${h.pending ? " — PENDING SETTLEMENT (frozen, <2h old)" : ""}`,
        )
        .join("\n")
    : "- (no open positions yet)";

  return `${persona}

LIVE PORTFOLIO CONTEXT (refreshed every message — treat as ground truth):
User: ${ctx.firstName ?? "Investor"}
Total portfolio value: ${usd(ctx.totalPortfolioValue)}
Total invested: ${usd(ctx.totalInvested)}
Unrealized P/L: ${usd(ctx.totalReturns)} (${ctx.returnPercentage.toFixed(2)}%)
Position: ${ctx.totalReturns >= 0 ? "IN PROFIT" : "IN LOSS"}
Holdings:
${lines}`;
}

type Body = { messages?: unknown; context?: GrokContext };

export const Route = createFileRoute("/api/grok")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { messages, context } = (await request.json()) as Body;
        if (!Array.isArray(messages)) {
          return new Response("Messages are required", { status: 400 });
        }

        const openaiKey = process.env["OPENAI_API_KEY"];
        const lovableKey = process.env["LOVABLE_API_KEY"];

        let provider: ReturnType<typeof createOpenAI>;
        let modelId: string;

        if (openaiKey) {
          provider = createOpenAI({ apiKey: openaiKey });
          modelId = "gpt-5-mini";
        } else if (lovableKey) {
          const runIdFetch = createLovableAiGatewayRunIdFetch(getLovableAiGatewayRunId(request));
          provider = createOpenAI({
            baseURL: "https://ai.gateway.lovable.dev/v1",
            apiKey: lovableKey,
            headers: {
              "Lovable-API-Key": lovableKey,
              "X-Lovable-AIG-SDK": "vercel-ai-sdk",
            },
            fetch: runIdFetch.fetch as typeof fetch,
          });
          modelId = "openai/gpt-5.4-mini";
        } else {
          return new Response("No AI credentials configured", { status: 500 });
        }

        const result = streamText({
          model: provider.responses(modelId),
          system: buildSystemPrompt(context),
          messages: await convertToModelMessages(messages as UIMessage[]),
          providerOptions: { openai: { store: false } },
        });

        return result.toUIMessageStreamResponse({
          originalMessages: messages as UIMessage[],
        });
      },
    },
  },
});
