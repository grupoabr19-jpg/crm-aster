import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ getPool: vi.fn() }));

import { getPool } from "./db";
import { saveEvolutionEvent, saveOutgoingMessage } from "./conversations";

afterEach(() => vi.resetAllMocks());

describe("outgoing conversation persistence", () => {
  it("uses compatible parameter types when creating a conversation", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    vi.mocked(getPool).mockResolvedValue({ query });

    await saveOutgoingMessage("5535999999999", "Teste", "message-1");

    expect(query.mock.calls[0][0]).toContain(
      "phone::text=$1::text OR external_key::text=$1::text"
    );
    expect(query.mock.calls[1][0]).toContain(
      "VALUES ($1,$2::varchar(40),$3::text,'open'"
    );
    expect(query.mock.calls[1][1]).toEqual([
      "5535999999999",
      "5535999999999",
      "5535999999999",
      "Teste",
    ]);
  });
});

describe("Evolution conversation persistence", () => {
  it("uses a consistent varchar type for the conversation kind parameter", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ external_id: "event-1" }] })
      .mockResolvedValueOnce({ rows: [] });
    const client = { query, release: vi.fn() };
    vi.mocked(getPool).mockResolvedValue({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue(client),
    });

    await saveEvolutionEvent({
      data: {
        key: { id: "event-1", remoteJid: "5535999999999@s.whatsapp.net", fromMe: true },
        message: { conversation: "Teste" },
        pushName: "Contato",
        profilePicUrl: "already-loaded",
      },
    });

    expect(query.mock.calls[1][0]).toContain(
      "$6::varchar(16),CASE WHEN $6::varchar(16)='group'"
    );
    expect(query).toHaveBeenCalledTimes(5);
  });
});
