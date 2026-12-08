/**
 * ============================================================
 * Vácuômetro PWA — Camada de Persistência Local (db.js)
 * ============================================================
 * Armazena atletas, passagens, ondas (baterias) e configurações
 * no IndexedDB do navegador (100% offline e persistente),
 * com fallback automático em localStorage se necessário.
 */
(function (root) {
    'use strict';

    const DB_NAME = 'vacuometro_pwa_db';
    const DB_VERSION = 1;
    const FALLBACK_KEY = 'vacuometro_pwa_fallback_v1';

    let dbInstance = null;
    let useFallback = false;

    function getDefaultSeed() {
        const Core = root.VacuometroCore;
        return {
            config: { distancia_pista_m: Core.DEFAULT_PISTA_METROS },
            atletas: Core.ATLETAS_EXEMPLO.map((a) => ({ ...a })),
            baterias: Core.ONDAS_PADRAO.map((b) => ({ ...b, distancias: [...b.distancias] })),
            passagens: [],
            nextBateriaId: 4,
            nextPassagemId: 1,
        };
    }

    function readFallback() {
        try {
            const raw = localStorage.getItem(FALLBACK_KEY);
            if (!raw) {
                const seed = getDefaultSeed();
                localStorage.setItem(FALLBACK_KEY, JSON.stringify(seed));
                return seed;
            }
            return JSON.parse(raw);
        } catch (e) {
            return getDefaultSeed();
        }
    }

    function writeFallback(data) {
        try {
            localStorage.setItem(FALLBACK_KEY, JSON.stringify(data));
        } catch (e) {
            // Ignora quota errors no fallback
        }
    }

    function openIndexedDB() {
        return new Promise((resolve, reject) => {
            if (!('indexedDB' in root)) {
                reject(new Error('IndexedDB indisponível'));
                return;
            }
            const req = root.indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = (ev) => {
                const db = ev.target.result;
                if (!db.objectStoreNames.contains('atletas')) {
                    db.createObjectStore('atletas', { keyPath: 'numero' });
                }
                if (!db.objectStoreNames.contains('passagens')) {
                    const store = db.createObjectStore('passagens', { keyPath: 'id', autoIncrement: true });
                    store.createIndex('numero', 'numero', { unique: false });
                }
                if (!db.objectStoreNames.contains('baterias')) {
                    db.createObjectStore('baterias', { keyPath: 'id', autoIncrement: true });
                }
                if (!db.objectStoreNames.contains('config')) {
                    db.createObjectStore('config', { keyPath: 'chave' });
                }
            };
            req.onsuccess = (ev) => resolve(ev.target.result);
            req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB'));
        });
    }

    function idbGetAll(storeName) {
        return new Promise((resolve, reject) => {
            const tx = dbInstance.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    function idbRun(storeNames, mode, fn) {
        return new Promise((resolve, reject) => {
            const tx = dbInstance.transaction(storeNames, mode);
            let result;
            try {
                result = fn(tx);
            } catch (err) {
                reject(err);
                return;
            }
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error);
        });
    }

    async function ensureSeedIndexedDB() {
        const Core = root.VacuometroCore;
        const [atletas, baterias, configRows] = await Promise.all([
            idbGetAll('atletas'),
            idbGetAll('baterias'),
            idbGetAll('config'),
        ]);

        const hasPista = configRows.some((r) => r.chave === 'distancia_pista_m');
        if (!hasPista) {
            await idbRun(['config'], 'readwrite', (tx) => {
                tx.objectStore('config').put({ chave: 'distancia_pista_m', valor: Core.DEFAULT_PISTA_METROS });
            });
        }
        if (atletas.length === 0) {
            await idbRun(['atletas'], 'readwrite', (tx) => {
                const st = tx.objectStore('atletas');
                for (const a of Core.ATLETAS_EXEMPLO) st.put({ ...a });
            });
        }
        if (baterias.length === 0) {
            await idbRun(['baterias'], 'readwrite', (tx) => {
                const st = tx.objectStore('baterias');
                for (const b of Core.ONDAS_PADRAO) st.put({ ...b, distancias: [...b.distancias] });
            });
        }
    }

    async function init() {
        try {
            dbInstance = await openIndexedDB();
            await ensureSeedIndexedDB();
            useFallback = false;
        } catch (err) {
            useFallback = true;
            readFallback();
        }
    }

    async function loadAll() {
        if (useFallback) {
            const d = readFallback();
            return {
                atletas: d.atletas || [],
                baterias: d.baterias || [],
                passagens: d.passagens || [],
                distancia_pista_m: Number((d.config && d.config.distancia_pista_m) || root.VacuometroCore.DEFAULT_PISTA_METROS),
            };
        }
        const [atletas, baterias, passagens, configRows] = await Promise.all([
            idbGetAll('atletas'),
            idbGetAll('baterias'),
            idbGetAll('passagens'),
            idbGetAll('config'),
        ]);
        const cfgPista = configRows.find((r) => r.chave === 'distancia_pista_m');
        return {
            atletas,
            baterias,
            passagens,
            distancia_pista_m: cfgPista ? Number(cfgPista.valor) : root.VacuometroCore.DEFAULT_PISTA_METROS,
        };
    }

    async function saveConfig(chave, valor) {
        if (useFallback) {
            const d = readFallback();
            d.config[chave] = valor;
            writeFallback(d);
            return;
        }
        await idbRun(['config'], 'readwrite', (tx) => {
            tx.objectStore('config').put({ chave, valor });
        });
    }

    async function putAtleta(atleta) {
        if (useFallback) {
            const d = readFallback();
            const idx = d.atletas.findIndex((a) => a.numero === atleta.numero);
            if (idx >= 0) d.atletas[idx] = atleta;
            else d.atletas.push(atleta);
            writeFallback(d);
            return;
        }
        await idbRun(['atletas'], 'readwrite', (tx) => {
            tx.objectStore('atletas').put(atleta);
        });
    }

    async function putManyAtletas(list) {
        if (useFallback) {
            const d = readFallback();
            const map = new Map(d.atletas.map((a) => [a.numero, a]));
            for (const a of list) map.set(a.numero, a);
            d.atletas = Array.from(map.values());
            writeFallback(d);
            return;
        }
        await idbRun(['atletas'], 'readwrite', (tx) => {
            const st = tx.objectStore('atletas');
            for (const a of list) st.put(a);
        });
    }

    async function replaceAllAtletas(list) {
        if (useFallback) {
            const d = readFallback();
            d.atletas = list.map((a) => ({ ...a }));
            writeFallback(d);
            return;
        }
        await idbRun(['atletas'], 'readwrite', (tx) => {
            const st = tx.objectStore('atletas');
            st.clear();
            for (const a of list) st.put(a);
        });
    }

    async function addPassagens(list) {
        if (!list || list.length === 0) return;
        if (useFallback) {
            const d = readFallback();
            for (const p of list) {
                d.passagens.push({ ...p, id: d.nextPassagemId++ });
            }
            writeFallback(d);
            return;
        }
        await idbRun(['passagens'], 'readwrite', (tx) => {
            const st = tx.objectStore('passagens');
            for (const p of list) st.add(p);
        });
    }

    async function replaceAllPassagens(list) {
        if (useFallback) {
            const d = readFallback();
            d.passagens = list.map((p, idx) => ({ ...p, id: idx + 1 }));
            d.nextPassagemId = list.length + 1;
            writeFallback(d);
            return;
        }
        await idbRun(['passagens'], 'readwrite', (tx) => {
            const st = tx.objectStore('passagens');
            st.clear();
            for (const p of list) {
                const { id, ...clean } = p;
                st.add(clean);
            }
        });
    }

    async function deleteLastPassagem() {
        const all = await loadAll();
        if (!all.passagens.length) return null;
        const sorted = [...all.passagens].sort((a, b) => (a.id || 0) - (b.id || 0));
        const last = sorted[sorted.length - 1];
        if (useFallback) {
            const d = readFallback();
            d.passagens = d.passagens.filter((p) => p.id !== last.id);
            writeFallback(d);
            return last;
        }
        await idbRun(['passagens'], 'readwrite', (tx) => {
            tx.objectStore('passagens').delete(last.id);
        });
        return last;
    }

    async function saveBateria(bateria) {
        if (useFallback) {
            const d = readFallback();
            if (bateria.id) {
                const idx = d.baterias.findIndex((b) => b.id === bateria.id);
                if (idx >= 0) d.baterias[idx] = bateria;
                else d.baterias.push(bateria);
            } else {
                d.baterias.push({ ...bateria, id: d.nextBateriaId++ });
            }
            writeFallback(d);
            return;
        }
        await idbRun(['baterias'], 'readwrite', (tx) => {
            const st = tx.objectStore('baterias');
            if (bateria.id) st.put(bateria);
            else st.add(bateria);
        });
    }

    async function deleteBateria(id) {
        if (useFallback) {
            const d = readFallback();
            d.baterias = d.baterias.filter((b) => b.id !== id);
            writeFallback(d);
            return;
        }
        await idbRun(['baterias'], 'readwrite', (tx) => {
            tx.objectStore('baterias').delete(id);
        });
    }

    async function updateAllBaterias(list) {
        if (useFallback) {
            const d = readFallback();
            d.baterias = list.map((b) => ({ ...b }));
            writeFallback(d);
            return;
        }
        await idbRun(['baterias'], 'readwrite', (tx) => {
            const st = tx.objectStore('baterias');
            st.clear();
            for (const b of list) st.put(b);
        });
    }

    async function resetProva() {
        const all = await loadAll();
        const resetadas = all.baterias.map((b) => ({
            ...b,
            largada_epoch: null,
            fim_epoch: null,
        }));
        if (useFallback) {
            const d = readFallback();
            d.passagens = [];
            d.baterias = resetadas;
            writeFallback(d);
            return;
        }
        await idbRun(['passagens', 'baterias'], 'readwrite', (tx) => {
            tx.objectStore('passagens').clear();
            const bst = tx.objectStore('baterias');
            for (const b of resetadas) bst.put(b);
        });
    }

    async function factoryReset() {
        if (useFallback) {
            localStorage.removeItem(FALLBACK_KEY);
            readFallback();
            return;
        }
        await idbRun(['atletas', 'passagens', 'baterias', 'config'], 'readwrite', (tx) => {
            tx.objectStore('atletas').clear();
            tx.objectStore('passagens').clear();
            tx.objectStore('baterias').clear();
            tx.objectStore('config').clear();
        });
        await ensureSeedIndexedDB();
    }

    root.VacuometroDB = {
        init,
        loadAll,
        saveConfig,
        putAtleta,
        putManyAtletas,
        replaceAllAtletas,
        addPassagens,
        replaceAllPassagens,
        deleteLastPassagem,
        saveBateria,
        deleteBateria,
        updateAllBaterias,
        resetProva,
        factoryReset,
    };
}(typeof self !== 'undefined' ? self : this));
