export type OrderStatus = "pending" | "invoiced" | "shipped" | "delivered" | "lost";

export const orderTransitions: Record<OrderStatus, OrderStatus[]> = {
  pending: ["invoiced", "lost"],
  invoiced: ["shipped", "lost"],
  shipped: ["delivered", "lost"],
  delivered: [],
  lost: [],
};

export function canTransitionOrder(from: string, to: string) {
  return Object.prototype.hasOwnProperty.call(orderTransitions, from)
    && orderTransitions[from as OrderStatus].includes(to as OrderStatus);
}
