import type { RoutingRequest, RoutingResult } from "./model";

/**
 * Fixtures exclusivamente demonstrativas. Não são o mapa real de rotas do Grupo ABR.
 * A regra prioriza município + UF, segmento e função; DDD é apenas informação auxiliar.
 */
const DEMO_ROUTE_RULES = [
  {
    city: "Cambuí",
    state: "MG",
    segment: "Varejo",
    functions: ["VAREXT", "VARE", "VCORP"],
    owner: "Marina Costa",
    team: "Equipe Sul · demo",
    route: "Cambuí / microrregião",
  },
  {
    city: "Cambuí",
    state: "MG",
    segment: "Varejo",
    functions: ["Construção Civil"],
    owner: "Lucas Martins",
    team: "Construção Civil · demo",
    route: "Cambuí / microrregião",
  },
  {
    city: "Campinas",
    state: "SP",
    segment: "Varejo",
    functions: ["VAREXT"],
    owner: "João Pires",
    team: "Equipe Interior · demo",
    route: "Campinas / SP",
  },
  {
    city: "Campinas",
    state: "SP",
    segment: "Varejo",
    functions: ["VARE", "VCORP"],
    owner: "Marina Costa",
    team: "Equipe Sul · demo",
    route: "Campinas / SP",
  },
  {
    city: "Campinas",
    state: "SP",
    segment: "Atacado",
    functions: ["Atacado"],
    owner: "Rafael Nunes",
    team: "Atacado · demo",
    route: "Campinas / DDD 19",
  },
  {
    city: "Itatiba",
    state: "SP",
    segment: "Varejo",
    functions: ["VARE"],
    owner: "Marina Costa",
    team: "Equipe Sul · demo",
    route: "Itatiba / SP",
  },
  {
    city: "Itatiba",
    state: "SP",
    segment: "Varejo",
    functions: ["VARE"],
    owner: "João Pires",
    team: "Equipe Interior · demo",
    route: "Itatiba / SP",
  },
  {
    city: "Pouso Alegre",
    state: "MG",
    segment: "Varejo",
    functions: ["Construção Civil"],
    owner: "Lucas Martins",
    team: "Construção Civil · demo",
    route: "Pouso Alegre / MG",
  },
] as const;

function normalize(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

export function simulateRouting(request: RoutingRequest): RoutingResult {
  if (!request.city.trim() || !request.state.trim()) {
    return {
      status: "review",
      reason: "Informe cidade e UF de entrega.",
      note: "A regra demonstrativa usa município + UF como primeira chave; DDD não substitui esses dados.",
    };
  }

  if (!request.segment || !request.salesFunction) {
    return {
      status: "review",
      reason: "Segmento ou função comercial não informado.",
      note: "Sem classificação suficiente, encaminhe para revisão humana.",
    };
  }

  const cityMatches = DEMO_ROUTE_RULES.filter(
    rule => normalize(rule.city) === normalize(request.city) && rule.state === request.state.toUpperCase(),
  );

  if (cityMatches.length === 0) {
    return {
      status: "review",
      reason: "Não há cobertura demonstrativa para esta cidade e UF.",
      note: request.ddd
        ? `DDD ${request.ddd} foi recebido apenas como indício auxiliar; a tabela fictícia não resolveu uma rota.`
        : "Não há uma escala fictícia vigente para resolver o destino; encaminhar à fila humana.",
    };
  }

  const eligible = cityMatches.filter(
    rule => rule.segment === request.segment && rule.functions.some(fn => normalize(fn) === normalize(request.salesFunction)),
  );

  if (eligible.length > 1) {
    return {
      status: "review",
      reason: "Mais de um responsável demonstrativo é elegível.",
      note: "Conflito de rota: não atribuir automaticamente; revisar cobertura e vigência.",
    };
  }

  if (eligible.length === 0) {
    return {
      status: "review",
      reason: "A combinação de segmento e função não foi encontrada.",
      note: "A cobertura pode estar ausente ou exigir outra classificação; encaminhar à fila humana.",
    };
  }

  const selected = eligible[0];
  return {
    status: "assigned",
    owner: selected.owner,
    team: selected.team,
    route: selected.route,
    reason: "Responsável único encontrado na tabela fictícia.",
    note: "A atribuição é apenas uma simulação; valide o mapa e a escala reais antes de publicar qualquer regra.",
  };
}
