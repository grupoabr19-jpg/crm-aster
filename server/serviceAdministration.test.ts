import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ getPool: vi.fn() }));

import { getPool } from "./db";
import { createAttendantCredentials, DuplicateUserEmailError } from "./serviceAdministration";
import { verifyPassword } from "./_core/localAuth";

afterEach(() => vi.resetAllMocks());

describe("creating attendant credentials", () => {
  it("normalizes the email and stores only a scrypt password hash", async () => {
    let insertValues: unknown[] | undefined;
    const query = vi.fn(async (sql: string, values: unknown[] = []) => {
      if (sql.includes("INSERT INTO users")) {
        insertValues = values;
        return { rows: [{ id: 17, name: "Ana Silva", email: "ana@example.com", role: "supervisor", active: true }] };
      }
      if (sql.includes("SELECT id FROM users")) return { rows: [] };
      return { rows: [] };
    });
    const client = { query, release: vi.fn() };
    vi.mocked(getPool).mockResolvedValue({ connect: async () => client });

    await expect(createAttendantCredentials({
      name: " Ana Silva ",
      email: " ANA@Example.com ",
      password: "correct horse battery staple",
      role: "supervisor",
    })).resolves.toMatchObject({ email: "ana@example.com", role: "supervisor" });

    expect(insertValues?.[2]).toBe("ana@example.com");
    expect(insertValues?.[3]).toBe("supervisor");
    expect(insertValues?.[4]).toMatch(/^scrypt\$[a-f0-9]+\$[a-f0-9]+$/);
    expect(insertValues?.[4]).not.toBe("correct horse battery staple");
    expect(verifyPassword("correct horse battery staple", String(insertValues?.[4]))).toBe(true);
    expect(verifyPassword("incorrect password", String(insertValues?.[4]))).toBe(false);
    expect(query).toHaveBeenCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledOnce();
  });

  it("rejects a duplicate email and rolls back without inserting another user", async () => {
    const query = vi.fn(async (sql: string) => (
      sql.includes("SELECT id FROM users") ? { rows: [{ id: 3 }] } : { rows: [] }
    ));
    const client = { query, release: vi.fn() };
    vi.mocked(getPool).mockResolvedValue({ connect: async () => client });

    await expect(createAttendantCredentials({
      name: "Ana Silva",
      email: "ana@example.com",
      password: "correct horse battery staple",
      role: "operator",
    })).rejects.toBeInstanceOf(DuplicateUserEmailError);

    expect(query).toHaveBeenCalledWith("ROLLBACK");
    expect(query.mock.calls.some(([sql]) => sql.includes("INSERT INTO users"))).toBe(false);
    expect(client.release).toHaveBeenCalledOnce();
  });
});
