const { test } = require("node:test");
const assert = require("node:assert/strict");
const { documentFromLayout, LayoutError } = require("../docx-page-layout");

function page(items, width = 794, height = 1122) {
  return { width, height, items };
}

function encode(...pages) {
  return documentFromLayout({ version: 1, pages });
}

const bounds = { x: 24, y: 48, width: 160, height: 32 };

test("sections retain physical page sizes, orientation and positions", () => {
  const { documentXml } = encode(page([{ ...bounds, type: "text", text: "编制", fontFamily: "宋体" }]), page([], 1122, 794));
  assert.equal((documentXml.match(/<w:sectPr>/g) || []).length, 2);
  assert.match(documentXml, /w:w="11910" w:h="16830"/);
  assert.match(documentXml, /w:w="16830" w:h="11910" w:orient="landscape"/);
  assert.match(documentXml, /wp:posOffset>228600</);
  assert.match(documentXml, /wp:posOffset>457200</);
  assert.match(documentXml, /w:eastAsia="宋体"/);
});

test("generic Latin/CJK font choices and editable text survive XML and line breaks", () => {
  const { documentXml } = encode(page([{ ...bounds, type: "text", text: "a&<\x01\n编制", fontFamily: "ui-sans-serif", fontSize: 16, bold: true }]));
  assert.match(documentXml, /w:ascii="Arial".*w:eastAsia="Microsoft YaHei"/);
  assert.match(documentXml, /w:lang w:val="zh-CN" w:eastAsia="zh-CN"/);
  assert.match(documentXml, /<w:b\/>/);
  assert.match(documentXml, /a&amp;&lt;<\/w:t><w:br\/><w:t xml:space="preserve">编制/);
  assert.ok(!documentXml.includes("\x01"));
});

test("native editable table keeps row, cell merging, borders and two-line text", () => {
  const cell = {
    col: 0, colSpan: 2, rowSpan: 2, fill: "#ddeeff", align: "center", padding: { top: 4, bottom: 4 },
    borders: { left: { color: "#112233", width: 1 } },
    lines: [{ runs: [{ text: "文件会签" }], height: 16 }, { runs: [{ text: "质量部" }], height: 16 }],
  };
  const source = { ...bounds, type: "table", columns: [32, 64, 64], rows: [
    { height: 32, cells: [cell, { col: 2 }] }, { height: 32, cells: [{ col: 2 }] },
  ] };
  const { documentXml } = encode(page([source]));
  assert.match(documentXml, /w:tblpX="360" w:tblpY="720"/);
  assert.match(documentXml, /w:gridCol w:w="480"\/><w:gridCol w:w="960"/);
  assert.equal((documentXml.match(/<w:gridSpan w:val="2"/g) || []).length, 2);
  assert.match(documentXml, /w:vMerge w:val="restart"/);
  assert.match(documentXml, /w:vMerge w:val="continue"/);
  assert.match(documentXml, /<w:left w:val="single" w:sz="6" w:color="112233"/);
  assert.match(documentXml, /<w:shd w:val="clear" w:fill="DDEEFF"/);
  // Indents must live inside the measured row; bottom tcMar was previously
  // counted a second time on every row when Writer paginated a long table.
  assert.match(documentXml, /<w:bottom w:w="0" w:type="dxa"/);
  assert.match(documentXml, /w:before="60" w:after="0" w:line="240"/);
  assert.match(documentXml, /w:before="0" w:after="60" w:line="240"/);
  assert.equal((documentXml.match(/文件会签/g) || []).length, 1);
  assert.equal((documentXml.match(/质量部/g) || []).length, 1);
});

test("embedded duplicate picture references share bytes; background images stay behind text", () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/m8sAAAAASUVORK5CYII=";
  const img = { ...bounds, type: "image", src: png };
  const { documentXml, images } = encode(page([{ ...img, background: true }, img]));
  assert.equal(images.length, 1);
  assert.equal((documentXml.match(/r:embed="rIdLayoutImage1"/g) || []).length, 2);
  assert.match(documentXml, /relativeHeight="1" behindDoc="1"/);
  assert.match(documentXml, /relativeHeight="2" behindDoc="0"/);
});

test("bad measurements, foreign image URLs, malformed rows or lines return a client error", () => {
  const cellTable = cell => ({ ...bounds, type: "table", columns: [160], rows: [{ height: 32, cells: [cell] }] });
  for (const item of [
    { ...bounds, type: "text", x: Infinity, text: "x" },
    { ...bounds, type: "image", src: "https://example.invalid/picture.png" },
    { ...bounds, type: "image", src: "data:image/png;base64,YWJj" },
    cellTable({ col: 0, colSpan: 2 }),
    cellTable({ col: 0, lines: [null] }),
    cellTable({ col: 0, lines: [{ runs: [null] }] }),
  ]) assert.throws(() => encode(page([item])), LayoutError);
});
