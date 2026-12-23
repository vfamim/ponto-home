# ⏰ Ponto Home

O **Ponto Home** é um sistema de controle de ponto eletrônico residencial leve e responsivo, desenvolvido para gerenciar o registro de ponto de funcionários domésticos (como cuidadores, cozinheiros, motoristas e ajudantes) com foco em simplicidade, segurança e custo zero de hospedagem.

O projeto está hospedado no **Supabase** (Banco de Dados e Autenticação) e na **Vercel** (Hospedagem Web unificada do administrador e dos funcionários).

---

## 🛠️ Como Funciona o Sistema

O sistema é dividido em duas experiências integradas em uma única aplicação web responsiva (PWA):

1. **Painel do Administrador ("Boss")**:
   * O administrador se autentica com email e senha na Vercel.
   * Permite cadastrar novos funcionários domésticos e definir seus **PINs rápidos de 4 dígitos**.
   * Exibe em tempo real o histórico completo de batidas de ponto, estatísticas de banco de horas e **localização exata no GPS** onde o ponto foi registrado.
   * Permite gerar e imprimir o **QR Code oficial** que serve como prova física de presença no local de trabalho (ex: parede da cozinha).

2. **Aplicativo do Funcionário ("Worker PWA")**:
   * O funcionário acessa uma rota simplificada no celular: `https://seu-ponto.vercel.app/worker`.
   * Para facilitar o uso diário, ele instala o site como um **aplicativo na tela inicial** (PWA) em 5 segundos.
   * Ele digita seu **PIN de 4 dígitos** em um teclado numérico virtual grande na tela.
   * Escolhe a ação (**ENTRADA**, **SAÍDA**, **ALMOÇO INÍCIO** ou **ALMOÇO FIM**).
   * Escaneia o QR Code físico da parede usando a câmera traseira do celular e o sistema registra automaticamente suas coordenadas **GPS (Latitude/Longitude)**.
   * *Nota*: O fluxo foi simplificado para não exigir selfies, garantindo velocidade de registro e consumo zero de armazenamento em nuvem.

---

## ⚙️ O que precisa configurar

Para colocar o seu próprio sistema de ponto eletrônico residencial no ar, siga as etapas abaixo:

### 1. Banco de Dados (Supabase)
1. Crie uma conta gratuita em **[https://supabase.com](https://supabase.com)** e crie um novo projeto.
2. Acesse a aba **SQL Editor** no painel do Supabase.
3. Crie uma nova query, copie os códigos SQL localizados em `supabase/migrations/` (em ordem numérica) e execute-os no editor. Pule a `010_enable_rls_all.sql`: ela só vale para o banco original, que tem tabelas de outros projetos. Isso criará:
   * As tabelas necessárias (`profiles`, `time_logs`, `app_config`).
   * As políticas de segurança e RLS (Row Level Security).
   * As funções RPC seguras de validação de PIN (`verify_pin` e `register_time_log_by_pin`).
   * A camada read-only de observabilidade para Jaime (`jaime_attendance_report` e views `jaime_*`).

### 2. Configurar Variáveis de Ambiente (.env)
Na raiz do projeto, execute o script interativo de configuração:

```bash
./scripts/setup-production.sh
```

O terminal solicitará que você insira:
* **URL do Supabase**: Disponível no dashboard do Supabase em *Project Settings > API > Project URL*.
* **Anon Key**: A chave pública anônima disponível em *Project Settings > API > anon public*.

O script gerará automaticamente os arquivos `.env` necessários nos diretórios corretos do monorepo.

### 3. Criar o Primeiro Administrador ("Boss")
1. No dashboard do Supabase, acesse **Authentication > Users**.
2. Clique em **Add user** e crie uma conta com o e-mail do administrador.
3. Marque a opção para confirmar o e-mail automaticamente.
4. No SQL Editor, atualize o perfil deste usuário recém-criado para atribuir a função administrativa (`role = 'boss'`):
   ```sql
   UPDATE public.profiles SET role = 'boss' WHERE email = 'email_do_administrador@teste.com';
   ```

### 4. Hospedagem (Vercel)
Para publicar a aplicação web e PWA para acesso nos celulares:
1. Instale a CLI da Vercel ou utilize a importação direta integrada ao GitHub.
2. A partir da raiz do projeto, rode o comando:
   ```bash
   npx vercel --prod
   ```
3. A Vercel detectará as configurações contidas em `vercel.json` e publicará o site com HTTPS automático.

---

## 🆘 Comandos de Desenvolvimento Local

O projeto utiliza um monorepo gerenciado via `pnpm`:

```bash
# Iniciar painel e PWA localmente
pnpm dev:web

# Rodar a suíte completa de testes
pnpm test

# Executar a verificação de integridade do TypeScript
pnpm typecheck

# Rodar tudo o que o CI exige, antes de abrir um PR
pnpm verify
```

## 🧭 Como contribuir

* **Contexto para agentes e pessoas:** [`AGENTS.md`](AGENTS.md)
* **Specs:** toda mudança de comportamento começa em [`docs/specs/`](docs/specs/README.md)
* **CI/CD e quality gates:** [`docs/04-OPERATIONS/ci-cd.md`](docs/04-OPERATIONS/ci-cd.md)
