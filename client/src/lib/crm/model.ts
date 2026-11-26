export const OPPORTUNITY_STAGES = [
  "Oportunidade",
  "Contato",
  "Qualificação",
  "Cotação",
  "Venda ganha",
  "Perdida",
] as const;

export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];
export type Segment = "Varejo" | "Atacado";

export type DemoCustomer = {
  id: string;
  protocol: string;
  name: string;
  segment: Segment;
  city: string;
  state: string;
  route: string;
  owner: string;
  contactName: string;
  phone: string;
  lastPurchase: string;
  lastContact: string;
  tags: string[];
};

export type DemoOpportunity = {
  id: string;
  customerId: string;
  title: string;
  stage: OpportunityStage;
  estimatedValue: number;
  estimatedWeightTons: number;
  lastInteraction: string;
  nextTask: string;
  orderNumber?: string;
  nfNumber?: string;
};

export type RoutingRequest = {
  city: string;
  state: string;
  segment: Segment | "";
  salesFunction: string;
  ddd?: string;
};

export type RoutingResult = {
  status: "assigned" | "review";
  owner?: string;
  team?: string;
  route?: string;
  reason: string;
  note: string;
};

export type DemoOrderScenario = {
  orderNumber: string;
  item: string;
  weightTons: number;
  orderValue: number;
  orderStatus: string;
  invoiceNumber: string;
  invoiceStatus: string;
  opensAfterSales: boolean;
  notice: string;
};
