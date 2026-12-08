/**
 * ============================================================
 * Vácuômetro PWA — Controlador da Interface Mobile/Web (app.js)
 * ============================================================
 */
(function (root) {
    'use strict';

    const Core = root.VacuometroCore;
    const DB = root.VacuometroDB;
    const Xlsx = root.VacuometroXlsx;

    const THEME_KEY = 'vacuometro_theme_v1';

    let state = {
        atletas: [],
        baterias: [],
        passagens: [],
        distancia_pista_m: Core.DEFAULT_PISTA_METROS,
    };
    let classifAtual = null;
    let wavesSignature = '';
    let editingBateriaId = null;
    let pistaInicializada = false;
    let tecladoNativoAtivo = false;
    let audioCtx = null;
    let wakeLock = null;
    let deferredInstallPrompt = null;
    let flashTimer = null;

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function initAudio() {
        try {
            if (!audioCtx) {
                const AudioCls = root.AudioContext || root.webkitAudioContext;
                if (AudioCls) audioCtx = new AudioCls();
            }
            if (audioCtx && audioCtx.state === 'suspended') {
                audioCtx.resume().catch(() => {});
            }
        } catch (e) {
            // Ignora indisponibilidade de áudio
        }
    }

    function emitirFeedback(tipo) {
        initAudio();
        try {
            if (navigator.vibrate) {
                if (tipo === 'final') navigator.vibrate([80, 50, 120]);
                else if (tipo === 'ultima_volta') navigator.vibrate([70, 40, 70]);
                else if (tipo === 'bloqueado') navigator.vibrate([200]);
                else navigator.vibrate(35);
            }
        } catch (e) {
            // Ignora bloqueio de vibração
        }

        if (!audioCtx) return;
        try {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.connect(gain);
            gain.connect(audioCtx.destination);

            if (tipo === 'final') {
                osc.frequency.setValueAtTime(880, audioCtx.currentTime);
                osc.frequency.setValueAtTime(1174.66, audioCtx.currentTime + 0.14);
                gain.gain.setValueAtTime(0.28, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.42);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.42);
            } else if (tipo === 'ultima_volta') {
                osc.frequency.setValueAtTime(659.25, audioCtx.currentTime);
                gain.gain.setValueAtTime(0.22, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.28);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.28);
            } else if (tipo === 'bloqueado') {
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(190, audioCtx.currentTime);
                osc.frequency.setValueAtTime(145, audioCtx.currentTime + 0.12);
                gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.28);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.28);
            } else {
                osc.frequency.setValueAtTime(440, audioCtx.currentTime);
                gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.09);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.09);
            }
        } catch (e) {
            // Ignora falha de AudioContext
        }
    }

    function mostrarFlash(texto, classe) {
        const el = document.getElementById('flash-banner');
        el.className = `flash-banner show ${classe}`;
        el.innerText = texto;
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = setTimeout(() => {
            el.classList.remove('show');
        }, 3200);
    }

    async function gerenciarWakeLock() {
        const pill = document.getElementById('pill-wakelock');
        const temAtiva = (classifAtual && classifAtual.baterias || []).some((b) => b.status === 'EM_ANDAMENTO');
        if (!('wakeLock' in navigator)) {
            pill.innerText = 'Tela: Auto';
            return;
        }
        try {
            if (temAtiva && !wakeLock && document.visibilityState === 'visible') {
                wakeLock = await navigator.wakeLock.request('screen');
                wakeLock.addEventListener('release', () => {
                    wakeLock = null;
                    pill.className = 'pill';
                    pill.innerText = 'Tela: Normal';
                });
                pill.className = 'pill pill-wake';
                pill.innerText = 'Tela: Mantida Acesa';
            } else if (!temAtiva && wakeLock) {
                await wakeLock.release();
                wakeLock = null;
                pill.className = 'pill';
                pill.innerText = 'Tela: Normal';
            }
        } catch (e) {
            pill.className = 'pill';
            pill.innerText = 'Tela: Normal';
        }
    }

    function atualizarStatusRede() {
        const pill = document.getElementById('pill-rede');
        if (navigator.onLine) {
            pill.className = 'pill pill-online';
            pill.innerText = 'Online (Cache Offline Pronto)';
        } else {
            pill.className = 'pill pill-offline';
            pill.innerText = 'Modo Offline Ativo';
        }
    }

    function aplicarTemaSalvo() {
        const tema = localStorage.getItem(THEME_KEY) || 'dark';
        document.documentElement.setAttribute('data-theme', tema);
        document.getElementById('btn-theme').innerText = tema === 'light' ? '🌙 Modo Noite' : '☀️ Modo Sol';
    }

    function alternarTema() {
        const atual = document.documentElement.getAttribute('data-theme') || 'dark';
        const prox = atual === 'light' ? 'dark' : 'light';
        localStorage.setItem(THEME_KEY, prox);
        aplicarTemaSalvo();
    }

    function trocarAba(nome) {
        document.querySelectorAll('.tab-btn').forEach((b) => {
            b.classList.toggle('active', b.dataset.tab === nome);
        });
        document.querySelectorAll('.tab-panel').forEach((p) => {
            p.classList.toggle('active', p.id === `tab-${nome}`);
        });
    }

    function alternarTecladoNativo() {
        tecladoNativoAtivo = !tecladoNativoAtivo;
        const input = document.getElementById('num-input');
        const btn = document.getElementById('btn-teclado-nativo');
        if (tecladoNativoAtivo) {
            input.removeAttribute('readonly');
            input.setAttribute('inputmode', 'numeric');
            btn.classList.add('btn-primary');
            if (!input.disabled) input.focus();
        } else {
            input.setAttribute('readonly', 'readonly');
            input.setAttribute('inputmode', 'none');
            btn.classList.remove('btn-primary');
        }
    }

    function tecla(char) {
        initAudio();
        const input = document.getElementById('num-input');
        if (input.disabled) {
            mostrarFlash('Inicie ao menos uma onda na aba Ondas/Pista primeiro.', 'flash-danger');
            emitirFeedback('bloqueado');
            return;
        }
        if (char === ' ' && (input.value === '' || input.value.endsWith(' '))) return;
        input.value += char;
    }

    function apagarCaractere() {
        const input = document.getElementById('num-input');
        if (input.disabled) return;
        input.value = input.value.slice(0, -1);
    }

    function limparEntrada() {
        document.getElementById('num-input').value = '';
    }

    function limparFeedVisual() {
        document.getElementById('lista-alertas').innerHTML =
            '<div class="info-box">Lista visual limpa (os registros salvos permanecem intactos).</div>';
    }

    function adicionarAlerta(info) {
        const container = document.getElementById('lista-alertas');
        if (container.querySelector('.info-box')) {
            container.innerHTML = '';
        }
        const el = document.createElement('div');
        const nomeEsc = escapeHtml(info.nome);

        if (info.status === 'CONCLUIDO') {
            el.className = 'alert-item alert-final';
            el.innerHTML = `<span>🏁 <b>Nº ${info.numero} (${nomeEsc})</b> CHEGADA!</span> <span>${info.voltas}/${info.alvo}</span>`;
        } else if (info.status === 'ULTIMA_VOLTA') {
            el.className = 'alert-item alert-ultima-volta';
            el.innerHTML = `<span>🔔 <b>Nº ${info.numero} (${nomeEsc})</b> ÚLTIMA VOLTA!</span> <span>${info.voltas}/${info.alvo}</span>`;
        } else if (['JA_CONCLUIDO', 'NAO_LARGOU', 'PROVA_ENCERRADA', 'SEM_BATERIA'].includes(info.status)) {
            el.className = 'alert-item alert-bloqueado';
            el.innerHTML = `<span>⛔ <b>Nº ${info.numero} (${nomeEsc})</b> — ${escapeHtml(info.mensagem)}</span> <span>${info.voltas}/${info.alvo}</span>`;
        } else {
            el.className = 'alert-item alert-normal';
            el.innerHTML = `<span>Passagem: <b>Nº ${info.numero}</b> (${nomeEsc})</span> <span>Volta ${info.voltas}/${info.alvo}</span>`;
        }

        container.insertBefore(el, container.firstChild);
        while (container.children.length > 50) {
            container.removeChild(container.lastChild);
        }
    }

    async function registrarEntrada() {
        initAudio();
        const input = document.getElementById('num-input');
        const val = input.value.trim();
        if (!val) return;
        input.value = '';

        const agoraEpoch = Date.now() / 1000;
        const { resultados, novasPassagens } = Core.avaliarPassagens(
            val,
            agoraEpoch,
            state.atletas,
            state.baterias,
            state.passagens
        );

        if (resultados.length === 0) {
            mostrarFlash('Digite apenas números válidos.', 'flash-warning');
            return;
        }

        if (novasPassagens.length > 0) {
            await DB.addPassagens(novasPassagens);
            await recarregarDoBanco();
        }

        let ultimoTipo = 'normal';
        for (const item of resultados) {
            adicionarAlerta(item);
            if (item.status === 'CONCLUIDO') {
                ultimoTipo = 'final';
                mostrarFlash(`🏁 Nº ${item.numero} (${item.nome}) CHEGADA!`, 'flash-success');
            } else if (item.status === 'ULTIMA_VOLTA') {
                if (ultimoTipo !== 'final') ultimoTipo = 'ultima_volta';
                mostrarFlash(`🔔 Nº ${item.numero} (${item.nome}) ÚLTIMA VOLTA (${item.voltas}/${item.alvo})`, 'flash-warning');
            } else if (['JA_CONCLUIDO', 'NAO_LARGOU', 'PROVA_ENCERRADA', 'SEM_BATERIA'].includes(item.status)) {
                ultimoTipo = 'bloqueado';
                mostrarFlash(`⛔ Nº ${item.numero}: ${item.mensagem}`, 'flash-danger');
            } else {
                mostrarFlash(`✓ Nº ${item.numero} (${item.nome}) — Volta ${item.voltas}/${item.alvo}`, 'flash-success');
            }
        }
        emitirFeedback(ultimoTipo);
        if (tecladoNativoAtivo && !input.disabled) input.focus();
    }

    async function desfazerUltima() {
        if (state.passagens.length === 0) {
            mostrarFlash('Não há passagens para desfazer.', 'flash-warning');
            return;
        }
        const sorted = [...state.passagens].sort((a, b) => (a.id || 0) - (b.id || 0));
        const ultima = sorted[sorted.length - 1];
        if (!confirm(`Desfazer a última passagem registrada (Atleta Nº ${ultima.numero} às ${ultima.horario_legivel})?`)) {
            return;
        }
        await DB.deleteLastPassagem();
        await recarregarDoBanco();
        mostrarFlash(`↩ Passagem do Nº ${ultima.numero} removida.`, 'flash-warning');
    }

    function atualizarRelogios() {
        const agora = Date.now() / 1000;
        const baterias = classifAtual ? classifAtual.baterias : [];
        const iniciadas = baterias.filter((b) => b.largada_epoch !== null);
        const emAndamento = iniciadas.filter((b) => b.fim_epoch === null);

        const relogioEl = document.getElementById('relogio-prova');
        const subEl = document.getElementById('txt-largada');

        if (iniciadas.length === 0) {
            relogioEl.innerText = '00:00:00.00';
            subEl.innerText = 'Aguardando largada...';
        } else {
            const primeira = Math.min(...iniciadas.map((b) => b.largada_epoch));
            if (emAndamento.length > 0) {
                relogioEl.innerText = Core.formatClockDisplay(Math.max(0, agora - primeira));
                subEl.innerText = `${emAndamento.length} onda(s) em andamento`;
            } else {
                const ultimoFim = Math.max(...iniciadas.map((b) => b.fim_epoch));
                relogioEl.innerText = Core.formatClockDisplay(Math.max(0, ultimoFim - primeira));
                subEl.innerText = 'Prova encerrada (congelado)';
            }
        }

        baterias.forEach((b) => {
            let txt = '00:00:00.00';
            if (b.largada_epoch !== null) {
                txt = b.fim_epoch !== null
                    ? Core.formatClockDisplay(Math.max(0, b.fim_epoch - b.largada_epoch))
                    : Core.formatClockDisplay(Math.max(0, agora - b.largada_epoch));
            }
            const el = document.querySelector(`[data-bateria-clock="${b.id}"]`);
            if (el) el.innerText = txt;
            const miniEl = document.querySelector(`[data-bateria-clock-mini="${b.id}"]`);
            if (miniEl) miniEl.innerText = txt;
        });

        requestAnimationFrame(atualizarRelogios);
    }

    function lerPistaEmMetros() {
        const val = parseFloat(document.getElementById('input-pista-valor').value);
        const unit = document.getElementById('select-pista-unidade').value;
        if (isNaN(val) || val <= 0) return null;
        return unit === 'km' ? val * 1000 : val;
    }

    function converterUnidadePista() {
        const input = document.getElementById('input-pista-valor');
        const val = parseFloat(input.value);
        const unit = document.getElementById('select-pista-unidade').value;
        if (!isNaN(val) && val > 0) {
            input.value = unit === 'km' ? Number((val / 1000).toFixed(4)) : Number((val * 1000).toFixed(2));
        }
        atualizarPreviewPista();
    }

    function atualizarPreviewPista() {
        const pistaM = lerPistaEmMetros();
        const container = document.getElementById('preview-voltas-pista');
        if (!pistaM || pistaM < 10) {
            container.innerHTML = '<span style="color: var(--danger); font-size: 0.82rem;">Informe uma distância válida (mínimo 10 m).</span>';
            return;
        }
        const dists = classifAtual && classifAtual.distancias_disponiveis.length > 0
            ? classifAtual.distancias_disponiveis
            : Core.DEFAULT_DISTANCES;
        container.innerHTML = dists.map((d) => {
            const voltas = Core.calcularVoltasAlvo(d, pistaM);
            const realKm = Number(((voltas * pistaM) / 1000).toFixed(3));
            const extra = Math.abs(realKm - d) > 1e-6 ? ` <span style="color:var(--muted);">(${realKm} km)</span>` : '';
            return `<span class="pista-chip">${Core.formatDistLabel(d)} km → <b>${voltas}</b> volta(s)${extra}</span>`;
        }).join('');
    }

    async function aplicarDistanciaPista() {
        const pistaM = lerPistaEmMetros();
        if (!pistaM || pistaM < 10 || pistaM > 100000) {
            alert('Informe uma distância de pista válida entre 10 m e 100 km.');
            return;
        }
        if (state.passagens.length > 0) {
            if (!confirm('Já existem passagens registradas. Recalcular o alvo de voltas de todos os atletas?')) return;
        }
        await DB.saveConfig('distancia_pista_m', pistaM);
        const atualizados = state.atletas.map((a) => ({
            ...a,
            total_voltas_alvo: Core.calcularVoltasAlvo(a.distancia_km, pistaM),
        }));
        await DB.putManyAtletas(atualizados);
        pistaInicializada = true;
        document.getElementById('txt-pista-status').innerText =
            `Pista salva: ${pistaM} m (${Number((pistaM / 1000).toFixed(3))} km) • ${atualizados.length} atleta(s) recalculado(s)`;
        await recarregarDoBanco();
    }

    function renderizarOndas(baterias) {
        const temEmAndamento = baterias.some((b) => b.status === 'EM_ANDAMENTO');
        const temAguardando = baterias.some((b) => b.status === 'AGUARDANDO');

        const inputEl = document.getElementById('num-input');
        const btnReg = document.getElementById('btn-registrar');
        inputEl.disabled = !temEmAndamento;
        btnReg.disabled = !temEmAndamento;
        inputEl.placeholder = temEmAndamento ? 'Ex: 101 301' : 'Inicie uma onda...';

        document.getElementById('btn-encerrar-todas').style.display = temEmAndamento ? 'inline-flex' : 'none';
        document.getElementById('btn-largar-todas').disabled = !temAguardando;
        document.getElementById('btn-quick-encerrar-todas').style.display = temEmAndamento ? 'inline-flex' : 'none';
        document.getElementById('btn-quick-largar-todas').style.display = temAguardando ? 'inline-flex' : 'none';

        const sig = JSON.stringify(baterias);
        if (sig === wavesSignature) return;
        wavesSignature = sig;

        const quickList = document.getElementById('quick-waves-list');
        quickList.innerHTML = '';
        baterias.forEach((b) => {
            const row = document.createElement('div');
            let rowCls = '';
            let ico = '⚪';
            let btnQuick = `<button type="button" class="btn btn-xs btn-success" onclick="largarBateria(${b.id})">▶ Largar</button>`;
            if (b.status === 'EM_ANDAMENTO') {
                rowCls = 'em-andamento';
                ico = '🟢';
                btnQuick = `<div class="btn-row" style="gap: 4px;"><button type="button" class="btn btn-xs btn-warning" onclick="encerrarBateria(${b.id})">⏹ Encerrar</button><button type="button" class="btn btn-xs btn-danger" title="Reiniciar onda" onclick="reiniciarBateria(${b.id})">↺</button></div>`;
            } else if (b.status === 'ENCERRADA') {
                rowCls = 'encerrada';
                ico = '🔴';
                btnQuick = `<div class="btn-row" style="gap: 4px;"><button type="button" class="btn btn-xs" onclick="reabrirBateria(${b.id})">↩ Reabrir</button><button type="button" class="btn btn-xs btn-danger" title="Reiniciar onda" onclick="reiniciarBateria(${b.id})">↺</button></div>`;
            }
            const distsTxt = b.distancias.map((d) => Core.formatDistLabel(d)).join(', ') + ' km';
            row.className = `quick-wave-row ${rowCls}`;
            row.innerHTML = `
                <div class="quick-wave-info">
                    <div class="quick-wave-name">${ico} ${escapeHtml(b.nome)}</div>
                    <div class="quick-wave-meta">
                        <span>${escapeHtml(distsTxt)}</span>
                        <span class="quick-wave-clock" data-bateria-clock-mini="${b.id}">00:00:00.00</span>
                    </div>
                </div>
                ${btnQuick}
            `;
            quickList.appendChild(row);
        });

        const grid = document.getElementById('waves-grid');
        grid.innerHTML = '';

        baterias.forEach((b) => {
            const card = document.createElement('div');
            let statusClass = '';
            let badge = '<span class="badge badge-wait">AGUARDANDO</span>';
            let acoes = `
                <button class="btn btn-sm btn-success" onclick="largarBateria(${b.id})">▶ Largar</button>
                <button class="btn btn-sm" onclick="abrirModalBateria(${b.id})">✎ Editar</button>
                <button class="btn btn-sm btn-danger" onclick="excluirBateria(${b.id})">✕</button>
            `;

            if (b.status === 'EM_ANDAMENTO') {
                statusClass = 'em-andamento';
                badge = '<span class="badge badge-running">EM ANDAMENTO</span>';
                acoes = `
                    <button class="btn btn-sm btn-warning" onclick="encerrarBateria(${b.id})">⏹ Encerrar</button>
                    <button class="btn btn-sm btn-danger" onclick="reiniciarBateria(${b.id})">↺ Reiniciar</button>
                    <button class="btn btn-sm" onclick="abrirModalBateria(${b.id})">✎ Renomear</button>
                `;
            } else if (b.status === 'ENCERRADA') {
                statusClass = 'encerrada';
                badge = '<span class="badge badge-closed">ENCERRADA</span>';
                acoes = `
                    <button class="btn btn-sm" onclick="reabrirBateria(${b.id})">↩ Reabrir</button>
                    <button class="btn btn-sm btn-danger" onclick="reiniciarBateria(${b.id})">↺ Reiniciar</button>
                    <button class="btn btn-sm" onclick="abrirModalBateria(${b.id})">✎ Renomear</button>
                `;
            }

            card.className = `wave-card ${statusClass}`;
            const chipsHtml = b.distancias.map((d) => `<span class="chip">${Core.formatDistLabel(d)} km</span>`).join('');
            const horaLargada = b.largada_epoch ? `Largada: ${Core.formatTimeOfDay(b.largada_epoch, false)}` : 'Não iniciada';

            card.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                    <div>
                        <div style="font-weight: 700;">${escapeHtml(b.nome)}</div>
                        <div style="font-size: 0.76rem; color: var(--muted);">${horaLargada}</div>
                    </div>
                    ${badge}
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 6px;">${chipsHtml || '<span class="chip">Sem distâncias</span>'}</div>
                <div class="wave-clock" data-bateria-clock="${b.id}">00:00:00.00</div>
                <div class="btn-row" style="margin-top: auto;">${acoes}</div>
            `;
            grid.appendChild(card);
        });
    }

    async function largarBateria(id) {
        initAudio();
        const bat = state.baterias.find((b) => b.id === id);
        if (!bat) return;
        if (bat.largada_epoch === null) {
            await DB.saveBateria({ ...bat, largada_epoch: Date.now() / 1000, fim_epoch: null });
            emitirFeedback('ultima_volta');
            await recarregarDoBanco();
        }
    }

    async function encerrarBateria(id) {
        if (!confirm('Encerrar o cronômetro desta onda? Novas passagens dela serão bloqueadas até reabrir.')) return;
        const bat = state.baterias.find((b) => b.id === id);
        if (!bat || bat.largada_epoch === null) return;
        if (bat.fim_epoch === null) {
            await DB.saveBateria({ ...bat, fim_epoch: Date.now() / 1000 });
            await recarregarDoBanco();
        }
    }

    async function reabrirBateria(id) {
        const bat = state.baterias.find((b) => b.id === id);
        if (!bat || bat.largada_epoch === null) return;
        await DB.saveBateria({ ...bat, fim_epoch: null });
        await recarregarDoBanco();
    }

    async function reiniciarBateria(id) {
        const bat = state.baterias.find((b) => b.id === id);
        if (!bat) return;
        if (!confirm(`Reiniciar a onda '${bat.nome}'? O cronômetro dela voltará para 00:00:00.00 e as passagens dos atletas desta onda serão apagadas (outras ondas permanecem intactas). Continuar?`)) {
            return;
        }
        const { passagensRestantes, removidas } = Core.removerPassagensDaOnda(bat, state.atletas, state.passagens);
        await DB.replaceAllPassagens(passagensRestantes);
        await DB.saveBateria({ ...bat, largada_epoch: null, fim_epoch: null });
        wavesSignature = '';
        await recarregarDoBanco();
        mostrarFlash(`↺ Onda '${bat.nome}' reiniciada (${removidas} passagem(ns) limpa(s)).`, 'flash-warning');
    }

    async function largarTodasPendentes() {
        initAudio();
        if (!confirm('Disparar largada para todas as ondas pendentes agora?')) return;
        const agora = Date.now() / 1000;
        const atualizadas = state.baterias.map((b) => (
            b.largada_epoch === null ? { ...b, largada_epoch: agora, fim_epoch: null } : b
        ));
        await DB.updateAllBaterias(atualizadas);
        emitirFeedback('ultima_volta');
        await recarregarDoBanco();
    }

    async function encerrarTodas() {
        if (!confirm('Encerrar todas as ondas em andamento e congelar o relógio?')) return;
        const agora = Date.now() / 1000;
        const atualizadas = state.baterias.map((b) => (
            b.largada_epoch !== null && b.fim_epoch === null ? { ...b, fim_epoch: agora } : b
        ));
        await DB.updateAllBaterias(atualizadas);
        await recarregarDoBanco();
    }

    async function excluirBateria(id) {
        const bat = state.baterias.find((b) => b.id === id);
        if (!bat) return;
        if (bat.largada_epoch !== null) {
            alert('Não é possível excluir uma onda que já largou.');
            return;
        }
        if (!confirm('Excluir esta onda?')) return;
        await DB.deleteBateria(id);
        wavesSignature = '';
        await recarregarDoBanco();
    }

    function abrirModalBateria(id) {
        editingBateriaId = id;
        const bat = id ? state.baterias.find((b) => b.id === id) : null;
        const jaIniciada = bat && bat.largada_epoch !== null;

        document.getElementById('modal-titulo').innerText = bat ? 'Editar Onda / Bateria' : 'Nova Onda / Bateria';
        document.getElementById('modal-nome').value = bat ? bat.nome : '';
        document.getElementById('modal-dist-extra').value = '';
        document.getElementById('modal-dist-extra').disabled = Boolean(jaIniciada);
        document.getElementById('modal-erro').innerText = jaIniciada ? 'Onda já iniciada: apenas o nome pode ser alterado.' : '';

        const usadasPorOutras = new Set();
        state.baterias.forEach((other) => {
            if (!bat || other.id !== bat.id) {
                Core.parseDistancias(other.distancias).forEach((d) => usadasPorOutras.add(d));
            }
        });

        const distsBase = classifAtual ? classifAtual.distancias_disponiveis : Core.DEFAULT_DISTANCES;
        const todas = Array.from(new Set([...distsBase, ...(bat ? Core.parseDistancias(bat.distancias) : [])])).sort((a, b) => a - b);

        const checksDiv = document.getElementById('modal-dist-checks');
        checksDiv.innerHTML = '';
        todas.forEach((d) => {
            const checked = bat ? Core.parseDistancias(bat.distancias).includes(d) : false;
            const disabled = Boolean(jaIniciada) || usadasPorOutras.has(d);
            const lbl = document.createElement('label');
            lbl.className = 'dist-check-item';
            if (disabled) lbl.style.opacity = '0.5';
            lbl.innerHTML = `
                <input type="checkbox" value="${d}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
                <span>${Core.formatDistLabel(d)} km</span>
            `;
            checksDiv.appendChild(lbl);
        });

        document.getElementById('modal-bateria').classList.add('open');
    }

    function fecharModalBateria() {
        document.getElementById('modal-bateria').classList.remove('open');
        editingBateriaId = null;
    }

    async function salvarBateria() {
        const nome = document.getElementById('modal-nome').value.trim();
        const errEl = document.getElementById('modal-erro');
        errEl.innerText = '';

        if (!nome) {
            errEl.innerText = 'Informe um nome para a onda.';
            return;
        }

        const bat = editingBateriaId ? state.baterias.find((b) => b.id === editingBateriaId) : null;
        const jaIniciada = bat && bat.largada_epoch !== null;

        let novasDists = bat ? Core.parseDistancias(bat.distancias) : [];
        if (!jaIniciada) {
            const selecionadas = [];
            document.querySelectorAll('#modal-dist-checks input[type="checkbox"]:checked').forEach((cb) => {
                selecionadas.push(parseFloat(cb.value));
            });
            const extraTxt = document.getElementById('modal-dist-extra').value.trim();
            if (extraTxt) {
                Core.parseDistancias(extraTxt).forEach((d) => selecionadas.push(d));
            }
            novasDists = Core.parseDistancias(selecionadas);
            if (novasDists.length === 0) {
                errEl.innerText = 'Selecione ao menos uma distância.';
                return;
            }
            for (const other of state.baterias) {
                if (bat && other.id === bat.id) continue;
                const otherDists = Core.parseDistancias(other.distancias);
                const conflito = novasDists.find((d) => otherDists.includes(d));
                if (conflito !== undefined) {
                    errEl.innerText = `A distância ${Core.formatDistLabel(conflito)} km já pertence à onda '${other.nome}'.`;
                    return;
                }
            }
        }

        if (bat) {
            await DB.saveBateria({ ...bat, nome, distancias: novasDists });
        } else {
            const maxOrdem = state.baterias.reduce((acc, item) => Math.max(acc, item.ordem || 0), 0);
            await DB.saveBateria({ nome, distancias: novasDists, largada_epoch: null, fim_epoch: null, ordem: maxOrdem + 1 });
        }

        fecharModalBateria();
        wavesSignature = '';
        await recarregarDoBanco();
    }

    function atualizarOpcoesFiltros(distancias, categorias) {
        const selDist = document.getElementById('filtro-distancia');
        const selCat = document.getElementById('filtro-categoria');
        const distAtual = selDist.value;
        const catAtual = selCat.value;

        const distHtml = ['<option value="">Todas as Distâncias</option>']
            .concat(distancias.map((d) => `<option value="${d}">${Core.formatDistLabel(d)} km</option>`))
            .join('');
        if (selDist.innerHTML !== distHtml) {
            selDist.innerHTML = distHtml;
            selDist.value = distAtual;
        }

        const catHtml = ['<option value="">Todas as Categorias</option>']
            .concat(categorias.map((c) => `<option value="${escapeHtml(c)}">Cat ${escapeHtml(c)}</option>`))
            .join('');
        if (selCat.innerHTML !== catHtml) {
            selCat.innerHTML = catHtml;
            selCat.value = catAtual;
        }
    }

    function renderizarTabelaFiltrada() {
        const busca = document.getElementById('filtro-busca').value.trim().toLowerCase();
        const tbody = document.getElementById('tabela-corpo');
        tbody.innerHTML = '';

        const lista = (classifAtual ? classifAtual.atletas : []).filter((a) => {
            if (!busca) return true;
            return String(a.numero).includes(busca) || String(a.nome || '').toLowerCase().includes(busca);
        });

        lista.forEach((a, idx) => {
            const tr = document.createElement('tr');
            let badge = `<span class="badge badge-running">${a.voltas}/${a.alvo}</span>`;
            let statusTxt = 'Em prova';

            if (a.status_atleta === 'CONCLUIDO') {
                tr.className = 'finalizado';
                badge = `<span class="badge badge-done">CONCLUÍDO (${a.voltas}/${a.alvo})</span>`;
                statusTxt = 'Chegada';
            } else if (a.status_atleta === 'ULTIMA_VOLTA') {
                tr.className = 'ultima-volta';
                badge = `<span class="badge badge-warning">ÚLTIMA (${a.voltas}/${a.alvo})</span>`;
                statusTxt = 'Volta Final';
            } else if (a.status_atleta === 'ENCERRADO_INCOMPLETO') {
                badge = `<span class="badge badge-closed">${a.voltas}/${a.alvo}</span>`;
                statusTxt = 'Encerrado';
            } else if (a.status_atleta === 'AGUARDANDO') {
                badge = `<span class="badge badge-wait">${a.voltas}/${a.alvo}</span>`;
                statusTxt = 'Aguardando';
            }

            tr.innerHTML = `
                <td><b>#${idx + 1}</b></td>
                <td><b>${a.numero}</b></td>
                <td>${escapeHtml(a.nome)}</td>
                <td>${escapeHtml(a.distancia_label)}km (${escapeHtml(a.categoria)})</td>
                <td style="font-size: 0.76rem; color: var(--muted);">${escapeHtml(a.bateria_nome)}</td>
                <td>${badge}</td>
                <td>${a.ultima_passagem_hora || '--:--:--'}</td>
                <td style="font-family: monospace;">${Core.formatClockDisplay(a.tempo_total)}</td>
                <td>${statusTxt}</td>
            `;
            tbody.appendChild(tr);
        });
    }

    function renderizarRankingProvisorio(grupos) {
        const container = document.getElementById('ranking-grid');
        container.innerHTML = '';

        if (!grupos || grupos.length === 0) {
            container.innerHTML = '<div class="info-box">Nenhum atleta para os filtros selecionados.</div>';
            return;
        }

        grupos.forEach((g) => {
            const card = document.createElement('div');
            card.className = 'ranking-card';
            let statusBadge = '<span class="badge badge-wait">Aguardando</span>';
            if (g.bateria_status === 'EM_ANDAMENTO') statusBadge = '<span class="badge badge-running">Provisório</span>';
            else if (g.bateria_status === 'ENCERRADA') statusBadge = '<span class="badge badge-closed">Final / Encerrado</span>';

            const linhas = g.atletas.map((a, idx) => {
                let pos = `#${a.pos_distancia}`;
                if (a.voltas > 0 && idx === 0) pos = '🥇';
                else if (a.voltas > 0 && idx === 1) pos = '🥈';
                else if (a.voltas > 0 && idx === 2) pos = '🥉';
                return `
                    <tr class="${a.concluido ? 'finalizado' : ''}">
                        <td><b>${pos}</b></td>
                        <td><b>${a.numero}</b></td>
                        <td>${escapeHtml(a.nome)} <span style="color:var(--muted);">(${escapeHtml(a.categoria)})</span></td>
                        <td>${a.voltas}/${a.alvo}</td>
                        <td style="font-family: monospace;">${Core.formatClockDisplay(a.tempo_total)}</td>
                        <td style="font-size: 0.75rem; color: var(--muted);">${escapeHtml(a.diferenca_lider)}</td>
                    </tr>
                `;
            }).join('');

            card.innerHTML = `
                <div class="ranking-card-head">
                    <div>
                        <div style="font-weight: 700;">${escapeHtml(g.distancia_label)} km</div>
                        <div style="font-size: 0.74rem; color: var(--muted);">${escapeHtml(g.bateria_nome)} • ${g.total_concluidos}/${g.total_inscritos} concluídos</div>
                    </div>
                    ${statusBadge}
                </div>
                <div class="table-wrap">
                    <table>
                        <thead><tr><th>Pos</th><th>Nº</th><th>Atleta</th><th>Voltas</th><th>Tempo</th><th>Dif. Líder</th></tr></thead>
                        <tbody>${linhas}</tbody>
                    </table>
                </div>
            `;
            container.appendChild(card);
        });
    }

    function atualizarTela() {
        const dist = document.getElementById('filtro-distancia').value;
        const cat = document.getElementById('filtro-categoria').value;
        classifAtual = Core.computeClassification(state.atletas, state.baterias, state.passagens, state.distancia_pista_m, dist, cat);

        if (!pistaInicializada) {
            pistaInicializada = true;
            document.getElementById('select-pista-unidade').value = 'm';
            document.getElementById('input-pista-valor').value = Number(state.distancia_pista_m.toFixed(2));
            document.getElementById('txt-pista-status').innerText =
                `Pista atual: ${state.distancia_pista_m} m (${Number((state.distancia_pista_m / 1000).toFixed(3))} km)`;
        }

        atualizarPreviewPista();
        atualizarOpcoesFiltros(classifAtual.distancias_disponiveis, classifAtual.categorias_disponiveis);
        renderizarOndas(classifAtual.baterias);

        const k = classifAtual.resumo;
        document.getElementById('txt-kpis').innerText =
            `${k.total_atletas} inscritos • ${k.em_prova} em prova • ${k.concluidos} concluídos • ${k.total_passagens} passagens`;

        renderizarTabelaFiltrada();
        renderizarRankingProvisorio(classifAtual.ranking_por_distancia);
        gerenciarWakeLock();
    }

    async function recarregarDoBanco() {
        state = await DB.loadAll();
        atualizarTela();
    }

    async function importarPlanilhaSelecionada() {
        const fileInput = document.getElementById('input-csv-file');
        const file = fileInput.files && fileInput.files[0];
        if (!file) {
            alert('Selecione uma planilha .xlsx ou .csv primeiro.');
            return;
        }
        try {
            const recalcular = document.getElementById('chk-csv-recalcular').checked;
            const substituir = document.getElementById('chk-csv-substituir').checked;
            const buf = await file.arrayBuffer();
            const headBytes = new Uint8Array(buf.slice(0, 4));
            const ehZip = headBytes[0] === 0x50 && headBytes[1] === 0x4b && headBytes[2] === 0x03 && headBytes[3] === 0x04;
            const ehXlsx = ehZip || file.name.toLowerCase().endsWith('.xlsx');

            let atletas;
            if (ehXlsx) {
                const rows = await Xlsx.readXlsxFirstSheet(buf);
                atletas = Core.parseRowsAtletas(rows, state.distancia_pista_m, recalcular);
            } else {
                const texto = new TextDecoder('utf-8').decode(buf);
                atletas = Core.parseCsvAtletas(texto, state.distancia_pista_m, recalcular);
            }

            if (substituir) {
                await DB.replaceAllAtletas(atletas);
            } else {
                await DB.putManyAtletas(atletas);
            }
            fileInput.value = '';
            await recarregarDoBanco();
            alert(`${atletas.length} atleta(s) importado(s) com sucesso!`);
        } catch (err) {
            alert(`Erro ao importar planilha: ${err.message}`);
        }
    }

    const importarCsvSelecionado = importarPlanilhaSelecionada;

    async function cadastrarAtletaAvulso() {
        const numero = parseInt(document.getElementById('avulso-numero').value, 10);
        const nome = document.getElementById('avulso-nome').value.trim();
        const idadeRaw = parseInt(document.getElementById('avulso-idade').value, 10);
        const categoria = document.getElementById('avulso-categoria').value.trim().toUpperCase() || 'GERAL';
        const dist = parseFloat(document.getElementById('avulso-distancia').value);

        if (!Number.isFinite(numero) || !nome || !Number.isFinite(dist) || dist <= 0) {
            alert('Preencha Nº Peito, Nome e Distância em km.');
            return;
        }
        const novo = {
            numero,
            nome,
            idade: Number.isFinite(idadeRaw) ? idadeRaw : null,
            categoria,
            distancia_km: Number(dist.toFixed(4)),
            total_voltas_alvo: Core.calcularVoltasAlvo(dist, state.distancia_pista_m),
        };
        await DB.putAtleta(novo);
        ['avulso-numero', 'avulso-nome', 'avulso-idade', 'avulso-categoria', 'avulso-distancia'].forEach((id) => {
            document.getElementById(id).value = '';
        });
        await recarregarDoBanco();
        alert(`Atleta Nº ${numero} (${nome}) salvo com alvo de ${novo.total_voltas_alvo} volta(s)!`);
    }

    function dispararDownload(conteudo, nomeArquivo, mimeType) {
        const blob = new Blob([conteudo], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nomeArquivo;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function baixarCsv(tipo) {
        const dist = document.getElementById('filtro-distancia').value;
        const cat = document.getElementById('filtro-categoria').value;
        const stamp = Core.formatTimestampFile();
        if (tipo === 'parciais') {
            const csv = Core.gerarCsvParciais(state.atletas, state.baterias, state.passagens, dist, cat);
            dispararDownload(csv, `cronometragem_parciais_${stamp}.csv`, 'text/csv;charset=utf-8');
        } else {
            const cls = Core.computeClassification(state.atletas, state.baterias, state.passagens, state.distancia_pista_m, dist, cat);
            const csv = Core.gerarCsvResumo(cls);
            dispararDownload(csv, `cronometragem_resumo_${stamp}.csv`, 'text/csv;charset=utf-8');
        }
    }

    function gerarBytesXlsxCompleto() {
        const dist = document.getElementById('filtro-distancia').value;
        const cat = document.getElementById('filtro-categoria').value;
        const cls = Core.computeClassification(state.atletas, state.baterias, state.passagens, state.distancia_pista_m, dist, cat);
        const rowsResumo = Core.gerarLinhasResumo(cls);
        const rowsParciais = Core.gerarLinhasParciais(state.atletas, state.baterias, state.passagens, dist, cat);
        return Xlsx.buildXlsxUint8Array([
            { name: 'Resumo', rows: rowsResumo },
            { name: 'Parciais', rows: rowsParciais },
        ]);
    }

    function baixarXlsxCompleto() {
        const bytes = gerarBytesXlsxCompleto();
        dispararDownload(
            bytes,
            `vacuometro_resultados_${Core.formatTimestampFile()}.xlsx`,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
    }

    async function compartilharXlsx() {
        const nomeArq = `vacuometro_resultados_${Core.formatTimestampFile()}.xlsx`;
        const bytes = gerarBytesXlsxCompleto();
        const file = new File([bytes], nomeArq, {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try {
                await navigator.share({
                    title: 'Resultados Vácuômetro (Excel)',
                    text: 'Planilha consolidada com Resumo e Parciais do Vácuômetro.',
                    files: [file],
                });
                return;
            } catch (e) {
                if (e.name === 'AbortError') return;
            }
        }
        baixarXlsxCompleto();
    }

    function baixarModeloXlsx() {
        const rows = Core.gerarLinhasModeloAtletas(state.atletas);
        const bytes = Xlsx.buildXlsxUint8Array([{ name: 'Atletas', rows }]);
        dispararDownload(
            bytes,
            'modelo_atletas_vacuometro.xlsx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
    }

    function montarObjetoBackup() {
        return {
            origem: 'Vacuometro-PWA',
            exportado_em: new Date().toISOString(),
            distancia_pista_m: state.distancia_pista_m,
            atletas: state.atletas,
            baterias: state.baterias,
            passagens: state.passagens,
        };
    }

    function baixarBackupJson() {
        const json = JSON.stringify(montarObjetoBackup(), null, 2);
        dispararDownload(json, `vacuometro_backup_${Core.formatTimestampFile()}.json`, 'application/json;charset=utf-8');
    }

    async function compartilharBackup() {
        const nomeArq = `vacuometro_backup_${Core.formatTimestampFile()}.json`;
        const json = JSON.stringify(montarObjetoBackup(), null, 2);
        const file = new File([json], nomeArq, { type: 'application/json' });

        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try {
                await navigator.share({
                    title: 'Backup Vácuômetro',
                    text: 'Resultados e passagens registrados pelo Vácuômetro PWA.',
                    files: [file],
                });
                return;
            } catch (e) {
                if (e.name === 'AbortError') return;
            }
        }
        baixarBackupJson();
    }

    async function executarJoinJson() {
        const input = document.getElementById('input-join-files');
        const files = Array.from(input.files || []);
        if (files.length === 0) {
            alert('Selecione ao menos um arquivo vacuometro_backup_*.json para mesclar.');
            return;
        }
        const janela = parseFloat(document.getElementById('input-join-janela').value) || 5.0;
        try {
            const extras = [];
            for (const f of files) {
                const parsed = JSON.parse(await f.text());
                extras.push(parsed);
            }
            const resultado = Core.mesclarBackups(state, extras, janela);
            await DB.replaceAllAtletas(resultado.atletas);
            await DB.updateAllBaterias(resultado.baterias);
            await DB.replaceAllPassagens(resultado.passagens);
            input.value = '';
            wavesSignature = '';
            await recarregarDoBanco();
            const est = resultado.estatisticas;
            alert(`Join concluído! ${est.novosAtletas} atleta(s) novo(s), ${est.inseridas} passagem(ns) mesclada(s), ${est.ignoradas} duplicada(s) ignorada(s).`);
        } catch (err) {
            alert(`Falha ao mesclar backups JSON: ${err.message}`);
        }
    }

    async function novaProva() {
        if (!confirm('Apagar TODAS as passagens e zerar os cronômetros das ondas (mantendo atletas e configuração)?')) return;
        await DB.resetProva();
        wavesSignature = '';
        limparFeedVisual();
        await recarregarDoBanco();
    }

    async function restaurarPadrao() {
        if (!confirm('ATENÇÃO: Isto apagará atletas, passagens e ondas voltando ao padrão inicial de exemplo. Continuar?')) return;
        await DB.factoryReset();
        wavesSignature = '';
        pistaInicializada = false;
        limparFeedVisual();
        await recarregarDoBanco();
    }

    async function instalarPWA() {
        const guiaManual =
            'Para instalar manualmente no aparelho:\n\n'
            + '• Chrome (Android): toque no menu ⋮ (canto superior direito) → "Instalar aplicativo" ou "Adicionar à tela inicial".\n'
            + '• Edge (Android): toque no menu ☰ (inferior direito) → "Adicionar ao telefone".\n'
            + '• Safari (iPhone/iPad): toque em Compartilhar (⬆️) → "Adicionar à Tela de Início".';

        if (!deferredInstallPrompt) {
            alert(guiaManual);
            return;
        }

        try {
            await deferredInstallPrompt.prompt();
            const choice = await deferredInstallPrompt.userChoice;
            deferredInstallPrompt = null;
            if (choice && choice.outcome === 'accepted') {
                document.getElementById('btn-install').style.display = 'none';
                alert('Instalação iniciada! Aguarde alguns segundos e procure o ícone "Vácuômetro" na gaveta de aplicativos (letra V) ou na última página da tela inicial.');
            }
        } catch (err) {
            deferredInstallPrompt = null;
            alert(guiaManual);
        }
    }

    async function inicializarApp() {
        aplicarTemaSalvo();
        atualizarStatusRede();
        root.addEventListener('online', atualizarStatusRede);
        root.addEventListener('offline', atualizarStatusRede);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') gerenciarWakeLock();
        });

        root.addEventListener('beforeinstallprompt', (ev) => {
            ev.preventDefault();
            deferredInstallPrompt = ev;
            document.getElementById('btn-install').style.display = 'inline-flex';
        });

        root.addEventListener('appinstalled', () => {
            deferredInstallPrompt = null;
            document.getElementById('btn-install').style.display = 'none';
            mostrarFlash('📲 Vácuômetro instalado na tela inicial!', 'flash-success');
        });

        document.getElementById('num-input').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                registrarEntrada();
            }
        });

        await DB.init();
        await recarregarDoBanco();
        requestAnimationFrame(atualizarRelogios);

        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('./sw.js').catch(() => {});
        }
        console.log('[Vácuômetro PWA] Inicializado com sucesso.');
    }

    // Exposição explícita no window para handlers HTML inline
    root.alternarTema = alternarTema;
    root.instalarPWA = instalarPWA;
    root.trocarAba = trocarAba;
    root.alternarTecladoNativo = alternarTecladoNativo;
    root.tecla = tecla;
    root.apagarCaractere = apagarCaractere;
    root.limparEntrada = limparEntrada;
    root.registrarEntrada = registrarEntrada;
    root.desfazerUltima = desfazerUltima;
    root.limparFeedVisual = limparFeedVisual;
    root.atualizarPreviewPista = atualizarPreviewPista;
    root.converterUnidadePista = converterUnidadePista;
    root.aplicarDistanciaPista = aplicarDistanciaPista;
    root.abrirModalBateria = abrirModalBateria;
    root.fecharModalBateria = fecharModalBateria;
    root.salvarBateria = salvarBateria;
    root.largarBateria = largarBateria;
    root.encerrarBateria = encerrarBateria;
    root.reabrirBateria = reabrirBateria;
    root.reiniciarBateria = reiniciarBateria;
    root.excluirBateria = excluirBateria;
    root.largarTodasPendentes = largarTodasPendentes;
    root.encerrarTodas = encerrarTodas;
    root.atualizarTela = atualizarTela;
    root.renderizarTabelaFiltrada = renderizarTabelaFiltrada;
    root.importarCsvSelecionado = importarCsvSelecionado;
    root.importarPlanilhaSelecionada = importarPlanilhaSelecionada;
    root.baixarModeloXlsx = baixarModeloXlsx;
    root.cadastrarAtletaAvulso = cadastrarAtletaAvulso;
    root.baixarCsv = baixarCsv;
    root.baixarXlsxCompleto = baixarXlsxCompleto;
    root.compartilharXlsx = compartilharXlsx;
    root.baixarBackupJson = baixarBackupJson;
    root.compartilharBackup = compartilharBackup;
    root.executarJoinJson = executarJoinJson;
    root.novaProva = novaProva;
    root.restaurarPadrao = restaurarPadrao;

    document.addEventListener('DOMContentLoaded', inicializarApp);
}(typeof self !== 'undefined' ? self : this));
