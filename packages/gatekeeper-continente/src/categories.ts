import type { ProductCategory } from "./types.js";

/** Continente's product category hierarchy. */
export const PRODUCT_CATEGORIES: ProductCategory[] = [
  {
    "id": "frescos",
    "name": "Frescos"
  },
  {
    "id": "laticinios",
    "name": "Laticinios e Ovos"
  },
  {
    "id": "congelados",
    "name": "Congelados"
  },
  {
    "id": "mercearias",
    "name": "Mercearia"
  },
  {
    "id": "bebidas",
    "name": "Bebidas e Garrafeira"
  },
  {
    "id": "biologicos",
    "name": "Bio e Saudavel"
  },
  {
    "id": "limpeza",
    "name": "Limpeza"
  },
  {
    "id": "bebe",
    "name": "Bebe"
  },
  {
    "id": "higiene-beleza",
    "name": "Beleza e Higiene"
  },
  {
    "id": "animais",
    "name": "Animais"
  },
  {
    "id": "casa",
    "name": "Casa, Bricolage e Jardim"
  },
  {
    "id": "brinquedos",
    "name": "Brinquedos e Jogos"
  },
  {
    "id": "oportunidades",
    "name": "Oportunidades"
  },
  {
    "id": "novidades",
    "name": "Novidades"
  },
  {
    "id": "peixaria-e-talho-peixaria",
    "name": "Peixaria",
    "parentId": "frescos"
  },
  {
    "id": "peixaria-e-talho-peixaria-filetes",
    "name": "Filetes, Lombos e Postas",
    "parentId": "peixaria-e-talho-peixaria"
  },
  {
    "id": "peixaria-e-talho-peixaria-fresco",
    "name": "Peixe Fresco",
    "parentId": "peixaria-e-talho-peixaria"
  },
  {
    "id": "peixaria-e-talho-peixaria-congelado",
    "name": "Peixe Congelado",
    "parentId": "peixaria-e-talho-peixaria"
  },
  {
    "id": "peixaria-e-talho-peixaria-bacalhau",
    "name": "Bacalhau",
    "parentId": "peixaria-e-talho-peixaria"
  },
  {
    "id": "peixaria-e-talho-peixaria-polvo",
    "name": "Polvo, Lulas e Chocos",
    "parentId": "peixaria-e-talho-peixaria"
  },
  {
    "id": "peixaria-e-talho-peixaria-marisco",
    "name": "Marisco",
    "parentId": "peixaria-e-talho-peixaria"
  },
  {
    "id": "peixaria-e-talho-peixaria-salmao",
    "name": "Salmao Fumado e Especialidades",
    "parentId": "peixaria-e-talho-peixaria"
  },
  {
    "id": "peixaria-e-talho-talho",
    "name": "Talho",
    "parentId": "frescos"
  },
  {
    "id": "peixaria-e-talho-talho-pronto",
    "name": "Pronto a Cozinhar",
    "parentId": "peixaria-e-talho-talho"
  },
  {
    "id": "peixaria-e-talho-talho-novilho",
    "name": "Novilho, Vitela e Vitelao",
    "parentId": "peixaria-e-talho-talho"
  },
  {
    "id": "peixaria-e-talho-talho-frango",
    "name": "Frango e Peru",
    "parentId": "peixaria-e-talho-talho"
  },
  {
    "id": "peixaria-e-talho-talho-porco",
    "name": "Porco",
    "parentId": "peixaria-e-talho-talho"
  },
  {
    "id": "peixaria-e-talho-talho-pato",
    "name": "Pato e Coelho",
    "parentId": "peixaria-e-talho-talho"
  },
  {
    "id": "peixaria-e-talho-talho-cabrito",
    "name": "Cabrito e Borrego",
    "parentId": "peixaria-e-talho-talho"
  },
  {
    "id": "frutas-legumes-frutas",
    "name": "Frutas",
    "parentId": "frescos"
  },
  {
    "id": "frutas-legumes-sazonais",
    "name": "Frutas da Epoca",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-frutas-banana",
    "name": "Banana, Maca e Pera",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-frutas-laranja",
    "name": "Laranja, Clementina e Limao",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-frutas-melao",
    "name": "Melancia, Melao e Meloa",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-frutas-pessego",
    "name": "Pessego, Ameixa e Kiwi",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-frutas-morango",
    "name": "Morango e Frutos Vermelhos",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-frutas-tropicais",
    "name": "Uvas e Tropicais",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-secos",
    "name": "Frutos Secos, Desidratados e Sementes",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-sumos-naturais",
    "name": "Sumos Espremidos na Hora",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-cabazes",
    "name": "Cabazes de Frutas e Legumes",
    "parentId": "frutas-legumes-frutas"
  },
  {
    "id": "frutas-legumes-legumes",
    "name": "Legumes",
    "parentId": "frescos"
  },
  {
    "id": "frutas-legumes-legumes-batatas",
    "name": "Batata, Batata Doce e Mandioca",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-legumes-alhos",
    "name": "Cebola, Alho e Nabo",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-legumes-cenoura",
    "name": "Cenoura, Abobora e Beterraba",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-legumes-nabo",
    "name": "Curgete, Beringela e Feijao Verde",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-legumes-couves",
    "name": "Couves, Brocolos e Espinafres",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-legumes-alface",
    "name": "Alface, Tomate, Pepino e Pimento",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-legumes-sopas",
    "name": "Saladas, Sopas e Salteados",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-legumes-cogumelos",
    "name": "Cogumelos, Espargos e Exoticos",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-ervas",
    "name": "Ervas Aromaticas e Especiarias",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "frutas-legumes-tremocos-azeitonas",
    "name": "Tremocos e Azeitonas",
    "parentId": "frutas-legumes-legumes"
  },
  {
    "id": "charcutaria-queijo-queijos",
    "name": "Queijos",
    "parentId": "frescos"
  },
  {
    "id": "charcutaria-queijo-queijos-fatiado",
    "name": "Fatiado e Bolas",
    "parentId": "charcutaria-queijo-queijos"
  },
  {
    "id": "charcutaria-queijo-queijos-ralado",
    "name": "Ralado",
    "parentId": "charcutaria-queijo-queijos"
  },
  {
    "id": "charcutaria-queijo-queijos-fresco",
    "name": "Fresco, Requeijao e Mozzarella",
    "parentId": "charcutaria-queijo-queijos"
  },
  {
    "id": "charcutaria-queijo-queijos-snacks",
    "name": "Snacks e Barrar",
    "parentId": "charcutaria-queijo-queijos"
  },
  {
    "id": "charcutaria-queijo-queijos-amanteigado",
    "name": "Amanteigado",
    "parentId": "charcutaria-queijo-queijos"
  },
  {
    "id": "charcutaria-queijo-queijos-curado",
    "name": "Curado",
    "parentId": "charcutaria-queijo-queijos"
  },
  {
    "id": "charcutaria-queijo-queijos-mundo",
    "name": "Queijos do Mundo",
    "parentId": "charcutaria-queijo-queijos"
  },
  {
    "id": "frescos-queijos-tabuas",
    "name": "Tabuas e Aperitivos",
    "parentId": "charcutaria-queijo-queijos"
  },
  {
    "id": "charcutaria-queijo-charcutaria",
    "name": "Charcutaria",
    "parentId": "frescos"
  },
  {
    "id": "charcutaria-queijo-charcutaria-fiambre",
    "name": "Fiambre, Mortadela e Salame",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "charcutaria-queijo-charcutaria-presunto",
    "name": "Presunto",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "charcutaria-queijo-charcutaria-salpicao",
    "name": "Salpicao, Paio e Fuet",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "charcutaria-queijo-charcutaria-alheiras",
    "name": "Alheira e Farinheira",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "charcutaria-queijo-charcutaria-chouricos",
    "name": "Chourico e Morcela",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "charcutaria-queijo-charcutaria-bacon",
    "name": "Bacon e Fumados",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "charcutaria-queijo-charcutaria-linguicas",
    "name": "Salsichas e Linguicas",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "charcutaria-queijo-salmao",
    "name": "Salmao Fumado e Especialidades",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "destaques-charcutaria-tabuas-aperitivos",
    "name": "Tabuas e Aperitivos",
    "parentId": "charcutaria-queijo-charcutaria"
  },
  {
    "id": "padaria-e-pastelaria",
    "name": "Padaria e Pastelaria",
    "parentId": "frescos"
  },
  {
    "id": "padaria-e-pastelaria-padaria-fresco",
    "name": "Pao do Dia e Broa",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "padaria-e-pastelaria-padaria-forma",
    "name": "Pao de Forma e Embalado",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "padaria-e-pastelaria-padaria-hamburguer",
    "name": "Pao de Hamburguer, Cachorro e Wraps",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "padaria-e-pastelaria-padaria-tostas",
    "name": "Tostas, Gressinos e Croutons",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "padaria-e-pastelaria-pastelaria-croissants",
    "name": "Croissants e Paes de Leite",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "padaria-e-pastelaria-pastelaria-biscoitos",
    "name": "Biscoitos",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "padaria-e-pastelaria-pastelaria-sortida",
    "name": "Pastelaria Sortida",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "padaria-e-pastelaria-pastelaria-bolos",
    "name": "Bolos e Sobremesas",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "padaria-e-pastelaria-pastelaria-massas",
    "name": "Massas para Culinaria",
    "parentId": "padaria-e-pastelaria"
  },
  {
    "id": "refeicoes-faceis",
    "name": "Take-Away",
    "parentId": "frescos"
  },
  {
    "id": "refeicoes-faceis-entradas-salgados",
    "name": "Entradas e Salgados",
    "parentId": "refeicoes-faceis"
  },
  {
    "id": "refeicoes-faceis-sopas",
    "name": "Sopas",
    "parentId": "refeicoes-faceis"
  },
  {
    "id": "refeicoes-faceis-pizzas",
    "name": "Pizzas",
    "parentId": "refeicoes-faceis"
  },
  {
    "id": "refeicoes-faceis-massas",
    "name": "Massas Frescas",
    "parentId": "refeicoes-faceis"
  },
  {
    "id": "refeicoes-faceis-grab-go",
    "name": "Grab&Go",
    "parentId": "refeicoes-faceis"
  },
  {
    "id": "refeicoes-faceis-refeicoes-prontas",
    "name": "Refeicoes Prontas",
    "parentId": "refeicoes-faceis"
  },
  {
    "id": "refeicoes-faceis-refeicoes-vegetarianas",
    "name": "Vegetariano e Vegan",
    "parentId": "refeicoes-faceis"
  },
  {
    "id": "refeicoes-faceis-sobremesas",
    "name": "Sobremesas",
    "parentId": "refeicoes-faceis"
  },
  {
    "id": "laticinios-leite",
    "name": "Leite",
    "parentId": "laticinios"
  },
  {
    "id": "laticinios-leite-magro",
    "name": "Leite Magro",
    "parentId": "laticinios-leite"
  },
  {
    "id": "laticinios-leite-meio-gordo",
    "name": "Leite Meio Gordo",
    "parentId": "laticinios-leite"
  },
  {
    "id": "laticinios-leite-gordo",
    "name": "Leite Inteiro",
    "parentId": "laticinios-leite"
  },
  {
    "id": "laticinios-leite-achocolatado-aromatizado",
    "name": "Leite Achocolatado e Aromatizado",
    "parentId": "laticinios-leite"
  },
  {
    "id": "laticinios-leite-sem-lactose",
    "name": "Leite sem Lactose",
    "parentId": "laticinios-leite"
  },
  {
    "id": "laticinios-iogurtes",
    "name": "Iogurtes",
    "parentId": "laticinios"
  },
  {
    "id": "laticinios-iogurtes-liquidos",
    "name": "Iogurtes Liquidos",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-aromas-naturais",
    "name": "Iogurtes Aromas e Naturais",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-magros",
    "name": "Iogurtes Magros",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-bifidus",
    "name": "Iogurtes Bifidus",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-skir-kefir",
    "name": "Iogurtes Proteina",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-peda",
    "name": "Iogurtes Pedacos",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-kefir",
    "name": "Iogurtes Kefir",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-gregos",
    "name": "Iogurtes Gregos",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-bebe",
    "name": "Iogurtes Bebe",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-infantis",
    "name": "Iogurtes Infantis",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-iogurtes-sem-lactose",
    "name": "Iogurtes sem Lactose",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-vegegurtes-yofu",
    "name": "Vegegurtes e Yofu",
    "parentId": "laticinios-iogurtes"
  },
  {
    "id": "laticinios-ovos",
    "name": "Ovos",
    "parentId": "laticinios"
  },
  {
    "id": "laticinios-manteigas-cremes-vegetais",
    "name": "Manteigas e Cremes para Barrar",
    "parentId": "laticinios"
  },
  {
    "id": "laticinios-manteigas",
    "name": "Manteigas",
    "parentId": "laticinios-manteigas-cremes-vegetais"
  },
  {
    "id": "laticinios-cremes-para-barrar",
    "name": "Cremes para Barrar",
    "parentId": "laticinios-manteigas-cremes-vegetais"
  },
  {
    "id": "laticinios-cremes-culinarios",
    "name": "Cremes Culinarios",
    "parentId": "laticinios-manteigas-cremes-vegetais"
  },
  {
    "id": "laticinios-natas-bechamel-chantilly",
    "name": "Natas e Bechamel",
    "parentId": "laticinios"
  },
  {
    "id": "laticinios-natas-frescas",
    "name": "Natas para Bater e Chantilly",
    "parentId": "laticinios-natas-bechamel-chantilly"
  },
  {
    "id": "laticinios-natas-culin",
    "name": "Natas Culinarias",
    "parentId": "laticinios-natas-bechamel-chantilly"
  },
  {
    "id": "laticinios-natas-cremes-vegetais",
    "name": "Cremes Vegetais",
    "parentId": "laticinios-natas-bechamel-chantilly"
  },
  {
    "id": "laticinios-molho-bechamel",
    "name": "Molho Bechamel",
    "parentId": "laticinios-natas-bechamel-chantilly"
  },
  {
    "id": "laticinios-ovos-bebidas-vegetais",
    "name": "Bebidas Vegetais",
    "parentId": "laticinios"
  },
  {
    "id": "laticinios-ovos-bebidas-soja",
    "name": "Bebida Soja",
    "parentId": "laticinios-ovos-bebidas-vegetais"
  },
  {
    "id": "laticinios-ovos-bebidas-aveia",
    "name": "Bebida Aveia",
    "parentId": "laticinios-ovos-bebidas-vegetais"
  },
  {
    "id": "laticinios-ovos-bebidas-amendoa",
    "name": "Bebida Amendoa",
    "parentId": "laticinios-ovos-bebidas-vegetais"
  },
  {
    "id": "laticinios-ovos-bebidas-arroz",
    "name": "Bebida Arroz",
    "parentId": "laticinios-ovos-bebidas-vegetais"
  },
  {
    "id": "laticinios-ovos-bebidas-outras",
    "name": "Outras Bebidas Vegetais",
    "parentId": "laticinios-ovos-bebidas-vegetais"
  },
  {
    "id": "laticinios-sobremesas",
    "name": "Sobremesas",
    "parentId": "laticinios"
  },
  {
    "id": "laticinios-sobremesas-gelatinas",
    "name": "Gelatinas",
    "parentId": "laticinios-sobremesas"
  },
  {
    "id": "laticinios-sobremesas-mousses",
    "name": "Mousses e Pudins",
    "parentId": "laticinios-sobremesas"
  },
  {
    "id": "congelados-vegetais",
    "name": "Frutas e Legumes",
    "parentId": "congelados"
  },
  {
    "id": "congelados-vegetais-legumes-congelados",
    "name": "Legumes",
    "parentId": "congelados-vegetais"
  },
  {
    "id": "congelados-vegetais-mistura-vegetais",
    "name": "Misturas de Legumes",
    "parentId": "congelados-vegetais"
  },
  {
    "id": "congelados-vegetais-frutas",
    "name": "Frutas",
    "parentId": "congelados-vegetais"
  },
  {
    "id": "congelados-vegetais-batatas",
    "name": "Batata Frita e Pure",
    "parentId": "congelados"
  },
  {
    "id": "congelados-douradinhos",
    "name": "Nuggets e Crocantes",
    "parentId": "congelados"
  },
  {
    "id": "congelados-douradinhos-barrinhas",
    "name": "Douradinhos e Filetes",
    "parentId": "congelados"
  },
  {
    "id": "congelados-refeicoes-hamburguer",
    "name": "Hamburgueres e Almondegas",
    "parentId": "congelados"
  },
  {
    "id": "congelados-peixe",
    "name": "Peixe, Marisco e Carne",
    "parentId": "congelados"
  },
  {
    "id": "congelados-peixe-congelado",
    "name": "Peixe",
    "parentId": "congelados-peixe"
  },
  {
    "id": "congelados-peixe-marisco",
    "name": "Marisco",
    "parentId": "congelados-peixe"
  },
  {
    "id": "congelados-peixe-bacalhau",
    "name": "Bacalhau",
    "parentId": "congelados-peixe"
  },
  {
    "id": "congelados-peixe-polvo",
    "name": "Polvo, Lulas e Chocos",
    "parentId": "congelados-peixe"
  },
  {
    "id": "congelados-carne",
    "name": "Carne",
    "parentId": "congelados-peixe"
  },
  {
    "id": "congelados-pizzas",
    "name": "Pizzas",
    "parentId": "congelados"
  },
  {
    "id": "congelados-refeicoes-massa-refeicoes",
    "name": "Refeicoes Prontas",
    "parentId": "congelados"
  },
  {
    "id": "congelados-refeicoes-massa-refeicoes-carne",
    "name": "Carne",
    "parentId": "congelados-refeicoes-massa-refeicoes"
  },
  {
    "id": "congelados-refeicoes-massa-refeicoes-peixe",
    "name": "Peixe",
    "parentId": "congelados-refeicoes-massa-refeicoes"
  },
  {
    "id": "congelados-refeicoes-massa-refeicoes-gnochis",
    "name": "Massas e Gnocchis",
    "parentId": "congelados-refeicoes-massa-refeicoes"
  },
  {
    "id": "congelados-refeicoes-massa-refeicoes-misturas",
    "name": "Salteados e Sopas",
    "parentId": "congelados-refeicoes-massa-refeicoes"
  },
  {
    "id": "congelados-salgados-folhados",
    "name": "Salgados, Folhados e Pastelaria",
    "parentId": "congelados"
  },
  {
    "id": "congelados-salgados-folhados-salgados",
    "name": "Salgados",
    "parentId": "congelados-salgados-folhados"
  },
  {
    "id": "congelados-salgados-folhados-folhados",
    "name": "Folhados",
    "parentId": "congelados-salgados-folhados"
  },
  {
    "id": "congelados-pastelaria",
    "name": "Pastelaria Doce",
    "parentId": "congelados-salgados-folhados"
  },
  {
    "id": "congelados-salgados-folhados-pao",
    "name": "Pao de Alho e Pao de Queijo",
    "parentId": "congelados-salgados-folhados"
  },
  {
    "id": "congelados-vegetariano-vegan",
    "name": "Vegetariano e Vegan",
    "parentId": "congelados"
  },
  {
    "id": "congelados-vegetariano-vegan-hamburgueres",
    "name": "Hamburgueres e Almondegas",
    "parentId": "congelados-vegetariano-vegan"
  },
  {
    "id": "congelados-vegetariano-vegan-nuggets-panados",
    "name": "Nuggets e Panados",
    "parentId": "congelados-vegetariano-vegan"
  },
  {
    "id": "congelados-vegetariano-vegan-pizzas-falafel",
    "name": "Refeicoes, Pizzas e Falafel",
    "parentId": "congelados-vegetariano-vegan"
  },
  {
    "id": "congelados-gelados",
    "name": "Gelados",
    "parentId": "congelados"
  },
  {
    "id": "congelados-gelados-cone",
    "name": "Gelados de Cone",
    "parentId": "congelados-gelados"
  },
  {
    "id": "congelados-gelados-pauzinho",
    "name": "Gelados de Pauzinho",
    "parentId": "congelados-gelados"
  },
  {
    "id": "congelados-gelados-familiares",
    "name": "Gelados Familiares",
    "parentId": "congelados-gelados"
  },
  {
    "id": "congelados-gelados-americanos",
    "name": "Gelados Americanos",
    "parentId": "congelados-gelados"
  },
  {
    "id": "congelados-gelados-bites",
    "name": "Mini Bites e Sandwich",
    "parentId": "congelados-gelados"
  },
  {
    "id": "congelados-gelados-tartes",
    "name": "Tartes Geladas e Viennettas",
    "parentId": "congelados-gelados"
  },
  {
    "id": "congelados-gelados-infantis",
    "name": "Gelados Infantis",
    "parentId": "congelados-gelados"
  },
  {
    "id": "congelados-gelados-vegan",
    "name": "Gelados Vegan",
    "parentId": "congelados-gelados"
  },
  {
    "id": "congelados-sobremesas",
    "name": "Sobremesas",
    "parentId": "congelados"
  },
  {
    "id": "congelados-sobremesas-bolos-congelados",
    "name": "Bolos Congelados",
    "parentId": "congelados-sobremesas"
  },
  {
    "id": "congelados-sobremesas-crepes-petit",
    "name": "Crepes e Petit Gateau",
    "parentId": "congelados-sobremesas"
  },
  {
    "id": "mercearias-cafe-cha",
    "name": "Cafe, Cha e Bebidas Soluveis",
    "parentId": "mercearias"
  },
  {
    "id": "mercearia-cha-cafe-achocolatados-cafe-capsulas",
    "name": "Cafe em Capsulas",
    "parentId": "mercearias-cafe-cha"
  },
  {
    "id": "mercearia-cha-cafe-achocolatados-cafe-torrado",
    "name": "Cafe Torrado",
    "parentId": "mercearias-cafe-cha"
  },
  {
    "id": "mercearia-cha-cafe-achocolatados-cafe-soluvel",
    "name": "Cafe Soluvel",
    "parentId": "mercearias-cafe-cha"
  },
  {
    "id": "mercearia-cha-cafe-achocolatados-chas",
    "name": "Chas e Infusoes",
    "parentId": "mercearias-cafe-cha"
  },
  {
    "id": "mercearia-cha-cafe-achocolatados-achocolatados",
    "name": "Chocolate Soluvel",
    "parentId": "mercearias-cafe-cha"
  },
  {
    "id": "mercearia-cha-cafe-achocolatados-bebidas",
    "name": "Bebidas de Cereais",
    "parentId": "mercearias-cafe-cha"
  },
  {
    "id": "mercearias-cereais-barras",
    "name": "Cereais e Barras",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-bolachas-biscoitos",
    "name": "Bolachas, Biscoitos e Tostas",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-chocolate",
    "name": "Chocolate, Gomas e Rebucados",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-arroz-massa",
    "name": "Arroz, Massa e Farinha",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-azeite-oleo-vinagre",
    "name": "Azeite, Oleo e Vinagre",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-conservas",
    "name": "Conservas",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-molhos-temperos",
    "name": "Molhos, Temperos e Sal",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-snacks",
    "name": "Snacks e Batatas Fritas",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-compotas",
    "name": "Compotas, Cremes e Mel",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-acucar",
    "name": "Acucar e Sobremesas",
    "parentId": "mercearias"
  },
  {
    "id": "mercearias-alimentacao-infantil",
    "name": "Alimentacao Infantil",
    "parentId": "mercearias"
  },
  {
    "id": "bebidas-sumos-refrigerantes",
    "name": "Sumos e Refrigerantes",
    "parentId": "bebidas"
  },
  {
    "id": "bebidas-agua",
    "name": "Agua",
    "parentId": "bebidas"
  },
  {
    "id": "bebidas-agua-sem-gas",
    "name": "Agua sem Gas",
    "parentId": "bebidas-agua"
  },
  {
    "id": "bebidas-agua-com-gas",
    "name": "Agua com Gas",
    "parentId": "bebidas-agua"
  },
  {
    "id": "bebidas-agua-tonica",
    "name": "Agua Tonica e Ginger Ale",
    "parentId": "bebidas-agua"
  },
  {
    "id": "bebidas-agua-sabor",
    "name": "Agua com Sabor",
    "parentId": "bebidas-agua"
  },
  {
    "id": "bebidas-bebidas-energeticas",
    "name": "Bebidas Energeticas e Isotonicas",
    "parentId": "bebidas"
  },
  {
    "id": "bebidas-cervejas-sidras",
    "name": "Cervejas e Sidras",
    "parentId": "bebidas"
  },
  {
    "id": "bebidas-vinho",
    "name": "Vinhos",
    "parentId": "bebidas"
  },
  {
    "id": "bebidas-espirituosas",
    "name": "Bebidas Espirituosas",
    "parentId": "bebidas"
  },
  {
    "id": "bebidas-champanhe-espumante",
    "name": "Champanhe e Espumante",
    "parentId": "bebidas"
  },
  {
    "id": "bio-suplementos",
    "name": "Suplementos e Vitaminas",
    "parentId": "biologicos"
  },
  {
    "id": "bio-nutricao-desportiva",
    "name": "Nutricao Desportiva",
    "parentId": "biologicos"
  },
  {
    "id": "bio-vegetariano-vegan",
    "name": "Vegetariano e Vegan",
    "parentId": "biologicos"
  },
  {
    "id": "bio-biologicos",
    "name": "Biologicos",
    "parentId": "biologicos"
  },
  {
    "id": "bio-sem-gluten",
    "name": "Sem Gluten",
    "parentId": "biologicos"
  },
  {
    "id": "bio-sem-lactose",
    "name": "Sem Lactose",
    "parentId": "biologicos"
  },
  {
    "id": "limpeza-roupa",
    "name": "Roupa",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-cozinha",
    "name": "Cozinha",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-wc",
    "name": "Casa de Banho",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-geral",
    "name": "Chao e Superficies",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-produtos-papel",
    "name": "Guardanapos e Rolos",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-ambientadores",
    "name": "Velas e Ambientadores",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-baldes-ecopontos-sacos",
    "name": "Sacos e Baldes do Lixo",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-panos-baldes-vassouras",
    "name": "Mopas, Esfregonas e Vassouras",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-panos-esfregoes-luvas",
    "name": "Panos, Esfregoes e Luvas",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-inseticidas",
    "name": "Inseticidas e Desumidificadores",
    "parentId": "limpeza"
  },
  {
    "id": "limpeza-auto-motos",
    "name": "Limpeza Auto e Motos",
    "parentId": "limpeza"
  },
  {
    "id": "bebe-alimentacao-infantil",
    "name": "Alimentacao Infantil",
    "parentId": "bebe"
  },
  {
    "id": "bebe-fraldas-toalhitas",
    "name": "Fraldas e Toalhitas",
    "parentId": "bebe"
  },
  {
    "id": "bebe-banho-higiene",
    "name": "Banho e Higiene",
    "parentId": "bebe"
  },
  {
    "id": "bebe-auto-passeio",
    "name": "Cadeiras Auto e Carrinhos",
    "parentId": "bebe"
  },
  {
    "id": "bebe-cadeiras-acessorios",
    "name": "Cadeiras e Acessorios de Refeicao",
    "parentId": "bebe"
  },
  {
    "id": "bebe-mobiliario-colchoes",
    "name": "Mobiliario e Colchoes",
    "parentId": "bebe"
  },
  {
    "id": "bebe-banheiras-acessorios",
    "name": "Banheiras e Complementos",
    "parentId": "bebe"
  },
  {
    "id": "bebe-textil",
    "name": "Textil de Bebe",
    "parentId": "bebe"
  },
  {
    "id": "bebe-chupetas-mordedores",
    "name": "Chupetas e Mordedores",
    "parentId": "bebe"
  },
  {
    "id": "bebe-brinquedos",
    "name": "Brinquedos e Livros",
    "parentId": "bebe"
  },
  {
    "id": "higiene-beleza-cabelo",
    "name": "Cabelo",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-corpo",
    "name": "Corpo",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-rosto",
    "name": "Rosto",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-maquilhagem",
    "name": "Maquilhagem",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-oral",
    "name": "Higiene Oral",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-intima",
    "name": "Higiene Intima",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-homem",
    "name": "Homem",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-preservativos",
    "name": "Preservativos e Estimuladores",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-lencos-saude",
    "name": "Lencos e Cuidados de Saude",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-papel-lencos",
    "name": "Papel Higienico",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-solares",
    "name": "Solares e Bronzeadores",
    "parentId": "higiene-beleza"
  },
  {
    "id": "higiene-beleza-perfumes-conjuntos",
    "name": "Coffrets e Presentes",
    "parentId": "higiene-beleza"
  },
  {
    "id": "animais-cao",
    "name": "Cao",
    "parentId": "animais"
  },
  {
    "id": "animais-gato",
    "name": "Gato",
    "parentId": "animais"
  },
  {
    "id": "animais-outros-animais",
    "name": "Outros Animais",
    "parentId": "animais"
  },
  {
    "id": "casa-mobiliario-colchoes",
    "name": "Mobiliario e Colchoes",
    "parentId": "casa"
  },
  {
    "id": "casa-textil-lar",
    "name": "Textil Lar",
    "parentId": "casa"
  },
  {
    "id": "casa-decoracao-banho",
    "name": "Decoracao",
    "parentId": "casa"
  },
  {
    "id": "casa-cozinha",
    "name": "Cozinha",
    "parentId": "casa"
  },
  {
    "id": "casa-mesa",
    "name": "Mesa",
    "parentId": "casa"
  },
  {
    "id": "casa-eletrodomesticos",
    "name": "Eletrodomesticos",
    "parentId": "casa"
  },
  {
    "id": "casa-lavandaria-organiza",
    "name": "Lavandaria e Organizacao",
    "parentId": "casa"
  },
  {
    "id": "casa-festa",
    "name": "Festa",
    "parentId": "casa"
  },
  {
    "id": "casa-jardim",
    "name": "Jardim",
    "parentId": "casa"
  },
  {
    "id": "casa-pilhas-lampadas",
    "name": "Pilhas e Lampadas",
    "parentId": "casa"
  },
  {
    "id": "casa-bricolage",
    "name": "Bricolage",
    "parentId": "casa"
  },
  {
    "id": "brinquedos-construcoes-lego-1",
    "name": "LEGO",
    "parentId": "brinquedos"
  }
];
