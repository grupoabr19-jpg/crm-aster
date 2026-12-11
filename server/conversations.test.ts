import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ getPool: vi.fn() }));

import { getPool } from "./db";
import { chooseContactDisplayName, listConversations, messageEventTime, saveEvolutionEvent, saveOutgoingMessage } from "./conversations";

afterEach(() => vi.resetAllMocks());

describe("outgoing conversation persistence", () => {
  it("stores outgoing messages under the selected user instance", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "conversation-1" }] })
      .mockResolvedValueOnce({ rows: [] });
    vi.mocked(getPool).mockResolvedValue({ query });

    await saveOutgoingMessage({
      instanceName: "crm-profile-a",
      ownerUserId: 7,
      assignedTo: "operator@example.test",
      phone: "5535999999999",
      body: "Teste",
      providedExternalId: "message-1",
    });

    expect(query.mock.calls[0][0]).toContain(
      "WHERE evolution_instance_name=$1"
    );
    expect(query.mock.calls[1][0]).toContain(
      "ON CONFLICT(evolution_instance_name,external_key)"
    );
    expect(query.mock.calls[1][1]).toEqual([
      "crm-profile-a", 7, "operator@example.test", "5535999999999",
      "5535999999999", "Teste", false,
    ]);
    expect(query.mock.calls[2][0]).toContain(
      "ON CONFLICT(evolution_instance_name,external_id)"
    );
    expect(query.mock.calls[2][1][0]).toBe("crm-profile-a");
  });
  it("pauses the assistant only when a human takeover is recorded", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: "conversation-1", external_key: "5535999999999" }] })
      .mockResolvedValueOnce({ rows: [{ ai_mode: "assist", assigned_to: null, assigned_department_id: "department-1", availability_status: "available", last_seen_at: new Date() }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    vi.mocked(getPool).mockResolvedValue({ query });
    await saveOutgoingMessage({ instanceName: "crm-profile-a", ownerUserId: 7, assignedTo: "operator@example.test", phone: "5535999999999", body: "Resposta humana", humanTakeover: true });
    expect(query.mock.calls[2][0]).toContain("ai_mode=CASE WHEN $4::boolean THEN 'manual'");
    expect(query.mock.calls[2][1][3]).toBe(true);
    expect(query.mock.calls[3][0]).toContain("transfer_kind,availability_at_transfer,transfer_result");
    expect(query.mock.calls[3][1]).toEqual(["conversation-1", null, "operator@example.test", "department-1", "available"]);
  });

  it("includes department queue conversations for its members", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    vi.mocked(getPool).mockResolvedValue({ query });
    await listConversations("open", "operator@example.test", 7);
    expect(query.mock.calls[0][0]).toContain("crm_department_members");
    expect(query.mock.calls[0][0]).toContain("c.assigned_to IS NULL");
  });
});

describe("Evolution conversation persistence", () => {
  it("scopes incoming messages and conversations to the webhook instance", async () => {
    const poolQuery = vi.fn().mockResolvedValueOnce({
      rows: [{ userId: 42, email: "operator@example.test", ownerName: "Operador" }],
    });
    poolQuery.mockResolvedValueOnce({ rows: [] });
    poolQuery.mockResolvedValueOnce({ rows: [] });
    poolQuery.mockResolvedValueOnce({ rows: [] });
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "conversation-1" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ external_id: "event-1" }] })
      .mockResolvedValueOnce({ rows: [] });
    const client = { query: clientQuery, release: vi.fn() };
    vi.mocked(getPool).mockResolvedValue({
      query: poolQuery,
      connect: vi.fn().mockResolvedValue(client),
    });

    await saveEvolutionEvent({
      instance: "crm-profile-a",
      data: {
        key: { id: "event-1", remoteJid: "5535999999999@s.whatsapp.net", fromMe: true },
        message: { conversation: "Teste" },
        pushName: "Contato",
        profilePicUrl: "already-loaded",
        messageTimestamp: 1767225600,
      },
    });

    expect(clientQuery.mock.calls[1][0]).toContain(
      "ON CONFLICT (evolution_instance_name,external_key)"
    );
    expect(clientQuery.mock.calls[1][1]).toEqual([
      "crm-profile-a", 42, "operator@example.test", "5535999999999@s.whatsapp.net",
      "5535999999999", "+55 (35) 99999-9999", "already-loaded", null, "individual", "outbound", "Teste",
      new Date(1767225600000), null, null, "Operador", "operator@example.test",
    ]);
    expect(clientQuery.mock.calls[3][0]).toContain(
      "ON CONFLICT (evolution_instance_name,external_id)"
    );
  });

  it("uses the registered CRM name before the WhatsApp profile and phone fallback", () => {
    expect(chooseContactDisplayName({
      isGroup: false,
      crmContactName: "João Silva",
      profileName: "Maria Oliveira",
      phone: "5535999999999",
    })).toBe("João Silva");
    expect(chooseContactDisplayName({
      isGroup: false,
      profileName: "Maria Oliveira",
      phone: "5535999999999",
    })).toBe("Maria Oliveira");
    expect(chooseContactDisplayName({
      isGroup: false,
      phone: "5535999999999",
    })).toBe("+55 (35) 99999-9999");
    expect(chooseContactDisplayName({
      isGroup: false,
      profileName: "Operador",
      ownerName: "Operador",
      phone: "5535999999999",
    })).toBe("+55 (35) 99999-9999");
  });

  it("uses the provider's message timestamp rather than webhook arrival time", () => {
    expect(messageEventTime({ messageTimestamp: 1767225600 }, {})).toEqual(new Date(1767225600000));
    expect(messageEventTime({}, {})).toBeInstanceOf(Date);
  });

  it("orders the same conversation queue by last message activity in either direction", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    vi.mocked(getPool).mockResolvedValue({ query });
    await listConversations("open", undefined, 7, false, undefined, "oldest");
    expect(query.mock.calls[0][0]).toContain("ORDER BY c.last_message_at ASC,c.id");
    expect(query.mock.calls[0][1]).toEqual(["open", 7, false, "", false]);

    await listConversations("waiting", undefined, 7, false, undefined, "newest");
    expect(query.mock.calls[1][0]).toContain("ORDER BY c.last_message_at DESC,c.id");
    expect(query.mock.calls[1][1][0]).toBe("waiting");
  });

  it("ignores webhook events without a registered or legacy instance", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    vi.mocked(getPool).mockResolvedValue({ query });
    await expect(saveEvolutionEvent({
      instance: "unregistered-instance",
      data: { key: { id: "event-2", remoteJid: "5535999999999@s.whatsapp.net" } },
    })).resolves.toMatchObject({ ignored: true, reason: "unknown_instance" });
    expect(query).toHaveBeenCalledTimes(1);
  });
});
