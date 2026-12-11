// The editor reports CSS pixels at 96 dpi. DrawingML uses EMUs, while Word
// page, paragraph and table properties use twentieths of a point (twips).
const emu = pixels => Math.round(pixels * 9525);
const twips = pixels => Math.round(pixels * 15);
const drawingNamespace = "http://schemas.openxmlformats.org/drawingml/2006/";
const wordNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const relationshipNamespace = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const shapeNamespace = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape";
const tinyParagraphProperties = '<w:spacing w:before="0" w:after="0" w:line="1" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>';
const emptyParagraph = `<w:p><w:pPr>${tinyParagraphProperties}</w:pPr></w:p>`;
const sides = ["top", "left", "bottom", "right"];
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");

class LayoutError extends Error {}

function requireLayout(condition, message) {
  if (!condition) throw new LayoutError(message);
}

function dimension(value, minimum = 0, maximum = 8192) {
  requireLayout(Number.isFinite(value) && value >= minimum && value <= maximum, "版面尺寸无效");
  return value;
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function rgb(value) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.slice(1).toUpperCase() : "000000";
}

function fontNames(cssFamily) {
  const family = String(cssFamily || "SimSun").trim().slice(0, 100);
  if (/^(sans-serif|ui-sans-serif|system-ui|-apple-system|BlinkMacSystemFont)$/i.test(family)) {
    return { latin: "Arial", eastAsia: "Microsoft YaHei" };
  }
  if (/^(serif|ui-serif)$/i.test(family)) return { latin: "Times New Roman", eastAsia: "SimSun" };
  if (/^(monospace|ui-monospace)$/i.test(family)) return { latin: "Consolas", eastAsia: "Microsoft YaHei" };
  const latin = escapeXml(family);
  if (/^(Arial|Calibri|Helvetica|Consolas|Aptos)$/i.test(family)) return { latin, eastAsia: "Microsoft YaHei" };
  if (/^Times New Roman$/i.test(family)) return { latin, eastAsia: "SimSun" };
  return { latin, eastAsia: latin };
}

function textRun(run) {
  requireLayout(run && typeof run.text === "string", "文字片段无效");
  const { latin, eastAsia } = fontNames(run.fontFamily);
  const halfPoints = Math.max(2, Math.round(dimension(run.fontSize ?? 16, 0, 2048) * 1.5));
  const properties = [
    `<w:rFonts w:ascii="${latin}" w:hAnsi="${latin}" w:eastAsia="${eastAsia}" w:cs="${latin}" w:hint="eastAsia"/>`,
    run.bold ? "<w:b/>" : "",
    run.italic ? "<w:i/>" : "",
    run.strike ? "<w:strike/>" : "",
    `<w:color w:val="${rgb(run.color)}"/><w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`,
    run.underline ? '<w:u w:val="single"/>' : "",
    '<w:lang w:val="zh-CN" w:eastAsia="zh-CN"/>',
  ];
  const text = run.text.split(/\r\n?|\n/).map(part => `<w:t xml:space="preserve">${escapeXml(part)}</w:t>`).join("<w:br/>");
  return `<w:r><w:rPr>${properties.join("")}</w:rPr>${text}</w:r>`;
}

function paragraph(runs, height, alignment, before = 0, after = 0) {
  requireLayout(Array.isArray(runs), "文字行无效");
  const align = ["center", "right", "both"].includes(alignment) ? alignment : "left";
  const spacing = Math.max(1, twips(dimension(height)));
  return `<w:p><w:pPr><w:widowControl w:val="0"/><w:snapToGrid w:val="0"/>
    <w:spacing w:before="${before}" w:after="${after}" w:line="${spacing}" w:lineRule="exact"/><w:jc w:val="${align}"/>
    </w:pPr>${runs.map(textRun).join("")}</w:p>`;
}

function pageSection(page, lastPage) {
  const orientation = page.width > page.height ? ' w:orient="landscape"' : "";
  return `<w:sectPr>${lastPage ? "" : '<w:type w:val="nextPage"/>'}
    <w:pgSz w:w="${twips(page.width)}" w:h="${twips(page.height)}"${orientation}/>
    <w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
}

function validateBounds(item) {
  requireLayout(item && typeof item === "object", "版面元素无效");
  dimension(item.x, -8192);
  dimension(item.y, -8192);
  dimension(item.width);
  dimension(item.height);
}

function picture(item, geometry, media) {
  let image = media.get(item.src);
  if (!image) {
    const match = typeof item.src === "string" && /^data:image\/(png|jpe?g);base64,([a-z\d+/]+={0,2})$/i.exec(item.src);
    requireLayout(match, "图片须为嵌入的 PNG 或 JPEG");
    const ext = match[1].toLowerCase() === "png" ? "png" : "jpg";
    const data = Buffer.from(match[2], "base64");
    const signatureMatches = ext === "png" ? data.subarray(0, 8).equals(pngSignature) : data[0] === 255 && data[1] === 216;
    requireLayout(signatureMatches, "图片数据无效");
    const index = media.size + 1;
    image = { rId: `rIdLayoutImage${index}`, name: `layout-${index}.${ext}`, ext, data };
    media.set(item.src, image);
  }
  const name = escapeXml(item.alt || image.name);
  return `<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>
    <pic:blipFill><a:blip r:embed="${image.rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
    <pic:spPr>${geometry}</pic:spPr></pic:pic>`;
}

function shape(item, geometry) {
  const isText = item.type === "text";
  requireLayout(isText || item.type === "rect", "不支持的版面元素");
  const fill = item.fill ? `<a:solidFill><a:srgbClr val="${rgb(item.fill)}"/></a:solidFill>` : "<a:noFill/>";
  const line = item.stroke
    ? `<a:ln w="${emu(dimension(item.strokeWidth ?? 1, 0, 256))}"><a:solidFill><a:srgbClr val="${rgb(item.stroke)}"/></a:solidFill></a:ln>`
    : "<a:ln><a:noFill/></a:ln>";
  const textBox = isText ? `<wps:txbx><w:txbxContent>${paragraph([item], item.height)}</w:txbxContent></wps:txbx>` : "";
  return `<wps:wsp><wps:cNvSpPr${isText ? ' txBox="1"' : ""}/><wps:spPr>${geometry}${fill}${line}</wps:spPr>
    ${textBox}<wps:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp>`;
}

function anchoredDrawing(item, id, media) {
  const extents = `cx="${Math.max(1, emu(item.width))}" cy="${Math.max(1, emu(item.height))}"`;
  const geometry = `<a:xfrm><a:off x="0" y="0"/><a:ext ${extents}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`;
  const isImage = item.type === "image";
  const uri = isImage ? drawingNamespace + "picture" : shapeNamespace;
  const graphic = isImage ? picture(item, geometry, media) : shape(item, geometry);
  const behindText = item.type === "rect" || item.background === true;
  return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0"
    relativeHeight="${id}" behindDoc="${behindText ? 1 : 0}" locked="0" layoutInCell="0" allowOverlap="1">
    <wp:simplePos x="0" y="0"/>
    <wp:positionH relativeFrom="page"><wp:posOffset>${emu(item.x)}</wp:posOffset></wp:positionH>
    <wp:positionV relativeFrom="page"><wp:posOffset>${emu(item.y)}</wp:posOffset></wp:positionV>
    <wp:extent ${extents}/><wp:wrapNone/><wp:docPr id="${id}" name="${item.type} ${id}"/><wp:cNvGraphicFramePr/>
    <a:graphic><a:graphicData uri="${uri}">${graphic}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
}

function cellBorders(borders) {
  return sides.map(side => {
    const border = borders?.[side];
    if (!border?.width) return `<w:${side} w:val="nil"/>`;
    const eighthPoints = Math.min(96, Math.max(2, Math.round(dimension(border.width, 0, 256) * 6)));
    return `<w:${side} w:val="single" w:sz="${eighthPoints}" w:color="${rgb(border.color)}"/>`;
  }).join("");
}

function tableCell(cell, width, continued) {
  const span = cell.colSpan ?? 1;
  const verticalMerge = cell.rowSpan > 1 ? `<w:vMerge w:val="${continued ? "continue" : "restart"}"/>` : "";
  const verticalAlign = ["center", "bottom"].includes(cell.verticalAlign) ? cell.verticalAlign : "top";
  const top = twips(dimension(cell.padding?.top ?? 0));
  const bottom = twips(dimension(cell.padding?.bottom ?? 0));
  // Word and Writer disagree about whether vertical table cell margins are
  // included in an exact row height. Use paragraph insets inside that height
  // so measured rows do not grow and spill onto a following physical page.
  const margins = sides.map(side => {
    const inset = side === "left" || side === "right" ? twips(dimension(cell.padding?.[side] ?? 0)) : 0;
    return `<w:${side} w:w="${inset}" w:type="dxa"/>`;
  }).join("");
  const properties = [
    `<w:tcW w:w="${width}" w:type="dxa"/>`,
    span > 1 ? `<w:gridSpan w:val="${span}"/>` : "",
    verticalMerge,
    `<w:tcBorders>${cellBorders(cell.borders)}</w:tcBorders>`,
    cell.fill ? `<w:shd w:val="clear" w:fill="${rgb(cell.fill)}"/>` : "",
    `<w:tcMar>${margins}</w:tcMar><w:vAlign w:val="${verticalAlign}"/>`,
  ];
  const lines = continued ? [] : cell.lines ?? [];
  requireLayout(Array.isArray(lines), "表格文字行无效");
  const content = lines.map((line, index) => {
    requireLayout(line && Array.isArray(line.runs), "表格文字行无效");
    return paragraph(line.runs, line.height ?? 16, cell.align, index === 0 ? top : 0, index === lines.length - 1 ? bottom : 0);
  }).join("");
  return `<w:tc><w:tcPr>${properties.join("")}</w:tcPr>${content || emptyParagraph}</w:tc>`;
}

function positionedTable(item, budget) {
  requireLayout(Array.isArray(item.rows) && item.rows.length > 0, "表格行数无效");
  requireLayout(Array.isArray(item.columns) && item.columns.length > 0 && item.columns.length <= 128, "表格列数无效");
  budget.slots += item.rows.length * item.columns.length;
  requireLayout(budget.slots <= 250000, "表格超出单次导出大小限制");
  const widths = item.columns.map(width => Math.max(1, twips(dimension(width))));
  const tableWidth = widths.reduce((sum, width) => sum + width, 0);
  const rows = [];
  // Browser rowspans supply a cell once. Word needs an explicit continuation
  // in each subsequent row, including the full horizontal span of that cell.
  const verticalMerges = new Map();
  for (const [rowIndex, row] of item.rows.entries()) {
    requireLayout(row && Array.isArray(row.cells), "表格行无效");
    const supplied = new Map();
    for (const cell of row.cells) {
      requireLayout(cell && Number.isInteger(cell.col) && cell.col >= 0 && cell.col < widths.length && !supplied.has(cell.col), "表格单元格位置无效");
      supplied.set(cell.col, cell);
    }
    const cells = [];
    for (let column = 0; column < widths.length;) {
      const merge = verticalMerges.get(column);
      const continued = merge && rowIndex < merge.end;
      const cell = continued ? merge.cell : supplied.get(column) || {};
      if (!continued) supplied.delete(column);
      const span = cell.colSpan ?? 1;
      const rowSpan = cell.rowSpan ?? 1;
      requireLayout(Number.isInteger(span) && span >= 1 && column + span <= widths.length, "表格横向合并范围无效");
      requireLayout(Number.isInteger(rowSpan) && rowSpan >= 1, "表格纵向合并范围无效");
      let width = 0;
      for (let index = column; index < column + span; index++) {
        requireLayout(index === column || (verticalMerges.get(index)?.end ?? 0) <= rowIndex, "表格合并范围重叠");
        width += widths[index];
      }
      if (!continued && rowSpan > 1) verticalMerges.set(column, { cell, end: rowIndex + rowSpan });
      cells.push(tableCell(cell, width, continued));
      column += span;
    }
    requireLayout(!supplied.size, "表格单元格重叠");
    const height = Math.max(1, twips(dimension(row.height)));
    rows.push(`<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${height}" w:hRule="exact"/></w:trPr>${cells.join("")}</w:tr>`);
  }
  const columns = widths.map(width => `<w:gridCol w:w="${width}"/>`).join("");
  return `<w:tbl><w:tblPr>
    <w:tblpPr w:horzAnchor="page" w:vertAnchor="page" w:tblpX="${twips(item.x)}" w:tblpY="${twips(item.y)}"
      w:topFromText="0" w:bottomFromText="0" w:leftFromText="0" w:rightFromText="0"/>
    <w:tblOverlap w:val="overlap"/><w:tblW w:w="${tableWidth}" w:type="dxa"/><w:tblLayout w:type="fixed"/>
    </w:tblPr><w:tblGrid>${columns}</w:tblGrid>${rows.join("")}</w:tbl>`;
}

function documentFromLayout(layout) {
  requireLayout(layout?.version === 1 && Array.isArray(layout.pages) && layout.pages.length > 0 && layout.pages.length <= 512, "导出版面版本或页数无效");
  const media = new Map();
  const tableBudget = { slots: 0 };
  const body = [];
  let drawingId = 0;
  let itemCount = 0;
  for (const [index, page] of layout.pages.entries()) {
    requireLayout(page && Array.isArray(page.items), "导出页面无效");
    dimension(page.width, 32, 2112);
    dimension(page.height, 32, 2112);
    itemCount += page.items.length;
    requireLayout(itemCount <= 120000, "版面元素过多");
    const drawings = [];
    const tables = [];
    for (const item of page.items) {
      validateBounds(item);
      if (item.type === "table") tables.push(positionedTable(item, tableBudget));
      else drawings.push(anchoredDrawing(item, ++drawingId, media));
    }
    body.push(`<w:p><w:pPr>${tinyParagraphProperties}</w:pPr>${drawings.join("")}</w:p>`, ...tables);
    // All drawings on this physical page share its anchor paragraph. Each
    // section keeps its own physical sheet size (portrait or landscape).
    const lastPage = index === layout.pages.length - 1;
    const section = pageSection(page, lastPage);
    body.push(lastPage ? section : `<w:p><w:pPr>${tinyParagraphProperties}${section}</w:pPr></w:p>`);
  }
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:document xmlns:w="${wordNamespace}" xmlns:r="${relationshipNamespace}" xmlns:wp="${drawingNamespace}wordprocessingDrawing"
      xmlns:a="${drawingNamespace}main" xmlns:pic="${drawingNamespace}picture" xmlns:wps="${shapeNamespace}">
      <w:body>${body.join("")}</w:body></w:document>`;
  return { documentXml, images: [...media.values()] };
}

module.exports = { documentFromLayout, LayoutError };
