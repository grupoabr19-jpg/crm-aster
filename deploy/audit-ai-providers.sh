#!/usr/bin/env bash
set -euo pipefail
set -a
source /opt/abr-crm-aster/.env
set +a
/usr/local/bin/node <<'NODE'
const providers=[
  {name:'Groq',base:process.env.GROQ_BASE_URL||'https://api.groq.com/openai/v1',key:process.env.GROQ_API_KEY,model:process.env.GROQ_MODEL||'openai/gpt-oss-20b'},
  {name:'Especialista',base:process.env.DEEPSEEK_BASE_URL||'https://api.deepseek.com/v1',key:process.env.DEEPSEEK_API_KEY,model:process.env.DEEPSEEK_MODEL||'deepseek-v4-pro'},
];
for(const p of providers){
  if(!p.key){console.log(`${p.name}: NÃO CONFIGURADO (${p.model})`);continue;}
  try{
    const response=await fetch(`${p.base.replace(/\/$/,'')}/chat/completions`,{method:'POST',headers:{authorization:`Bearer ${p.key}`,'content-type':'application/json'},body:JSON.stringify({model:p.model,temperature:0,max_tokens:8,messages:[{role:'user',content:'Responda apenas OK'}]}),signal:AbortSignal.timeout(20000)});
    const body=await response.text();
    console.log(`${p.name}: HTTP ${response.status} (${p.model})${response.ok?'':' '+body.slice(0,160).replace(/\s+/g,' ')}`);
  }catch(error){console.log(`${p.name}: FALHA (${p.model}) ${error.message}`);}
}
NODE
