import { describe, expect, it } from "vitest";
import { assessCnae, distanceToRoute } from "./radarIntelligence";

describe("radar route corridor", () => {
  const origin = { latitude: -22.23, longitude: -45.93 };
  const destination = { latitude: -21.55, longitude: -45.44 };

  it("keeps a point on the commercial route inside the corridor", () => {
    const result = distanceToRoute(
      { latitude: (origin.latitude + destination.latitude) / 2, longitude: (origin.longitude + destination.longitude) / 2 },
      origin,
      destination,
    );
    expect(result.distanceKm).toBeLessThan(0.1);
    expect(result.alongRouteKm).toBeGreaterThan(30);
  });

  it("measures a distant point outside a 15 km corridor", () => {
    const result = distanceToRoute({ latitude: -20.5, longitude: -43.8 }, origin, destination);
    expect(result.distanceKm).toBeGreaterThan(15);
  });

  it("orders points by their progress from origin to destination", () => {
    const first = distanceToRoute({ latitude: -22.05, longitude: -45.80 }, origin, destination);
    const last = distanceToRoute({ latitude: -21.70, longitude: -45.55 }, origin, destination);
    expect(first.alongRouteKm).toBeLessThan(last.alongRouteKm);
  });
});

describe("CNAE commercial curation", () => {
  it("approves a recurrent metal structure CNAE", () => {
    const result = assessCnae("2511000", "Fabricação de estruturas metálicas", 12, 100, 12);
    expect(result.fitScore).toBeGreaterThanOrEqual(60);
    expect(result.reviewStatus).toBe("approved");
  });

  it("rejects a recurrent activity outside the commercial profile", () => {
    const result = assessCnae("5611201", "Restaurantes e similares", 8, 100, 12);
    expect(result.reviewStatus).toBe("rejected");
  });

  it("keeps small samples pending for manual review", () => {
    const result = assessCnae("2511000", "Fabricação de estruturas metálicas", 1, 100, 12);
    expect(result.reviewStatus).toBe("pending");
  });
});
