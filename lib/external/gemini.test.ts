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

  it("usa o modelo de reserva depois de 3 falhas passageiras", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(resposta(503))
      .mockResolvedValueOnce(resposta(503))
      .mockResolvedValueOnce(resposta(429))
      .mockResolvedValueOnce(resposta(200, "da reserva"));
    vi.stubGlobal("fetch", fetchMock);

    const promessa = generateChatReply("sistema", mensagens);
    await vi.runAllTimersAsync();

    await expect(promessa).resolves.toBe("da reserva");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(String(fetchMock.mock.calls[3][0])).toContain("gemini-flash-lite-latest");
  });

  it("não insiste em erro que não é passageiro (chave inválida)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resposta(400));
    vi.stubGlobal("fetch", fetchMock);

    await expect(generateChatReply("sistema", mensagens)).rejects.toThrow("Gemini respondeu 400");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
