#!/usr/bin/env python3
# ============================================================
# DADOS GERAIS DE IDENTIFICAÇÃO DO SCRIPT
# ============================================================
#
# Arquivo/Script:   import_atletas.py
# Criado em:        08/12/2026
# Versão:           2.0
# Autor:            Thiago Boeira (tcboeira@gmail.com)
# Projeto:          Vácuômetro — Cronometragem Manual de Pista
#
# Função:           Importador CLI de atletas a partir de arquivo CSV para SQLite:
#                   1. Lê arquivos CSV em UTF-8 (com ou sem BOM) normalizando cabeçalhos.
#                   2. Calcula automaticamente total_voltas_alvo a partir de --pista
#                      ou da configuração ativa em cronometragem.db.
#                   3. Persiste os atletas via INSERT OR REPLACE preservando idempotência.
#
# ============================================================
# IMPORTAÇÕES
# ============================================================

import os
import sys
import csv
import argparse
from typing import Optional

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

from crono_config import (
    DB_NAME as CONFIG_DB_NAME,
    DEFAULT_CSV_FILE,
    DEFAULT_PISTA_METROS,
    calcular_voltas_alvo,
    format_dist_label,
    get_db,
)

# ============================================================
# CONSTANTES E CONFIGURAÇÕES GERAIS
# ============================================================

DB_NAME = CONFIG_DB_NAME
CSV_FILE = DEFAULT_CSV_FILE


# ============================================================
# IMPORTAÇÃO DE ATLETAS
# ============================================================

def importar(
    pista_metros: Optional[float] = None,
    csv_file: str = CSV_FILE,
    db_name: str = DB_NAME,
) -> int:
    """
    Lê atletas de um CSV e grava na tabela atletas do banco SQLite.
    Quando --pista é informado (ou já há pista configurada no banco, ou a coluna
    total_voltas_alvo está ausente), calcula o alvo de voltas automaticamente.
    """
    if pista_metros is not None and pista_metros <= 0:
        raise ValueError("A distância da pista deve ser maior que zero.")

    if not os.path.isfile(csv_file):
        raise FileNotFoundError(f"Arquivo CSV não encontrado: {csv_file}")

    conn = get_db(db_name)
    c = conn.cursor()

    # Garante que as tabelas básicas existam sem semear atletas de exemplo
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
    CREATE TABLE IF NOT EXISTS config (
        chave TEXT PRIMARY KEY,
        valor TEXT
    )
    """)

    if pista_metros is not None:
        c.execute(
            "INSERT OR REPLACE INTO config (chave, valor) VALUES ('distancia_pista_m', ?)",
            (format_dist_label(pista_metros),),
        )
        pista_ativa: Optional[float] = float(pista_metros)
    else:
        c.execute("SELECT valor FROM config WHERE chave = 'distancia_pista_m'")
        row_cfg = c.fetchone()
        pista_ativa = float(row_cfg["valor"]) if row_cfg and row_cfg["valor"] else None

    with open(csv_file, mode="r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames:
            reader.fieldnames = [col.strip() for col in reader.fieldnames]

        total = 0
        for row in reader:
            distancia_km = float(str(row["distancia_km"]).strip().replace(",", "."))
            raw_voltas = str(row.get("total_voltas_alvo", "") or "").strip()

            if pista_metros is not None or pista_ativa is not None or not raw_voltas:
                pista_calc = pista_ativa if pista_ativa is not None else DEFAULT_PISTA_METROS
                voltas_alvo = calcular_voltas_alvo(distancia_km, pista_calc)
            else:
                voltas_alvo = int(raw_voltas)

            c.execute("""
            INSERT OR REPLACE INTO atletas (numero, nome, idade, categoria, distancia_km, total_voltas_alvo)
            VALUES (?, ?, ?, ?, ?, ?)
            """, (
                int(row["numero"]),
                row["nome"].strip(),
                int(row["idade"]),
                row["categoria"].strip().upper(),
                distancia_km,
                voltas_alvo,
            ))
            total += 1

    conn.commit()
    conn.close()
    pista_msg = f" (pista de {pista_ativa:g} m)" if pista_ativa is not None else ""
    print(f"Carga finalizada com sucesso! {total} atletas importados para {db_name}{pista_msg}.")
    return total


# ============================================================
# PONTO DE ENTRADA (EXECUÇÃO PRINCIPAL)
# ============================================================

def main() -> None:
    """Interpreta argumentos CLI e executa a importação de atletas."""
    parser = argparse.ArgumentParser(
        description="Vácuômetro — Cronometragem Manual de Pista — Importação de Atletas via CSV"
    )
    parser.add_argument(
        "--pista",
        type=float,
        default=None,
        help="Distância da pista em metros (ex.: 400 ou 1000). Recalcula voltas ao importar.",
    )
    parser.add_argument(
        "--csv",
        type=str,
        default=CSV_FILE,
        help=f"Caminho do arquivo CSV (padrão: {os.path.basename(CSV_FILE)})",
    )
    parser.add_argument(
        "--db",
        type=str,
        default=DB_NAME,
        help=f"Caminho do banco SQLite (padrão: {os.path.basename(DB_NAME)})",
    )
    args = parser.parse_args()

    print("=" * 75)
    print(" VÁCUÔMETRO — CRONOMETRAGEM MANUAL DE PISTA — IMPORTAÇÃO DE ATLETAS")
    print("=" * 75)
    print(f"[*] Arquivo CSV: {args.csv}")
    print(f"[*] Banco SQLite: {args.db}")
    if args.pista is not None:
        print(f"[*] Pista informada: {args.pista:g} m")

    try:
        importar(pista_metros=args.pista, csv_file=args.csv, db_name=args.db)
    except Exception as exc:
        print(f"[!] Falha na importação: {exc}")
        sys.exit(1)


if __name__ == "__main__":
    main()
