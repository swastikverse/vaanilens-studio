'use strict';

/**
 * Pure zero-dependency OOXML (.docx) resume builder using Node's built-in zlib.
 * Generates valid Microsoft Word / Google Docs / LibreOffice ATS-friendly .docx files.
 */

const zlib = require('node:zlib');

// Standard IEEE 802.3 CRC32 table for ZIP archive headers
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function createZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data), 'utf8');
    const compressed = zlib.deflateRawSync(dataBuf);
    const crc = crc32(dataBuf);

    // Local file header (30 bytes + name)
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);        // version needed
    lh.writeUInt16LE(0, 6);         // flags
    lh.writeUInt16LE(8, 8);         // deflate
    lh.writeUInt16LE(0, 10);        // mod time
    lh.writeUInt16LE(0x5421, 12);   // mod date
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compressed.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, compressed);

    // Central directory header (46 bytes + name)
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);        // version made by
    ch.writeUInt16LE(20, 6);        // version needed
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);        // deflate
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x5421, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compressed.length, 20);
    ch.writeUInt32LE(dataBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function xmlEsc(str) {
  return String(str || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wRun(text, { bold = false, italic = false, size = 20, color = '1F2937', font = 'Calibri' } = {}) {
  return `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
}

function wPara(runsXml, { align = 'left', before = 0, after = 40, line = 250, borderBottom = '', leftIndent = 0 } = {}) {
  const bdr = borderBottom ? `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="${borderBottom}"/></w:pBdr>` : '';
  const ind = leftIndent ? `<w:ind w:left="${leftIndent}" w:hanging="180"/>` : '';
  return `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="auto"/>${bdr}${ind}</w:pPr>${runsXml}</w:p>`;
}

function buildResumeDocxBuffer(draft = {}, template = 'modern') {
  const isClassic = template === 'classic';
  const font = isClassic ? 'Georgia' : 'Calibri';
  const accent = isClassic ? '111827' : template === 'executive' ? '1E293B' : '0F766E';
  const align = isClassic ? 'center' : 'left';
  const enabled = draft.enabledSections && typeof draft.enabledSections === 'object' ? draft.enabledSections : {};
  const show = (k) => enabled[k] !== false;

  const paras = [];
  // Header
  paras.push(wPara(wRun(draft.fullName || 'Your Full Name', { bold: true, size: 38, color: '0F172A', font }), { align, after: 20 }));
  if (draft.headline) {
    paras.push(wPara(wRun(draft.headline, { bold: true, size: 22, color: accent, font }), { align, after: 30 }));
  }
  const contact = [draft.location, draft.email, draft.phone, draft.linkedin, draft.portfolio].filter(Boolean).join('  |  ');
  paras.push(wPara(wRun(contact || 'City, India  |  email@example.com  |  +91 XXXXX XXXXX', { size: 18, color: '475569', font }), { align, after: 90, borderBottom: accent }));

  const addHeading = (title) => {
    paras.push(wPara(wRun(title.toUpperCase(), { bold: true, size: 20, color: accent, font }), { before: 120, after: 45, borderBottom: isClassic ? '374151' : 'CBD5E1' }));
  };
  const addBullets = (txt) => {
    String(txt || '').split('\n').map((l) => l.replace(/^[•\-*\s]+/, '').trim()).filter(Boolean).forEach((b) => {
      paras.push(wPara(wRun(`•  ${b}`, { size: 19, color: '1F2937', font }), { after: 28, leftIndent: 260 }));
    });
  };
  const addEntries = (arr, titleFn, subFn) => {
    (Array.isArray(arr) ? arr : []).filter((it) => it && (it.role || it.title || it.company || it.degree)).forEach((it) => {
      const top = titleFn(it);
      if (top.left || top.right) {
        paras.push(wPara(
          wRun(top.left, { bold: true, size: 20, color: '0F172A', font }) +
          (top.right ? wRun(`   |   ${top.right}`, { size: 18, color: '475569', font }) : ''),
          { before: 55, after: 15 }
        ));
      }
      const sub = subFn ? subFn(it) : '';
      if (sub) paras.push(wPara(wRun(sub, { italic: true, size: 18, color: '475569', font }), { after: 20 }));
      if (it.bullets) addBullets(it.bullets);
    });
  };

  if (show('summary') && draft.summary?.trim()) {
    addHeading('Professional Summary');
    paras.push(wPara(wRun(draft.summary.trim(), { size: 19, color: '1F2937', font }), { after: 55 }));
  }

  if (show('skills') && Array.isArray(draft.skillGroups) && draft.skillGroups.some((g) => g?.items?.trim())) {
    addHeading('Technical Skills');
    draft.skillGroups.filter((g) => g?.items?.trim()).forEach((g) => {
      paras.push(wPara(wRun(`${g.label || 'Skills'}: `, { bold: true, size: 19, color: '0F172A', font }) + wRun(g.items.trim(), { size: 19, color: '1F2937', font }), { after: 28 }));
    });
  }

  if (show('coreCompetencies') && draft.coreCompetencies?.trim()) {
    addHeading('Core Competencies');
    paras.push(wPara(wRun(draft.coreCompetencies.trim(), { size: 19, color: '1F2937', font }), { after: 45 }));
  }

  if (show('experience') && Array.isArray(draft.experience) && draft.experience.some((e) => e?.role?.trim() || e?.company?.trim())) {
    addHeading('Work Experience');
    addEntries(draft.experience, (e) => ({ left: `${e.role || ''}${e.company ? ' — ' + e.company : ''}`, right: e.dates || '' }), (e) => e.location || '');
  }

  if (show('internships') && Array.isArray(draft.internships) && draft.internships.some((e) => e?.role?.trim() || e?.company?.trim())) {
    addHeading('Internship Experience');
    addEntries(draft.internships, (e) => ({ left: `${e.role || ''}${e.company ? ' — ' + e.company : ''}`, right: e.dates || '' }), (e) => e.location || '');
  }

  if (show('projects') && Array.isArray(draft.projects) && draft.projects.some((p) => p?.title?.trim())) {
    addHeading('Projects');
    addEntries(draft.projects, (p) => ({ left: `${p.title || ''}${p.tech ? ' | ' + p.tech : ''}`, right: p.link || '' }));
  }

  if (show('research') && draft.research?.trim()) {
    addHeading('Research Papers & Publications');
    addBullets(draft.research);
  }

  if (show('education') && Array.isArray(draft.education) && draft.education.some((e) => e?.degree?.trim() || e?.school?.trim())) {
    addHeading('Education');
    addEntries(draft.education, (e) => ({ left: e.degree || '', right: e.year || '' }), (e) => [e.school, e.grade].filter(Boolean).join('  •  '));
  }

  if (show('coursework') && draft.coursework?.trim()) {
    addHeading('Relevant Coursework');
    paras.push(wPara(wRun(draft.coursework.trim(), { size: 19, color: '1F2937', font }), { after: 45 }));
  }

  if (show('certs') && draft.certs?.trim()) {
    addHeading('Certifications');
    addBullets(draft.certs);
  }

  if (show('achievements') && draft.achievements?.trim()) {
    addHeading('Achievements');
    addBullets(draft.achievements);
  }

  if (show('leadership') && draft.leadership?.trim()) {
    addHeading('Leadership Experience');
    addBullets(draft.leadership);
  }

  if (show('languages') && draft.languages?.trim()) {
    addHeading('Languages');
    paras.push(wPara(wRun(draft.languages.trim(), { size: 19, color: '1F2937', font }), { after: 45 }));
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paras.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="720" w:right="820" w:bottom="720" w:left="820" w:header="400" w:footer="400" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
</w:styles>`;

  return createZipBuffer([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'word/_rels/document.xml.rels', data: docRels },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/document.xml', data: documentXml },
  ]);
}

module.exports = { buildResumeDocxBuffer, createZipBuffer };
