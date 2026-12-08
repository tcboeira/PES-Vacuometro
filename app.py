#!/usr/bin/env python3
# ============================================================
# DADOS GERAIS DE IDENTIFICAÇÃO DO SCRIPT
# ============================================================
#
# Arquivo/Script:   app.py
# Criado em:        08/12/2026
# Versão:           2.0
# Autor:            Thiago Boeira (tcboeira@gmail.com)
# Projeto:          Vácuômetro — Cronometragem Manual de Pista
#
# Função:           Portal Web Local (Flask + SQLite) para Cronometragem Manual de Corridas:
#                   1. Configuração dinâmica da distância da pista com recálculo automático
#                      de voltas alvo (1 registro = 1 volta completa, arredondamento para cima).
#                   2. Controle independente de largadas por ondas/baterias (criar, editar,
#                      largar, encerrar/congelar e reabrir).
#                   3. Registro rápido de passagens com bloqueio após conclusão e validação de onda.
#                   4. Classificação geral filtrável e Ranking Provisório por Distância ao vivo.
#                   5. Exportação de dados consolidados e parciais em CSV compatível com Excel.
#
# ============================================================
# IMPORTAÇÕES
# ============================================================

import os
import sys
import csv
import io
import time
import socket
import sqlite3
import argparse
import threading
import webbrowser
from datetime import datetime
from typing import Any, Dict, Optional
from flask import Flask, Response, jsonify, render_template_string, request

# Garante suporte adequado a UTF-8 no terminal Windows
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

# Adiciona diretório local ao sys.path para importar os módulos da suíte
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import crono_config
from crono_config import (
    DEFAULT_DISTANCES,
    DEFAULT_PISTA_METROS,
    calcular_voltas_alvo,
    format_dist_label,
    format_duration,
    get_baterias_map,
    get_distancia_pista_m,
    get_distancias_disponiveis,
    parse_distancias,
    serialize_distancias,
)

# ============================================================
# CONSTANTES E CONFIGURAÇÕES DO SERVIDOR
# ============================================================

app = Flask(__name__)
DB_NAME = crono_config.DB_NAME


# ============================================================
# ACESSO A DADOS E INICIALIZAÇÃO
# ============================================================

def get_db() -> sqlite3.Connection:
    """Abre conexão SQLite apontando para DB_NAME configurado no módulo."""
    return crono_config.get_db(DB_NAME)


def init_db() -> None:
    """Inicializa o esquema e registros padrão no banco SQLite configurado."""
    crono_config.init_db(DB_NAME)


# ============================================================
# CLASSIFICAÇÃO E RANKING PROVISÓRIO
# ============================================================

def compute_classification_data(
    conn: sqlite3.Connection,
    distancia: Optional[str] = None,
    categoria: Optional[str] = None,
) -> Dict[str, Any]:
    """Calcula classificação geral, KPIs de prova e ranking provisório por distância."""
    c = conn.cursor()
    baterias, dist_to_bateria = get_baterias_map(c)

    c.execute("""
    SELECT
        a.numero,
        a.nome,
        a.idade,
        a.distancia_km,
        a.categoria,
        a.total_voltas_alvo,
        COUNT(p.id) AS voltas,
        MAX(p.timestamp_epoch) AS ult_epoch,
        MAX(p.horario_legivel) AS ult_hora
    FROM atletas a
    LEFT JOIN passagens p ON a.numero = p.numero
    GROUP BY a.numero
    """)
    rows = c.fetchall()

    c.execute("SELECT COUNT(*) FROM passagens")
    total_passagens = c.fetchone()[0]

    dist_filter = None
    if distancia not in (None, ""):
        try:
            dist_filter = round(float(distancia), 4)
        except ValueError:
            dist_filter = None

    cat_filter = categoria.strip().upper() if categoria else None

    todos_atletas = []
    categorias_set = set()
    for r in rows:
        dist_val = round(float(r["distancia_km"]), 4) if r["distancia_km"] is not None else 0.0
        cat_val = (r["categoria"] or "").strip().upper()
        if cat_val:
            categorias_set.add(cat_val)

        bateria = dist_to_bateria.get(dist_val)
        largada_bat = bateria["largada_epoch"] if bateria else None
        bateria_status = bateria["status"] if bateria else "SEM_BATERIA"
        bateria_nome = bateria["nome"] if bateria else "Sem Onda"

        voltas = int(r["voltas"] or 0)
        alvo = int(r["total_voltas_alvo"] or 0)
        concluido = alvo > 0 and voltas >= alvo

        tempo_total = None
        if largada_bat is not None and r["ult_epoch"] is not None:
            tempo_total = r["ult_epoch"] - largada_bat

        pace_volta = (tempo_total / voltas) if (tempo_total is not None and voltas > 0) else None

        if concluido:
            status_atleta = "CONCLUIDO"
        elif alvo > 1 and voltas == (alvo - 1):
            status_atleta = "ULTIMA_VOLTA"
        elif bateria_status == "ENCERRADA" and not concluido:
            status_atleta = "ENCERRADO_INCOMPLETO"
        elif bateria_status == "EM_ANDAMENTO" or voltas > 0:
            status_atleta = "EM_PROVA"
        else:
            status_atleta = "AGUARDANDO"

        todos_atletas.append({
            "numero": r["numero"],
            "nome": r["nome"],
            "idade": r["idade"],
            "distancia": dist_val,
            "distancia_label": format_dist_label(dist_val),
            "categoria": cat_val,
            "alvo": alvo,
            "voltas": voltas,
            "concluido": concluido,
            "ultima_passagem_hora": r["ult_hora"],
            "ult_epoch": r["ult_epoch"],
            "tempo_total": tempo_total,
            "pace_volta": pace_volta,
            "bateria_id": bateria["id"] if bateria else None,
            "bateria_nome": bateria_nome,
            "bateria_status": bateria_status,
            "largada_epoch": largada_bat,
            "status_atleta": status_atleta,
        })

    def sort_key(item: Dict[str, Any]):
        return (
            0 if item["concluido"] else 1,
            -item["voltas"],
            item["tempo_total"] if item["tempo_total"] is not None else float("inf"),
            item["numero"],
        )

    todos_ordenados = sorted(todos_atletas, key=sort_key)

    atletas_filtrados = [
        a for a in todos_ordenados
        if (dist_filter is None or a["distancia"] == dist_filter)
        and (cat_filter is None or a["categoria"] == cat_filter)
    ]

    grupos: Dict[float, list] = {}
    for a in atletas_filtrados:
        grupos.setdefault(a["distancia"], []).append(a)

    ranking_por_distancia = []
    for dist_val in sorted(grupos.keys()):
        lista_dist = sorted(grupos[dist_val], key=sort_key)
        lider = lista_dist[0] if lista_dist else None
        bat = dist_to_bateria.get(dist_val)
        atletas_ranking = []
        total_concluidos_dist = 0

        for idx, a in enumerate(lista_dist):
            if a["concluido"]:
                total_concluidos_dist += 1

            if a["voltas"] == 0:
                dif_lider = "Sem passagem"
            elif idx == 0:
                dif_lider = "Líder"
            elif lider and a["voltas"] == lider["voltas"] and a["tempo_total"] is not None and lider["tempo_total"] is not None:
                dif_lider = "+" + format_duration(a["tempo_total"] - lider["tempo_total"])
            elif lider:
                dif_lider = f"-{lider['voltas'] - a['voltas']} volta(s)"
            else:
                dif_lider = ""

            item_rank = dict(a)
            item_rank["pos_distancia"] = idx + 1
            item_rank["diferenca_lider"] = dif_lider
            atletas_ranking.append(item_rank)

        ranking_por_distancia.append({
            "distancia": dist_val,
            "distancia_label": format_dist_label(dist_val),
            "bateria_id": bat["id"] if bat else None,
            "bateria_nome": bat["nome"] if bat else "Sem Onda",
            "bateria_status": bat["status"] if bat else "SEM_BATERIA",
            "total_inscritos": len(atletas_ranking),
            "total_concluidos": total_concluidos_dist,
            "atletas": atletas_ranking,
        })

    concluidos_total = sum(1 for a in todos_atletas if a["concluido"])
    em_prova_total = sum(1 for a in todos_atletas if not a["concluido"] and a["status_atleta"] in ("EM_PROVA", "ULTIMA_VOLTA"))
    aguardando_total = sum(1 for a in todos_atletas if a["status_atleta"] == "AGUARDANDO")

    resumo = {
        "total_atletas": len(todos_atletas),
        "concluidos": concluidos_total,
        "em_prova": em_prova_total,
        "aguardando": aguardando_total,
        "total_passagens": total_passagens,
    }

    distancias_disponiveis = get_distancias_disponiveis(c, baterias)
    distancia_pista_m = get_distancia_pista_m(c)

    return {
        "server_time": time.time(),
        "distancia_pista_m": distancia_pista_m,
        "baterias": baterias,
        "resumo": resumo,
        "atletas": atletas_filtrados,
        "ranking_por_distancia": ranking_por_distancia,
        "distancias_disponiveis": distancias_disponiveis,
        "categorias_disponiveis": sorted(categorias_set),
    }


# ============================================================
# INTERFACE WEB (HTML / CSS / JAVASCRIPT)
# ============================================================

HTML_TEMPLATE = """
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <title>Vácuômetro — Cronometragem Manual de Pista</title>
    <style>
        :root {
            --bg: #0b1120;
            --surface: #1e293b;
            --surface-dark: #0f172a;
            --border: #334155;
            --text: #f8fafc;
            --muted: #94a3b8;
            --accent: #38bdf8;
            --success: #22c55e;
            --warning: #f59e0b;
            --danger: #ef4444;
        }
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        body { background: var(--bg); color: var(--text); margin: 0; padding: 20px; }

        .header {
            display: flex;
            flex-wrap: wrap;
            justify-content: space-between;
            align-items: center;
            gap: 16px;
            border-bottom: 1px solid var(--border);
            padding-bottom: 15px;
            margin-bottom: 20px;
        }
        .header-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
        .clock-wrap { text-align: right; }
        .clock { font-size: 2.2rem; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--accent); line-height: 1.1; }
        .clock-sub { font-size: 0.78rem; color: var(--muted); }

        .card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 18px; }
        .card-title-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; }
        .card-title { margin: 0; font-size: 1.05rem; font-weight: 700; }

        .btn-sm {
            padding: 8px 12px;
            border: 1px solid var(--border);
            border-radius: 6px;
            font-weight: 600;
            font-size: 0.82rem;
            cursor: pointer;
            background: var(--surface-dark);
            color: var(--text);
            transition: opacity 0.15s, border-color 0.15s;
        }
        .btn-sm:hover { opacity: 0.9; border-color: var(--accent); }
        .btn-sm:disabled { opacity: 0.45; cursor: not-allowed; }
        .btn-primary { background: var(--accent); color: #06121e; border-color: var(--accent); }
        .btn-success { background: var(--success); color: #052e16; border-color: var(--success); }
        .btn-danger { background: rgba(239, 68, 68, 0.18); color: #fca5a5; border-color: var(--danger); }
        .btn-warning { background: rgba(245, 158, 11, 0.18); color: #fcd34d; border-color: var(--warning); }

        /* Configuração da Pista e Ondas */
        .pista-section { margin-bottom: 16px; }
        .pista-controls { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
        .pista-input { width: 130px; padding: 8px 10px; background: #060b13; border: 1px solid var(--border); border-radius: 6px; color: var(--text); font-size: 0.92rem; font-weight: 600; }
        .pista-preview { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
        .pista-chip { background: #060b13; border: 1px solid var(--border); border-radius: 6px; padding: 4px 10px; font-size: 0.78rem; color: var(--text); }
        .pista-chip b { color: var(--accent); }
        .waves-section { margin-bottom: 20px; }
        .waves-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 12px; }
        .wave-card {
            background: var(--surface-dark);
            border: 1px solid var(--border);
            border-radius: 8px;
            padding: 14px;
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .wave-card.em-andamento { border-color: var(--success); box-shadow: 0 0 0 1px rgba(34, 197, 94, 0.25); }
        .wave-card.encerrada { border-color: #475569; opacity: 0.88; }
        .wave-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
        .wave-name { font-weight: 700; font-size: 0.95rem; }
        .wave-chips { display: flex; flex-wrap: wrap; gap: 6px; }
        .chip {
            background: rgba(56, 189, 248, 0.12);
            color: var(--accent);
            border: 1px solid rgba(56, 189, 248, 0.3);
            border-radius: 999px;
            padding: 2px 8px;
            font-size: 0.74rem;
            font-weight: 600;
        }
        .wave-clock { font-family: monospace; font-size: 1.35rem; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
        .wave-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; }

        /* Grid Principal */
        .grid { display: grid; grid-template-columns: 390px 1fr; gap: 20px; align-items: start; }
        @media (max-width: 1024px) {
            .grid { grid-template-columns: 1fr; }
        }

        /* Entrada de Dados */
        .input-group label { display: block; font-size: 0.82rem; color: var(--muted); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em; }
        .input-num { width: 100%; font-size: 1.8rem; padding: 12px; background: #060b13; border: 2px solid var(--accent); border-radius: 8px; color: #fff; text-align: center; outline: none; }
        .input-num:focus { box-shadow: 0 0 15px rgba(56, 189, 248, 0.4); }
        .input-num:disabled { border-color: var(--border); opacity: 0.55; cursor: not-allowed; font-size: 1rem; }
        .helper-hint { margin-top: 6px; font-size: 0.78rem; color: var(--muted); }

        /* Feed de Alertas Recentes */
        .alerts { margin-top: 15px; display: flex; flex-direction: column; gap: 8px; max-height: 400px; overflow-y: auto; }
        .alert-item { padding: 10px 12px; border-radius: 6px; font-size: 0.88rem; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
        .alert-final { background: rgba(34, 197, 94, 0.2); border-left: 6px solid var(--success); color: #4ade80; font-weight: bold; }
        .alert-ultima-volta { background: rgba(245, 158, 11, 0.2); border-left: 6px solid var(--warning); color: #fbbf24; font-weight: bold; animation: pulse-border 1.5s infinite; }
        .alert-normal { background: #060b13; border-left: 4px solid var(--accent); }
        .alert-bloqueado { background: rgba(239, 68, 68, 0.16); border-left: 6px solid var(--danger); color: #fca5a5; font-weight: 600; }

        @keyframes pulse-border {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.7; }
        }

        /* Filtros e Tabelas */
        .filter-bar { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
        select, .search-input { background: #060b13; color: var(--text); border: 1px solid var(--border); padding: 8px 12px; border-radius: 6px; font-size: 0.88rem; }
        .search-input { flex: 1; min-width: 180px; }
        .table-wrap { overflow-x: auto; }
        table { width: 100%; border-collapse: collapse; text-align: left; font-size: 0.88rem; }
        th { color: var(--muted); padding: 10px 8px; border-bottom: 1px solid var(--border); font-size: 0.76rem; text-transform: uppercase; white-space: nowrap; }
        td { padding: 10px 8px; border-bottom: 1px solid var(--border); }

        .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-size: 0.72rem; font-weight: 700; white-space: nowrap; }
        .badge-done { background: rgba(34, 197, 94, 0.2); color: var(--success); border: 1px solid var(--success); }
        .badge-warning { background: rgba(245, 158, 11, 0.2); color: var(--warning); border: 1px solid var(--warning); }
        .badge-running { background: rgba(56, 189, 248, 0.15); color: var(--accent); border: 1px solid rgba(56, 189, 248, 0.4); }
        .badge-wait { background: rgba(148, 163, 184, 0.15); color: var(--muted); border: 1px solid #475569; }
        .badge-closed { background: rgba(239, 68, 68, 0.16); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5); }

        tr.finalizado { background: rgba(34, 197, 94, 0.05); }
        tr.ultima-volta { background: rgba(245, 158, 11, 0.08); }

        /* Ranking Provisório */
        .ranking-section { margin-top: 20px; }
        .ranking-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
        .ranking-card { background: var(--surface-dark); border: 1px solid var(--border); border-radius: 8px; padding: 14px; }
        .ranking-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; border-bottom: 1px solid var(--border); padding-bottom: 8px; }
        .ranking-card table { font-size: 0.82rem; }
        .ranking-card th, .ranking-card td { padding: 7px 6px; }

        /* Modal */
        .modal-backdrop {
            display: none;
            position: fixed;
            inset: 0;
            background: rgba(2, 6, 23, 0.78);
            z-index: 1000;
            align-items: center;
            justify-content: center;
            padding: 16px;
        }
        .modal-backdrop.open { display: flex; }
        .modal-box {
            width: 100%;
            max-width: 460px;
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 10px;
            padding: 20px;
        }
        .modal-field { margin-bottom: 14px; }
        .modal-field label { display: block; font-size: 0.82rem; color: var(--muted); margin-bottom: 6px; }
        .modal-input { width: 100%; padding: 9px 11px; background: #060b13; border: 1px solid var(--border); border-radius: 6px; color: var(--text); font-size: 0.92rem; }
        .dist-checks { display: flex; flex-wrap: wrap; gap: 8px; }
        .dist-check-item {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            background: #060b13;
            border: 1px solid var(--border);
            border-radius: 6px;
            padding: 6px 10px;
            font-size: 0.85rem;
            cursor: pointer;
        }
        .modal-error { color: #fca5a5; font-size: 0.82rem; min-height: 18px; margin-bottom: 8px; }
        .modal-footer { display: flex; justify-content: flex-end; gap: 8px; }
    </style>
</head>
<body>

    <div class="header">
        <div>
            <h2 style="margin: 0;">Vácuômetro — Cronometragem Manual de Pista</h2>
            <span id="txt-kpis" style="font-size: 0.86rem; color: var(--muted);">Carregando atletas e ondas...</span>
        </div>

        <div class="header-actions">
            <button class="btn-sm" onclick="exportarCSV('resumo')">⬇ Exportar Resumo (CSV)</button>
            <button class="btn-sm" onclick="exportarCSV('parciais')">⬇ Exportar Parciais (CSV)</button>
            <button class="btn-sm btn-warning" id="btn-encerrar-todas" onclick="encerrarTodas()" style="display: none;">⏹ Encerrar Todas</button>
            <button class="btn-sm btn-danger" onclick="novaProva()">↺ Nova Prova</button>
        </div>

        <div class="clock-wrap">
            <div class="clock" id="relogio-prova">00:00:00.00</div>
            <div class="clock-sub" id="txt-largada">Aguardando largada...</div>
        </div>
    </div>

    <!-- Configuração da Pista -->
    <div class="card pista-section">
        <div class="card-title-row" style="margin-bottom: 10px;">
            <div>
                <h3 class="card-title">Configuração da Pista (1 registro = 1 volta completa)</h3>
                <span id="txt-pista-status" style="font-size: 0.78rem; color: var(--muted);">Pista atual: 1000 m (1 km) • Arredondamento para cima</span>
            </div>
            <div class="pista-controls">
                <label for="input-pista-valor" style="font-size: 0.82rem; color: var(--muted);">Distância da volta:</label>
                <input type="number" id="input-pista-valor" class="pista-input" min="0.01" step="any" value="1000" oninput="atualizarPreviewPista()">
                <select id="select-pista-unidade" onchange="converterUnidadePista()">
                    <option value="m" selected>Metros (m)</option>
                    <option value="km">Quilômetros (km)</option>
                </select>
                <button class="btn-sm btn-primary" onclick="aplicarDistanciaPista()">Aplicar e Recalcular Voltas</button>
            </div>
        </div>
        <div class="pista-preview" id="preview-voltas-pista"></div>
    </div>

    <!-- Controle de Ondas / Baterias -->
    <div class="card waves-section">
        <div class="card-title-row">
            <h3 class="card-title">Controle de Ondas / Baterias</h3>
            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                <button class="btn-sm btn-primary" onclick="abrirModalBateria(null)">+ Nova Onda</button>
                <button class="btn-sm btn-success" id="btn-largar-todas" onclick="largarTodasPendentes()">▶ Largar Todas Pendentes</button>
            </div>
        </div>
        <div class="waves-grid" id="waves-grid"></div>
    </div>

    <!-- Entrada + Classificação Geral -->
    <div class="grid">
        <div class="card">
            <div class="input-group">
                <label>Número do Atleta (Espaço para múltiplos)</label>
                <input type="text" id="num-input" class="input-num" placeholder="Inicie uma onda para registrar..." autocomplete="off" disabled>
                <div class="helper-hint" id="hint-input">Inicie ao menos uma onda acima para liberar a digitação.</div>
            </div>
            <div class="alerts" id="lista-alertas"></div>
        </div>

        <div class="card">
            <div class="card-title-row" style="margin-bottom: 10px;">
                <h3 class="card-title">Classificação Geral</h3>
            </div>
            <div class="filter-bar">
                <select id="filtro-distancia" onchange="carregarDados()">
                    <option value="">Todas as Distâncias</option>
                </select>
                <select id="filtro-categoria" onchange="carregarDados()">
                    <option value="">Todas as Categorias</option>
                </select>
                <input type="text" id="filtro-busca" class="search-input" placeholder="Buscar por nº ou nome..." oninput="renderizarTabelaFiltrada()">
            </div>

            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Pos</th>
                            <th>Nº</th>
                            <th>Nome</th>
                            <th>Dist/Cat</th>
                            <th>Onda</th>
                            <th>Progresso</th>
                            <th>Última Passagem</th>
                            <th>Tempo Prova</th>
                            <th>Status</th>
                        </tr>
                    </thead>
                    <tbody id="tabela-corpo"></tbody>
                </table>
            </div>
        </div>
    </div>

    <!-- Ranking Provisório por Distância -->
    <div class="card ranking-section">
        <div class="card-title-row">
            <h3 class="card-title">Ranking Provisório por Distância</h3>
            <span style="font-size: 0.8rem; color: var(--muted);" id="txt-ranking-info">Atualização automática a cada 3s</span>
        </div>
        <div class="ranking-grid" id="ranking-grid"></div>
    </div>

    <!-- Modal Criar / Editar Onda -->
    <div class="modal-backdrop" id="modal-bateria">
        <div class="modal-box">
            <h3 style="margin-top: 0;" id="modal-titulo">Nova Onda / Bateria</h3>
            <div class="modal-field">
                <label for="modal-nome">Nome da Onda</label>
                <input type="text" id="modal-nome" class="modal-input" placeholder="Ex: Onda 1 — 3 e 5 km">
            </div>
            <div class="modal-field">
                <label>Distâncias vinculadas</label>
                <div class="dist-checks" id="modal-dist-checks"></div>
            </div>
            <div class="modal-field">
                <label for="modal-dist-extra">Outras distâncias (opcional, separadas por vírgula)</label>
                <input type="text" id="modal-dist-extra" class="modal-input" placeholder="Ex: 15, 21.1">
            </div>
            <div class="modal-error" id="modal-erro"></div>
            <div class="modal-footer">
                <button class="btn-sm" onclick="fecharModalBateria()">Cancelar</button>
                <button class="btn-sm btn-primary" onclick="salvarBateria()">Salvar Onda</button>
            </div>
        </div>
    </div>

    <script>
        let bateriasEstado = [];
        let distanciasDisponiveis = [];
        let atletasCache = [];
        let serverOffsetSec = 0;
        let wavesSignature = "";
        let editingBateriaId = null;
        let pistaMetrosAtual = 1000;
        let pistaInicializada = false;
        let totalPassagensAtual = 0;
        let audioCtx = null;

        function initAudio() {
            if (!audioCtx) {
                audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            }
        }

        function emitirBeep(tipo) {
            try {
                initAudio();
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.connect(gain);
                gain.connect(audioCtx.destination);

                if (tipo === 'final') {
                    osc.frequency.setValueAtTime(880, audioCtx.currentTime);
                    osc.frequency.setValueAtTime(1174.66, audioCtx.currentTime + 0.15);
                    gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
                    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.45);
                    osc.start();
                    osc.stop(audioCtx.currentTime + 0.45);
                } else if (tipo === 'ultima_volta') {
                    osc.frequency.setValueAtTime(659.25, audioCtx.currentTime);
                    gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
                    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
                    osc.start();
                    osc.stop(audioCtx.currentTime + 0.3);
                } else if (tipo === 'bloqueado') {
                    osc.type = 'sawtooth';
                    osc.frequency.setValueAtTime(190, audioCtx.currentTime);
                    osc.frequency.setValueAtTime(150, audioCtx.currentTime + 0.12);
                    gain.gain.setValueAtTime(0.22, audioCtx.currentTime);
                    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.28);
                    osc.start();
                    osc.stop(audioCtx.currentTime + 0.28);
                } else {
                    osc.frequency.setValueAtTime(440, audioCtx.currentTime);
                    gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
                    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.1);
                    osc.start();
                    osc.stop(audioCtx.currentTime + 0.1);
                }
            } catch (err) {
                // Ignora bloqueio de AudioContext antes de interação
            }
        }

        function escapeHtml(str) {
            return String(str ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }

        function formatarTempo(segundos) {
            if (segundos === null || segundos === undefined || segundos < 0) return "--:--:--.--";
            const h = Math.floor(segundos / 3600);
            const m = Math.floor((segundos % 3600) / 60);
            const s = segundos % 60;
            return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
        }

        function agoraServidor() {
            return (Date.now() / 1000) + serverOffsetSec;
        }

        function atualizarRelogios() {
            const agora = agoraServidor();
            const iniciadas = bateriasEstado.filter(b => b.largada_epoch !== null);
            const emAndamento = iniciadas.filter(b => b.fim_epoch === null);

            if (iniciadas.length === 0) {
                document.getElementById('relogio-prova').innerText = "00:00:00.00";
                document.getElementById('txt-largada').innerText = "Aguardando largada...";
            } else {
                const primeiraLargada = Math.min(...iniciadas.map(b => b.largada_epoch));
                if (emAndamento.length > 0) {
                    const decorrido = Math.max(0, agora - primeiraLargada);
                    document.getElementById('relogio-prova').innerText = formatarTempo(decorrido);
                    document.getElementById('txt-largada').innerText = `${emAndamento.length} onda(s) em andamento`;
                } else {
                    const ultimoFim = Math.max(...iniciadas.map(b => b.fim_epoch));
                    const duracao = Math.max(0, ultimoFim - primeiraLargada);
                    document.getElementById('relogio-prova').innerText = formatarTempo(duracao);
                    document.getElementById('txt-largada').innerText = "Prova encerrada (relógio congelado)";
                }
            }

            bateriasEstado.forEach(b => {
                const el = document.querySelector(`[data-bateria-clock="${b.id}"]`);
                if (!el) return;
                if (b.largada_epoch === null) {
                    el.innerText = "00:00:00.00";
                } else if (b.fim_epoch !== null) {
                    el.innerText = formatarTempo(Math.max(0, b.fim_epoch - b.largada_epoch));
                } else {
                    el.innerText = formatarTempo(Math.max(0, agora - b.largada_epoch));
                }
            });

            requestAnimationFrame(atualizarRelogios);
        }
        requestAnimationFrame(atualizarRelogios);

        function renderizarOndas(baterias) {
            bateriasEstado = baterias;
            const sig = JSON.stringify(baterias);
            const temEmAndamento = baterias.some(b => b.status === 'EM_ANDAMENTO');
            const temAguardando = baterias.some(b => b.status === 'AGUARDANDO');

            const inputEl = document.getElementById('num-input');
            const hintEl = document.getElementById('hint-input');
            const wasDisabled = inputEl.disabled;
            inputEl.disabled = !temEmAndamento;
            if (temEmAndamento) {
                inputEl.placeholder = "Ex: 101 301";
                hintEl.innerText = "Digite um ou mais números separados por espaço e pressione Enter.";
                if (wasDisabled) inputEl.focus();
            } else {
                inputEl.placeholder = "Inicie uma onda para registrar...";
                hintEl.innerText = "Inicie ao menos uma onda acima para liberar a digitação.";
            }

            document.getElementById('btn-encerrar-todas').style.display = temEmAndamento ? 'inline-block' : 'none';
            document.getElementById('btn-largar-todas').disabled = !temAguardando;

            if (sig === wavesSignature) return;
            wavesSignature = sig;

            const grid = document.getElementById('waves-grid');
            grid.innerHTML = '';

            baterias.forEach(b => {
                const card = document.createElement('div');
                let statusClass = '';
                let statusBadge = '<span class="badge badge-wait">AGUARDANDO</span>';
                let botoesHtml = `
                    <button class="btn-sm btn-success" onclick="largarBateria(${b.id})">▶ Largar</button>
                    <button class="btn-sm" onclick="abrirModalBateria(${b.id})">✎ Editar</button>
                    <button class="btn-sm btn-danger" onclick="excluirBateria(${b.id})">✕</button>
                `;

                if (b.status === 'EM_ANDAMENTO') {
                    statusClass = 'em-andamento';
                    statusBadge = '<span class="badge badge-running">EM ANDAMENTO</span>';
                    botoesHtml = `
                        <button class="btn-sm btn-warning" onclick="encerrarBateria(${b.id})">⏹ Encerrar</button>
                        <button class="btn-sm" onclick="abrirModalBateria(${b.id})">✎ Renomear</button>
                    `;
                } else if (b.status === 'ENCERRADA') {
                    statusClass = 'encerrada';
                    statusBadge = '<span class="badge badge-closed">ENCERRADA</span>';
                    botoesHtml = `
                        <button class="btn-sm" onclick="reabrirBateria(${b.id})">↩ Reabrir</button>
                        <button class="btn-sm" onclick="abrirModalBateria(${b.id})">✎ Renomear</button>
                    `;
                }

                card.className = `wave-card ${statusClass}`;
                const chipsHtml = b.distancias.map(d => `<span class="chip">${Number.isInteger(d) ? d : d} km</span>`).join('');
                const horaLargada = b.largada_epoch ? `Largada: ${new Date(b.largada_epoch * 1000).toLocaleTimeString()}` : 'Não iniciada';

                card.innerHTML = `
                    <div class="wave-top">
                        <div>
                            <div class="wave-name">${escapeHtml(b.nome)}</div>
                            <div style="font-size: 0.75rem; color: var(--muted); margin-top: 2px;">${horaLargada}</div>
                        </div>
                        ${statusBadge}
                    </div>
                    <div class="wave-chips">${chipsHtml || '<span class="chip">Sem distâncias</span>'}</div>
                    <div class="wave-clock" data-bateria-clock="${b.id}">00:00:00.00</div>
                    <div class="wave-actions">${botoesHtml}</div>
                `;
                grid.appendChild(card);
            });
        }

        async function largarBateria(id) {
            initAudio();
            const res = await fetch(`/api/baterias/${id}/largar`, { method: 'POST' });
            if (!res.ok) {
                const err = await res.json();
                alert(err.erro || "Erro ao largar bateria.");
                return;
            }
            emitirBeep('ultima_volta');
            await carregarDados();
        }

        async function encerrarBateria(id) {
            if (!confirm("Encerrar o cronômetro desta onda agora? Novas passagens dela serão bloqueadas (você pode reabrir depois se precisar).")) return;
            const res = await fetch(`/api/baterias/${id}/encerrar`, { method: 'POST' });
            if (!res.ok) {
                const err = await res.json();
                alert(err.erro || "Erro ao encerrar bateria.");
                return;
            }
            await carregarDados();
        }

        async function reabrirBateria(id) {
            const res = await fetch(`/api/baterias/${id}/reabrir`, { method: 'POST' });
            if (!res.ok) {
                const err = await res.json();
                alert(err.erro || "Erro ao reabrir bateria.");
                return;
            }
            await carregarDados();
        }

        async function largarTodasPendentes() {
            initAudio();
            if (!confirm("Disparar largada para todas as ondas pendentes agora?")) return;
            const res = await fetch('/api/largada', { method: 'POST' });
            if (res.ok) {
                emitirBeep('ultima_volta');
                await carregarDados();
            }
        }

        async function encerrarTodas() {
            if (!confirm("Encerrar todas as ondas em andamento e congelar o relógio?")) return;
            const res = await fetch('/api/encerrar_todas', { method: 'POST' });
            if (res.ok) {
                await carregarDados();
            }
        }

        async function novaProva() {
            if (!confirm("ATENÇÃO: Isto apagará TODAS as passagens registradas e zerará os cronômetros das ondas (os atletas e a configuração das ondas serão mantidos). Continuar?")) return;
            const res = await fetch('/api/resetar', { method: 'POST' });
            if (res.ok) {
                document.getElementById('lista-alertas').innerHTML = '';
                wavesSignature = '';
                await carregarDados();
            }
        }

        async function excluirBateria(id) {
            if (!confirm("Excluir esta onda?")) return;
            const res = await fetch(`/api/baterias/${id}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) {
                alert(data.erro || "Não foi possível excluir a onda.");
                return;
            }
            wavesSignature = '';
            await carregarDados();
        }

        function abrirModalBateria(id) {
            editingBateriaId = id;
            const bat = id ? bateriasEstado.find(b => b.id === id) : null;
            const jaIniciada = bat && bat.largada_epoch !== null;

            document.getElementById('modal-titulo').innerText = bat ? "Editar Onda / Bateria" : "Nova Onda / Bateria";
            document.getElementById('modal-nome').value = bat ? bat.nome : "";
            document.getElementById('modal-dist-extra').value = "";
            document.getElementById('modal-dist-extra').disabled = Boolean(jaIniciada);
            document.getElementById('modal-erro').innerText = jaIniciada ? "Onda já iniciada: apenas o nome pode ser alterado." : "";

            const usadasPorOutras = new Set();
            bateriasEstado.forEach(other => {
                if (!bat || other.id !== bat.id) {
                    other.distancias.forEach(d => usadasPorOutras.add(d));
                }
            });

            const todasDists = Array.from(new Set([
                ...distanciasDisponiveis,
                ...(bat ? bat.distancias : [])
            ])).sort((a, b) => a - b);

            const checksDiv = document.getElementById('modal-dist-checks');
            checksDiv.innerHTML = '';
            todasDists.forEach(d => {
                const checked = bat ? bat.distancias.includes(d) : false;
                const disabled = Boolean(jaIniciada) || usadasPorOutras.has(d);
                const lbl = document.createElement('label');
                lbl.className = 'dist-check-item';
                if (disabled) lbl.style.opacity = '0.5';
                lbl.innerHTML = `
                    <input type="checkbox" value="${d}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
                    <span>${Number.isInteger(d) ? d : d} km</span>
                `;
                checksDiv.appendChild(lbl);
            });

            document.getElementById('modal-bateria').classList.add('open');
            document.getElementById('modal-nome').focus();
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
                errEl.innerText = "Informe um nome para a onda.";
                return;
            }

            const selecionadas = [];
            document.querySelectorAll('#modal-dist-checks input[type="checkbox"]:checked').forEach(cb => {
                selecionadas.push(parseFloat(cb.value));
            });

            const extraTxt = document.getElementById('modal-dist-extra').value.trim();
            if (extraTxt) {
                extraTxt.replace(/;/g, ',').split(',').forEach(part => {
                    const num = parseFloat(part.trim());
                    if (!isNaN(num) && num > 0) selecionadas.push(num);
                });
            }

            const bat = editingBateriaId ? bateriasEstado.find(b => b.id === editingBateriaId) : null;
            const url = editingBateriaId ? `/api/baterias/${editingBateriaId}` : '/api/baterias';
            const method = editingBateriaId ? 'PUT' : 'POST';
            const payload = (bat && bat.largada_epoch !== null)
                ? { nome }
                : { nome, distancias: Array.from(new Set(selecionadas)).sort((a, b) => a - b) };

            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok) {
                errEl.innerText = data.erro || "Erro ao salvar onda.";
                return;
            }

            fecharModalBateria();
            wavesSignature = '';
            await carregarDados();
        }

        const inputField = document.getElementById('num-input');
        inputField.addEventListener('keydown', async (e) => {
            if (e.key === 'Enter') {
                initAudio();
                const val = inputField.value.trim();
                if (!val) return;
                inputField.value = '';

                const res = await fetch('/api/passagem', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ entrada: val })
                });
                const resultados = await res.json();

                resultados.forEach(item => {
                    adicionarAlerta(item);
                    if (item.status === 'CONCLUIDO') {
                        emitirBeep('final');
                    } else if (item.status === 'ULTIMA_VOLTA') {
                        emitirBeep('ultima_volta');
                    } else if (['JA_CONCLUIDO', 'NAO_LARGOU', 'PROVA_ENCERRADA', 'SEM_BATERIA'].includes(item.status)) {
                        emitirBeep('bloqueado');
                    } else {
                        emitirBeep('normal');
                    }
                });

                carregarDados();
            }
        });

        function adicionarAlerta(info) {
            const container = document.getElementById('lista-alertas');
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
            while (container.children.length > 40) {
                container.removeChild(container.lastChild);
            }
        }

        function atualizarOpcoesFiltros(distancias, categorias) {
            const selDist = document.getElementById('filtro-distancia');
            const selCat = document.getElementById('filtro-categoria');
            const distAtual = selDist.value;
            const catAtual = selCat.value;

            const distOpts = ['<option value="">Todas as Distâncias</option>'];
            distancias.forEach(d => {
                const lbl = Number.isInteger(d) ? `${d}` : `${d}`;
                distOpts.push(`<option value="${d}">${lbl} km</option>`);
            });
            const novoDistHtml = distOpts.join('');
            if (selDist.innerHTML !== novoDistHtml) {
                selDist.innerHTML = novoDistHtml;
                selDist.value = distAtual;
            }

            const catOpts = ['<option value="">Todas as Categorias</option>'];
            categorias.forEach(c => {
                catOpts.push(`<option value="${escapeHtml(c)}">Cat ${escapeHtml(c)}</option>`);
            });
            const novoCatHtml = catOpts.join('');
            if (selCat.innerHTML !== novoCatHtml) {
                selCat.innerHTML = novoCatHtml;
                selCat.value = catAtual;
            }
        }

        function renderizarTabelaFiltrada() {
            const busca = document.getElementById('filtro-busca').value.trim().toLowerCase();
            const tbody = document.getElementById('tabela-corpo');
            tbody.innerHTML = '';

            const filtrados = atletasCache.filter(a => {
                if (!busca) return true;
                return String(a.numero).includes(busca) || String(a.nome || '').toLowerCase().includes(busca);
            });

            filtrados.forEach((a, index) => {
                const tr = document.createElement('tr');
                let badge = `<span class="badge badge-running">${a.voltas}/${a.alvo}</span>`;
                let statusTxt = 'Em prova';

                if (a.status_atleta === 'CONCLUIDO') {
                    tr.className = 'finalizado';
                    badge = `<span class="badge badge-done">CONCLUÍDO (${a.voltas}/${a.alvo})</span>`;
                    statusTxt = 'Chegada';
                } else if (a.status_atleta === 'ULTIMA_VOLTA') {
                    tr.className = 'ultima-volta';
                    badge = `<span class="badge badge-warning">ÚLTIMA VOLTA (${a.voltas}/${a.alvo})</span>`;
                    statusTxt = 'Volta Final';
                } else if (a.status_atleta === 'ENCERRADO_INCOMPLETO') {
                    badge = `<span class="badge badge-closed">${a.voltas}/${a.alvo}</span>`;
                    statusTxt = 'Encerrado';
                } else if (a.status_atleta === 'AGUARDANDO') {
                    badge = `<span class="badge badge-wait">${a.voltas}/${a.alvo}</span>`;
                    statusTxt = 'Aguardando';
                }

                tr.innerHTML = `
                    <td><b>#${index + 1}</b></td>
                    <td><b>${a.numero}</b></td>
                    <td>${escapeHtml(a.nome)}</td>
                    <td>${escapeHtml(a.distancia_label)}km (${escapeHtml(a.categoria)})</td>
                    <td style="font-size: 0.78rem; color: var(--muted);">${escapeHtml(a.bateria_nome)}</td>
                    <td>${badge}</td>
                    <td>${a.ultima_passagem_hora || '--:--:--'}</td>
                    <td style="font-family: monospace; font-size: 0.9rem;">${formatarTempo(a.tempo_total)}</td>
                    <td>${statusTxt}</td>
                `;
                tbody.appendChild(tr);
            });
        }

        function renderizarRankingProvisorio(grupos) {
            const container = document.getElementById('ranking-grid');
            container.innerHTML = '';

            if (!grupos || grupos.length === 0) {
                container.innerHTML = '<div style="color: var(--muted); font-size: 0.9rem;">Nenhum atleta encontrado para os filtros selecionados.</div>';
                return;
            }

            grupos.forEach(g => {
                const card = document.createElement('div');
                card.className = 'ranking-card';

                let statusBadge = '<span class="badge badge-wait">Aguardando</span>';
                if (g.bateria_status === 'EM_ANDAMENTO') {
                    statusBadge = '<span class="badge badge-running">Provisório</span>';
                } else if (g.bateria_status === 'ENCERRADA') {
                    statusBadge = '<span class="badge badge-closed">Final / Encerrado</span>';
                }

                const linhasHtml = g.atletas.map((a, idx) => {
                    let posStr = `#${a.pos_distancia}`;
                    if (a.voltas > 0 && idx === 0) posStr = '🥇';
                    else if (a.voltas > 0 && idx === 1) posStr = '🥈';
                    else if (a.voltas > 0 && idx === 2) posStr = '🥉';

                    const tempoStr = a.tempo_total !== null ? formatarTempo(a.tempo_total) : '--:--:--.--';
                    return `
                        <tr class="${a.concluido ? 'finalizado' : ''}">
                            <td><b>${posStr}</b></td>
                            <td><b>${a.numero}</b></td>
                            <td>${escapeHtml(a.nome)} <span style="color:var(--muted);">(${escapeHtml(a.categoria)})</span></td>
                            <td>${a.voltas}/${a.alvo}</td>
                            <td style="font-family: monospace;">${tempoStr}</td>
                            <td style="font-size: 0.76rem; color: var(--muted);">${escapeHtml(a.diferenca_lider)}</td>
                        </tr>
                    `;
                }).join('');

                card.innerHTML = `
                    <div class="ranking-card-head">
                        <div>
                            <div style="font-weight: 700; font-size: 0.98rem;">${escapeHtml(g.distancia_label)} km</div>
                            <div style="font-size: 0.76rem; color: var(--muted);">${escapeHtml(g.bateria_nome)} • ${g.total_concluidos}/${g.total_inscritos} concluídos</div>
                        </div>
                        ${statusBadge}
                    </div>
                    <div class="table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Pos</th>
                                    <th>Nº</th>
                                    <th>Atleta</th>
                                    <th>Voltas</th>
                                    <th>Tempo</th>
                                    <th>Dif. Líder</th>
                                </tr>
                            </thead>
                            <tbody>${linhasHtml}</tbody>
                        </table>
                    </div>
                `;
                container.appendChild(card);
            });
        }

        function exportarCSV(tipo) {
            const dist = document.getElementById('filtro-distancia').value;
            const cat = document.getElementById('filtro-categoria').value;
            const params = new URLSearchParams();
            if (dist) params.set('distancia', dist);
            if (cat) params.set('categoria', cat);
            const qs = params.toString();
            const endpoint = tipo === 'parciais' ? '/api/exportar/parciais' : '/api/exportar/resumo';
            window.location.href = qs ? `${endpoint}?${qs}` : endpoint;
        }

        function calcularVoltasPreview(distKm, pistaMetros) {
            if (!distKm || distKm <= 0 || !pistaMetros || pistaMetros <= 0) return 0;
            const razao = Math.round(((distKm * 1000) / pistaMetros) * 1e9) / 1e9;
            return Math.max(1, Math.ceil(razao));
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
                container.innerHTML = '<span style="color:#fca5a5; font-size:0.8rem;">Informe uma distância válida (mínimo 10 m).</span>';
                return;
            }
            const dists = distanciasDisponiveis.length > 0 ? distanciasDisponiveis : [3, 5, 10, 21, 42];
            container.innerHTML = dists.map(d => {
                const voltas = calcularVoltasPreview(d, pistaM);
                const realKm = Number(((voltas * pistaM) / 1000).toFixed(3));
                const extra = Math.abs(realKm - d) > 1e-6 ? ` <span style="color:var(--muted);">(${realKm} km)</span>` : '';
                return `<span class="pista-chip">${Number.isInteger(d) ? d : d} km → <b>${voltas}</b> volta(s)${extra}</span>`;
            }).join('');
        }

        async function aplicarDistanciaPista() {
            const pistaM = lerPistaEmMetros();
            if (!pistaM || pistaM < 10 || pistaM > 100000) {
                alert("Informe uma distância de pista válida entre 10 m e 100 km.");
                return;
            }
            if (totalPassagensAtual > 0) {
                if (!confirm("Já existem passagens registradas. Alterar a distância da pista recalculará o alvo de voltas de todos os atletas. Continuar?")) {
                    return;
                }
            }
            const res = await fetch('/api/config/pista', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ distancia_pista_m: pistaM })
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.erro || "Erro ao atualizar distância da pista.");
                return;
            }
            pistaMetrosAtual = data.distancia_pista_m;
            pistaInicializada = true;
            const unit = document.getElementById('select-pista-unidade').value;
            document.getElementById('input-pista-valor').value = unit === 'km'
                ? Number((pistaMetrosAtual / 1000).toFixed(4))
                : Number(pistaMetrosAtual.toFixed(2));
            document.getElementById('txt-pista-status').innerText =
                `Pista salva: ${pistaMetrosAtual} m (${Number((pistaMetrosAtual / 1000).toFixed(3))} km) • ${data.atletas_atualizados} atleta(s) recalculado(s)`;
            await carregarDados();
        }

        async function carregarDados() {
            const dist = document.getElementById('filtro-distancia').value;
            const cat = document.getElementById('filtro-categoria').value;
            const res = await fetch(`/api/classificacao?distancia=${encodeURIComponent(dist)}&categoria=${encodeURIComponent(cat)}`);
            const data = await res.json();

            if (data.server_time) {
                serverOffsetSec = data.server_time - (Date.now() / 1000);
            }

            if (data.distancia_pista_m) {
                pistaMetrosAtual = data.distancia_pista_m;
                if (!pistaInicializada) {
                    pistaInicializada = true;
                    document.getElementById('select-pista-unidade').value = 'm';
                    document.getElementById('input-pista-valor').value = Number(pistaMetrosAtual.toFixed(2));
                    document.getElementById('txt-pista-status').innerText =
                        `Pista atual: ${pistaMetrosAtual} m (${Number((pistaMetrosAtual / 1000).toFixed(3))} km) • Arredondamento para cima`;
                }
            }

            distanciasDisponiveis = data.distancias_disponiveis || [];
            atualizarPreviewPista();
            atualizarOpcoesFiltros(distanciasDisponiveis, data.categorias_disponiveis || []);
            renderizarOndas(data.baterias || []);

            const k = data.resumo || {};
            totalPassagensAtual = k.total_passagens || 0;
            document.getElementById('txt-kpis').innerText =
                `${k.total_atletas || 0} inscritos • ${k.em_prova || 0} em prova • ${k.concluidos || 0} concluídos • ${totalPassagensAtual} passagens`;

            atletasCache = data.atletas || [];
            renderizarTabelaFiltrada();
            renderizarRankingProvisorio(data.ranking_por_distancia || []);
        }

        setInterval(carregarDados, 3000);
        carregarDados();

        // Exposição explícita no window para assegurar chamadas de handlers HTML inline
        window.exportarCSV = exportarCSV;
        window.encerrarTodas = encerrarTodas;
        window.novaProva = novaProva;
        window.atualizarPreviewPista = atualizarPreviewPista;
        window.converterUnidadePista = converterUnidadePista;
        window.aplicarDistanciaPista = aplicarDistanciaPista;
        window.abrirModalBateria = abrirModalBateria;
        window.largarTodasPendentes = largarTodasPendentes;
        window.carregarDados = carregarDados;
        window.renderizarTabelaFiltrada = renderizarTabelaFiltrada;
        window.fecharModalBateria = fecharModalBateria;
        window.salvarBateria = salvarBateria;
        window.largarBateria = largarBateria;
        window.encerrarBateria = encerrarBateria;
        window.reabrirBateria = reabrirBateria;
        window.excluirBateria = excluirBateria;
        console.log('[Vácuômetro] Módulos e handlers inicializados com sucesso.');
    </script>
</body>
</html>
"""


# ============================================================
# ROTAS E ENDPOINTS DA API REST
# ============================================================

@app.route("/")
def index():
    """Serve a interface web principal do painel de cronometragem."""
    return render_template_string(HTML_TEMPLATE)


@app.route("/api/config/pista", methods=["GET"])
def get_config_pista():
    """Retorna a distância da pista configurada em metros e quilômetros."""
    conn = get_db()
    c = conn.cursor()
    pista_m = get_distancia_pista_m(c)
    conn.close()
    return jsonify({
        "distancia_pista_m": pista_m,
        "distancia_pista_km": round(pista_m / 1000.0, 4),
    })


@app.route("/api/config/pista", methods=["POST"])
def set_config_pista():
    """Atualiza a distância da pista e recalcula total_voltas_alvo de todos os atletas."""
    payload = request.json or {}
    raw_val = payload.get("distancia_pista_m")
    try:
        pista_m = float(str(raw_val).replace(",", "."))
    except (ValueError, TypeError):
        return jsonify({"erro": "Distância da pista inválida."}), 400

    if pista_m < 10 or pista_m > 100000:
        return jsonify({"erro": "A distância da pista deve estar entre 10 m e 100.000 m."}), 400

    conn = get_db()
    c = conn.cursor()
    c.execute(
        "INSERT OR REPLACE INTO config (chave, valor) VALUES ('distancia_pista_m', ?)",
        (format_dist_label(pista_m),),
    )

    c.execute("SELECT numero, distancia_km FROM atletas")
    atletas = c.fetchall()
    atualizados = 0
    for a in atletas:
        if a["distancia_km"] is None:
            continue
        novo_alvo = calcular_voltas_alvo(a["distancia_km"], pista_m)
        c.execute(
            "UPDATE atletas SET total_voltas_alvo = ? WHERE numero = ?",
            (novo_alvo, a["numero"]),
        )
        atualizados += 1

    baterias, _ = get_baterias_map(c)
    dists = get_distancias_disponiveis(c, baterias)
    tabela_voltas = []
    for d in dists:
        voltas = calcular_voltas_alvo(d, pista_m)
        tabela_voltas.append({
            "distancia_km": d,
            "distancia_label": format_dist_label(d),
            "voltas_alvo": voltas,
            "distancia_real_km": round((voltas * pista_m) / 1000.0, 3),
        })

    conn.commit()
    conn.close()
    return jsonify({
        "status": "ok",
        "distancia_pista_m": pista_m,
        "atletas_atualizados": atualizados,
        "tabela_voltas": tabela_voltas,
    })


@app.route("/api/baterias", methods=["GET"])
def get_baterias():
    """Lista todas as ondas configuradas e as distâncias disponíveis."""
    conn = get_db()
    c = conn.cursor()
    baterias, _ = get_baterias_map(c)
    dists = get_distancias_disponiveis(c, baterias)
    conn.close()
    return jsonify({"baterias": baterias, "distancias_disponiveis": dists})


@app.route("/api/baterias", methods=["POST"])
def create_bateria():
    """Cria uma nova onda vinculando distâncias que ainda não pertencem a outra onda."""
    payload = request.json or {}
    nome = str(payload.get("nome", "")).strip()
    dists = parse_distancias(payload.get("distancias"))

    if not nome:
        return jsonify({"erro": "Informe o nome da onda."}), 400
    if not dists:
        return jsonify({"erro": "Selecione ao menos uma distância para a onda."}), 400

    conn = get_db()
    c = conn.cursor()
    _, dist_to_bateria = get_baterias_map(c)
    for d in dists:
        if d in dist_to_bateria:
            dono = dist_to_bateria[d]["nome"]
            conn.close()
            return jsonify({"erro": f"A distância {format_dist_label(d)} km já pertence à onda '{dono}'."}), 400

    c.execute("SELECT COALESCE(MAX(ordem), 0) + 1 FROM baterias")
    prox_ordem = c.fetchone()[0]
    c.execute(
        "INSERT INTO baterias (nome, distancias, largada_epoch, fim_epoch, ordem) VALUES (?, ?, NULL, NULL, ?)",
        (nome, serialize_distancias(dists), prox_ordem),
    )
    novo_id = c.lastrowid
    conn.commit()
    baterias_atualizadas, _ = get_baterias_map(c)
    conn.close()
    criada = next((b for b in baterias_atualizadas if b["id"] == novo_id), None)
    return jsonify(criada), 201


@app.route("/api/baterias/<int:bateria_id>", methods=["PUT"])
def update_bateria(bateria_id: int):
    """Atualiza o nome e (antes da largada) as distâncias de uma onda existente."""
    payload = request.json or {}
    nome = str(payload.get("nome", "")).strip()
    if not nome:
        return jsonify({"erro": "Informe o nome da onda."}), 400

    conn = get_db()
    c = conn.cursor()
    baterias, dist_to_bateria = get_baterias_map(c)
    atual = next((b for b in baterias if b["id"] == bateria_id), None)
    if not atual:
        conn.close()
        return jsonify({"erro": "Onda não encontrada."}), 404

    if "distancias" in payload and payload["distancias"] is not None:
        novas_dists = parse_distancias(payload.get("distancias"))
        if not novas_dists:
            conn.close()
            return jsonify({"erro": "Selecione ao menos uma distância para a onda."}), 400
        if atual["largada_epoch"] is not None and novas_dists != atual["distancias"]:
            conn.close()
            return jsonify({"erro": "Não é possível alterar distâncias de uma bateria já iniciada."}), 400
        for d in novas_dists:
            dono = dist_to_bateria.get(d)
            if dono and dono["id"] != bateria_id:
                conn.close()
                return jsonify({"erro": f"A distância {format_dist_label(d)} km já pertence à onda '{dono['nome']}'."}), 400
        dists_str = serialize_distancias(novas_dists)
    else:
        dists_str = atual["distancias_str"]

    c.execute("UPDATE baterias SET nome = ?, distancias = ? WHERE id = ?", (nome, dists_str, bateria_id))
    conn.commit()
    baterias_atualizadas, _ = get_baterias_map(c)
    conn.close()
    atualizada = next((b for b in baterias_atualizadas if b["id"] == bateria_id), None)
    return jsonify(atualizada)


@app.route("/api/baterias/<int:bateria_id>", methods=["DELETE"])
def delete_bateria(bateria_id: int):
    """Exclui uma onda ainda não iniciada."""
    conn = get_db()
    c = conn.cursor()
    baterias, _ = get_baterias_map(c)
    atual = next((b for b in baterias if b["id"] == bateria_id), None)
    if not atual:
        conn.close()
        return jsonify({"erro": "Onda não encontrada."}), 404
    if atual["largada_epoch"] is not None:
        conn.close()
        return jsonify({"erro": "Não é possível excluir uma onda que já largou."}), 400

    c.execute("DELETE FROM baterias WHERE id = ?", (bateria_id,))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@app.route("/api/baterias/<int:bateria_id>/largar", methods=["POST"])
def largar_bateria(bateria_id: int):
    """Dispara a largada individual de uma onda."""
    conn = get_db()
    c = conn.cursor()
    c.execute("SELECT id, largada_epoch FROM baterias WHERE id = ?", (bateria_id,))
    row = c.fetchone()
    if not row:
        conn.close()
        return jsonify({"erro": "Onda não encontrada."}), 404

    if row["largada_epoch"] is None:
        agora = time.time()
        c.execute("UPDATE baterias SET largada_epoch = ?, fim_epoch = NULL WHERE id = ?", (agora, bateria_id))
        conn.commit()

    baterias, _ = get_baterias_map(c)
    conn.close()
    atualizada = next((b for b in baterias if b["id"] == bateria_id), None)
    return jsonify(atualizada)


@app.route("/api/baterias/<int:bateria_id>/encerrar", methods=["POST"])
def encerrar_bateria(bateria_id: int):
    """Encerra uma onda em andamento e congela seu cronômetro."""
    conn = get_db()
    c = conn.cursor()
    c.execute("SELECT id, largada_epoch, fim_epoch FROM baterias WHERE id = ?", (bateria_id,))
    row = c.fetchone()
    if not row:
        conn.close()
        return jsonify({"erro": "Onda não encontrada."}), 404
    if row["largada_epoch"] is None:
        conn.close()
        return jsonify({"erro": "Esta onda ainda não largou."}), 400

    if row["fim_epoch"] is None:
        agora = time.time()
        c.execute("UPDATE baterias SET fim_epoch = ? WHERE id = ?", (agora, bateria_id))
        conn.commit()

    baterias, _ = get_baterias_map(c)
    conn.close()
    atualizada = next((b for b in baterias if b["id"] == bateria_id), None)
    return jsonify(atualizada)


@app.route("/api/baterias/<int:bateria_id>/reabrir", methods=["POST"])
def reabrir_bateria(bateria_id: int):
    """Reabre uma onda encerrada para voltar a aceitar passagens."""
    conn = get_db()
    c = conn.cursor()
    c.execute("SELECT id, largada_epoch FROM baterias WHERE id = ?", (bateria_id,))
    row = c.fetchone()
    if not row:
        conn.close()
        return jsonify({"erro": "Onda não encontrada."}), 404
    if row["largada_epoch"] is None:
        conn.close()
        return jsonify({"erro": "Esta onda ainda não largou."}), 400

    c.execute("UPDATE baterias SET fim_epoch = NULL WHERE id = ?", (bateria_id,))
    conn.commit()

    baterias, _ = get_baterias_map(c)
    conn.close()
    atualizada = next((b for b in baterias if b["id"] == bateria_id), None)
    return jsonify(atualizada)


@app.route("/api/largada", methods=["POST"])
def post_largada():
    """Dispara simultaneamente todas as ondas ainda não iniciadas."""
    conn = get_db()
    c = conn.cursor()
    agora = time.time()
    c.execute("UPDATE baterias SET largada_epoch = ?, fim_epoch = NULL WHERE largada_epoch IS NULL", (agora,))
    iniciadas = c.rowcount
    c.execute("SELECT valor FROM config WHERE chave = 'largada_epoch'")
    if not c.fetchone():
        c.execute("INSERT INTO config (chave, valor) VALUES ('largada_epoch', ?)", (str(agora),))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "largada": agora, "iniciadas": iniciadas})


@app.route("/api/encerrar_todas", methods=["POST"])
def encerrar_todas():
    """Encerra todas as ondas em andamento no mesmo instante."""
    conn = get_db()
    c = conn.cursor()
    agora = time.time()
    c.execute("UPDATE baterias SET fim_epoch = ? WHERE largada_epoch IS NOT NULL AND fim_epoch IS NULL", (agora,))
    encerradas = c.rowcount
    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "encerradas": encerradas, "fim": agora})


@app.route("/api/resetar", methods=["POST"])
def resetar_prova():
    """Limpa todas as passagens e zera os horários das ondas mantendo atletas e configuração."""
    conn = get_db()
    c = conn.cursor()
    c.execute("DELETE FROM passagens")
    c.execute("UPDATE baterias SET largada_epoch = NULL, fim_epoch = NULL")
    c.execute("DELETE FROM config WHERE chave = 'largada_epoch'")
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@app.route("/api/passagem", methods=["POST"])
def post_passagem():
    """Registra passagens de um ou mais atletas validando onda e conclusão."""
    payload = request.json or {}
    entrada = payload.get("entrada", "")
    agora_epoch = time.time()
    agora_str = datetime.fromtimestamp(agora_epoch).strftime("%H:%M:%S.%f")[:-4]

    tokens = str(entrada).replace(",", " ").split()
    conn = get_db()
    c = conn.cursor()
    baterias, dist_to_bateria = get_baterias_map(c)

    resumo = []
    for t in tokens:
        if not t.isdigit():
            continue
        num = int(t)

        c.execute("SELECT nome, distancia_km, total_voltas_alvo FROM atletas WHERE numero = ?", (num,))
        atleta = c.fetchone()

        nome = atleta["nome"] if atleta else f"Atleta {num}"
        alvo = int(atleta["total_voltas_alvo"]) if atleta else 0

        c.execute("SELECT COUNT(*) FROM passagens WHERE numero = ?", (num,))
        qtd_atual = int(c.fetchone()[0])

        if atleta:
            dist_val = round(float(atleta["distancia_km"]), 4)
            bateria = dist_to_bateria.get(dist_val)
            if bateria is None:
                resumo.append({
                    "numero": num,
                    "nome": nome,
                    "voltas": qtd_atual,
                    "alvo": alvo,
                    "status": "SEM_BATERIA",
                    "mensagem": f"Distância {format_dist_label(dist_val)} km sem onda configurada.",
                })
                continue
            if bateria["largada_epoch"] is None:
                resumo.append({
                    "numero": num,
                    "nome": nome,
                    "voltas": qtd_atual,
                    "alvo": alvo,
                    "status": "NAO_LARGOU",
                    "mensagem": f"Bateria '{bateria['nome']}' ainda não largou.",
                })
                continue
            if bateria["fim_epoch"] is not None:
                resumo.append({
                    "numero": num,
                    "nome": nome,
                    "voltas": qtd_atual,
                    "alvo": alvo,
                    "status": "PROVA_ENCERRADA",
                    "mensagem": f"Bateria '{bateria['nome']}' já foi encerrada.",
                })
                continue
        else:
            bateria = next((b for b in baterias if b["status"] == "EM_ANDAMENTO"), None)
            if bateria is None:
                resumo.append({
                    "numero": num,
                    "nome": nome,
                    "voltas": qtd_atual,
                    "alvo": alvo,
                    "status": "NAO_LARGOU",
                    "mensagem": "Nenhuma bateria em andamento.",
                })
                continue

        if alvo > 0 and qtd_atual >= alvo:
            resumo.append({
                "numero": num,
                "nome": nome,
                "voltas": qtd_atual,
                "alvo": alvo,
                "status": "JA_CONCLUIDO",
                "mensagem": "Atleta já concluiu a prova — passagem ignorada.",
            })
            continue

        c.execute(
            "INSERT INTO passagens (numero, timestamp_epoch, horario_legivel) VALUES (?, ?, ?)",
            (num, agora_epoch, agora_str),
        )
        qtd_voltas = qtd_atual + 1

        if alvo > 0 and qtd_voltas >= alvo:
            status = "CONCLUIDO"
        elif alvo > 1 and qtd_voltas == (alvo - 1):
            status = "ULTIMA_VOLTA"
        else:
            status = "EM_PROVA"

        tempo_total = (agora_epoch - bateria["largada_epoch"]) if bateria and bateria["largada_epoch"] else None

        resumo.append({
            "numero": num,
            "nome": nome,
            "voltas": qtd_voltas,
            "alvo": alvo,
            "status": status,
            "tempo_total": tempo_total,
            "bateria_nome": bateria["nome"] if bateria else None,
        })

    conn.commit()
    conn.close()
    return jsonify(resumo)


@app.route("/api/classificacao")
def get_classificacao():
    """Retorna os dados consolidados de ondas, classificação geral e ranking por distância."""
    conn = get_db()
    distancia = request.args.get("distancia")
    categoria = request.args.get("categoria")
    data = compute_classification_data(conn, distancia=distancia, categoria=categoria)
    conn.close()
    return jsonify(data)


@app.route("/api/exportar/resumo")
def exportar_resumo():
    """Exporta relatório CSV consolidado por distância (UTF-8 BOM, separador ';')."""
    conn = get_db()
    distancia = request.args.get("distancia")
    categoria = request.args.get("categoria")
    data = compute_classification_data(conn, distancia=distancia, categoria=categoria)
    conn.close()

    output = io.StringIO()
    writer = csv.writer(output, delimiter=";", lineterminator="\r\n")
    writer.writerow([
        "Pos_Distancia",
        "Numero",
        "Nome",
        "Idade",
        "Categoria",
        "Distancia_km",
        "Bateria",
        "Voltas_Realizadas",
        "Voltas_Alvo",
        "Status",
        "Largada_Horario",
        "Ultima_Passagem",
        "Tempo_Total",
        "Tempo_Medio_Volta",
        "Diferenca_Lider",
    ])

    for grupo in data["ranking_por_distancia"]:
        for a in grupo["atletas"]:
            largada_str = (
                datetime.fromtimestamp(a["largada_epoch"]).strftime("%H:%M:%S")
                if a["largada_epoch"] is not None
                else ""
            )
            writer.writerow([
                a["pos_distancia"],
                a["numero"],
                a["nome"],
                a["idade"] if a["idade"] is not None else "",
                a["categoria"],
                a["distancia_label"],
                a["bateria_nome"],
                a["voltas"],
                a["alvo"],
                a["status_atleta"],
                largada_str,
                a["ultima_passagem_hora"] or "",
                format_duration(a["tempo_total"]),
                format_duration(a["pace_volta"]),
                a["diferenca_lider"],
            ])

    conteudo = ("\ufeff" + output.getvalue()).encode("utf-8")
    nome_arquivo = f"cronometragem_resumo_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    return Response(
        conteudo,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nome_arquivo}"'},
    )


@app.route("/api/exportar/parciais")
def exportar_parciais():
    """Exporta histórico volta a volta de todas as passagens em CSV (UTF-8 BOM, separador ';')."""
    conn = get_db()
    c = conn.cursor()
    _, dist_to_bateria = get_baterias_map(c)

    distancia = request.args.get("distancia")
    categoria = request.args.get("categoria")
    dist_filter = None
    if distancia not in (None, ""):
        try:
            dist_filter = round(float(distancia), 4)
        except ValueError:
            dist_filter = None
    cat_filter = categoria.strip().upper() if categoria else None

    c.execute("""
    SELECT
        p.id,
        p.numero,
        p.timestamp_epoch,
        p.horario_legivel,
        a.nome,
        a.categoria,
        a.distancia_km
    FROM passagens p
    LEFT JOIN atletas a ON p.numero = a.numero
    ORDER BY p.numero ASC, p.timestamp_epoch ASC, p.id ASC
    """)
    rows = c.fetchall()
    conn.close()

    output = io.StringIO()
    writer = csv.writer(output, delimiter=";", lineterminator="\r\n")
    writer.writerow([
        "Numero",
        "Nome",
        "Categoria",
        "Distancia_km",
        "Bateria",
        "Volta",
        "Horario_Passagem",
        "Tempo_Da_Volta",
        "Tempo_Acumulado",
    ])

    ultimo_num = None
    volta_idx = 0
    prev_epoch = None

    for r in rows:
        num = r["numero"]
        dist_val = round(float(r["distancia_km"]), 4) if r["distancia_km"] is not None else None
        cat_val = (r["categoria"] or "").strip().upper()

        if dist_filter is not None and dist_val != dist_filter:
            continue
        if cat_filter is not None and cat_val != cat_filter:
            continue

        if num != ultimo_num:
            ultimo_num = num
            volta_idx = 0
            prev_epoch = None

        volta_idx += 1
        bateria = dist_to_bateria.get(dist_val) if dist_val is not None else None
        largada_bat = bateria["largada_epoch"] if bateria else None

        tempo_acumulado = (r["timestamp_epoch"] - largada_bat) if largada_bat is not None else None
        if prev_epoch is not None:
            tempo_volta = r["timestamp_epoch"] - prev_epoch
        elif largada_bat is not None:
            tempo_volta = r["timestamp_epoch"] - largada_bat
        else:
            tempo_volta = None
        prev_epoch = r["timestamp_epoch"]

        writer.writerow([
            num,
            r["nome"] or f"Atleta {num}",
            cat_val,
            format_dist_label(dist_val) if dist_val is not None else "",
            bateria["nome"] if bateria else "",
            volta_idx,
            r["horario_legivel"] or "",
            format_duration(tempo_volta),
            format_duration(tempo_acumulado),
        ])

    conteudo = ("\ufeff" + output.getvalue()).encode("utf-8")
    nome_arquivo = f"cronometragem_parciais_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    return Response(
        conteudo,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nome_arquivo}"'},
    )


# ============================================================
# PONTO DE ENTRADA (EXECUÇÃO PRINCIPAL)
# ============================================================

def encontrar_porta_livre(host: str = "0.0.0.0", porta_inicial: int = 5000) -> int:
    """Encontra uma porta TCP disponível a partir de porta_inicial."""
    porta = porta_inicial
    bind_host = "127.0.0.1" if host == "0.0.0.0" else host
    while porta < porta_inicial + 20:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.bind((bind_host, porta))
            s.close()
            return porta
        except OSError:
            s.close()
            porta += 1
    return porta_inicial


def main() -> None:
    """Inicializa o banco de dados, sobe o servidor Flask e exibe o painel de status."""
    parser = argparse.ArgumentParser(
        description="Vácuômetro — Cronometragem Manual de Pista — Portal Web Local"
    )
    parser.add_argument(
        "--host",
        default="0.0.0.0",
        help="Endereço IP para escuta (padrão: 0.0.0.0 para rede local; use 127.0.0.1 para apenas local)",
    )
    parser.add_argument(
        "--porta",
        "-p",
        type=int,
        default=5000,
        help="Porta TCP inicial (padrão: 5000)",
    )
    parser.add_argument(
        "--sem-navegador",
        action="store_true",
        help="Não abre automaticamente o navegador ao iniciar",
    )
    args = parser.parse_args()

    init_db()
    porta = encontrar_porta_livre(args.host, args.porta)
    url_exibicao = (
        f"http://localhost:{porta}"
        if args.host in ["127.0.0.1", "0.0.0.0"]
        else f"http://{args.host}:{porta}"
    )

    print("=" * 75)
    print(" VÁCUÔMETRO — CRONOMETRAGEM MANUAL DE PISTA — PORTAL WEB LOCAL")
    print("=" * 75)
    print(f"[*] Banco SQLite:          {DB_NAME}")
    print(f"[*] Servidor Web Ativo:    {url_exibicao}")
    if args.host == "0.0.0.0":
        try:
            hostname = socket.gethostname()
            ip_local = socket.gethostbyname(hostname)
            print(f"[*] Acesso em Rede Local:  http://{ip_local}:{porta}")
        except Exception:
            pass
    if not args.sem_navegador:
        print("[*] Abrindo navegador automaticamente...")
    print("[*] Para encerrar a aplicação, pressione Ctrl + C no terminal.")
    print("=" * 75)

    if not args.sem_navegador:
        threading.Timer(1.0, lambda: webbrowser.open_new_tab(url_exibicao)).start()

    try:
        app.run(host=args.host, port=porta, debug=False, use_reloader=False)
    except KeyboardInterrupt:
        print("\n\n[*] Encerrando servidor web local...")
        print("[+] Servidor finalizado com sucesso.")
    except Exception as exc:
        print(f"\n[!] Erro na execução do servidor: {exc}")


if __name__ == "__main__":
    main()
