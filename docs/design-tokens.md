# Design Tokens do Prisma

Fundação visual para a adoção do design system **Clay.ton** (Etapa 1) e componentes base (Etapa 2). Os valores ficam em
`src/styles/tokens.css` e viram utilitários do Tailwind em `src/index.css`. Componentes novos
ou migrados usam **só os tokens semânticos**: nada de hex, `bg-white` ou `text-slate-*` novos.

> O nome **Prisma** e o logo (`src/components/ui/Logo.tsx`, `public/favicon.svg`) não seguem
> os tokens: usam os valores congelados `--color-prisma-*` e `--font-prisma`.

## Camadas

| Camada | Onde | Exemplo | Quem usa |
|---|---|---|---|
| Primitivos | `tokens.css` (`--ds-noite`, `--ds-anil`, `--ds-radius-24`…) | `#2D56D4` | Só os semânticos |
| Semânticos | `tokens.css` (`--ds-surface`, `--ds-fg-muted`…), um valor por tema | `var(--ds-anil)` | CSS próprio, se precisar |
| Utilitários | `index.css` (`@theme inline`) | `bg-surface`, `text-fg-muted` | Componentes |
| Legado | `index.css` (`@theme`: `brand-*`, `slate-*`, `emerald-*`…) | `bg-brand-600` | Componentes ainda não migrados |

## Paleta (primitivos)

| Nome | Claro | Escuro | Uso |
|---|---|---|---|
| Noite | `#030324` | `#030324` | Texto principal (claro), véu |
| Anil | `#2D56D4` | `#5679F0` | Ação, foco, destaque |
| Marinho | `#2C489F` | `#2C489F` | Hover da ação, texto sobre Céu |
| Azul | `#86ABF8` | `#7FA8FF` | Destaque leve, link no escuro |
| Céu | `#DBE7FF` | — | Fundo suave, seleção |
| Névoa | `#F5F7FF` | — | Fundo da aplicação, texto sobre cor cheia |

A escala legada `brand-*`/`blue-*` foi alinhada a essa paleta (50 Névoa, 200 Céu, 400 Azul,
600 Anil, 800 Marinho), então as telas atuais já usam o Anil do Clay.ton.

## Cores semânticas

| Utilitário | Papel |
|---|---|
| `bg-canvas` | Fundo da aplicação (o `body` já usa, com a grade de pontos) |
| `bg-surface` | Cartões, painéis, linhas de tabela |
| `bg-surface-raised` | Menus, popovers, modais |
| `bg-surface-sunken` | Colunas do Kanban, poços, cabeçalhos de tabela |
| `bg-overlay` | Véu atrás de modais |
| `border-line` / `border-line-strong` / `divide-divider` | Bordas de cartão / campos / divisórias |
| `text-fg` / `text-fg-muted` / `text-fg-subtle` | Texto principal / secundário / terciário |
| `text-fg-inverse`, `text-link` | Texto sobre cor cheia, links |
| `bg-primary` `hover:bg-primary-hover` `text-on-primary` | Botão principal (um por área) |
| `bg-primary-soft` `text-primary-soft-fg` | Destaque suave, etiqueta, item ativo |
| `bg-secondary` `hover:bg-secondary-hover` `text-secondary-fg` `border-secondary-border` | Botão secundário |
| `bg-hover`, `bg-selected` | Hover de linha/item, item selecionado |
| `success` `warning` `danger` `info` (+ `-soft`, `-fg`) | Feedback: base para ícone e borda, `-soft` de fundo, `-fg` texto sobre o `-soft` |
| `bg-disabled` `text-disabled-fg` | Desabilitado |

Status, prioridade e etapas do fluxo do Prisma **não** usam as cores de canais e estágios do
Clay.ton. Quando forem migrados, ganham tokens próprios a partir dos de feedback.

Contraste conferido (WCAG AA, texto 4,5:1) para todos os pares texto/fundo acima nos dois temas.
Dois valores do Clay.ton foram ajustados para isso: texto terciário claro `#6B6C70` (era `#747579`)
e botão primário escuro `#4366DE` (o Anil `#5679F0` com texto branco fica em 3,9:1).

## Tipografia

Outfit. Pesos: 400 para ler, 600 para títulos, rótulos e botões.

| Utilitário | Tamanho/linha | Peso | Uso |
|---|---|---|---|
| `text-display` | 36/40 | 600 | Título principal de página |
| `text-title` | 28/32 | 600 | Título de modal |
| `text-section` | 20/28 | 600 | Título de seção |
| `text-subtitle` | 16/22 | 600 | Subtítulo, título de cartão |
| `text-body` | 16/24 | 400 | Leitura longa (descrição, comentários) |
| `text-body-sm` | 14/20 | 400 | Texto padrão de listas, Kanban, tabelas, painéis |
| `text-button` | 14/20 | 600 | Botões |
| `text-label` | 13/18 | 600 | Rótulos de campo |
| `text-badge` | 12/16 | 600 | Selos e etiquetas |
| `text-overline` | 12/16 | 600 (+0,06em) | Sobretítulo, com `uppercase` |
| `text-micro` | 11/14 | 600 | Menor texto lido (contadores, datas em cartão) |

**Densidade:** o Prisma usa 12px (`text-xs`) em boa parte das telas. Na migração, o texto de
apoio de cartões e linhas vai para `text-body-sm` (14px) ou `text-badge`/`text-micro`, nunca
abaixo de 11px. `text-body` (16px) não substitui o texto de listas e Kanban.

## Raios

| Utilitário | Valor | Uso |
|---|---|---|
| `rounded-thumb` | 8px | Miniatura |
| `rounded-tooltip` | 10px | Balão, tooltip |
| `rounded-field` | 12px | Campo, item pequeno |
| `rounded-item` | 16px | Item de menu |
| `rounded-tile` | 20px | Cartão do Kanban, célula |
| `rounded-card` | 24px | Cartão, painel de conteúdo |
| `rounded-panel` | 28px | Painel grande, coluna |
| `rounded-modal` | 36px | Modal, popup |
| `rounded-pill` | 999px | Botões, chips, selos |

Regra do Clay.ton: raio de fora = raio de dentro + padding. As classes antigas (`rounded-lg`,
`rounded-2xl`…) continuam com os valores do Exitus DS 2.0 até a migração.

## Espaçamento

A escala numérica do Tailwind (`p-1` = 4px) continua valendo. Atalhos semânticos:

| Utilitário (p-, gap-, m-…) | Valor | Uso |
|---|---|---|
| `tight` | 4px | Ícone e texto |
| `field` | 6px | Rótulo e campo |
| `inline` | 8px | Chips e botões lado a lado |
| `stack` / `grid` | 12px | Itens empilhados / entre cartões |
| `card` / `form` | 16px | Padding de cartão / entre campos |
| `card-lg` | 20px | Padding de modal e painel |
| `section` / `page` | 24px | Entre seções / margem da página |

O Clay.ton usa 40px de margem de página; o Prisma fica em 24px para manter a densidade.

## Sombras e foco

| Utilitário | Uso |
|---|---|
| `shadow-card` | Cartão em repouso |
| `shadow-hover` | Cartão sob o mouse |
| `shadow-raised` | Elemento elevado (painel flutuante) |
| `shadow-popover` | Menus, popovers, modais |
| `shadow-focus` | Anel de foco (já aplicado em `:focus-visible` globalmente) |

Azuladas no claro; no escuro, escuras e curtas, sem brilho.

## Temas

- Claro é o padrão (`:root`). O escuro vale com `data-theme="dark"` no `<html>`.
- `index.html` aplica o tema salvo em `localStorage['prisma:tema']` (`'dark'` ou `'light'`)
  antes da primeira pintura, sem piscar. Sem escolha salva, fica o claro; a preferência do
  sistema (`prefers-color-scheme`) **ainda não** é seguida de propósito.
- **O tema escuro ainda não é oferecido na interface.** Os componentes atuais usam classes do
  tema claro (`bg-white`, `text-slate-*`, `border-slate-*`); ligar o escuro agora deixaria
  cartões brancos sobre fundo escuro. O seletor de tema entra quando as telas estiverem migradas.
- Para conferir o escuro durante o desenvolvimento: no console,
  `localStorage.setItem('prisma:tema', 'dark')` e recarregar (volte com `'light'`).

## Migração (de → para)

| Hoje | Semântico |
|---|---|
| `bg-white` (cartão) | `bg-surface` |
| `bg-slate-50` / `bg-slate-100` (poço, coluna) | `bg-surface-sunken` |
| `border-slate-200` / `border-slate-100` | `border-line` |
| `border-slate-300` (campo) | `border-line-strong` |
| `text-slate-900` / `-800` | `text-fg` |
| `text-slate-700` / `-600` | `text-fg-muted` |
| `text-slate-500` / `-400` | `text-fg-subtle` |
| `bg-brand-600 hover:bg-brand-700 text-white` | `bg-primary hover:bg-primary-hover text-on-primary` |
| `bg-brand-50` / `bg-brand-100` (destaque) | `bg-primary-soft` |
| `bg-emerald-50 text-emerald-600` | `bg-success-soft text-success-fg` |
| `bg-amber-50 text-amber-600` | `bg-warning-soft text-warning-fg` |
| `bg-rose-50 text-rose-600` | `bg-danger-soft text-danger-fg` |
| `bg-brand-950/50` (véu) | `bg-overlay` |
| `shadow-sm` / `shadow-xs` (cartão) | `shadow-card` |
| `shadow-lg` / `shadow-xl` (menu, modal) | `shadow-popover` |
| `rounded-2xl` (cartão 24px) | `rounded-card` |
| `font-bold` / `font-extrabold` | `font-semibold` (600), ou o peso embutido do `text-*` semântico |

## Etapa 2 — componentes base e ajustes globais

**Componentes** (`src/components/ui/`):

| Componente | Uso |
|---|---|
| `Button` | `variant`: `primary` (um por área), `secondary`, `soft`, `ghost`, `danger`; `size`: `sm` (32px), `md` (40px), `lg` (48px); `loading`, `block` |
| `IconButton` | Botão redondo só com ícone; `aria-label` obrigatório |
| `Card` | `padding`: `none`/`sm`/`md`/`lg`; `interactive` (hover com borda Azul e sombra); `sunken` |
| `Modal` | Superfície elevada, raio 28, título `text-section`, fechar com `IconButton` |
| `ConfirmDialog`, `EmptyState` | Usam `Button` |
| `Badge` e derivados | `text-badge`; verde/âmbar/vermelho/neutro pelos tokens de feedback; azul e roxo continuam nas cores de status/papel do Prisma |
| `ProgressBar`, `Avatar` | Tokens; os tons dos avatares são fixos (identificam a pessoa) |

**Campos** (classes em `index.css`): `ds-input` (input, select, textarea), `ds-label`, `ds-help`.
`aria-invalid="true"` deixa a borda em erro. Já usados em Sprints e no fluxo de etapas.

**Ajustes globais** (valem para todas as telas sem mudar classes):

- Pesos: `font-bold`, `font-extrabold` e `font-black` passam a 600 (o Clay.ton usa só 400/600).
  O logo fixa o próprio peso (`font-[800]`).
- `text-slate-900` passa a Noite (`#030324`), o texto principal do Clay.ton.
- Fundo: o degradê com manchas azul e lilás do Clay.ton (`body::before`, cores `--ds-blob-*` e
  `--ds-glow-*` em `tokens.css`) substitui a grade de pontos.

O modal usa raio 28 (e não os 36 do popup do Clay.ton): os modais do Prisma são largos e com
formulários longos.

## Etapa 3 — telas nos tokens

Telas migradas para os utilitários semânticos: Dashboard, Projetos (visão geral, detalhe,
modal, fluxo de etapas, resumo), Minhas Tarefas, Caixa de entrada, Equipe e convites,
cabeçalho, busca global, login, redefinição de senha, autorização OAuth, workspace, nova
tarefa (`TaskModal`, `StatusSelect`, `TagPicker`) e exclusão de status.

Troca aplicada (mesmo visual no claro, pronto para o escuro):

| Antes | Depois |
|---|---|
| `bg-white` (cartão, painel, menu) | `bg-surface` |
| `text-slate-900/800` · `700/600` · `500` · `400` | `text-fg` · `text-fg-muted` · `text-fg-subtle` · `text-fg-placeholder` |
| `border-slate-200` · `300` · `100`, `divide-slate-100` | `border-line` · `border-line-strong` · `border-divider`, `divide-divider` |
| `bg-slate-50/100` · `hover:bg-slate-50/100` | `bg-surface-sunken` · `hover:bg-hover` |
| `shadow-2xs` / `shadow-sm` em cartão · `shadow-xl/2xl` em menu | `shadow-card` · `shadow-popover` |
| `rose`/`emerald`/`amber` de mensagens | `danger`/`success`/`warning` (`-soft`, `-fg`) |
| Botão `bg-brand-600 text-white hover:bg-brand-700` | `bg-primary text-on-primary hover:bg-primary-hover`, sem sombra colorida |
| Campos de formulário à mão | `ds-input` (com `min-h-9 text-xs` para manter a densidade) |

Ficam brancos de propósito: elementos sobre fundo colorido (ponto do banner, botão do
banner, bolinha de interruptor). O logo mantém a própria sombra. O `index.html` pinta o fundo
(`--ds-canvas`) antes do CSS carregar, para a tela de carregamento não piscar em branco.

## Etapa 4 — restante das telas

Kanban, Lista, Calendário, visão por responsável, menu lateral, painel da tarefa
(`TaskDetailModal`, `WorkflowPanel`, comentários e menções) e Sprints passaram pela mesma
troca da Etapa 3. Fundos translúcidos (`bg-slate-50/50`) viram `bg-surface-sunken/50`,
mantendo a transparência. Seleções sólidas (`bg-brand-600 text-white`) viram
`bg-primary text-on-primary`; os chips pretos (`bg-slate-800`) viram `bg-fg text-fg-inverse`,
que se invertem no escuro.

## Etapa 5 — tema escuro

- **Seletor:** menu do usuário (cabeçalho) → "Tema escuro". Hook `src/hooks/useTheme.ts`:
  grava `localStorage['prisma:tema']`, aplica `data-theme` no `<html>` e sincroniza abas.
  Sem escolha salva, o tema é o claro.
- **Variante `dark:`** (Tailwind): `@custom-variant dark` em `index.css`, ligada ao
  `data-theme="dark"`. Usar só para exceções (ex.: texto Noite sobre o banner Azul).
- **Rede de segurança:** em `index.css`, o bloco `:root[data-theme='dark']` remapeia as
  paletas legadas (slate, brand/blue, emerald, rose/red, amber, violet, sky, orange): tons
  claros de fundo viram véus translúcidos e tons escuros de texto viram tons claros. Os tons
  médios de preenchimento (400–600 de verde/vermelho/âmbar, `brand-400`) não mudam.
- O banner do Dashboard e as abas ativas (`bg-brand-400`) ficam com texto Noite nos dois temas.
