import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ getPool: vi.fn() }));

import { getPool } from "./db";
import { completeFollowup } from "./operations";

afterEach(() => vi.resetAllMocks());

describe("follow-up completion", () => {
  it("records a positive reply without creating a pipeline card", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ contact_id: "contact-1" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const client = { query, release: vi.fn() };
    vi.mocked(getPool).mockResolvedValue({ connect: async () => client });

    await expect(completeFollowup("followup-1", "Tem interesse", true, "Operador"))
      .resolves.toEqual({ id: "followup-1", opportunityId: null });

    expect(query.mock.calls.some(([sql]) => String(sql).includes("INSERT INTO crm_opportunities"))).toBe(false);
    expect(client.release).toHaveBeenCalledOnce();
  });
});
