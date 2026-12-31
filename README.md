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
├── index.html              # Landing pública, login, aplicação e SEO
├── privacidade.html        # Política de Privacidade
├── termos.html             # Termos e Condições de Utilização
├── cookies.html            # Política de Cookies
├── protecao-dados.html     # Política de Proteção de Dados
├── direitos-autor.html     # Aviso sobre direitos de autor
├── contactos.html          # Contactos e identificação do responsável
├── assets/
│   ├── logo.svg            # Identidade visual e favicon
│   ├── logo.avif           # Logótipo otimizado
│   └── logo.webp           # Logótipo otimizado
├── css/
│   ├── style.css           # Sistema visual e componentes
│   ├── responsive.css      # Adaptações para tablet e telemóvel
│   ├── premium.css         # Camada premium/elite e glassmorfismo
│   ├── transformacao.css   # Camada 3D: aurora, glass, clay, floating UI
│   └── legal.css           # Estilo das páginas legais
├── js/
│   └── app.js              # Autenticação, permissões, documentos e auditoria
├── arquivos/               # 11 PDFs iniciais
├── robots.txt              # Regras para motores de pesquisa
├── sitemap.xml             # Mapa do site
├── vercel.json             # Publicação estática + cabeçalhos de segurança
└── README.md
```

Os PDFs originais foram mantidos na pasta `arquivos/` e continuam disponíveis através dos endereços `/arquivos/…`.

## Conta técnica inicial

O utilizador técnico **Goenha** é criado automaticamente na primeira execução. A senha inicial **não está guardada em texto simples**: o código contém apenas um resumo SHA-256 com sal (`sha256$sal$hash`). Depois de entrar, o técnico deve alterar a senha em **Utilizadores** — enquanto não o fizer, a aplicação mostra um aviso permanente no topo do perfil.

## Segurança implementada

- **Senhas com hash:** SHA-256 com sal individual por utilizador (`crypto.subtle`), com comparação em tempo constante. Senhas antigas guardadas em texto simples são migradas automaticamente no primeiro carregamento, mantendo as credenciais válidas.
- **Proteção contra força bruta:** após 5 tentativas falhadas, o login é bloqueado com atraso progressivo (60 s a 16 min).
- **Sessão com expiração:** validade máxima de 8 horas e termínio automático após 30 minutos de inatividade; a sessão guarda token aleatório, emissão, expiração e última atividade.
- **Validação de uploads:** limite de 50 MB por ficheiro, bloqueio de extensões executáveis/ativas (`.exe`, `.html`, `.js`, `.php`, `.sh`, …) e sanitização de nomes (sem caminhos, caracteres de controlo ou `<>`).
- **Registo de auditoria local:** eventos de login, falhas, criação/edição/remoção de utilizadores, eliminação de ficheiros e rejeições de upload — sem senhas nem segredos. O perfil técnico pode limpar o registo.
- **XSS:** todos os dados de utilizador são escapados antes de entrar no DOM (`escapeHtml`).
- **Cabeçalhos HTTP** (`vercel.json`): CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`/`frame-ancestors`, COOP/CORP e `X-Robots-Tag` para `/arquivos/`.
- **Páginas legais** publicadas e ligadas no rodapé, com `robots.txt` e `sitemap.xml`.

### Limitações de segurança inerentes à arquitetura estática

A aplicação não tem servidor: autenticação, permissões e armazenamento vivem no navegador. Por isso, **controlos de acesso e hashes não substituem verificação no servidor** — alguém com acesso ao dispositivo pode alterar `localStorage`. Para dados sensíveis ou uso multiusador real é necessário um backend com sessões assinadas, RBAC no servidor e armazenamento centralizado. Nenhum sistema é 100% seguro; a segurança é um processo contínuo.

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
