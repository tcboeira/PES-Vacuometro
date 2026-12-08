/**
 * ============================================================
 * Vácuômetro PWA — Leitor e Gerador Nativo de Excel (.xlsx)
 * ============================================================
 * Implementação 100% offline e sem dependências externas (UMD):
 * - Lê planilhas .xlsx geradas por Excel, LibreOffice, Google Sheets
 *   (ZIP Store/Deflate + sharedStrings + inlineStr + colunas esparsas)
 * - Gera arquivos .xlsx válidos com múltiplas abas (Resumo + Parciais)
 *   e cabeçalho estilizado em negrito.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.VacuometroXlsx = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const textEncoder = new TextEncoder();
    const textDecoder = new TextDecoder('utf-8');

    const CRC_TABLE = (() => {
        const table = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            }
            table[i] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let crc = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) {
            crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    function escapeXml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function decodeXmlEntities(str) {
        return String(str ?? '').replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, ent) => {
            if (ent === 'amp') return '&';
            if (ent === 'lt') return '<';
            if (ent === 'gt') return '>';
            if (ent === 'quot') return '"';
            if (ent === 'apos') return "'";
            if (ent.startsWith('#x')) return String.fromCodePoint(parseInt(ent.slice(2), 16));
            if (ent.startsWith('#')) return String.fromCodePoint(parseInt(ent.slice(1), 10));
            return _;
        });
    }

    function colIndexToLetters(idx) {
        let n = idx + 1;
        let letters = '';
        while (n > 0) {
            const rem = (n - 1) % 26;
            letters = String.fromCharCode(65 + rem) + letters;
            n = Math.floor((n - 1) / 26);
        }
        return letters;
    }

    function colLettersToIndex(letters) {
        let idx = 0;
        for (let i = 0; i < letters.length; i++) {
            idx = idx * 26 + (letters.charCodeAt(i) - 64);
        }
        return idx - 1;
    }

    async function inflateRawBytes(compBytes) {
        if (typeof process !== 'undefined' && process.versions && process.versions.node) {
            const zlib = require('zlib');
            return new Uint8Array(zlib.inflateRawSync(compBytes));
        }
        if (typeof DecompressionStream !== 'undefined') {
            const stream = new Blob([compBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
            const buf = await new Response(stream).arrayBuffer();
            return new Uint8Array(buf);
        }
        throw new Error('Este navegador não suporta descompressão deflate-raw para arquivos .xlsx.');
    }

    async function unzipEntries(arrayBuffer) {
        const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

        let eocdOffset = -1;
        const minOffset = Math.max(0, bytes.length - 65557);
        for (let i = bytes.length - 22; i >= minOffset; i--) {
            if (view.getUint32(i, true) === 0x06054b50) {
                eocdOffset = i;
                break;
            }
        }
        if (eocdOffset === -1) {
            throw new Error('Arquivo inválido: assinatura ZIP/XLSX não encontrada.');
        }

        const totalEntries = view.getUint16(eocdOffset + 10, true);
        const cdOffset = view.getUint32(eocdOffset + 16, true);

        const files = new Map();
        let pos = cdOffset;
        for (let i = 0; i < totalEntries; i++) {
            if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) {
                throw new Error('Diretório central ZIP corrompido.');
            }
            const method = view.getUint16(pos + 10, true);
            const compSize = view.getUint32(pos + 20, true);
            const nameLen = view.getUint16(pos + 28, true);
            const extraLen = view.getUint16(pos + 30, true);
            const commentLen = view.getUint16(pos + 32, true);
            const localHeaderOffset = view.getUint32(pos + 42, true);

            const name = textDecoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
            pos += 46 + nameLen + extraLen + commentLen;

            if (name.endsWith('/')) continue;

            if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
                throw new Error(`Cabeçalho local inválido para ${name}.`);
            }
            const lfNameLen = view.getUint16(localHeaderOffset + 26, true);
            const lfExtraLen = view.getUint16(localHeaderOffset + 28, true);
            const dataStart = localHeaderOffset + 30 + lfNameLen + lfExtraLen;
            const compBytes = bytes.subarray(dataStart, dataStart + compSize);

            files.set(name, { method, compBytes });
        }

        async function getText(name) {
            const entry = files.get(name);
            if (!entry) return null;
            let raw;
            if (entry.method === 0) {
                raw = entry.compBytes;
            } else if (entry.method === 8) {
                raw = await inflateRawBytes(entry.compBytes);
            } else {
                throw new Error(`Método de compressão ZIP não suportado (${entry.method}).`);
            }
            return textDecoder.decode(raw);
        }

        return { files, getText };
    }

    function parseSharedStringsXml(xml) {
        if (!xml) return [];
        const strings = [];
        const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
        let siMatch;
        while ((siMatch = siRegex.exec(xml)) !== null) {
            const body = siMatch[1];
            const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
            let acc = '';
            let tMatch;
            while ((tMatch = tRegex.exec(body)) !== null) {
                acc += decodeXmlEntities(tMatch[1]);
            }
            strings.push(acc);
        }
        return strings;
    }

    function resolveFirstSheetPath(workbookXml, relsXml, files) {
        if (workbookXml && relsXml) {
            const firstSheetMatch = workbookXml.match(/<sheet\b[^>]*\br:id="([^"]+)"/i)
                || workbookXml.match(/<sheet\b[^>]*\bid="([^"]+)"/i);
            if (firstSheetMatch) {
                const rid = firstSheetMatch[1];
                const relRegex = /<Relationship\b[^>]*>/gi;
                let relMatch;
                while ((relMatch = relRegex.exec(relsXml)) !== null) {
                    const tag = relMatch[0];
                    const idM = tag.match(/\bId="([^"]+)"/i);
                    const targetM = tag.match(/\bTarget="([^"]+)"/i);
                    if (idM && targetM && idM[1] === rid) {
                        let target = targetM[1].replace(/^\/+/, '');
                        if (!target.startsWith('xl/')) target = 'xl/' + target;
                        if (files.has(target)) return target;
                    }
                }
            }
        }
        if (files.has('xl/worksheets/sheet1.xml')) return 'xl/worksheets/sheet1.xml';
        for (const name of files.keys()) {
            if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) return name;
        }
        return null;
    }

    function parseWorksheetXml(sheetXml, sharedStrings) {
        const rows = [];
        const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
        let rowMatch;
        while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
            const rowBody = rowMatch[1];
            const rowArr = [];
            let nextCol = 0;

            const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
            let cellMatch;
            while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
                const attrs = cellMatch[1] || '';
                const body = cellMatch[2] || '';

                const refM = attrs.match(/\br="([A-Z]+)\d+"/i);
                const colIdx = refM ? colLettersToIndex(refM[1].toUpperCase()) : nextCol;
                nextCol = colIdx + 1;

                while (rowArr.length <= colIdx) rowArr.push('');

                const typeM = attrs.match(/\bt="([^"]+)"/i);
                const cellType = typeM ? typeM[1] : '';

                let val = '';
                if (cellType === 'inlineStr') {
                    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
                    let tM;
                    while ((tM = tRegex.exec(body)) !== null) {
                        val += decodeXmlEntities(tM[1]);
                    }
                } else {
                    const vM = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
                    const rawV = vM ? decodeXmlEntities(vM[1]) : '';
                    if (cellType === 's') {
                        const idx = parseInt(rawV, 10);
                        val = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
                    } else {
                        val = rawV;
                    }
                }
                rowArr[colIdx] = val;
            }
            if (rowArr.some((c) => String(c).trim() !== '')) {
                rows.push(rowArr);
            }
        }
        return rows;
    }

    async function readXlsxFirstSheet(arrayBuffer) {
        const { files, getText } = await unzipEntries(arrayBuffer);
        const [ssXml, wbXml, relsXml] = await Promise.all([
            getText('xl/sharedStrings.xml'),
            getText('xl/workbook.xml'),
            getText('xl/_rels/workbook.xml.rels'),
        ]);
        const sharedStrings = parseSharedStringsXml(ssXml);
        const sheetPath = resolveFirstSheetPath(wbXml, relsXml, files);
        if (!sheetPath) {
            throw new Error('Nenhuma aba encontrada dentro do arquivo .xlsx.');
        }
        const sheetXml = await getText(sheetPath);
        return parseWorksheetXml(sheetXml, sharedStrings);
    }

    function sanitizeSheetName(name, index) {
        const cleaned = String(name || `Aba_${index + 1}`)
            .replace(/[\[\]:*?/\\]/g, ' ')
            .trim()
            .slice(0, 31);
        return cleaned || `Aba_${index + 1}`;
    }

    function buildWorksheetXml(rows) {
        const colWidths = [];
        for (const row of rows || []) {
            row.forEach((cell, idx) => {
                const len = String(cell ?? '').length;
                colWidths[idx] = Math.max(colWidths[idx] || 10, Math.min(len + 4, 42));
            });
        }

        const colsXml = colWidths.length > 0
            ? '<cols>' + colWidths.map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>'
            : '';

        const rowsXml = (rows || []).map((row, rIdx) => {
            const rowNum = rIdx + 1;
            const styleAttr = rIdx === 0 ? ' s="1"' : '';
            const cellsXml = row.map((cell, cIdx) => {
                const ref = colIndexToLetters(cIdx) + rowNum;
                if (cell === null || cell === undefined || cell === '') {
                    return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t></t></is></c>`;
                }
                if (typeof cell === 'number' && Number.isFinite(cell)) {
                    return `<c r="${ref}"${styleAttr}><v>${cell}</v></c>`;
                }
                return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell)}</t></is></c>`;
            }).join('');
            return `<row r="${rowNum}">${cellsXml}</row>`;
        }).join('');

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            + colsXml
            + `<sheetData>${rowsXml}</sheetData>`
            + '</worksheet>';
    }

    function buildZipStored(entries) {
        const localParts = [];
        const centralParts = [];
        let offset = 0;

        for (const item of entries) {
            const nameBytes = textEncoder.encode(item.name);
            const dataBytes = typeof item.data === 'string' ? textEncoder.encode(item.data) : item.data;
            const crc = crc32(dataBytes);

            const lh = new Uint8Array(30 + nameBytes.length);
            const lhv = new DataView(lh.buffer);
            lhv.setUint32(0, 0x04034b50, true);
            lhv.setUint16(4, 20, true);
            lhv.setUint16(6, 0x0800, true); // UTF-8 filename flag
            lhv.setUint16(8, 0, true);      // Stored (0)
            lhv.setUint16(10, 0, true);
            lhv.setUint16(12, 0x5421, true);
            lhv.setUint32(14, crc, true);
            lhv.setUint32(18, dataBytes.length, true);
            lhv.setUint32(22, dataBytes.length, true);
            lhv.setUint16(26, nameBytes.length, true);
            lhv.setUint16(28, 0, true);
            lh.set(nameBytes, 30);

            localParts.push(lh, dataBytes);

            const ch = new Uint8Array(46 + nameBytes.length);
            const chv = new DataView(ch.buffer);
            chv.setUint32(0, 0x02014b50, true);
            chv.setUint16(4, 20, true);
            chv.setUint16(6, 20, true);
            chv.setUint16(8, 0x0800, true);
            chv.setUint16(10, 0, true);
            chv.setUint16(12, 0, true);
            chv.setUint16(14, 0x5421, true);
            chv.setUint32(16, crc, true);
            chv.setUint32(20, dataBytes.length, true);
            chv.setUint32(24, dataBytes.length, true);
            chv.setUint16(28, nameBytes.length, true);
            chv.setUint16(30, 0, true);
            chv.setUint16(32, 0, true);
            chv.setUint16(34, 0, true);
            chv.setUint16(36, 0, true);
            chv.setUint32(38, 0, true);
            chv.setUint32(42, offset, true);
            ch.set(nameBytes, 46);

            centralParts.push(ch);
            offset += lh.length + dataBytes.length;
        }

        const cdSize = centralParts.reduce((acc, p) => acc + p.length, 0);
        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(4, 0, true);
        ev.setUint16(6, 0, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, cdSize, true);
        ev.setUint32(16, offset, true);
        ev.setUint16(20, 0, true);

        const totalSize = offset + cdSize + eocd.length;
        const out = new Uint8Array(totalSize);
        let cursor = 0;
        for (const p of localParts) {
            out.set(p, cursor);
            cursor += p.length;
        }
        for (const p of centralParts) {
            out.set(p, cursor);
            cursor += p.length;
        }
        out.set(eocd, cursor);
        return out;
    }

    function buildXlsxUint8Array(sheets) {
        const list = (sheets || []).map((s, idx) => ({
            name: sanitizeSheetName(s.name, idx),
            rows: s.rows || [],
        }));
        if (list.length === 0) {
            list.push({ name: 'Dados', rows: [['Sem dados']] });
        }

        const sheetOverrides = list.map((_, idx) =>
            `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
        ).join('');

        const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            + '<Default Extension="xml" ContentType="application/xml"/>'
            + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            + sheetOverrides
            + '</Types>';

        const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            + '</Relationships>';

        const sheetsDecl = list.map((s, idx) =>
            `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
        ).join('');

        const workbookXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            + `<sheets>${sheetsDecl}</sheets>`
            + '</workbook>';

        const wbRelsList = list.map((_, idx) =>
            `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
        ).join('')
            + `<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;

        const workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + wbRelsList
            + '</Relationships>';

        const stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            + '<fonts count="2">'
            + '<font><sz val="11"/><name val="Calibri"/></font>'
            + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
            + '</fonts>'
            + '<fills count="3">'
            + '<fill><patternFill patternType="none"/></fill>'
            + '<fill><patternFill patternType="gray125"/></fill>'
            + '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>'
            + '</fills>'
            + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            + '<cellXfs count="2">'
            + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
            + '</cellXfs>'
            + '</styleSheet>';

        const entries = [
            { name: '[Content_Types].xml', data: contentTypes },
            { name: '_rels/.rels', data: rootRels },
            { name: 'xl/workbook.xml', data: workbookXml },
            { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
            { name: 'xl/styles.xml', data: stylesXml },
        ];

        list.forEach((s, idx) => {
            entries.push({
                name: `xl/worksheets/sheet${idx + 1}.xml`,
                data: buildWorksheetXml(s.rows),
            });
        });

        return buildZipStored(entries);
    }

    return {
        readXlsxFirstSheet,
        buildXlsxUint8Array,
    };
}));
