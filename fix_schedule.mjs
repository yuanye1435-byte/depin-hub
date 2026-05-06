const ExcelJS = require('exceljs');
const fs = require('fs');

async function fixSchedule() {
    const fileName = '排班表自动1.xlsx';
    const outputName = '排班表自动1_最终对齐版.xlsx'; 
    
    if (!fs.existsSync(fileName)) {
        console.error(`❌ 错误：找不到文件 ${fileName}`);
        return;
    }

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(fileName);
    const ws = workbook.getWorksheet(1);

    console.log('🏗️ 正在修复该死的列错位，保全真实数据...');

    const themeFont = { name: '微软雅黑', size: 10 };
    const darkBlue = 'FF2C3E50';
    const borderStyle = {
        top: { style: 'thin', color: { argb: 'FF000000' } },
        left: { style: 'thin', color: { argb: 'FF000000' } },
        bottom: { style: 'thin', color: { argb: 'FF000000' } },
        right: { style: 'thin', color: { argb: 'FF000000' } }
    };
    const centerAlign = { horizontal: 'center', vertical: 'middle', wrapText: true };

    function safeMerge(worksheet, r1, c1, r2, c2) {
        for (let r = r1; r <= r2; r++) {
            for (let c = c1; c <= c2; c++) {
                const cell = worksheet.getCell(r, c);
                if (cell.isMerged && cell.master) {
                    try { worksheet.unMergeCells(cell.master.address); } catch(e) {}
                }
            }
        }
        worksheet.mergeCells(r1, c1, r2, c2);
    }

    // 1. 修正列宽：A列废弃/留白，B=序号，C=部门，D=姓名
    ws.getColumn(1).width = 2;  
    ws.getColumn(2).width = 6;  // B 序号
    ws.getColumn(3).width = 12; // C 部门
    ws.getColumn(4).width = 12; // D 姓名
    for (let i = 5; i <= 35; i++) ws.getColumn(i).width = 4.2; 

    // 2. 大标题
    safeMerge(ws, 1, 1, 1, 35);
    ws.getCell('A1').value = '自动排班表';
    ws.getCell('A1').font = { name: '微软雅黑', size: 18, bold: true, color: { argb: darkBlue } };
    ws.getCell('A1').alignment = centerAlign;

    // 3. 考勤年月（带初始值 5，绝杀 1900 错误）
    safeMerge(ws, 2, 4, 3, 4);
    const monthCell = ws.getCell('D2');
    monthCell.value = 5; 
    monthCell.dataValidation = { type: 'list', allowBlank: false, formulae: ['"5,6,7,8,9,10,11,12"'] };
    monthCell.alignment = centerAlign;
    monthCell.border = borderStyle;
    monthCell.font = { ...themeFont, bold: true, size: 12 };

    safeMerge(ws, 2, 2, 3, 2); ws.getCell('B2').value = '考勤年月';
    safeMerge(ws, 2, 3, 3, 3); ws.getCell('C2').value = 2026;
    [ws.getCell('B2'), ws.getCell('C2')].forEach(c => { c.border = borderStyle; c.alignment = centerAlign; c.font = { ...themeFont, bold: true }; });

    // 4. 班次信息
    const shifts = [{ label: '早', time: '9:00-21:00', col: 5 }, { label: '晚', time: '21:00-9:00', col: 8 }, { label: '行1', time: '9:00-17:00', col: 11 }, { label: '行2', time: '15:00-22:00', col: 14 }];
    shifts.forEach(s => {
        for (let r = 2; r <= 3; r++) {
            safeMerge(ws, r, s.col, r, s.col + 2);
            const cell = ws.getCell(r, s.col);
            cell.value = r === 2 ? s.label : s.time;
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: darkBlue } };
            cell.font = { ...themeFont, color: { argb: 'FFFFFFFF' }, bold: true };
            cell.alignment = centerAlign;
            cell.border = borderStyle;
        }
    });

    // 5. 左侧表头（精准打击 B、C、D 列，绝不错位）
    const headers = [
        { col: 2, val: '序号' },
        { col: 3, val: '部门' },
        { col: 4, val: '姓名' }
    ];
    headers.forEach(h => {
        safeMerge(ws, 8, h.col, 9, h.col);
        const cell = ws.getCell(8, h.col);
        cell.value = h.val;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F4F4' } };
        cell.font = { ...themeFont, bold: true };
        cell.alignment = centerAlign;
        cell.border = borderStyle;
    });

    // 6. 日期公式（E列起）
    for (let c = 5; c <= 35; c++) {
        const colLetter = ws.getColumn(c - 4).letter;
        const dateCell = ws.getCell(9, c);
        const weekCell = ws.getCell(8, c);
        
        dateCell.value = { formula: `IF(COLUMN(${colLetter}1)<=DAY(EOMONTH(DATE($C$2,$D$2,1),0)),DATE($C$2,$D$2,COLUMN(${colLetter}1)),"")` };
        weekCell.value = { formula: `IF(${dateCell.address}<>"",TEXT(${dateCell.address},"aaa"),"")` };

        [dateCell, weekCell].forEach(cell => {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F4F4' } };
            cell.alignment = centerAlign;
            cell.font = { ...themeFont, size: 9 };
            cell.border = borderStyle;
        });
    }

    // 7. 排班区样式与下拉框
    const replacements = { '早班': '早', '白班': '早', '晚班': '晚', '行政1': '行1', '行政2': '行2' };
    for (let r = 10; r <= 299; r++) {
        ws.getRow(r).height = 22;
        // B列到AI列画边框对齐
        for (let c = 2; c <= 35; c++) {
            const cell = ws.getCell(r, c);
            cell.border = borderStyle;
            cell.alignment = centerAlign;
            cell.font = themeFont;

            // 只有 E 列往后的排班区才加下拉框
            if (c >= 5) {
                if (cell.value && replacements[cell.value]) cell.value = replacements[cell.value];
                cell.dataValidation = { type: 'list', allowBlank: true, formulae: ['"早,晚,行1,行2,休"'] };
            }
        }
    }

    // 8. 周末红条高亮
    ws.addConditionalFormatting({
        ref: 'E8:AI299',
        rules: [{ type: 'expression', formulae: ['OR(TEXT(E$9,"aaa")="六", TEXT(E$9,"aaa")="日")'], style: { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEBEE' } } } }]
    });

    ws.spliceColumns(36, 10);
    await workbook.xlsx.writeFile(outputName);
    console.log(`\n✅ 错位已彻底修复！文件已生成：${outputName}`);
}

fixSchedule().catch(err => console.error(err));