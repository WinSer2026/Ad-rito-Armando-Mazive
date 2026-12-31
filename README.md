# Repositório de Adérito Mazive

Aplicação web estática para organizar trabalhos, pastas e documentos com login e perfis de acesso. A interface foi organizada para computador, tablet e telemóvel e pode ser publicada diretamente na Vercel.

## Funcionalidades

- Login com nome de utilizador e senha.
- Perfis de **técnico** e **simples**.
- Pastas de documentos, pesquisa e resumo de armazenamento.
- Ordenação compacta de pastas e ficheiros com botões **A–Z/Z–A** e setas temporais.
- Renomeação de pastas e ficheiros com botões de ícone, mantendo o conteúdo e as permissões.
- Download de uma pasta completa em ZIP, gerado no navegador com todos os ficheiros visíveis dessa pasta.
- Apagar pastas e o respetivo conteúdo pelo perfil de técnico, com confirmação antes da ação.
- Carregamento de qualquer tipo de ficheiro, por botão ou arrastar-e-largar.
- Pré-visualização de PDF, imagem, texto, áudio e vídeo.
- Download e pré-visualização de ficheiros guardados no navegador.
- Gestão de utilizadores e níveis de acesso para o técnico.
- Interface responsiva, com menu lateral em ecrãs pequenos.
- Direção visual premium/elite: Carvão (`#1e1e24`), Areia (`#e8e4d9`) e Verde Lima (`#ccff00`) apenas em destaques, com glassmorfismo contido e tabelas legíveis.
- Interface minimalista com menos rótulos redundantes, metadados secundários nos detalhes e blocos responsivos.
- Botões de ação apenas com ícones ou sinais, com `aria-label` e tooltip para acessibilidade e descoberta.
- Estatísticas compactas na mesma linha, inclusive no telemóvel.
- Clique num ficheiro para revelar detalhes, metadados e ações compactas; o olho abre a pré-visualização.
- Seletor de modo claro/escuro no topo, com preferência guardada no navegador.
- Feedback visual breve ao passar o rato, clic ou tocar, com respeito por `prefers-reduced-motion`.

## Perfis e permissões

| Funcionalidade | Técnico | Simples |
| --- | :---: | :---: |
| Aceder ao próprio perfil | ✅ | ✅ |
| Ver pastas e ficheiros do próprio perfil | ✅ | ✅ |
| Criar e carregar ficheiros conforme o nível | ✅ | ✅ |
| Renomear pastas e ficheiros | ✅ | Conforme o nível de escrita |
| Gerir utilizadores e níveis de acesso | ✅ | ❌ |
| Ver a lista de outros utilizadores | ✅ | ❌ |
| Apagar ficheiros | ✅ | ❌ |
| Apagar pastas e o respetivo conteúdo | ✅ | ❌ |

Os perfis simples apenas acedem ao próprio perfil. Não veem outros utilizadores e nunca apresentam a opção de apagar ficheiros ou pastas, mesmo com o nível **Completo**.

### Níveis de acesso dos perfis simples

| Nível | Ver / descarregar | Adicionar | Renomear | Apagar |
| --- | :---: | :---: | :---: | :---: |
| Leitura | ✅ | ❌ | ❌ | ❌ |
| Leitura e escrita | ✅ | ✅ | ✅ | ❌ |
| Completo | ✅ | ✅ | ✅ | ❌ |

O técnico tem administração total e pode apagar ficheiros e pastas. Ao apagar uma pasta, os ficheiros que contém também são removidos da interface e do armazenamento do navegador.

## Estrutura do repositório

```text
├── index.html              # Interface, navegação e componentes
├── assets/
│   └── logo.svg            # Identidade visual e favicon
├── css/
│   ├── style.css           # Sistema visual e componentes
│   ├── responsive.css      # Adaptações para tablet e telemóvel
│   └── premium.css         # Camada premium/elite e glassmorfismo
├── js/
│   └── app.js              # Autenticação, permissões e documentos
├── arquivos/               # 11 PDFs iniciais
├── vercel.json             # Configuração de publicação estática
└── README.md
```

Os PDFs originais foram mantidos na pasta `arquivos/` e continuam disponíveis através dos endereços `/arquivos/…`.

## Conta técnica inicial

O utilizador técnico **Goenha** é criado automaticamente na primeira execução com a senha inicial previamente definida. A senha não é apresentada no ecrã de login nem no formulário de edição. Depois de entrar, o técnico pode criar outros perfis em **Utilizadores**.

## Armazenamento e dados

- Os metadados de utilizadores, pastas e ficheiros ficam em `localStorage`.
- Os ficheiros enviados pelo utilizador ficam em `IndexedDB` no navegador.
- Ao renomear um PDF inicial, o nome novo é usado na interface e no download; o ficheiro original em `arquivos/` continua disponível para pré-visualização.
- Os dados são específicos do navegador e do dispositivo. Para partilhar documentos entre vários dispositivos ou utilizar dados sensíveis em produção, é necessário um backend com autenticação e armazenamento centralizado.

## Desenvolvimento local

Não são necessárias dependências nem uma etapa de compilação:

```bash
python3 -m http.server 8000
```

Abrir `http://localhost:8000` no computador. No tablet ou telemóvel, é preciso aceder ao endereço IP local do computador que executa o servidor. Para um acesso remoto permanente, utilize a versão publicada na Vercel.

## Publicação na Vercel

O projeto é estático e usa `framework: null` no `vercel.json`. Não é necessário comando de build. Depois de ligar o repositório GitHub, publique a pasta raiz; os ficheiros em `arquivos/`, `css/`, `js/` e `assets/` serão servidos diretamente.
