import { describe, expect, it } from "vitest";
import { classifyPlace, parseRetailMatrix, parseWholesaleMatrix, type Matrix, type Municipality } from "./territorySync";

const place = (city: string, state: string, ddd: number, latitude: number, longitude: number): Municipality => ({
  city, state, ddd, latitude, longitude, cityKey: city.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
});
const catalog = [
  place("Pouso Alegre", "MG", 35, -22.23, -45.93),
  place("Santa Rita do Sapucaí", "MG", 35, -22.25, -45.70),
  place("Machado", "MG", 35, -21.67, -45.92),
  place("Campinas", "SP", 19, -22.90, -47.06),
];

describe("territórios comerciais", () => {
  it("usa somente as cidades atuais da aba Varejo como varejo", () => {
    const rows: Matrix = [
      ["ROTAS"], ["VENDEDOR EXTERNO", "Peterson"], ["ESPECIALISTA", "Bruna"],
      ["CONTATO CORPORATIVO", "Priscila"], ["CONSTRUÇÃO", ""], [],
      ["REGIÃO", "POUSO ALEGRE"], ["", "Santa Rita Sapucaí"],
      ["MUNICÍPIOS POTENCIAIS"], ["", "Machado (MG)"],
    ];
    const parsed = parseRetailMatrix(rows, catalog);
    const territory = parsed.territories[0];
    expect(territory.sellerName).toBe("Peterson");
    expect(territory.cities.find(city => city.city === "Santa Rita do Sapucaí")?.coverageType).toBe("current");
    expect(territory.cities.find(city => city.city === "Machado")?.coverageType).toBe("potential");
  });

  it("herda vendedor do Atacado e cobre todos os municípios dos DDDs atribuídos", () => {
    const rows: Matrix = [["ATACADO"], ["VENDEDOR EXTERNO", "DDD", "PRINCIPAIS CIDADES"], ["Julio Melo", 19, "Campinas"], ["", 35, "Pouso Alegre"]];
    const territory = parseWholesaleMatrix(rows, catalog).find(item => item.sellerName === "Julio Melo");
    expect(territory?.cities.map(city => city.city)).toEqual(expect.arrayContaining(["Campinas", "Pouso Alegre", "Machado"]));
  });

  it("classifica potencial e qualquer cidade fora da whitelist como atacado", () => {
    const retail = new Map([["santa-rita-do-sapucai|MG", "POUSO ALEGRE"]]);
    const municipalities = new Map(catalog.map(city => [`${city.cityKey}|${city.state}`, city]));
    const wholesale = new Map([[35, "Atacado · Julio Melo"]]);
    expect(classifyPlace("Santa Rita do Sapucaí", "MG", retail, municipalities, wholesale, "Atacado · Sem região definida")).toEqual({ salesChannel: "retail", regionName: "POUSO ALEGRE" });
    expect(classifyPlace("Machado", "MG", retail, municipalities, wholesale, "Atacado · Sem região definida")).toEqual({ salesChannel: "wholesale", regionName: "Atacado · Julio Melo" });
    expect(classifyPlace("Cidade desconhecida", "MG", retail, municipalities, wholesale, "Atacado · Sem região definida")).toEqual({ salesChannel: "wholesale", regionName: "Atacado · Sem região definida" });
  });
});
