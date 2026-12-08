# Vácuômetro
## Sistema Local de Cronometragem Manual de Pista — Simples, Offline e Escalável

**Autor:** Thiago Boeira (`tcboeira@gmail.com`)  
**Projeto:** Vácuômetro *(nome inspirado em "medir o tempo desde que a empresa responsável nos deixou no vácuo")*  
**Repositório:** [https://github.com/tcboeira/PES-Vacuometro](https://github.com/tcboeira/PES-Vacuometro)  
**Versão Mobile (PWA):** [https://tcboeira.github.io/PES-Vacuometro/PWA/](https://tcboeira.github.io/PES-Vacuometro/PWA/)  
**Tecnologia:** Python 3.10+ (Flask + SQLite) & PWA Offline (HTML/JS/IndexedDB)  
**Data de Atualização:** Dezembro de 2026  
**Status do Projeto:** Ativo / Pronto para Uso em Eventos (Offline, Rede Local e Celular/Tablet)  

---

> [!NOTE]
> **Por que o Vácuômetro existe?**  
> Este projeto nasceu a partir de uma situação desagradável: a equipe/empresa de cronometragem oficial, agendada com muita antecedência e com contrato assinado, simplesmente **não compareceu ao evento**.  
> Na hora, tivemos a ideia de criar uma alternativa emergencial, mas **acabamos não usando durante aquela prova por receio/vergonha de apresentar a ideia improvisada naquele momento**. Logo após o encerramento da corrida, começamos a desenvolver a solução **no próprio celular** e concluímos o projeto logo em seguida — totalizando cerca de **40 minutos a 1 hora** de desenvolvimento com os recursos disponíveis na mão, cobrindo os pontos básicos mas já com estrutura organizada e escalável.

---

## 🧭 Navegação Rápida

| Seção | O que você encontrará | Link Direto |
| :--- | :--- | :--- |
| 📖 **1. História e Visão Geral** | Como o projeto surgiu e o que ele resolve na prática | [Ir para Seção 1](#1-a-história-e-o-que-o-vácuômetro-faz) |
| 💻 **2. Requisitos e Instalação** | Como baixar, instalar o Python e preparar o ambiente passo a passo | [Ir para Seção 2](#2-requisitos-e-como-instalar-do-zero-passo-a-passo) |
| 🚀 **3. Como Usar na Prática** | Do arquivo de atletas até a corrida, ranking e exportação para Excel | [Ir para Seção 3](#3-como-usar-na-prática-do-cadastro-ao-resultado-final) |
| 📸 **Tour Visual (Prints)** | Conheça cada área da tela e veja uma corrida simulada passo a passo | [Ir para Tour Visual](#-tour-visual-e-uso-simulado-passo-a-passo-nas-telas) |
| 📱 **Versão Mobile (PWA)** | App offline para celular/tablet, instalação e prints das 4 abas | [Ir para Versão PWA](#-versão-mobile--tablet-pwa-100-offline) |
| 📁 **4. Arquivos e Scripts** | Explicação técnica do papel de cada arquivo do projeto | [Ir para Seção 4](#4-inventário-e-papel-de-cada-arquivo-e-script) |
| 🗄️ **5. SQLite e Cálculo de Voltas** | Por que usamos SQLite, estrutura das tabelas e matemática das voltas | [Ir para Seção 5](#5-por-que-sqlite-e-como-os-dados-funcionam) |
| 📊 **6. Exportação e Leitura de Dados** | Detalhes das planilhas CSV (`Resumo` e `Parciais`) e leitura direta do banco | [Ir para Seção 6](#6-exportação-e-leitura-dos-dados-consolidados) |
| 🌐 **7. Múltiplas Máquinas e Join Geral** | Como rodar em 2+ computadores (rede local ou 100% offline) e unir resultados | [Ir para Seção 7](#7-operação-em-2-ou-mais-máquinas-e-join-geral-de-resultados) |
| 🔌 **8. Referência da API REST** | Lista técnica de todas as rotas HTTP disponíveis no sistema | [Ir para Seção 8](#8-referência-rápida-da-api-rest) |

---

# PARTE 1 — Guia Simples e Prático (Para Começar Rápido)

## 1. A História e o que o Vácuômetro Faz

Quando a empresa contratada com antecedência e contrato assinado para cronometrar a prova não compareceu ao evento, ficou evidente a necessidade de ter uma alternativa simples que funcionasse **sem internet**, **sem chip eletrônico** e que qualquer pessoa conseguisse operar em um notebook comum apenas digitando o número de peito dos corredores.

Naquele dia, a solução **não chegou a ser usada na prova** — ficamos com vergonha de apresentar a ideia ali na hora —, mas começamos a prototipar **no próprio celular** logo após o evento e finalizamos o código em seguida, somando cerca de **40 minutos a 1 hora** de construção com foco no essencial e base pronta para crescer.

Em vez de depender de uma planilha improvisada (onde é fácil errar uma fórmula, perder a conta de quem já terminou ou misturar largadas), o **Vácuômetro** entrega em uma única tela no navegador:

- **Cálculo automático de voltas pelo tamanho da pista:** você informa quantos metros (ou km) tem uma volta da sua pista (ex.: `1000 m`, `500 m`, `400 m`) e o sistema calcula sozinho quantas voltas cada distância (`3 km`, `5 km`, `10 km`, `21 km`, `42 km`) precisa dar.
- **Largada por ondas (baterias):** permite largar os `3 e 5 km` primeiro, depois `10 e 21 km`, depois `42 km` — cada onda com seu próprio relógio independente.
- **Trava automática de chegada:** quando um atleta completa todas as voltas dele, o sistema apita, marca como **CONCLUÍDO** e **bloqueia novas passagens** daquele número para ninguém registrar voltas extras por engano.
- **Alertas visuais e sonoros:** som diferente para volta comum, **última volta**, **chegada** e **passagem bloqueada**.
- **Ranking provisório ao vivo:** cartões separados por distância mostrando quem está na frente (🥇 🥈 🥉), voltas feitas, tempo e diferença para o líder.
- **Exportação pronta para Excel:** com 1 clique você baixa os resultados consolidados ou volta a volta.

---

## 2. Requisitos e Como Instalar do Zero (Passo a Passo)

### 2.1. Requisitos Básicos (O que você precisa ter no computador)

- **Sistema Operacional:** Windows 10/11 (também funciona em Linux e macOS).
- **Internet:** necessária **apenas na hora de instalar** (para baixar o Python e o Flask). **No dia da corrida funciona 100% offline.**
- **Navegador:** Google Chrome, Microsoft Edge ou Firefox (já vêm no computador).
- **Python 3.10 ou superior:** a linguagem que faz o programa rodar.

### 2.2. Como Instalar o Python (Se você ainda não tem)

1. Acesse o site oficial: [https://www.python.org/downloads/](https://www.python.org/downloads/)
2. Clique no botão amarelo **Download Python**.
3. Abra o instalador baixado.
4. **PASSO MAIS IMPORTANTE:** Na primeira tela do instalador, marque a caixinha lá embaixo chamada **`Add Python to PATH`** (Adicionar Python ao PATH) antes de clicar em **Install Now**.
5. Ao terminar, feche o instalador. Para confirmar que deu certo, abra o **PowerShell** (clique no menu Iniciar, digite `PowerShell` e aperte Enter) e rode:
   ```powershell
   python --version
   ```
   Se aparecer algo como `Python 3.12.x` ou `Python 3.14.x`, está tudo certo!

### 2.3. Como Baixar o Projeto

- **Opção A (Mais simples — Download ZIP):** acesse [https://github.com/tcboeira/PES-Vacuometro](https://github.com/tcboeira/PES-Vacuometro), clique no botão verde **`<> Code`** → **`Download ZIP`**, clique com o botão direito no arquivo baixado → **Extrair Tudo...** e salve em uma pasta fácil (ex.: `C:\PES-Vacuometro`).
- **Opção B (Usando Git):**
  ```powershell
  git clone https://github.com/tcboeira/PES-Vacuometro.git
  cd PES-Vacuometro
  ```

### 2.4. Requisito Específico (`requirements.txt` / Flask)

O sistema usa apenas **uma biblioteca externa**, listada no arquivo `requirements.txt`:

- **`flask>=3.0.0`**: é o micro-servidor web que cria a página `http://localhost:5000` para você usar no navegador.

Para instalar de forma limpa e isolada dentro da pasta do projeto (sem bagunçar outros programas do seu Windows):

1. Abra o **PowerShell** dentro da pasta do projeto *(dica: no Windows Explorer, entre na pasta, clique na barra de endereço lá em cima, digite `powershell` e aperte Enter)*.
2. Crie o ambiente virtual (só precisa fazer na **1ª vez**):
   ```powershell
   python -m venv .venv
   ```
3. Ative o ambiente virtual:
   ```powershell
   .\.venv\Scripts\Activate.ps1
   ```
   *(Se o Windows exibir um erro vermelho de política de execução, rode uma única vez `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` e confirme com `S`, depois repita o comando acima).*
4. Instale o Flask usando o `requirements.txt`:
   ```powershell
   pip install -r requirements.txt
   ```

> [!TIP]
> **Usando Linux ou macOS?**  
> Os comandos são equivalentes: `python3 -m venv .venv`, `source .venv/bin/activate` e `pip install -r requirements.txt`.

---

## 3. Como Usar na Prática (Do Cadastro ao Resultado Final)

### Passo 1: Monte a lista de atletas (`atletas_01.csv`)

Você pode editar o arquivo `atletas_01.csv` no **Excel**, **LibreOffice Calc** ou **Bloco de Notas**, mantendo o cabeçalho na primeira linha e os dados separados por vírgula:

```csv
numero,nome,idade,categoria,distancia_km,total_voltas_alvo
101,Carlos Silva,34,A,5.0,5
102,Mariana Costa,29,B,5.0,5
201,Roberto Dias,42,C,10.0,10
301,Lucas Moura,25,A,3.0,3
```

**O que significa cada coluna:**
- `numero`: número de peito do atleta (apenas números inteiros, ex.: `101`).
- `nome`: nome completo do participante.
- `idade`: idade em anos.
- `categoria`: letra ou código da categoria (ex.: `A`, `B`, `M30`, `F40`).
- `distancia_km`: distância da prova em que o atleta está inscrito (ex.: `3.0`, `5.0`, `10.0`, `21.0`, `42.0`).
- `total_voltas_alvo`: quantidade de voltas *(opcional — se você usar `--pista` na importação ou ajustar a pista no painel depois, o sistema calcula esse número sozinho)*.

### Passo 2: Importe os atletas para o sistema

No PowerShell (com o `.venv` ativo), escolha uma das formas abaixo:

```powershell
# Forma 1: Importa o arquivo padrão atletas_01.csv
python.exe .\import_atletas.py

# Forma 2: Importa informando que 1 volta da sua pista tem 400 metros (recalcula todas as voltas na hora!)
python.exe .\import_atletas.py --pista 400

# Forma 3: Importando outro arquivo CSV qualquer
python.exe .\import_atletas.py --pista 500 --csv .\inscritos_prova.csv
```

### Passo 3: Abra o Painel do Vácuômetro

No PowerShell, execute:

```powershell
python.exe .\app.py
```

O sistema mostrará um resumo no terminal e **abrirá o navegador automaticamente** no endereço `http://localhost:5000`.  
*(Para fechar o sistema ao final do evento, volte ao terminal e aperte `Ctrl + C`).*

### Passo 4: Operação no Dia da Prova

1. **Ajuste a Pista:** No bloco **Configuração da Pista**, digite o tamanho de 1 volta completa (em metros ou km). O sistema mostra na hora a prévia de quantas voltas cada distância dará. Clique em **Aplicar e Recalcular Voltas**.
2. **Organize e Dê a Largada das Ondas:**
   - O sistema já vem com 3 ondas prontas: **Onda 1 (3 e 5 km)**, **Onda 2 (10 e 21 km)** e **Onda 3 (42 km)** — você pode criar novas ou editar antes de largar.
   - Na hora da largada de cada pelotão, clique em **▶ Largar** na onda correspondente (ou em **▶ Largar Todas Pendentes** se for largada única).
3. **Registre os Atletas na Passagem:**
   - Clique na caixa grande **Número do Atleta** (ela fica com foco automático).
   - Conforme os atletas passarem, digite o número e aperte **Enter**.
   - Se passarem 2 ou 3 juntos, digite separados por espaço: `101 301 102` e aperte **Enter**.
   - Preste atenção nos avisos:
     - 🟦 **Passagem normal:** bip curto.
     - 🟨 **ÚLTIMA VOLTA:** aviso piscando em amarelo + som de sino.
     - 🟩 **CHEGADA (CONCLUÍDO):** aviso verde + som agudo duplo. A partir daqui o número é travado e não aceita mais registros.
     - 🟥 **BLOQUEADO:** aviso vermelho + som grave (acontece se o atleta já terminou, se a onda dele ainda não largou ou se já foi encerrada).
4. **Acompanhe o Ranking e Encerre:**
   - Veja a **Classificação Geral** à direita e o **Ranking Provisório por Distância** logo abaixo.
   - Quando terminar o tempo de uma onda, clique em **⏹ Encerrar** (ou **⏹ Encerrar Todas** no topo) para congelar o cronômetro.
5. **Baixe as Planilhas Finais:**
   - Clique em **⬇ Exportar Resumo (CSV)** e **⬇ Exportar Parciais (CSV)** no topo da tela e abra direto no Excel.

### Passo 5: Como Limpar os Dados ou Começar do Zero

- **Para repetir a corrida com os mesmos atletas (zerar só os tempos e passagens):**
  - Clique no botão **↺ Nova Prova** no topo direito da tela.
- **Para começar 100% do zero (trocar toda a lista de atletas e restaurar as ondas padrão):**
  1. Feche o servidor (`Ctrl + C` no terminal).
  2. Apague o arquivo do banco de dados:
     ```powershell
     Remove-Item .\cronometragem.db
     ```
  3. Importe a nova lista (`python.exe .\import_atletas.py`) e suba o painel novamente (`python.exe .\app.py`).

---

## 📸 Tour Visual e Uso Simulado (Passo a Passo nas Telas)

Abaixo você vê cada bloco do **Vácuômetro** no navegador e uma **simulação completa de prova em andamento**, mostrando exatamente o que acontece na prática:

### 1. Visão Geral do Painel Inicial
Ao abrir `http://localhost:5000`, toda a operação fica concentrada em uma única página: resumo de inscritos no topo, cronômetro principal à direita, configuração da pista, controle de ondas, entrada de atletas, classificação geral e ranking provisório por distância.

![Visão geral do painel inicial do Vácuômetro](_img/01_painel_inicial.png)

---

### 2. Configuração da Pista (Cálculo Automático de Voltas)
Na área destacada em rosa, você informa quantos **metros (`m`)** ou **quilômetros (`km`)** tem **1 volta completa** da pista. Antes mesmo de clicar em **Aplicar e Recalcular Voltas**, as etiquetas exibem a prévia exata para cada distância (`3 km → 3 volta(s)`, `5 km → 5 volta(s)`, `10 km → 10 volta(s)`, `21 km → 21 volta(s)`, `42 km → 42 volta(s)`).

![Configuração da distância da pista e prévia de voltas](_img/02_config_pista.png)

---

### 3. Controle de Ondas / Baterias Independentes
Aqui você organiza os pelotões da prova. O sistema já inicia com **Onda 1 (3 e 5 km)**, **Onda 2 (10 e 21 km)** e **Onda 3 (42 km)** — cada uma com seu próprio cronômetro e botões individuais (**▶ Largar**, **✎ Editar**, **✕**), além de **+ Nova Onda** e **▶ Largar Todas Pendentes**.

![Painel de controle de ondas e baterias](_img/03_largada_ondas.png)

---

### 4. Campo de Digitação de Voltas e Classificação Geral
À esquerda fica a caixa grande **Número do Atleta (Espaço para múltiplos)** — que permanece **bloqueada por segurança** até que pelo menos uma onda tenha largado. À direita, a tabela **Classificação Geral** permite filtrar por distância, categoria ou buscar por número/nome em tempo real.

![Entrada de número do atleta e tabela de classificação geral](_img/04_controle_atleta-digitacao_voltas.png)

---

### 5. Painel de Ranking Provisório por Distância
Na parte inferior da tela, o Vácuômetro separa automaticamente um cartão para cada distância com atletas cadastrados (`3 km`, `5 km`, `10 km`, etc.), atualizando posições, voltas, tempo e diferença para o líder a cada 3 segundos.

![Ranking provisório separado por distância](_img/05_ranking.png)

---

### 6. Exportação de Dados (CSV) e Reinício Rápido (`Nova Prova`)
No cabeçalho superior ficam os botões de ação global: **⬇ Exportar Resumo (CSV)** (classificação consolidada), **⬇ Exportar Parciais (CSV)** (volta a volta) e **↺ Nova Prova** (limpa passagens e zera relógios mantendo atletas e ondas).

![Botões de exportação CSV e Nova Prova no cabeçalho](_img/06_exporta-renova.png)

---

### 7. Uso Simulado — Prova em Andamento, Alertas e Trava de Conclusão
Nesta simulação com apenas a **Onda 1 (3 e 5 km)** em andamento (`00:00:53.72`), observe os três comportamentos destacados:
- **Onda 1 ativa e demais aguardando:** apenas a Onda 1 mostra `EM ANDAMENTO` e o botão **⏹ Encerrar**; a Onda 2 e a Onda 3 continuam paradas com seus relógios zerados.
- **Feed de Alertas Inteligentes (esquerda):**
  - Azul: passagens normais (`Passagem: Nº 101`, `Nº 102`) e até registro emergencial de número não cadastrado (`Nº 202 — Volta 1/0`).
  - Amarelo (`🔔 ÚLTIMA VOLTA!`): aviso visual e sonoro quando falta 1 volta para o atleta concluir (`Nº 101 — 4/5`).
  - Verde (`🏁 CHEGADA!`): conclusão exata das voltas (`Nº 301 — 3/3` e `Nº 102 — 5/5`).
  - Vermelho (`⛔ passagem ignorada`): ao tentar digitar novamente o **`Nº 301` (Lucas Moura)** após ele já ter completado `3/3`, o sistema **bloqueia e não soma volta extra**.
- **Classificação Geral (direita):** exibe `CONCLUÍDO (5/5)` para `102 Mariana Costa`, `CONCLUÍDO (3/3)` para `301 Lucas Moura`, `ÚLTIMA VOLTA (4/5)` para `101 Carlos Silva` e `Aguardando` para `201 Roberto Dias` (da Onda 2).

![Simulação de prova em andamento com alertas e bloqueio após conclusão](_img/07_exemplo_de_marcacao.png)

---

### 8. Uso Simulado — Ranking Preenchido após Encerramento da Onda
Após clicar em **⏹ Encerrar** na Onda 1, os cartões de `3 km` e `5 km` passam automaticamente para **`Final / Encerrado`**, exibindo o pódio com medalhas (🥇 `301 Lucas Moura` em `00:00:24.92`; 🥇 `102 Mariana Costa` em `00:00:45.39` e 🥈 `101 Carlos Silva` com `-1 volta(s)`), enquanto o cartão de `10 km` continua `Aguardando` de forma totalmente independente.

![Ranking provisório e final preenchido por distância](_img/08_ranking_preenchido.png)

---

## 📱 Versão Mobile / Tablet (PWA 100% Offline)

Pensando no cenário em que **não há notebooks na largada/chegada, mas todo mundo tem um celular no bolso**, o Vácuômetro conta também com a pasta **`PWA/`** — um **Progressive Web App (PWA)** publicado diretamente no GitHub Pages em:

👉 **[https://tcboeira.github.io/PES-Vacuometro/PWA/](https://tcboeira.github.io/PES-Vacuometro/PWA/)** *(atenção ao `/PWA/` em maiúsculas)*

### O que muda no Celular / Tablet
- **Zero instalação de Python:** roda direto no navegador do **Android**, **iPhone** ou **iPad**.
- **100% Offline (Modo Avião):** após abrir 1 única vez com internet, o *Service Worker* grava todo o aplicativo em cache e o **IndexedDB** guarda atletas, ondas e passagens localmente com segurança.
- **Recursos de Campo:** teclado numérico gigante para o polegar, controle rápido de ondas (**Largar**, **Encerrar**, **Reabrir** e **Reiniciar**) na própria tela de registro, **☀️ Modo Sol** (alto contraste ao ar livre), **Wake Lock** (evita que a tela apague), vibração tátil, importação/exportação nativa de **Excel (`.xlsx`)** além de CSV, e **Join Geral** entre múltiplos celulares via backup JSON.

### Como Instalar no Telefone
1. Acesse **`https://tcboeira.github.io/PES-Vacuometro/PWA/`** no celular.
2. Siga conforme seu navegador:
   - **Android (Chrome):** toque em **📲 Instalar App** no topo ou no menu `⋮` → **Instalar aplicativo** *(o ícone aparece após ~10 s na gaveta de aplicativos em `Vácuômetro`)*.
   - **Android (Edge):** toque no menu **`☰`** (inferior direito) → **Adicionar ao telefone** → **Instalar**.
   - **iPhone / iPad (Safari):** toque em **Compartilhar (`⬆️`)** → **Adicionar à Tela de Início**.

### Tour Visual da Versão Mobile (As 4 Abas do PWA)

#### Aba 1 — ⏱️ Registrar (Cronômetro, Controle de Ondas e Teclado Numérico)
Tela principal de operação na pista: mostra o resumo da prova, status de cache offline/tela acesa, botão **☀️ Modo Sol**, **📲 Instalar App**, relógio principal, teclado numérico grande (`0–9`, `Espaço`, `⌫`, `Limpar`, `✓ REGISTRAR`) e botão **↩ Desfazer Última Passagem**. *(Na versão mais recente do PWA, esta tela também traz o **Controle Rápido de Ondas** com botões diretos de Largar, Encerrar e Reiniciar logo acima do campo de entrada).*

| Aba Registrar (`0_pwa_tela01.png`) |
| :---: |
| <img src="_img/0_pwa_tela01.png" width="270" alt="Tela Registrar do Vácuômetro PWA"/> |

#### Aba 2 — 🚦 Ondas / Pista (Configuração da Pista e Baterias)
Define a metragem da pista (`m`/`km`) com prévia automática de voltas e gerencia todas as ondas (**+ Nova Onda**, **▶ Largar Pendentes**, **▶ Largar**, **⏹ Encerrar**, **↩ Reabrir**, **↺ Reiniciar**, **✎ Editar** e **✕ Excluir**).

| Configuração da Pista (`0_pwa_tela02.png`) | Controle das 3 Ondas (`0_pwa_tela02a.png`) |
| :---: | :---: |
| <img src="_img/0_pwa_tela02.png" width="270" alt="Configuração da pista no PWA"/> | <img src="_img/0_pwa_tela02a.png" width="270" alt="Controle de ondas e baterias no PWA"/> |

#### Aba 3 — 🏆 Ranking (Provisório por Distância e Classificação Geral)
Filtros por distância e categoria, cartões individuais por distância com medalhas (🥇 🥈 🥉), voltas, tempo e diferença para o líder, seguidos da tabela completa **Classificação Geral** com busca por número ou nome.

| Ranking por Distância (`0_pwa_tela03.png`) | Classificação Geral (`0_pwa_tela03a.png`) |
| :---: | :---: |
| <img src="_img/0_pwa_tela03.png" width="270" alt="Ranking provisório por distância no PWA"/> | <img src="_img/0_pwa_tela03a.png" width="270" alt="Classificação geral no PWA"/> |

#### Aba 4 — ⚙️ Dados / Join (Importação, Excel/CSV, Compartilhamento e Join Offline)
Centraliza a importação de planilhas de atletas (com suporte atual a **`.xlsx` e `.csv`** + modelo pronto), cadastro rápido de **Atleta Avulso**, exportação/compartilhamento sem cabos (Excel `.xlsx` em 2 abas, CSV e Backup JSON), **🔗 Join Geral** para mesclar arquivos de 2 ou mais celulares com janela anti-duplicidade e reinício da prova (**↺ Nova Prova** / **🗑️ Restaurar Padrão de Fábrica**).

| Importar e Avulso (`0_pwa_tela04.png`) | Exportar e Compartilhar (`0_pwa_tela04a.png`) | Join Geral e Limpeza (`0_pwa_tela04b.png`) |
| :---: | :---: | :---: |
| <img src="_img/0_pwa_tela04.png" width="240" alt="Importação e cadastro avulso no PWA"/> | <img src="_img/0_pwa_tela04a.png" width="240" alt="Exportação e compartilhamento no PWA"/> | <img src="_img/0_pwa_tela04b.png" width="240" alt="Join geral e limpeza no PWA"/> |

---

# PARTE 2 — Documentação Técnico-Teórica e Operação Avançada

## 4. Inventário e Papel de Cada Arquivo e Script

| Arquivo | Tipo | Papel Técnico na Arquitetura |
| :--- | :--- | :--- |
| **`app.py`** | Servidor Web & API | Aplicação **Flask** que serve a SPA (HTML/CSS/JS embutido em `HTML_TEMPLATE`), expõe a API REST (`/api/*`), gerencia portas livres via `socket`, abre o navegador com `threading.Timer` e aceita flags CLI (`--host`, `--porta`, `--sem-navegador`). |
| **`crono_config.py`** | Módulo Compartilhado | Centraliza constantes (`DEFAULT_PISTA_METROS`, `ONDAS_PADRAO`), resolução de caminhos relativos a `SCRIPT_DIR`, fábrica de conexão SQLite (`get_db`), inicialização idempotente do schema (`init_db`), helpers de ondas (`get_baterias_map`) e cálculo exato de voltas (`calcular_voltas_alvo`). |
| **`import_atletas.py`** | Utilitário CLI | Script de carga em lote via `csv.DictReader` com encoding `utf-8-sig` (remove BOM automaticamente) e normalização de cabeçalhos. Suporta `--pista`, `--csv` e `--db`, gravando os atletas via `INSERT OR REPLACE`. |
| **`atletas_01.csv`** | Massa de Dados | Arquivo CSV de referência com os campos cadastrais esperados pelo importador. |
| **`requirements.txt`** | Manifesto de Dependências | Declara a dependência mínima `flask>=3.0.0`. Todo o restante usa exclusivamente a biblioteca padrão do Python (`sqlite3`, `csv`, `decimal`, `argparse`, `socket`, `webbrowser`). |
| **`cronometragem.db`** | Banco de Dados | Arquivo único SQLite gerado automaticamente na primeira execução de `app.py` ou `import_atletas.py`. |
| **`_img/`** | Imagens / Documentação | Capturas de tela ilustrativas da versão Desktop (`01_*.png` a `08_*.png`) e da versão Mobile PWA (`0_pwa_*.png`) exibidas neste `README.md`. |
| **`PWA/`** | Aplicativo Web Offline (Mobile) | Versão 100% estática e offline-first (`index.html`, `styles.css`, `core.js`, `db.js`, `xlsx_lite.js`, `app.js`, `manifest.json`, `sw.js`, `icons/`) para uso em celulares/tablets via GitHub Pages. |

### Fluxo de Dados da Arquitetura

```mermaid
flowchart LR
    CSV["atletas_01.csv<br/>(Planilha de Inscritos)"] -->|"import_atletas.py<br/>(UTF-8-SIG + --pista)"| DB[("cronometragem.db<br/>SQLite Local")]
    CFG["crono_config.py<br/>(Schema, Ondas e Decimal)"] --> DB
    CFG --> APP["app.py<br/>(Servidor Flask + API REST)"]
    DB <-->|"Leitura e Escrita ACID"| APP
    APP <-->|"HTTP / JSON Polling 3s"| UI["Navegador Web<br/>(Painel Operador / Ranking)"]
    APP -->|"UTF-8 BOM + ';'"| EXP["Planilhas CSV<br/>(Resumo e Parciais)"]
```

### 4.1. Bibliotecas e Importações Utilizadas nos Scripts

Quase toda a aplicação apoia-se na **Biblioteca Padrão do Python** (já incluída na instalação oficial), exigindo apenas **1 biblioteca externa** (`Flask`):

| Biblioteca / Módulo | Origem | O que é e para que serve no Vácuômetro |
| :--- | :--- | :--- |
| **`flask`** (`Flask`, `Response`, `jsonify`, `render_template_string`, `request`) | Externa (`requirements.txt`) | Micro-framework web que sobe o servidor HTTP local, renderiza a página HTML do painel, recebe os JSONs de passagem/ondas e entrega os downloads CSV. |
| **`sqlite3`** | Nativa do Python | Driver oficial do banco SQLite embutido. Permite criar tabelas, gravar passagens e consultar classificações diretamente no arquivo `cronometragem.db`. |
| **`csv`** e **`io`** | Nativa do Python | `csv` lê o arquivo de atletas (`DictReader`) e gera os relatórios com separador `;`; `io.StringIO` monta o CSV em memória antes do download HTTP. |
| **`decimal`** (`Decimal`, `ROUND_CEILING`) | Nativa do Python | Aritmética decimal exata usada no cálculo de voltas alvo, evitando erros de arredondamento de ponto flutuante binário (`float`). |
| **`argparse`** | Nativa do Python | Interpreta argumentos de linha de comando (`--host`, `--porta`, `--sem-navegador`, `--pista`, `--csv`, `--db`) e gera o `--help` automático. |
| **`socket`** | Nativa do Python | Verifica portas TCP disponíveis (`encontrar_porta_livre`) e descobre o IP local da máquina para acesso em rede. |
| **`threading`** e **`webbrowser`** | Nativa do Python | Agenda a abertura automática da aba do navegador (`webbrowser.open_new_tab`) após 1 segundo sem travar a inicialização do servidor Flask. |
| **`time`** e **`datetime`** | Nativa do Python | Captura timestamps precisos em epoch (`time.time()`) para cronômetros e formata horários legíveis e nomes de arquivos de exportação. |
| **`os`**, **`sys`** e **`typing`** | Nativa do Python | `os`/`sys` resolvem caminhos relativos a `SCRIPT_DIR` e configuram UTF-8 no terminal Windows; `typing` fornece *type hints* para legibilidade e validação estática. |

---

## 5. Por que SQLite e Como os Dados Funcionam

### 5.1. Vantagens do SQLite neste Cenário

Para um evento em campo (muitas vezes sem internet e sob risco de queda de energia ou bateria), o **SQLite** é ideal porque:
- **Zero infraestrutura:** não exige instalar nem configurar servidor de banco de dados (MySQL/PostgreSQL). O banco inteiro é um único arquivo (`cronometragem.db`).
- **Portabilidade instantânea:** basta copiar o arquivo `.db` para fazer backup ou transferir os dados para outro computador.
- **Segurança transacional (ACID):** cada passagem é confirmada (`conn.commit()`) imediatamente após o `Enter`. Se o notebook desligar ou o navegador fechar no meio da corrida, **nenhuma volta já confirmada é perdida**.

### 5.2. Estrutura das Tabelas em `cronometragem.db`

1. **`atletas`**
   - `numero` (`INTEGER PRIMARY KEY`): número de peito único.
   - `nome` (`TEXT`), `idade` (`INTEGER`), `categoria` (`TEXT`).
   - `distancia_km` (`REAL`): distância da prova em que o atleta está inscrito.
   - `total_voltas_alvo` (`INTEGER`): meta de voltas calculada para concluir a prova.
2. **`passagens`**
   - `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`): ordem sequencial de gravação.
   - `numero` (`INTEGER`): número do atleta.
   - `timestamp_epoch` (`REAL`): carimbo de tempo Unix de alta precisão (`time.time()`).
   - `horario_legivel` (`TEXT`): horário formatado (`HH:MM:SS.cc`) no instante do registro.
3. **`baterias`**
   - `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
   - `nome` (`TEXT`), `distancias` (`TEXT`, ex.: `"3,5"`), `ordem` (`INTEGER`).
   - `largada_epoch` (`REAL` ou `NULL`): instante exato em que a onda largou.
   - `fim_epoch` (`REAL` ou `NULL`): instante em que a onda foi encerrada (congela o relógio).
4. **`config`**
   - `chave` (`TEXT PRIMARY KEY`), `valor` (`TEXT`): armazena configurações globais como `distancia_pista_m`.

### 5.3. Matemática Exata de Voltas (`Decimal` + `ROUND_CEILING`)

Para evitar imprecisões clássicas de ponto flutuante binário (onde, por exemplo, `2.1 * 1000 / 300` em float poderia virar `7.000000000000001` e arredondar erradamente para `8`), o módulo `crono_config.py` calcula as voltas usando aritmética decimal exata:

```python
voltas = (Decimal(str(distancia_km)) * Decimal("1000")) / Decimal(str(distancia_pista_m))
alvo = max(1, int(voltas.to_integral_value(rounding=ROUND_CEILING)))
```

- **Regra:** `1 registro = 1 volta completa`.
- **Exemplos:**
  - Prova `5 km` em pista de `1000 m` → `5 voltas`.
  - Prova `5 km` em pista de `500 m` → `10 voltas`.
  - Prova `5 km` em pista de `400 m` → `12,5` → arredonda para cima → **`13 voltas`** (`5,2 km` percorridos).
  - Prova `2,1 km` em pista de `300 m` → exatos **`7 voltas`**.

---

## 6. Exportação e Leitura dos Dados Consolidados

Todos os relatórios exportados pelo sistema utilizam **UTF-8 com BOM (`\ufeff`)**, quebra de linha CRLF e **delimitador ponto e vírgula (`;`)**, padrão reconhecido nativamente pelo Microsoft Excel em Português (sem quebrar acentos nem juntar tudo na coluna A). Os filtros de distância e categoria selecionados na tela são respeitados na exportação.

### 6.1. Exportar Resumo (`/api/exportar/resumo`)
Gera o arquivo `cronometragem_resumo_AAAAMMDD_HHMMSS.csv` ordenado por distância e posição, contendo:
`Pos_Distancia;Numero;Nome;Idade;Categoria;Distancia_km;Bateria;Voltas_Realizadas;Voltas_Alvo;Status;Largada_Horario;Ultima_Passagem;Tempo_Total;Tempo_Medio_Volta;Diferenca_Lider`

### 6.2. Exportar Parciais (`/api/exportar/parciais`)
Gera o arquivo `cronometragem_parciais_AAAAMMDD_HHMMSS.csv` com uma linha por volta de cada atleta, calculando automaticamente o tempo individual daquela volta e o acumulado desde a largada da onda:
`Numero;Nome;Categoria;Distancia_km;Bateria;Volta;Horario_Passagem;Tempo_Da_Volta;Tempo_Acumulado`

### 6.3. Leitura Direta do Banco SQLite
Além dos botões na interface, você pode inspecionar `cronometragem.db` diretamente usando ferramentas gratuitas como **DB Browser for SQLite** ou usando o módulo nativo `sqlite3` do Python via linha de comando:

```powershell
python -c "import sqlite3; conn=sqlite3.connect('cronometragem.db'); print(conn.execute('SELECT numero, COUNT(*) as voltas FROM passagens GROUP BY numero').fetchall())"
```

---

## 7. Operação em 2 ou Mais Máquinas e Join Geral de Resultados

Existem **duas formas** de operar com 2 ou mais computadores/operadores em uma prova:

### Cenário A — Múltiplas Máquinas Conectadas em Rede Local (Recomendado — Sem precisar fazer Join depois)

Mesmo **sem internet**, basta conectar os equipamentos em um mesmo roteador Wi-Fi portátil ou no **Roteador Wi-Fi (Hotspot) de um celular**:

1. **Máquina Principal (Servidor):** inicia o Vácuômetro normalmente (`python.exe .\app.py`).
   - O sistema já escuta por padrão em `0.0.0.0` e imprime no terminal o endereço de rede local, por exemplo:
     `[*] Acesso em Rede Local:  http://192.168.1.50:5000`
2. **Máquinas/Tablets/Celulares Auxiliares (Clientes):** abrem o navegador e acessam `http://192.168.1.50:5000` *(não precisam nem ter Python instalado)*.
   - Um operador pode ficar digitando passagens enquanto outro computador exibe o **Ranking Provisório** em um telão/TV, ou dois digitadores podem registrar passagens ao mesmo tempo gravando no **mesmo banco único**.
   - *(Obs.: no Windows, se outra máquina da rede não conseguir abrir o endereço, libere a porta `5000` no Firewall do Windows).*

---

### Cenário B — 2 ou Mais Máquinas 100% Offline (Bancos Separados + Join Geral Posterior)

Se os computadores precisarem ficar totalmente isolados (sem rede entre si, por exemplo em pontos diferentes do circuito ou em notebooks redundantes):

#### Checklist Obrigatório Antes da Largada
1. **Sincronize o relógio do Windows** de todas as máquinas com a mesma referência antes de sair para o evento (ou anote a diferença exata em segundos entre elas).
2. **Use exatamente o mesmo CSV (`atletas_01.csv`)** e a **mesma configuração de pista** em todas as máquinas.
3. **Defina a estratégia de divisão:**
   - **Divisão por Onda / Distância (Mais limpa):** PC 1 cronometra somente `3 km` e `5 km`; PC 2 cronometra `10 km`, `21 km` e `42 km`. Não há colisão de registros entre as máquinas.
   - **Operação Espelhada / Contingência (Redundância):** PC 1 e PC 2 digitam os mesmos atletas na chegada. Nesse caso, é preciso deduplicar passagens repetidas no Join.

#### Opção 1 — Join Simples via Excel / Planilhas (Com os CSVs Exportados)
Se cada máquina dividiu as distâncias (Cenário Divisão por Onda):
1. Exporte **Resumo (CSV)** e **Parciais (CSV)** em cada computador.
2. Abra os arquivos no Excel e copie as linhas de dados (abaixo do cabeçalho) de um CSV para o final do outro.
3. Aplique ordenação por: `Distancia_km` (A→Z) → `Voltas_Realizadas` (Maior→Menor) → `Tempo_Total` (Menor→Maior).
4. Se houve digitação espelhada (ambas as máquinas registraram o mesmo atleta), no CSV de **Parciais** use **Dados → Remover Duplicadas** marcando as colunas `Numero` e `Volta`.

#### Opção 2 — Join Geral Unificando os Bancos `cronometragem.db` (Script Padrão Sugerido: `consolidar_resultados.py`)
Para consolidar fisicamente 2 ou mais arquivos de banco (`cronometragem_pc1.db`, `cronometragem_pc2.db`, ...) em um único `cronometragem_consolidado.db` — preservando atletas, menor horário de largada/encerramento de cada onda e eliminando duplicatas caso duas máquinas tenham registrado o mesmo atleta dentro de uma janela de tolerância (ex.: `5 segundos`) — utilize o script abaixo seguindo exatamente o padrão de desenvolvimento do projeto:

**Bibliotecas importadas no script sugerido (100% nativas do Python — zero instalações extras):**

| Importação | O que é | Para que serve neste script |
| :--- | :--- | :--- |
| **`os`** | Biblioteca padrão de sistema operacional | Resolve `SCRIPT_DIR` (pasta real do script), valida se os bancos existem no disco e gera caminhos absolutos com `os.path.join` / `os.path.abspath`. |
| **`sys`** | Biblioteca padrão do interpretador Python | Reconfigura a saída padrão (`sys.stdout`) para UTF-8 no terminal Windows (evitando erros de acentuação) e retorna código de saída `1` em caso de erro. |
| **`shutil`** | Biblioteca padrão de operações de alto nível com arquivos | Copia o banco principal (`shutil.copyfile`) como ponto de partida seguro para o arquivo consolidado, sem jamais alterar os bancos originais. |
| **`sqlite3`** | Driver nativo do SQLite em Python | Abre o banco consolidado, anexa os bancos extras com `ATTACH DATABASE`, copia atletas/ondas e insere as passagens filtrando duplicidades. |
| **`argparse`** | Parser nativo de argumentos CLI | Cria a interface de linha de comando (`--base`, `--extras`, `--saida`, `--janela`) e o menu de ajuda `--help`. |
| **`typing`** (`List`) | Módulo de anotações de tipo | Documenta explicitamente os tipos esperados nos parâmetros e retornos das funções (`List[str]`, `int`). |

```python
#!/usr/bin/env python3
# ============================================================
# DADOS GERAIS DE IDENTIFICAÇÃO DO SCRIPT
# ============================================================
#
# Arquivo/Script:   consolidar_resultados.py
# Criado em:        08/12/2026
# Versão:           1.0
# Autor:            Thiago Boeira (tcboeira@gmail.com)
# Projeto:          Vácuômetro
#
# Função:           Consolidador CLI (Join Geral) para unificar 2 ou mais bancos
#                   SQLite (cronometragem.db) gerados em máquinas 100% offline:
#                   1. Copia o banco base sem modificar nenhum arquivo original.
#                   2. Une o cadastro de atletas e os horários de largada das ondas.
#                   3. Mescla as passagens evitando registros duplicados dentro de
#                      uma janela configurável de tolerância em segundos.
#
# ============================================================
# IMPORTAÇÕES
# ============================================================

import os        # Manipulação de caminhos de arquivos e diretórios (os.path)
import sys       # Configuração de encoding UTF-8 no Windows e código de saída CLI
import shutil    # Cópia segura de arquivos (preserva o banco original intacto)
import sqlite3   # Conexão e comandos SQL (ATTACH DATABASE, INSERT, SELECT) no SQLite
import argparse  # Leitura de parâmetros de linha de comando (--base, --extras, --saida)
from typing import List  # Anotação de tipo para listas de caminhos de bancos

# Garante suporte adequado a UTF-8 no terminal Windows
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

# ============================================================
# CONSTANTES E CONFIGURAÇÕES GERAIS
# ============================================================

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DB_SAIDA_PADRAO = os.path.join(SCRIPT_DIR, "cronometragem_consolidado.db")
JANELA_DUPLICIDADE_PADRAO = 5.0  # Segundos de tolerância para considerar mesma passagem


# ============================================================
# CONSOLIDAÇÃO DE BANCOS (JOIN GERAL)
# ============================================================

def consolidar_bancos(
    db_base: str,
    dbs_extras: List[str],
    db_saida: str = DB_SAIDA_PADRAO,
    janela_seg: float = JANELA_DUPLICIDADE_PADRAO,
) -> int:
    """
    Unifica o banco principal (db_base) com um ou mais bancos extras (dbs_extras)
    gerando um novo banco SQLite consolidado (db_saida) sem duplicidades.
    """
    if not os.path.isfile(db_base):
        raise FileNotFoundError(f"Banco base não encontrado: {db_base}")
    for extra in dbs_extras:
        if not os.path.isfile(extra):
            raise FileNotFoundError(f"Banco extra não encontrado: {extra}")

    # Copia o banco base para preservar todos os arquivos originais intactos
    shutil.copyfile(db_base, db_saida)
    conn = sqlite3.connect(db_saida)
    c = conn.cursor()

    total_inseridas = 0
    total_ignoradas = 0

    for extra_path in dbs_extras:
        c.execute("ATTACH DATABASE ? AS extra", (os.path.abspath(extra_path),))

        # 1. Garante que todos os atletas dos bancos extras existam no consolidado
        c.execute("""
        INSERT OR IGNORE INTO main.atletas (numero, nome, idade, categoria, distancia_km, total_voltas_alvo)
        SELECT numero, nome, idade, categoria, distancia_km, total_voltas_alvo FROM extra.atletas
        """)

        # 2. Preserva o horário de largada de cada onda (mantém a primeira largada válida)
        c.execute("""
        UPDATE main.baterias
        SET largada_epoch = COALESCE(
                main.baterias.largada_epoch,
                (SELECT e.largada_epoch FROM extra.baterias e WHERE e.nome = main.baterias.nome)
            ),
            fim_epoch = COALESCE(
                main.baterias.fim_epoch,
                (SELECT e.fim_epoch FROM extra.baterias e WHERE e.nome = main.baterias.nome)
            )
        """)

        # 3. Mescla passagens aplicando janela anti-duplicidade
        passagens_extra = c.execute(
            "SELECT numero, timestamp_epoch, horario_legivel FROM extra.passagens ORDER BY timestamp_epoch ASC"
        ).fetchall()

        for numero, ts, hora in passagens_extra:
            ja_existe = c.execute(
                """
                SELECT 1 FROM main.passagens
                WHERE numero = ? AND ABS(timestamp_epoch - ?) <= ?
                LIMIT 1
                """,
                (numero, ts, janela_seg),
            ).fetchone()

            if ja_existe:
                total_ignoradas += 1
                continue

            c.execute(
                "INSERT INTO main.passagens (numero, timestamp_epoch, horario_legivel) VALUES (?, ?, ?)",
                (numero, ts, hora),
            )
            total_inseridas += 1

        conn.commit()
        c.execute("DETACH DATABASE extra")

    conn.close()
    print(
        f"[+] Join geral concluído em '{db_saida}': "
        f"{total_inseridas} passagem(ns) adicionada(s), {total_ignoradas} duplicada(s) ignorada(s)."
    )
    return total_inseridas


# ============================================================
# PONTO DE ENTRADA (EXECUÇÃO PRINCIPAL)
# ============================================================

def main() -> None:
    """Interpreta argumentos CLI e executa a consolidação dos bancos offline."""
    parser = argparse.ArgumentParser(
        description="Vácuômetro — Consolidador (Join Geral) de Bancos Offline SQLite"
    )
    parser.add_argument("--base", required=True, help="Caminho do banco principal (ex.: cronometragem_pc1.db)")
    parser.add_argument("--extras", required=True, nargs="+", help="Um ou mais bancos extras para mesclar")
    parser.add_argument("--saida", default=DB_SAIDA_PADRAO, help="Arquivo consolidado de saída")
    parser.add_argument("--janela", type=float, default=JANELA_DUPLICIDADE_PADRAO, help="Janela anti-duplicidade em segundos (padrão: 5.0)")
    args = parser.parse_args()

    print("=" * 75)
    print(" VÁCUÔMETRO — CONSOLIDAÇÃO DE RESULTADOS OFFLINE (JOIN GERAL)")
    print("=" * 75)
    print(f"[*] Banco base:   {args.base}")
    print(f"[*] Bancos extra: {', '.join(args.extras)}")
    print(f"[*] Banco saída:  {args.saida}")
    print(f"[*] Tolerância:   {args.janela:g} s")

    try:
        consolidar_bancos(args.base, args.extras, args.saida, args.janela)
    except Exception as exc:
        print(f"[!] Erro ao consolidar bancos: {exc}")
        sys.exit(1)


if __name__ == "__main__":
    main()
```

**Como executar após salvar o código acima como `consolidar_resultados.py`:**

```powershell
python.exe .\consolidar_resultados.py --base .\cronometragem_pc1.db --extras .\cronometragem_pc2.db --saida .\cronometragem.db
```

Depois de gerar o `cronometragem.db` consolidado, basta rodar `python.exe .\app.py` para visualizar o ranking unificado no navegador ou clicar em **Exportar Resumo (CSV)** e **Exportar Parciais (CSV)**.

---

## 8. Referência Rápida da API REST

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/` | Interface web principal do Vácuômetro. |
| `GET` | `/api/config/pista` | Retorna a distância configurada da pista (`distancia_pista_m`, `distancia_pista_km`). |
| `POST` | `/api/config/pista` | Atualiza `distancia_pista_m` (`10` a `100000`) e recalcula `total_voltas_alvo` dos atletas. |
| `GET` | `/api/baterias` | Lista todas as ondas e distâncias disponíveis. |
| `POST` | `/api/baterias` | Cria uma nova onda (`nome`, `distancias`). |
| `PUT` | `/api/baterias/<id>` | Atualiza nome e (antes da largada) distâncias da onda. |
| `DELETE` | `/api/baterias/<id>` | Exclui uma onda ainda não iniciada. |
| `POST` | `/api/baterias/<id>/largar` | Dispara a largada de uma onda específica. |
| `POST` | `/api/baterias/<id>/encerrar` | Encerra e congela o relógio de uma onda. |
| `POST` | `/api/baterias/<id>/reabrir` | Reabre uma onda encerrada para voltar a aceitar passagens. |
| `POST` | `/api/largada` | Inicia todas as ondas pendentes simultaneamente. |
| `POST` | `/api/encerrar_todas` | Encerra todas as ondas em andamento. |
| `POST` | `/api/resetar` | Apaga todas as passagens e zera os horários das ondas. |
| `POST` | `/api/passagem` | Registra passagens (`{"entrada": "101 301"}`) validando onda e conclusão. |
| `GET` | `/api/classificacao` | Retorna KPIs, ondas, classificação filtrada (`distancia`, `categoria`) e ranking por distância. |
| `GET` | `/api/exportar/resumo` | Exporta planilha CSV consolidada por atleta/distância. |
| `GET` | `/api/exportar/parciais` | Exporta planilha CSV com cada volta registrada. |

---

### Opções CLI Disponíveis

```powershell
# Servidor Web (app.py)
python.exe .\app.py --host 0.0.0.0 --porta 5000 --sem-navegador

# Importador de Atletas (import_atletas.py)
python.exe .\import_atletas.py --pista 400 --csv .\atletas_01.csv --db .\cronometragem.db
```
