import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateChatReply } from "./gemini";

const resposta = (status: number, texto = "ok") =>
  status === 200
    ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: texto }] } }] }), {
        status,
      })
    : new Response("erro", { status });

const mensagens = [{ role: "user" as const, content: "oi" }];

describe("generateChatReply", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("GEMINI_API_KEY", "chave-de-teste");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("tenta de novo quando o modelo está sobrecarregado (503)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(resposta(503))
      .mockResolvedValueOnce(resposta(200, "resposta"));
    vi.stubGlobal("fetch", fetchMock);

    const promessa = generateChatReply("sistema", mensagens);
    await vi.runAllTimersAsync();

    await expect(promessa).resolves.toBe("resposta");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("usa o modelo de reserva depois de 2 falhas passageiras", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(resposta(503))
      .mockResolvedValueOnce(resposta(429))
      .mockResolvedValueOnce(resposta(200, "da reserva"));
    vi.stubGlobal("fetch", fetchMock);

    const promessa = generateChatReply("sistema", mensagens);
    await vi.runAllTimersAsync();

    await expect(promessa).resolves.toBe("da reserva");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toContain("gemini-flash-lite-latest");
  });

  it("trata a demora (estouro do limite de tempo) como falha passageira", async () => {
    const demora = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(demora)
      .mockResolvedValueOnce(resposta(200, "depois da demora"));
    vi.stubGlobal("fetch", fetchMock);

    const promessa = generateChatReply("sistema", mensagens);
    await vi.runAllTimersAsync();

    await expect(promessa).resolves.toBe("depois da demora");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("devolve o último erro quando nem o modelo de reserva responde", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resposta(503)));

    const promessa = generateChatReply("sistema", mensagens);
    const verificacao = expect(promessa).rejects.toThrow("Gemini respondeu 503");
    await vi.runAllTimersAsync();
    await verificacao;
  });

  it("não insiste em erro que não é passageiro (chave inválida)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resposta(400));
    vi.stubGlobal("fetch", fetchMock);

    await expect(generateChatReply("sistema", mensagens)).rejects.toThrow("Gemini respondeu 400");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
