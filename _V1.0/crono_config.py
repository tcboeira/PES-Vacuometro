#!/usr/bin/env python3
# ============================================================
# DADOS GERAIS DE IDENTIFICAÇÃO DO MÓDULO
# ============================================================
#
# Arquivo/Script:   crono_config.py
# Criado em:        08/12/2026
# Versão:           2.0
# Autor:            Thiago Boeira (tcboeira@gmail.com)
# Projeto:          Vácuômetro — Cronometragem Manual de Pista
#
# Função:           Centralização de configurações, banco de dados SQLite,
#                   regras de cálculo de voltas e utilitários compartilhados
#                   entre o portal web (app.py) e o importador (import_atletas.py):
#                   1. Resolução segura de caminhos relativos ao diretório do script.
#                   2. Inicialização idempotente das tabelas atletas, passagens,
#                      config e baterias.
#                   3. Cálculo exato de voltas alvo com Decimal + ROUND_CEILING.
#                   4. Mapeamento e formatação de ondas (baterias) e distâncias.
#
# ============================================================
# IMPORTAÇÕES
# ============================================================

import os
import sys
import sqlite3
from decimal import Decimal, ROUND_CEILING
from typing import Any, Dict, List, Optional, Tuple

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
DB_NAME = os.path.join(SCRIPT_DIR, "cronometragem.db")
DEFAULT_CSV_FILE = os.path.join(SCRIPT_DIR, "atletas_01.csv")

DEFAULT_DISTANCES: List[float] = [3.0, 5.0, 10.0, 21.0, 42.0]
DEFAULT_PISTA_METROS: float = 1000.0

ONDAS_PADRAO: List[Tuple[str, str, Optional[float], Optional[float], int]] = [
    ("Onda 1 — 3 e 5 km", "3,5", None, None, 1),
    ("Onda 2 — 10 e 21 km", "10,21", None, None, 2),
    ("Onda 3 — 42 km", "42", None, None, 3),
]

ATLETAS_EXEMPLO: List[Tuple[int, str, int, str, float]] = [
    (101, "Carlos Silva", 34, "A", 5.0),
    (102, "Mariana Costa", 29, "B", 5.0),
    (201, "Roberto Dias", 42, "C", 10.0),
    (301, "Lucas Moura", 25, "A", 3.0),
]


# ============================================================
# FUNÇÕES UTILITÁRIAS E CÁLCULOS
# ============================================================

def format_dist_label(d: float) -> str:
    """Formata uma distância numérica removendo zeros decimais desnecessários."""
    val = float(d)
    if val.is_integer():
        return str(int(val))
    return f"{val:g}"


def parse_distancias(dist_str: Any) -> List[float]:
    """Converte string ou sequência de distâncias em lista ordenada de floats únicos."""
    if dist_str is None:
        return []
    if isinstance(dist_str, (list, tuple)):
        raw_items = dist_str
    else:
        raw_items = str(dist_str).replace(";", ",").split(",")

    parsed = set()
    for item in raw_items:
        txt = str(item).strip().replace(",", ".")
        if not txt:
            continue
        try:
            parsed.add(round(float(txt), 4))
        except ValueError:
            continue
    return sorted(parsed)


def serialize_distancias(dist_list: List[float]) -> str:
    """Serializa uma lista de distâncias para armazenamento em texto separado por vírgula."""
    return ",".join(format_dist_label(d) for d in sorted(set(round(float(x), 4) for x in dist_list)))


def format_duration(segundos: Optional[float]) -> str:
    """Formata duração em segundos para o padrão HH:MM:SS.cc."""
    if segundos is None or segundos < 0:
        return ""
    h = int(segundos // 3600)
    m = int((segundos % 3600) // 60)
    s = segundos % 60
    return f"{h:02d}:{m:02d}:{s:05.2f}"


def calcular_voltas_alvo(distancia_km: float, distancia_pista_m: float) -> int:
    """
    Calcula a quantidade mínima de voltas completas necessárias para cobrir
    a distância inscrita (1 registro = 1 volta), arredondando para cima com Decimal.
    """
    dist_km = Decimal(str(distancia_km))
    pista_m = Decimal(str(distancia_pista_m))
    if dist_km <= 0 or pista_m <= 0:
        return 0
    voltas = (dist_km * Decimal("1000")) / pista_m
    return max(1, int(voltas.to_integral_value(rounding=ROUND_CEILING)))


# ============================================================
# BANCO DE DADOS E INICIALIZAÇÃO
# ============================================================

def get_db(db_name: Optional[str] = None) -> sqlite3.Connection:
    """Abre conexão SQLite com Row factory configurado para acesso por nome de coluna."""
    target = db_name or DB_NAME
    conn = sqlite3.connect(target)
    conn.row_factory = sqlite3.Row
    return conn


def get_distancia_pista_m(c: sqlite3.Cursor) -> float:
    """Obtém a distância configurada da pista em metros (padrão: 1000 m)."""
    c.execute("SELECT valor FROM config WHERE chave = 'distancia_pista_m'")
    row = c.fetchone()
    if row and row["valor"] is not None:
        try:
            val = float(row["valor"])
            if val > 0:
                return val
        except (ValueError, TypeError):
            pass
    return DEFAULT_PISTA_METROS


def get_baterias_map(c: sqlite3.Cursor) -> Tuple[List[Dict[str, Any]], Dict[float, Dict[str, Any]]]:
    """Retorna a lista ordenada de ondas (baterias) e o índice distância -> onda."""
    c.execute("SELECT id, nome, distancias, largada_epoch, fim_epoch, ordem FROM baterias ORDER BY ordem ASC, id ASC")
    rows = c.fetchall()
    baterias: List[Dict[str, Any]] = []
    dist_to_bateria: Dict[float, Dict[str, Any]] = {}

    for r in rows:
        dists = parse_distancias(r["distancias"])
        if r["fim_epoch"] is not None:
            status = "ENCERRADA"
        elif r["largada_epoch"] is not None:
            status = "EM_ANDAMENTO"
        else:
            status = "AGUARDANDO"

        bateria: Dict[str, Any] = {
            "id": r["id"],
            "nome": r["nome"],
            "distancias": dists,
            "distancias_str": serialize_distancias(dists),
            "largada_epoch": r["largada_epoch"],
            "fim_epoch": r["fim_epoch"],
            "ordem": r["ordem"],
            "status": status,
        }
        baterias.append(bateria)
        for d in dists:
            dist_to_bateria[round(float(d), 4)] = bateria

    return baterias, dist_to_bateria


def get_distancias_disponiveis(c: sqlite3.Cursor, baterias: List[Dict[str, Any]]) -> List[float]:
    """Consolida todas as distâncias conhecidas (padrão, atletas e ondas)."""
    dists = set(DEFAULT_DISTANCES)
    c.execute("SELECT DISTINCT distancia_km FROM atletas WHERE distancia_km IS NOT NULL")
    for r in c.fetchall():
        dists.add(round(float(r["distancia_km"]), 4))
    for b in baterias:
        for d in b["distancias"]:
            dists.add(round(float(d), 4))
    return sorted(dists)


def init_db(db_name: Optional[str] = None) -> None:
    """Cria as tabelas necessárias caso não existam e realiza carga inicial padrão."""
    conn = get_db(db_name)
    c = conn.cursor()

    c.execute("""
    CREATE TABLE IF NOT EXISTS atletas (
        numero INTEGER PRIMARY KEY,
        nome TEXT,
        idade INTEGER,
        categoria TEXT,
        distancia_km REAL,
        total_voltas_alvo INTEGER
    )
    """)
    c.execute("""
    CREATE TABLE IF NOT EXISTS passagens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        numero INTEGER,
        timestamp_epoch REAL,
        horario_legivel TEXT
    )
    """)
    c.execute("""
    CREATE TABLE IF NOT EXISTS config (
        chave TEXT PRIMARY KEY,
        valor TEXT
    )
    """)
    c.execute("""
    CREATE TABLE IF NOT EXISTS baterias (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        distancias TEXT NOT NULL,
        largada_epoch REAL,
        fim_epoch REAL,
        ordem INTEGER DEFAULT 0
    )
    """)

    c.execute("SELECT valor FROM config WHERE chave = 'distancia_pista_m'")
    if not c.fetchone():
        c.execute(
            "INSERT INTO config (chave, valor) VALUES ('distancia_pista_m', ?)",
            (format_dist_label(DEFAULT_PISTA_METROS),),
        )

    pista_m = get_distancia_pista_m(c)

    c.execute("SELECT COUNT(*) FROM atletas")
    if c.fetchone()[0] == 0:
        exemplo = [
            (num, nome, idade, cat, dist, calcular_voltas_alvo(dist, pista_m))
            for num, nome, idade, cat, dist in ATLETAS_EXEMPLO
        ]
        c.executemany("INSERT INTO atletas VALUES (?, ?, ?, ?, ?, ?)", exemplo)

    c.execute("SELECT COUNT(*) FROM baterias")
    if c.fetchone()[0] == 0:
        c.executemany(
            "INSERT INTO baterias (nome, distancias, largada_epoch, fim_epoch, ordem) VALUES (?, ?, ?, ?, ?)",
            ONDAS_PADRAO,
        )

    conn.commit()
    conn.close()
