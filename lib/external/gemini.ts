// Alias "latest" em vez de fixar uma versão (ex.: "gemini-2.5-flash") — nomes
// de versão específica saem de disponibilidade pra contas novas com frequência
// (confirmado durante a implementação: "gemini-2.5-flash" já retornava 404).
const GEMINI_MODEL = "gemini-flash-latest";
// Modelo mais leve, usado só quando o principal continua sobrecarregado.
const GEMINI_FALLBACK_MODEL = "gemini-flash-lite-latest";

// 429 (limite de requisições) e 5xx (ex.: 503 "modelo sobrecarregado") são
// falhas passageiras do lado do Google: vale tentar de novo. 4xx não.
const STATUS_TEMPORARIOS = new Set([429, 500, 502, 503, 504]);
// Espera antes de repetir o modelo principal (uma nova tentativa só).
const ESPERAS_MS = [1000];
// Quando sobrecarregado, o Gemini às vezes não responde em vez de devolver
// 503: sem limite de tempo, a requisição ficava presa até a Vercel encerrar.
const TEMPO_LIMITE_MS = 25_000;

export interface GeminiMessage {
  role: "user" | "model";
  content: string;
}

class GeminiError extends Error {
  constructor(
    readonly status: number,
    body: string,
  ) {
    super(`Gemini respondeu ${status}: ${body.slice(0, 300)}`);
  }
}

const esperar = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function chamarModelo(
  modelo: string,
  apiKey: string,
  systemInstruction: string,
  messages: GeminiMessage[],
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${apiKey}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents: messages.map((m) => ({
        role: m.role,
        parts: [{ text: m.content }],
      })),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });

  if (!res.ok) {
    throw new GeminiError(res.status, await res.text().catch(() => ""));
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error("Gemini não retornou texto na resposta");
  }

  return text;
}

function ehTemporario(err: unknown) {
  if (err instanceof GeminiError) return STATUS_TEMPORARIOS.has(err.status);
  // estouro do TEMPO_LIMITE_MS
  return err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
}

// Tenta o modelo principal até 2 vezes e, se as duas falharem de forma
// passageira (sobrecarga, limite ou demora), o modelo de reserva. No pior caso
// leva uns 75 s, dentro do maxDuration da rota. Erros que não são passageiros
// (chave inválida, requisição malformada) sobem na hora.
export async function generateChatReply(
  systemInstruction: string,
  messages: GeminiMessage[],
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY não configurada");
  }

  let ultimoErro: unknown;
  for (let tentativa = 0; tentativa <= ESPERAS_MS.length; tentativa++) {
    try {
      return await chamarModelo(GEMINI_MODEL, apiKey, systemInstruction, messages);
    } catch (err) {
      if (!ehTemporario(err)) throw err;
      ultimoErro = err;
      if (tentativa < ESPERAS_MS.length) await esperar(ESPERAS_MS[tentativa]);
    }
  }

  try {
    return await chamarModelo(GEMINI_FALLBACK_MODEL, apiKey, systemInstruction, messages);
  } catch {
    throw ultimoErro;
  }
}
