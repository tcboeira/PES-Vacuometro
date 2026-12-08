/**
 * ============================================================
 * Vácuômetro PWA — Núcleo de Regras de Negócio (core.js)
 * ============================================================
 * Módulo puro (compatível com Browser UMD e Node.js) responsável por:
 * - Cálculo exato de voltas alvo com aritmética decimal (BigInt)
 * - Parsing e geração de CSV (UTF-8 BOM + ';')
 * - Validação de passagens por onda e trava após conclusão
 * - Classificação geral e ranking provisório por distância
 * - Join Geral (consolidação de múltiplos backups JSON offline)
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.VacuometroCore = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DEFAULT_DISTANCES = [3, 5, 10, 21, 42];
    const DEFAULT_PISTA_METROS = 1000;

    const ONDAS_PADRAO = [
        { id: 1, nome: 'Onda 1 — 3 e 5 km', distancias: [3, 5], largada_epoch: null, fim_epoch: null, ordem: 1 },
        { id: 2, nome: 'Onda 2 — 10 e 21 km', distancias: [10, 21], largada_epoch: null, fim_epoch: null, ordem: 2 },
        { id: 3, nome: 'Onda 3 — 42 km', distancias: [42], largada_epoch: null, fim_epoch: null, ordem: 3 },
    ];

    const ATLETAS_EXEMPLO = [
        { numero: 101, nome: 'Carlos Silva', idade: 34, categoria: 'A', distancia_km: 5.0, total_voltas_alvo: 5 },
        { numero: 102, nome: 'Mariana Costa', idade: 29, categoria: 'B', distancia_km: 5.0, total_voltas_alvo: 5 },
        { numero: 201, nome: 'Roberto Dias', idade: 42, categoria: 'C', distancia_km: 10.0, total_voltas_alvo: 10 },
        { numero: 301, nome: 'Lucas Moura', idade: 25, categoria: 'A', distancia_km: 3.0, total_voltas_alvo: 3 },
    ];

    function toScaledBigInt(value, scaleDigits = 6) {
        const num = Number(String(value).trim().replace(',', '.'));
        if (!Number.isFinite(num) || num <= 0) return 0n;
        const fixed = num.toFixed(scaleDigits);
        const parts = fixed.split('.');
        const intPart = parts[0].replace(/^0+(?=\d)/, '') || '0';
        const fracPart = (parts[1] || '').padEnd(scaleDigits, '0').slice(0, scaleDigits);
        return BigInt(intPart + fracPart);
    }

    function calcularVoltasAlvo(distanciaKm, distanciaPistaM) {
        const distScaled = toScaledBigInt(distanciaKm, 6);
        const pistaScaled = toScaledBigInt(distanciaPistaM, 6);
        if (distScaled <= 0n || pistaScaled <= 0n) return 0;
        const numerador = distScaled * 1000n;
        const voltas = (numerador + pistaScaled - 1n) / pistaScaled;
        return voltas < 1n ? 1 : Number(voltas);
    }

    function formatDistLabel(d) {
        const val = Number(d);
        if (!Number.isFinite(val)) return '0';
        if (Number.isInteger(val)) return String(val);
        return String(Number(val.toFixed(4)));
    }

    function parseDistancias(distInput) {
        if (distInput === null || distInput === undefined) return [];
        const rawItems = Array.isArray(distInput)
            ? distInput
            : String(distInput).replace(/;/g, ',').split(',');
        const parsed = new Set();
        for (const item of rawItems) {
            const txt = String(item).trim().replace(',', '.');
            if (!txt) continue;
            const num = Number(txt);
            if (Number.isFinite(num) && num > 0) {
                parsed.add(Number(num.toFixed(4)));
            }
        }
        return Array.from(parsed).sort((a, b) => a - b);
    }

    function serializeDistancias(distList) {
        const norm = parseDistancias(distList);
        return norm.map(formatDistLabel).join(',');
    }

    function formatDuration(segundos) {
        if (segundos === null || segundos === undefined || !Number.isFinite(segundos) || segundos < 0) {
            return '';
        }
        const h = Math.floor(segundos / 3600);
        const m = Math.floor((segundos % 3600) / 60);
        const s = segundos % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
    }

    function formatClockDisplay(segundos) {
        const txt = formatDuration(segundos);
        return txt || '--:--:--.--';
    }

    function formatTimeOfDay(epochSec, includeCentis = true) {
        if (epochSec === null || epochSec === undefined || !Number.isFinite(epochSec)) return '';
        const dt = new Date(epochSec * 1000);
        const hh = String(dt.getHours()).padStart(2, '0');
        const mm = String(dt.getMinutes()).padStart(2, '0');
        const ss = String(dt.getSeconds()).padStart(2, '0');
        if (!includeCentis) return `${hh}:${mm}:${ss}`;
        const cc = String(Math.floor(dt.getMilliseconds() / 10)).padStart(2, '0');
        return `${hh}:${mm}:${ss}.${cc}`;
    }

    function formatTimestampFile(date = new Date()) {
        const y = date.getFullYear();
        const mo = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        const h = String(date.getHours()).padStart(2, '0');
        const mi = String(date.getMinutes()).padStart(2, '0');
        const s = String(date.getSeconds()).padStart(2, '0');
        return `${y}${mo}${d}_${h}${mi}${s}`;
    }

    function enrichBaterias(baterias) {
        const ordered = [...(baterias || [])].sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || (a.id || 0) - (b.id || 0));
        const distToBateria = new Map();
        const enriched = ordered.map((b) => {
            const dists = parseDistancias(b.distancias);
            let status = 'AGUARDANDO';
            if (b.fim_epoch !== null && b.fim_epoch !== undefined) {
                status = 'ENCERRADA';
            } else if (b.largada_epoch !== null && b.largada_epoch !== undefined) {
                status = 'EM_ANDAMENTO';
            }
            const item = {
                id: b.id,
                nome: b.nome,
                distancias: dists,
                distancias_str: serializeDistancias(dists),
                largada_epoch: b.largada_epoch ?? null,
                fim_epoch: b.fim_epoch ?? null,
                ordem: b.ordem ?? 0,
                status,
            };
            for (const d of dists) {
                distToBateria.set(Number(d.toFixed(4)), item);
            }
            return item;
        });
        return { baterias: enriched, distToBateria };
    }

    function splitCsvLine(line, delimiter) {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                if (inQuotes && line[i + 1] === '"') {
                    current += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (ch === delimiter && !inQuotes) {
                result.push(current);
                current = '';
            } else {
                current += ch;
            }
        }
        result.push(current);
        return result;
    }

    function parseRowsAtletas(rows, pistaMetros = DEFAULT_PISTA_METROS, recalcularPelaPista = true) {
        if (!rows || rows.length < 2) {
            throw new Error('A planilha precisa conter o cabeçalho e ao menos 1 atleta.');
        }

        const headers = rows[0].map((h) => String(h || '').replace(/^\uFEFF/, '').trim().toLowerCase());
        const idxNum = headers.indexOf('numero');
        const idxNome = headers.indexOf('nome');
        const idxIdade = headers.indexOf('idade');
        const idxCat = headers.indexOf('categoria');
        const idxDist = headers.indexOf('distancia_km');
        const idxAlvo = headers.indexOf('total_voltas_alvo');

        if (idxNum === -1 || idxNome === -1 || idxDist === -1) {
            throw new Error('Cabeçalho inválido. Colunas obrigatórias: numero, nome, distancia_km.');
        }

        const atletas = [];
        for (let i = 1; i < rows.length; i++) {
            const cols = rows[i] || [];
            const num = parseInt(String(cols[idxNum] ?? '').trim(), 10);
            if (!Number.isFinite(num)) continue;

            const nome = String(cols[idxNome] ?? `Atleta ${num}`).trim() || `Atleta ${num}`;
            const idadeRaw = idxIdade !== -1 ? parseInt(String(cols[idxIdade] ?? '').trim(), 10) : NaN;
            const idade = Number.isFinite(idadeRaw) ? idadeRaw : null;
            const categoria = idxCat !== -1 ? String(cols[idxCat] ?? '').trim().toUpperCase() : '';
            const distNum = Number(String(cols[idxDist] ?? '0').trim().replace(',', '.'));
            const distancia_km = Number.isFinite(distNum) ? Number(distNum.toFixed(4)) : 0;

            const rawAlvo = idxAlvo !== -1 ? String(cols[idxAlvo] ?? '').trim() : '';
            let total_voltas_alvo;
            if (recalcularPelaPista || !rawAlvo) {
                total_voltas_alvo = calcularVoltasAlvo(distancia_km, pistaMetros);
            } else {
                const parsedAlvo = parseInt(rawAlvo, 10);
                total_voltas_alvo = Number.isFinite(parsedAlvo) ? parsedAlvo : calcularVoltasAlvo(distancia_km, pistaMetros);
            }

            atletas.push({
                numero: num,
                nome,
                idade,
                categoria,
                distancia_km,
                total_voltas_alvo,
            });
        }

        if (atletas.length === 0) {
            throw new Error('Nenhum atleta válido encontrado na planilha.');
        }
        return atletas;
    }

    function parseCsvAtletas(csvText, pistaMetros = DEFAULT_PISTA_METROS, recalcularPelaPista = true) {
        const clean = String(csvText || '').replace(/^\uFEFF/, '');
        const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) {
            throw new Error('O arquivo CSV precisa conter o cabeçalho e ao menos 1 atleta.');
        }

        const headerLine = lines[0];
        const commaCount = (headerLine.match(/,/g) || []).length;
        const semiCount = (headerLine.match(/;/g) || []).length;
        const delimiter = semiCount > commaCount ? ';' : ',';

        const rows = lines.map((line) => splitCsvLine(line, delimiter));
        return parseRowsAtletas(rows, pistaMetros, recalcularPelaPista);
    }

    function avaliarPassagens(entrada, agoraEpoch, atletas, baterias, passagensAtuais) {
        const { baterias: batList, distToBateria } = enrichBaterias(baterias);
        const atletasMap = new Map((atletas || []).map((a) => [Number(a.numero), a]));

        const countsMap = new Map();
        for (const p of passagensAtuais || []) {
            const n = Number(p.numero);
            countsMap.set(n, (countsMap.get(n) || 0) + 1);
        }

        const tokens = String(entrada || '').replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
        const horaStr = formatTimeOfDay(agoraEpoch, true);
        const resultados = [];
        const novasPassagens = [];

        for (const t of tokens) {
            if (!/^\d+$/.test(t)) continue;
            const num = parseInt(t, 10);
            const atleta = atletasMap.get(num) || null;
            const nome = atleta ? atleta.nome : `Atleta ${num}`;
            const alvo = atleta ? Number(atleta.total_voltas_alvo || 0) : 0;
            const qtdAtual = countsMap.get(num) || 0;

            let bateria = null;
            if (atleta) {
                const distVal = Number(Number(atleta.distancia_km).toFixed(4));
                bateria = distToBateria.get(distVal) || null;
                if (!bateria) {
                    resultados.push({
                        numero: num,
                        nome,
                        voltas: qtdAtual,
                        alvo,
                        status: 'SEM_BATERIA',
                        mensagem: `Distância ${formatDistLabel(distVal)} km sem onda configurada.`,
                    });
                    continue;
                }
                if (bateria.largada_epoch === null) {
                    resultados.push({
                        numero: num,
                        nome,
                        voltas: qtdAtual,
                        alvo,
                        status: 'NAO_LARGOU',
                        mensagem: `Bateria '${bateria.nome}' ainda não largou.`,
                    });
                    continue;
                }
                if (bateria.fim_epoch !== null) {
                    resultados.push({
                        numero: num,
                        nome,
                        voltas: qtdAtual,
                        alvo,
                        status: 'PROVA_ENCERRADA',
                        mensagem: `Bateria '${bateria.nome}' já foi encerrada.`,
                    });
                    continue;
                }
            } else {
                bateria = batList.find((b) => b.status === 'EM_ANDAMENTO') || null;
                if (!bateria) {
                    resultados.push({
                        numero: num,
                        nome,
                        voltas: qtdAtual,
                        alvo,
                        status: 'NAO_LARGOU',
                        mensagem: 'Nenhuma bateria em andamento.',
                    });
                    continue;
                }
            }

            if (alvo > 0 && qtdAtual >= alvo) {
                resultados.push({
                    numero: num,
                    nome,
                    voltas: qtdAtual,
                    alvo,
                    status: 'JA_CONCLUIDO',
                    mensagem: 'Atleta já concluiu a prova — passagem ignorada.',
                });
                continue;
            }

            const novaPassagem = {
                numero: num,
                timestamp_epoch: agoraEpoch,
                horario_legivel: horaStr,
            };
            novasPassagens.push(novaPassagem);

            const qtdVoltas = qtdAtual + 1;
            countsMap.set(num, qtdVoltas);

            let status = 'EM_PROVA';
            if (alvo > 0 && qtdVoltas >= alvo) {
                status = 'CONCLUIDO';
            } else if (alvo > 1 && qtdVoltas === alvo - 1) {
                status = 'ULTIMA_VOLTA';
            }

            const tempoTotal = bateria && bateria.largada_epoch !== null ? agoraEpoch - bateria.largada_epoch : null;

            resultados.push({
                numero: num,
                nome,
                voltas: qtdVoltas,
                alvo,
                status,
                tempo_total: tempoTotal,
                bateria_nome: bateria ? bateria.nome : null,
            });
        }

        return { resultados, novasPassagens };
    }

    function computeClassification(atletas, baterias, passagens, distanciaPistaM = DEFAULT_PISTA_METROS, filtroDist = '', filtroCat = '') {
        const { baterias: batList, distToBateria } = enrichBaterias(baterias);

        const statsByNum = new Map();
        for (const p of passagens || []) {
            const num = Number(p.numero);
            const cur = statsByNum.get(num) || { voltas: 0, ult_epoch: null, ult_hora: null };
            cur.voltas += 1;
            if (cur.ult_epoch === null || p.timestamp_epoch >= cur.ult_epoch) {
                cur.ult_epoch = p.timestamp_epoch;
                cur.ult_hora = p.horario_legivel;
            }
            statsByNum.set(num, cur);
        }

        const distFilter = filtroDist !== '' && filtroDist !== null && filtroDist !== undefined
            ? Number(Number(filtroDist).toFixed(4))
            : null;
        const catFilter = filtroCat ? String(filtroCat).trim().toUpperCase() : null;

        const categoriasSet = new Set();
        const distsSet = new Set(DEFAULT_DISTANCES);
        for (const b of batList) {
            for (const d of b.distancias) distsSet.add(Number(d.toFixed(4)));
        }

        const todosAtletas = (atletas || []).map((a) => {
            const distVal = a.distancia_km !== null && a.distancia_km !== undefined
                ? Number(Number(a.distancia_km).toFixed(4))
                : 0;
            distsSet.add(distVal);
            const catVal = (a.categoria || '').trim().toUpperCase();
            if (catVal) categoriasSet.add(catVal);

            const bateria = distToBateria.get(distVal) || null;
            const largadaBat = bateria ? bateria.largada_epoch : null;
            const bateriaStatus = bateria ? bateria.status : 'SEM_BATERIA';
            const bateriaNome = bateria ? bateria.nome : 'Sem Onda';

            const st = statsByNum.get(Number(a.numero)) || { voltas: 0, ult_epoch: null, ult_hora: null };
            const voltas = st.voltas;
            const alvo = Number(a.total_voltas_alvo || 0);
            const concluido = alvo > 0 && voltas >= alvo;

            let tempoTotal = null;
            if (largadaBat !== null && st.ult_epoch !== null) {
                tempoTotal = st.ult_epoch - largadaBat;
            }
            const paceVolta = tempoTotal !== null && voltas > 0 ? tempoTotal / voltas : null;

            let statusAtleta = 'AGUARDANDO';
            if (concluido) {
                statusAtleta = 'CONCLUIDO';
            } else if (alvo > 1 && voltas === alvo - 1) {
                statusAtleta = 'ULTIMA_VOLTA';
            } else if (bateriaStatus === 'ENCERRADA' && !concluido) {
                statusAtleta = 'ENCERRADO_INCOMPLETO';
            } else if (bateriaStatus === 'EM_ANDAMENTO' || voltas > 0) {
                statusAtleta = 'EM_PROVA';
            }

            return {
                numero: Number(a.numero),
                nome: a.nome,
                idade: a.idade ?? null,
                distancia: distVal,
                distancia_label: formatDistLabel(distVal),
                categoria: catVal,
                alvo,
                voltas,
                concluido,
                ultima_passagem_hora: st.ult_hora,
                ult_epoch: st.ult_epoch,
                tempo_total: tempoTotal,
                pace_volta: paceVolta,
                bateria_id: bateria ? bateria.id : null,
                bateria_nome: bateriaNome,
                bateria_status: bateriaStatus,
                largada_epoch: largadaBat,
                status_atleta: statusAtleta,
            };
        });

        const sortKey = (x, y) => {
            if (x.concluido !== y.concluido) return x.concluido ? -1 : 1;
            if (x.voltas !== y.voltas) return y.voltas - x.voltas;
            const tx = x.tempo_total !== null ? x.tempo_total : Infinity;
            const ty = y.tempo_total !== null ? y.tempo_total : Infinity;
            if (tx !== ty) return tx - ty;
            return x.numero - y.numero;
        };

        const todosOrdenados = [...todosAtletas].sort(sortKey);
        const atletasFiltrados = todosOrdenados.filter((a) => {
            if (distFilter !== null && Number.isFinite(distFilter) && a.distancia !== distFilter) return false;
            if (catFilter && a.categoria !== catFilter) return false;
            return true;
        });

        const gruposMap = new Map();
        for (const a of atletasFiltrados) {
            if (!gruposMap.has(a.distancia)) gruposMap.set(a.distancia, []);
            gruposMap.get(a.distancia).push(a);
        }

        const rankingPorDistancia = Array.from(gruposMap.keys())
            .sort((a, b) => a - b)
            .map((distVal) => {
                const listaDist = [...gruposMap.get(distVal)].sort(sortKey);
                const lider = listaDist[0] || null;
                const bat = distToBateria.get(distVal) || null;
                let totalConcluidosDist = 0;

                const atletasRank = listaDist.map((a, idx) => {
                    if (a.concluido) totalConcluidosDist += 1;
                    let difLider = '';
                    if (a.voltas === 0) {
                        difLider = 'Sem passagem';
                    } else if (idx === 0) {
                        difLider = 'Líder';
                    } else if (lider && a.voltas === lider.voltas && a.tempo_total !== null && lider.tempo_total !== null) {
                        difLider = '+' + formatDuration(a.tempo_total - lider.tempo_total);
                    } else if (lider) {
                        difLider = `-${lider.voltas - a.voltas} volta(s)`;
                    }
                    return {
                        ...a,
                        pos_distancia: idx + 1,
                        diferenca_lider: difLider,
                    };
                });

                return {
                    distancia: distVal,
                    distancia_label: formatDistLabel(distVal),
                    bateria_id: bat ? bat.id : null,
                    bateria_nome: bat ? bat.nome : 'Sem Onda',
                    bateria_status: bat ? bat.status : 'SEM_BATERIA',
                    total_inscritos: atletasRank.length,
                    total_concluidos: totalConcluidosDist,
                    atletas: atletasRank,
                };
            });

        const resumo = {
            total_atletas: todosAtletas.length,
            concluidos: todosAtletas.filter((a) => a.concluido).length,
            em_prova: todosAtletas.filter((a) => !a.concluido && (a.status_atleta === 'EM_PROVA' || a.status_atleta === 'ULTIMA_VOLTA')).length,
            aguardando: todosAtletas.filter((a) => a.status_atleta === 'AGUARDANDO').length,
            total_passagens: (passagens || []).length,
        };

        return {
            server_time: Date.now() / 1000,
            distancia_pista_m: Number(distanciaPistaM || DEFAULT_PISTA_METROS),
            baterias: batList,
            resumo,
            atletas: atletasFiltrados,
            ranking_por_distancia: rankingPorDistancia,
            distancias_disponiveis: Array.from(distsSet).filter((d) => d > 0).sort((a, b) => a - b),
            categorias_disponiveis: Array.from(categoriasSet).sort(),
        };
    }

    function escapeCsvCell(val) {
        const s = val === null || val === undefined ? '' : String(val);
        if (s.includes(';') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
            return '"' + s.replace(/"/g, '""') + '"';
        }
        return s;
    }

    function gerarLinhasResumo(classificacaoData) {
        const linhas = [[
            'Pos_Distancia',
            'Numero',
            'Nome',
            'Idade',
            'Categoria',
            'Distancia_km',
            'Bateria',
            'Voltas_Realizadas',
            'Voltas_Alvo',
            'Status',
            'Largada_Horario',
            'Ultima_Passagem',
            'Tempo_Total',
            'Tempo_Medio_Volta',
            'Diferenca_Lider',
        ]];

        for (const grupo of classificacaoData.ranking_por_distancia || []) {
            for (const a of grupo.atletas || []) {
                const largadaStr = a.largada_epoch !== null ? formatTimeOfDay(a.largada_epoch, false) : '';
                linhas.push([
                    a.pos_distancia,
                    a.numero,
                    a.nome,
                    a.idade !== null ? a.idade : '',
                    a.categoria,
                    a.distancia,
                    a.bateria_nome,
                    a.voltas,
                    a.alvo,
                    a.status_atleta,
                    largadaStr,
                    a.ultima_passagem_hora || '',
                    formatDuration(a.tempo_total),
                    formatDuration(a.pace_volta),
                    a.diferenca_lider,
                ]);
            }
        }
        return linhas;
    }

    function gerarCsvResumo(classificacaoData) {
        const linhas = gerarLinhasResumo(classificacaoData).map((row, idx) => {
            if (idx === 0) return row;
            const copy = [...row];
            copy[5] = formatDistLabel(copy[5]);
            return copy;
        });
        return '\uFEFF' + linhas.map((row) => row.map(escapeCsvCell).join(';')).join('\r\n') + '\r\n';
    }

    function gerarLinhasParciais(atletas, baterias, passagens, filtroDist = '', filtroCat = '') {
        const { distToBateria } = enrichBaterias(baterias);
        const atletasMap = new Map((atletas || []).map((a) => [Number(a.numero), a]));

        const distFilter = filtroDist !== '' && filtroDist !== null && filtroDist !== undefined
            ? Number(Number(filtroDist).toFixed(4))
            : null;
        const catFilter = filtroCat ? String(filtroCat).trim().toUpperCase() : null;

        const ordenadas = [...(passagens || [])].sort((a, b) => {
            if (Number(a.numero) !== Number(b.numero)) return Number(a.numero) - Number(b.numero);
            if (a.timestamp_epoch !== b.timestamp_epoch) return a.timestamp_epoch - b.timestamp_epoch;
            return (a.id || 0) - (b.id || 0);
        });

        const linhas = [[
            'Numero',
            'Nome',
            'Categoria',
            'Distancia_km',
            'Bateria',
            'Volta',
            'Horario_Passagem',
            'Tempo_Da_Volta',
            'Tempo_Acumulado',
        ]];

        let ultimoNum = null;
        let voltaIdx = 0;
        let prevEpoch = null;

        for (const p of ordenadas) {
            const num = Number(p.numero);
            const atleta = atletasMap.get(num) || null;
            const distVal = atleta && atleta.distancia_km !== null ? Number(Number(atleta.distancia_km).toFixed(4)) : null;
            const catVal = atleta ? (atleta.categoria || '').trim().toUpperCase() : '';

            if (distFilter !== null && Number.isFinite(distFilter) && distVal !== distFilter) continue;
            if (catFilter && catVal !== catFilter) continue;

            if (num !== ultimoNum) {
                ultimoNum = num;
                voltaIdx = 0;
                prevEpoch = null;
            }
            voltaIdx += 1;

            const bateria = distVal !== null ? distToBateria.get(distVal) || null : null;
            const largadaBat = bateria ? bateria.largada_epoch : null;

            const tempoAcum = largadaBat !== null ? p.timestamp_epoch - largadaBat : null;
            let tempoVolta = null;
            if (prevEpoch !== null) {
                tempoVolta = p.timestamp_epoch - prevEpoch;
            } else if (largadaBat !== null) {
                tempoVolta = p.timestamp_epoch - largadaBat;
            }
            prevEpoch = p.timestamp_epoch;

            linhas.push([
                num,
                atleta ? atleta.nome : `Atleta ${num}`,
                catVal,
                distVal !== null ? distVal : '',
                bateria ? bateria.nome : '',
                voltaIdx,
                p.horario_legivel || '',
                formatDuration(tempoVolta),
                formatDuration(tempoAcum),
            ]);
        }

        return linhas;
    }

    function gerarCsvParciais(atletas, baterias, passagens, filtroDist = '', filtroCat = '') {
        const linhas = gerarLinhasParciais(atletas, baterias, passagens, filtroDist, filtroCat).map((row, idx) => {
            if (idx === 0) return row;
            const copy = [...row];
            if (copy[3] !== '') copy[3] = formatDistLabel(copy[3]);
            return copy;
        });
        return '\uFEFF' + linhas.map((row) => row.map(escapeCsvCell).join(';')).join('\r\n') + '\r\n';
    }

    function gerarLinhasModeloAtletas(atletas) {
        const base = (atletas && atletas.length > 0 ? atletas : ATLETAS_EXEMPLO)
            .slice()
            .sort((a, b) => Number(a.numero) - Number(b.numero));
        const linhas = [['numero', 'nome', 'idade', 'categoria', 'distancia_km', 'total_voltas_alvo']];
        for (const a of base) {
            linhas.push([
                Number(a.numero),
                a.nome || '',
                a.idade !== null && a.idade !== undefined ? Number(a.idade) : '',
                a.categoria || '',
                Number(a.distancia_km),
                Number(a.total_voltas_alvo || 0),
            ]);
        }
        return linhas;
    }

    function mesclarBackups(estadoBase, backupsExtras, janelaSeg = 5.0) {
        const atletasMap = new Map();
        for (const a of estadoBase.atletas || []) {
            atletasMap.set(Number(a.numero), { ...a });
        }

        const bateriasMap = new Map();
        for (const b of estadoBase.baterias || []) {
            bateriasMap.set(b.nome, { ...b, distancias: parseDistancias(b.distancias) });
        }

        const passagensMescladas = (estadoBase.passagens || []).map((p) => ({
            numero: Number(p.numero),
            timestamp_epoch: Number(p.timestamp_epoch),
            horario_legivel: p.horario_legivel || formatTimeOfDay(Number(p.timestamp_epoch), true),
        }));

        let inseridas = 0;
        let ignoradas = 0;
        let novosAtletas = 0;
        const tol = Number.isFinite(Number(janelaSeg)) && Number(janelaSeg) >= 0 ? Number(janelaSeg) : 5.0;

        for (const extra of backupsExtras || []) {
            for (const a of extra.atletas || []) {
                const num = Number(a.numero);
                if (!atletasMap.has(num)) {
                    atletasMap.set(num, { ...a, numero: num });
                    novosAtletas += 1;
                }
            }

            for (const bExtra of extra.baterias || []) {
                const existente = bateriasMap.get(bExtra.nome);
                if (!existente) {
                    bateriasMap.set(bExtra.nome, {
                        ...bExtra,
                        distancias: parseDistancias(bExtra.distancias),
                    });
                } else {
                    if (bExtra.largada_epoch !== null && bExtra.largada_epoch !== undefined) {
                        if (existente.largada_epoch === null || existente.largada_epoch === undefined || bExtra.largada_epoch < existente.largada_epoch) {
                            existente.largada_epoch = bExtra.largada_epoch;
                        }
                    }
                    if (bExtra.fim_epoch !== null && bExtra.fim_epoch !== undefined) {
                        if (existente.fim_epoch === null || existente.fim_epoch === undefined || bExtra.fim_epoch > existente.fim_epoch) {
                            existente.fim_epoch = bExtra.fim_epoch;
                        }
                    }
                }
            }

            const passExtra = [...(extra.passagens || [])].sort((a, b) => Number(a.timestamp_epoch) - Number(b.timestamp_epoch));
            for (const p of passExtra) {
                const num = Number(p.numero);
                const ts = Number(p.timestamp_epoch);
                const duplicada = passagensMescladas.some(
                    (cur) => cur.numero === num && Math.abs(cur.timestamp_epoch - ts) <= tol
                );
                if (duplicada) {
                    ignoradas += 1;
                    continue;
                }
                passagensMescladas.push({
                    numero: num,
                    timestamp_epoch: ts,
                    horario_legivel: p.horario_legivel || formatTimeOfDay(ts, true),
                });
                inseridas += 1;
            }
        }

        passagensMescladas.sort((a, b) => a.timestamp_epoch - b.timestamp_epoch || a.numero - b.numero);

        return {
            atletas: Array.from(atletasMap.values()).sort((a, b) => a.numero - b.numero),
            baterias: Array.from(bateriasMap.values()).sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || (a.id || 0) - (b.id || 0)),
            passagens: passagensMescladas,
            estatisticas: { inseridas, ignoradas, novosAtletas },
        };
    }

    function removerPassagensDaOnda(bateria, atletas, passagens) {
        const distsOnda = new Set(parseDistancias(bateria && bateria.distancias));
        const numsDaOnda = new Set();
        for (const a of atletas || []) {
            const distVal = Number(Number(a.distancia_km).toFixed(4));
            if (distsOnda.has(distVal)) {
                numsDaOnda.add(Number(a.numero));
            }
        }
        const passagensRestantes = [];
        let removidas = 0;
        for (const p of passagens || []) {
            if (numsDaOnda.has(Number(p.numero))) {
                removidas += 1;
            } else {
                passagensRestantes.push(p);
            }
        }
        return { passagensRestantes, removidas };
    }

    return {
        DEFAULT_DISTANCES,
        DEFAULT_PISTA_METROS,
        ONDAS_PADRAO,
        ATLETAS_EXEMPLO,
        calcularVoltasAlvo,
        formatDistLabel,
        parseDistancias,
        serializeDistancias,
        formatDuration,
        formatClockDisplay,
        formatTimeOfDay,
        formatTimestampFile,
        enrichBaterias,
        parseRowsAtletas,
        parseCsvAtletas,
        avaliarPassagens,
        computeClassification,
        gerarLinhasResumo,
        gerarLinhasParciais,
        gerarLinhasModeloAtletas,
        gerarCsvResumo,
        gerarCsvParciais,
        mesclarBackups,
        removerPassagensDaOnda,
    };
}));
