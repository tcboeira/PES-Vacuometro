# Vácuômetro PWA (Versão Mobile / Tablet 100% Offline)

Esta pasta contém a versão **Progressive Web App (PWA)** do **Vácuômetro**, projetada para rodar diretamente em **celulares Android, iPhones, iPads, tablets e notebooks** sem precisar instalar Python ou servidor no aparelho durante a corrida.

## Recursos Específicos para Campo (Celular / Tablet)
- **100% Offline (Service Worker + IndexedDB):** após abrir uma única vez com internet, funciona mesmo em **Modo Avião**.
- **Largar e Encerrar Ondas na Própria Tela de Registro:** controle rápido de cada onda (▶ Largar, ⏹ Encerrar, ↩ Reabrir e relógio individual) direto acima do teclado numérico, sem precisar trocar de aba.
- **Teclado Numérico Gigante na Tela:** registro rápido com botões grandes para polegar, espaço para múltiplos atletas e botão `Desfazer Última`.
- **Planilhas Excel Nativas (`.xlsx`) Sem Dependências:** baixe a `modelo_atletas_vacuometro.xlsx`, edite facilmente no Excel/Google Planilhas e importe direto no celular, além de exportar/compartilhar um arquivo `.xlsx` completo com 2 abas (**Resumo** e **Parciais**) — mantendo também suporte a CSV e backup JSON para **Join Geral** entre 2 ou mais celulares.
- **Modo Sol (`☀️/🌙`):** tema claro de alto contraste para leitura sob sol forte ao ar livre.
- **Screen Wake Lock + Vibração + Áudio:** mantém a tela acesa durante a prova (quando suportado pelo navegador) e emite feedback visual, sonoro e tátil.

## Como Publicar no GitHub Pages (Recomendado)
1. Suba esta pasta `PWA/` no repositório `https://github.com/tcboeira/PES-Vacuometro`.
2. No GitHub, acesse **Settings → Pages → Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)`
3. Acesse pelo navegador do celular: `https://tcboeira.github.io/PES-Vacuometro/PWA/`
   - **Android (Chrome):** toque no banner **📲 Instalar App** ou no menu `⋮ → Instalar aplicativo` *(procure o ícone `Vácuômetro` na gaveta de apps após ~10 s)*.
   - **Android (Edge):** toque no menu **`☰` (inferior direito) → Adicionar ao telefone → Instalar**.
   - **iPhone / iPad (Safari):** toque no botão **Compartilhar (`⬆️`) → Adicionar à Tela de Início**.

## Tour Visual das Telas (Mobile)

| Aba Registrar | Aba Ondas / Pista | Aba Ranking | Aba Dados / Join |
| :---: | :---: | :---: | :---: |
| <img src="../_img/0_pwa_tela01.png" width="190" alt="Registrar PWA"/> | <img src="../_img/0_pwa_tela02.png" width="190" alt="Ondas e Pista PWA"/> | <img src="../_img/0_pwa_tela03.png" width="190" alt="Ranking PWA"/> | <img src="../_img/0_pwa_tela04.png" width="190" alt="Dados e Importação PWA"/> |
| Teclado numérico e cronômetro | Configuração de pista e ondas (<a href="../_img/0_pwa_tela02a.png">ver todas</a>) | Pódio por distância (<a href="../_img/0_pwa_tela03a.png">ver geral</a>) | Importação, exportação (<a href="../_img/0_pwa_tela04a.png">ver</a>) e Join (<a href="../_img/0_pwa_tela04b.png">ver</a>) |

## Como Testar Localmente no PC
```powershell
cd C:\Users\tb59121\OneDrive\_02.0.Projetos\1.Git\PES-Vacuometro\PWA
python -m http.server 8000
```
Acesse `http://localhost:8000` no navegador. *(Nota: Service Worker e instalação PWA funcionam em `localhost` e em `HTTPS`, como o GitHub Pages).*
