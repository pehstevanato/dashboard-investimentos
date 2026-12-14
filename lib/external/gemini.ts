// Alias "latest" em vez de fixar uma versão (ex.: "gemini-2.5-flash") — nomes
// de versão específica saem de disponibilidade pra contas novas com frequência
// (confirmado durante a implementação: "gemini-2.5-flash" já retornava 404).
const GEMINI_MODEL = "gemini-flash-latest";
// Modelo mais leve, usado só quando o principal continua sobrecarregado.
const GEMINI_FALLBACK_MODEL = "gemini-flash-lite-latest";

// 429 (limite de requisições) e 5xx (ex.: 503 "modelo sobrecarregado") são
// falhas passageiras do lado do Google: vale tentar de novo. 4xx não.
const STATUS_TEMPORARIOS = new Set([429, 500, 502, 503, 504]);
const ESPERAS_MS = [800, 2000];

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
  return err instanceof GeminiError && STATUS_TEMPORARIOS.has(err.status);
}

// Tenta o modelo principal até 3 vezes, esperando um pouco mais a cada falha
// passageira, e por último o modelo de reserva. Erros que não são passageiros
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
