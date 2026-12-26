// One turn of Genie: connect to /mcp as a normal MCP client with the user's token, then let the LLM use the tools.
// Used by the web chat (src/app/api/chat) and by the eval script (evals/run.ts), so evals test the real agent.
import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import { mayAcknowledgeHighValue, placeOrderBlock } from "./gate";
import { buildPrompt, type GenieProfile, type Usual } from "./prompt";

export const MAX_STEPS = 10; // LLM calls per turn, a cost cap

const refuse = (message: string) => ({
  content: [{ type: "text" as const, text: JSON.stringify({ code: "NEEDS_USER_CONFIRMATION", message, next_step: "Wait for the user." }) }],
  isError: true,
});

/** Wraps the two risky tools with the checks in gate.ts. All other tools pass through untouched. */
function withGate(tools: ToolSet, history: ModelMessage[]): ToolSet {
  const place = tools.place_order;
  const preview = tools.preview_order;
  return {
    ...tools,
    place_order: {
      ...place,
      execute: async (args: { confirmation_id: string }, options: never) => {
        const why = placeOrderBlock(history, args.confirmation_id);
        return why ? refuse(why) : place.execute!(args as never, options);
      },
    } as ToolSet[string],
    preview_order: {
      ...preview,
      execute: async (args: { acknowledge_high_value?: boolean }, options: never) => {
        const ok = args.acknowledge_high_value && mayAcknowledgeHighValue(history);
        return preview.execute!({ ...args, acknowledge_high_value: Boolean(ok) } as never, options);
      },
    } as ToolSet[string],
  };
}

export async function runGenie(opts: {
  mcpUrl: string;
  token: string;
  model: LanguageModel;
  profile: GenieProfile;
  usual: Usual[];
  /** Receives the tools because converting stored chat messages needs to know them. */
  history: (tools: ToolSet) => ModelMessage[] | Promise<ModelMessage[]>;
  abortSignal?: AbortSignal;
}) {
  const client = await createMCPClient({
    transport: { type: "http", url: opts.mcpUrl, headers: { Authorization: `Bearer ${opts.token}` }, redirect: "error" },
  });
  try {
    const tools = (await client.tools()) as ToolSet;
    const messages = await opts.history(tools);
    return streamText({
      model: opts.model,
      instructions: buildPrompt(opts.profile, opts.usual),
      messages,
      tools: withGate(tools, messages),
      stopWhen: isStepCount(MAX_STEPS),
      // On the last allowed step the model must answer in words instead of calling another tool.
      prepareStep: ({ stepNumber }) => (stepNumber === MAX_STEPS - 1 ? { toolChoice: "none" } : {}),
      maxRetries: 3,
      abortSignal: opts.abortSignal,
      onEnd: () => client.close(),
      onError: () => void client.close(),
      onAbort: () => void client.close(),
    });
  } catch (e) {
    await client.close();
    throw e;
  }
}
