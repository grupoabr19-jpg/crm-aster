import { describe, expect, it } from "vitest";
import { dateValue, inspectSheet, mappingErrors, numericValue, normalizeRecord, normalizeState } from "../shared/spreadsheet";

describe("interpretação de planilhas", () => {
  it("encontra cabeçalho depois de título e linhas vazias", () => {
    const sheet = inspectSheet("Base", [["Carteira comercial"], [], ["Cód. Cliente", "Nome do Cliente", "", "Cidade", "Cidade"], ["001", "ABR", null, "São Paulo", "SP"], []]);
    expect(sheet.headerRow).toBe(2);
    expect(sheet.mapping).toMatchObject({ code: 0, name: 1, city: 3 });
    expect(sheet.headers).toEqual(["Cód. Cliente", "Nome do Cliente", "Coluna 3", "Cidade", "Cidade (2)"]);
    expect(sheet.rows).toBe(1);
    expect(sheet.sample[0][0]).toBe("001");
  });
  it("reduz prioridade de resumos e detecta modos conhecidos", () => {
    const rows = [["Cliente", "Pedido", "Fat R$"], ["ABR", "1", "200"]];
    expect(inspectSheet("Dados", rows).score).toBeGreaterThan(inspectSheet("Resumo", rows).score);
    expect(inspectSheet("Dados", rows).mode).toBe("billing");
    expect(inspectSheet("Margens", [["Código do cliente", "Margem %"]]).mode).toBe("margin");
  });
  it.each([["253,08", 253.08], ["1.234,56", 1234.56], ["1,234.56", 1234.56], ["R$ 1.234,56", 1234.56], ["(10,50)", -10.5], ["", null], ["erro 10", null]])("converte %s sem fabricar números", (value, expected) => {
    expect(numericValue(value)).toBe(expected);
  });
  it("rejeita datas impossíveis e futuras", () => {
    const today = new Date("2026-11-29T12:00:00Z");
    expect(dateValue("31/02/2026", today)).toBeNull();
    expect(dateValue("01/01/2027", today)).toBeNull();
    expect(dateValue("29/02/2024", today)).toBe("2024-02-29");
    expect(dateValue(60, today)).toBeNull();
  });
  it("valida campos obrigatórios e mapeamentos duplicados", () => {
    expect(mappingErrors("base", { name: 1 })).not.toHaveLength(0);
    expect(mappingErrors("base", { name: 1, code: 0 })).toEqual([]);
    expect(mappingErrors("billing", { name: 0 })).not.toHaveLength(0);
    expect(mappingErrors("margin", { code: 0, marginPercent: 0 })).not.toHaveLength(0);
  });
  it("mantém nomes únicos mesmo com sufixos existentes e rejeita cabeçalho fora da aba", () => {
    const sheet = inspectSheet("Dados", [["Cidade", "Cidade", "Cidade (2)"]]);
    expect(new Set(sheet.headers).size).toBe(3);
    expect(() => inspectSheet("Dados", [["Nome"]], 3)).toThrow("não existe");
  });
  it("normaliza campos e preserva texto de valor potencial nas observações", () => {
    const row = normalizeRecord({ rowNumber: 2, values: { code: " ab-001 ", state: " sp ", potentialAmount: "R$ 1.200,50 a confirmar", notes: "Retornar", lastPurchase: "31/02/2026" } });
    expect(row.values.code).toBe("AB-001"); expect(row.values.state).toBe("SP");
    expect(row.values.potentialAmount).toBe(1200.5); expect(row.values.notes).toContain("a confirmar");
    expect(row.values.lastPurchase).toBeUndefined(); expect(row.warnings.length).toBeGreaterThan(0);
  });
  it("prioriza peso faturado em vez do peso pedido", () => {
    expect(inspectSheet("Produção", [["Pedido", "Cliente", "Peso", "Peso NF"]]).mapping.weight).toBe(3);
  });
  it.each([["São Paulo", "SP"], ["MINAS GERAIS", "MG"], ["Distrito Federal", "DF"], ["Rio de Janeiro - RJ", "RJ"], ["sc", "SC"]])("normaliza o estado %s como %s", (input, expected) => {
    expect(normalizeState(input)).toBe(expected);
  });
});
