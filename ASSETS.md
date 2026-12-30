# Modelos usados

Todos são de Kay Lousberg (KayKit), licença CC0: https://kaylousberg.com

| Pacote | O que usamos | No jogo |
|---|---|---|
| https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0 | árvores, pedras, casas | florestas, pedregulhos, casas |
| https://github.com/KayKit-Game-Assets/KayKit-Halloween-Bits-1.0 | pinheiros, árvores secas, lampião | florestas, pântano, abismo, ruas |
| https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 | cavaleiro, maga, ladino, bárbaro (parado, andando, golpe) | herói, moradores e outros jogadores (`animado()` em `src/render.js`) |

Conversão: `python3 tools/modelos.py PASTA_DOS_PACOTES` gera `src/modelos.js`; `python3 tools/personagens.py PASTA_DOS_GLB` gera `src/personagens.js`.
