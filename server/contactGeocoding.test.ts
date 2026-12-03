import { afterEach, describe, expect, it, vi } from "vitest";
import { geocodeContactAddresses } from "./contactGeocoding";

describe("address geocoding", () => {
  afterEach(() => vi.restoreAllMocks());

  it("consults each CEP once and updates every customer sharing it", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({
      city: "Pouso Alegre",
      state: "MG",
      location: { coordinates: { latitude: "-22.2300", longitude: "-45.9300" } },
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes("GROUP BY 1 ORDER BY")) return { rows: [
        { postal_code: "37550000", contacts: 2 },
        { postal_code: "37551000", contacts: 1 },
      ] };
      if (sql.includes("UPDATE contacts SET latitude")) {
        return { rows: [], rowCount: params?.[3] === "37550000" ? 2 : 1 };
      }
      if (sql.includes("SELECT count(*) FROM contacts")) return { rows: [{ count: "0" }] };
      throw new Error(`Unexpected query: ${sql}`);
    });

    const result = await geocodeContactAddresses({ query }, "00000000-0000-0000-0000-000000000001", 2);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ candidates: 3, processed: 2, updated: 3, failed: 0, remaining: 0 });
  });
});
