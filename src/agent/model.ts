// Which LLM Genie uses. Set one or both API keys; no code change needed.
//   Both keys:  Groq answers first. If it fails (its free plan has a small token quota), Gemini takes that call.
//   One key:    only that provider is used.
import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

type Model = Extract<LanguageModel, { specificationVersion: "v4" }>;

const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const useGroq = Boolean(process.env.GROQ_API_KEY);
const useGemini = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY);

/** Shown in the eval report. */
export const MODEL_ID = [useGroq && GROQ_MODEL, useGemini && GEMINI_MODEL].filter(Boolean).join(", then ");
export const hasModelKey = () => useGroq || useGemini;

/** A model that tries `first` and hands the same call to `second` if it fails. */
export function withFallback(first: Model, second: Model): Model {
  const attempt = async <T>(signal: AbortSignal | undefined, a: () => PromiseLike<T>, b: () => PromiseLike<T>) => {
    try {
      return await a();
    } catch (e) {
      if (signal?.aborted) throw e; // the user pressed Stop
      console.warn(`${first.modelId} failed, using ${second.modelId}:`, String(e).slice(0, 200));
      return await b();
    }
  };
  return {
    specificationVersion: first.specificationVersion,
    provider: first.provider,
    modelId: first.modelId,
    supportedUrls: first.supportedUrls,
    doGenerate: (o) => attempt(o.abortSignal, () => first.doGenerate(o), () => second.doGenerate(o)),
    doStream: (o) => attempt(o.abortSignal, () => first.doStream(o), () => second.doStream(o)),
  };
}

export function getModel(): Model {
  if (useGroq && useGemini) return withFallback(groq(GROQ_MODEL), google(GEMINI_MODEL));
  return useGroq ? groq(GROQ_MODEL) : google(GEMINI_MODEL);
}
