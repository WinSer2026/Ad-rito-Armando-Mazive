# Armazém de Trabalhos

Repositório pessoal para armazenar e organizar trabalhos e documentos, com área de
login, perfis de utilizador e pastas de documentos. Publicado na **Vercel**.

## Funcionalidades

- **Login** com nome de utilizador e senha.
- **Dois tipos de utilizador**
  - **Técnico** — administra o repositório: cria novos utilizadores, define o nível
    de acesso de cada um, acede aos perfis de todos e pode apagar ficheiros.
  - **Simples** — só acede ao **seu próprio perfil**, onde encontra as suas pastas
    de documentos. Não vê a lista de outros utilizadores. **Pode adicionar qualquer
    tipo de ficheiro**, mas **não pode apagar**.
- **Perfis** — cada utilizador tem o seu perfil com pastas de documentos.
- **Pastas** — criar e navegar por pastas; contador de ficheiros por pasta.
- **Ficheiros** — carregar (botão ou arrastar-e-largar), pré-visualizar (PDF, imagem,
  texto, áudio, vídeo) e descarregar. A opção de apagar é exclusiva do técnico.
- **Pesquisa** — procurar ficheiros por nome.
- **Armazenamento** — os documentos iniciais (PDFs) são servidos de `/arquivos/`;
  os ficheiros enviados ficam guardados no navegador em IndexedDB.

## Conta técnica

| Campo | Valor |
| --- | --- |
| Utilizador | `Goenha` |
| Senha | `0123` |
| Tipo | Técnico (administração total) |

A conta técnica fica criada automaticamente no primeiro arranque. É ela que cria os
restantes utilizadores e define o nível de acesso de cada um.

## Níveis de acesso

| Nível | Ver / descarregar | Adicionar | Apagar |
| --- | :---: | :---: | :---: |
| Leitura | ✅ | ❌ | ❌ |
| Leitura e escrita | ✅ | ✅ | ❌ |
| Completo | ✅ | ✅ | ✅ apenas para técnicos |

O nível **Leitura e escrita** é o recomendado para utilizadores simples, pois permite
adicionar ficheiros sem os poder apagar. Utilizadores simples nunca veem a lista de
outros utilizadores nem o botão de apagar, mesmo com o nível **Completo**.

## Estrutura do projeto

```
├── index.html          # página única (login + aplicação)
├── css/style.css       # estilos
├── js/app.js           # lógica (autenticação, perfis, ficheiros)
├── arquivos/           # documentos iniciais (PDFs)
├── vercel.json         # configuração de publicação
└── README.md
```

## Publicação na Vercel

O projeto é uma aplicação estática. Depois de importar o repositório na Vercel, este
recognhece-a automaticamente como *framework estático* e publica o conteúdo da raiz,
incluindo a pasta `arquivos/`. Não é necessário comando de compilação.

> Nota: os dados de utilizadores e os metadados dos ficheiros ficam no navegador
> (localStorage / IndexedDB). Para um repositório com base de dados partilhada entre
> vários dispositivos, seria necessário adicionar um backend.

## Desenvolvimento local

```bash
python3 -m http.server 8000
```

Abrir `http://localhost:8000` e entrar com `Goenha` / `0123`.
