import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as XLSX from 'xlsx';

const file = readdirSync('dist/public/assets').find(name => /^spreadsheet\.worker-.*\.js$/.test(name));
assert.ok(file);
const worker = new Worker(`
  const {parentPort}=require('node:worker_threads');
  globalThis.self=globalThis;
  globalThis.postMessage=value=>parentPort.postMessage(value);
  import(${JSON.stringify(pathToFileURL(path.resolve('dist/public/assets', file)).href)}).then(()=>{
    parentPort.on('message',data=>{
      if(data.bytes){const bytes=data.bytes;data.file={name:data.name,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};}
      self.onmessage({data});
    });
    parentPort.postMessage({ready:true});
  });
`, { eval: true });
const next = () => new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject); });
async function request(data) { const result = next(); worker.postMessage(data); return await result; }
try {
  await next();
  const csv = Buffer.from('Relatório comercial\n\nCódigo do cliente;Nome / Razão Social;Cidade\n0001;São João;São Paulo\n');
  const preview = await request({ bytes: csv, name: 'base.csv' });
  assert.equal(preview.sheets[0].headerRow, 2);
  const mapped = await request({ prepare: true, sheet: preview.sheets[0].name, headerRow: 2, mapping: { code: 0, name: 1, city: 2 } });
  assert.equal(mapped.records[0].values.code, '0001');
  assert.equal(mapped.records[0].values.name, 'São João');
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([['Código do cliente','Margem %','Data da última compra'], ['0001',0.325,46000]]);
  sheet.B2.z='0.0%'; sheet.C2.z='dd/mm/yyyy'; XLSX.utils.book_append_sheet(workbook,sheet,'Margem');
  await request({ bytes: XLSX.write(workbook, {type:'buffer',bookType:'xlsx'}), name: 'margin.xlsx' });
  const data = await request({ prepare: true, sheet: 'Margem', headerRow: 0, mapping: { code: 0, marginPercent: 1, lastPurchase: 2 } });
  assert.equal(data.records[0].values.marginPercent,32.5);
  assert.match(data.records[0].values.lastPurchase,/^\d{4}-\d{2}-\d{2}$/);
  console.log('PASS: worker de produção, CSV com acentos/zeros, cabeçalho deslocado, XLSX, percentual e data Excel.');
} finally { await worker.terminate(); }
