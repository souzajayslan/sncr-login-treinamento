'use strict';
// SNCR, treinamento. Fluxo do Manual da API (3a ed., 2.2.4.4): o navegador faz o login e a troca do session_id.
(() => {
  const API = 'https://api-gateway.hmg.apps.anvisa.gov.br/api-sncr/api/v1/';
  const SERVIDOR = 'https://rjyeqfaxaagkdibkpvwu.supabase.co/functions/v1/sncr-hmg-servidor';
  const KEY = 'sncr_hmg_pedido', $ = id => document.getElementById(id);
  const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
  const hosts = ['sncr-login.jayslansouza.com.br', 'localhost'];
  const say = t => { $('msg').textContent = t; };
  const cnpjOk = c => {
    if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
    const dv = n => { let p = n - 7, s = 0; for (let i = 0; i < n; i++) { s += c[i] * p--; if (p < 2) p = 9; } return s % 11 < 2 ? 0 : 11 - s % 11; };
    return dv(12) === +c[12] && dv(13) === +c[13];
  };
  const r = { etapa: 'SNCR_HMG_LOGIN_NAVEGADOR_v1', ambiente: 'TREINAMENTO', login: 'NAO_CONCLUIDO', http_token: null, http_numeracao: null, resposta: null };
  const show = (t) => { r.hora = new Date().toISOString(); $('out').textContent = JSON.stringify(r, null, 2); $('out').hidden = false; say(t); };

  $('f').addEventListener('submit', e => {
    e.preventDefault();
    if (!hosts.includes(location.hostname)) return say('Endereço não autorizado para este teste.');
    const p = { modo: $('modo').value, documento: $('documento').value.replace(/\D/g, ''), uf: $('uf').value.trim().toUpperCase(), cnpj: $('cnpj').value.replace(/\D/g, '') };
    if (!p.documento) return say('Informe só o número do CRM.');
    if (!UFS.includes(p.uf)) return say('Informe a UF do CRM, por exemplo MG.');
    if (p.modo !== 'LOGIN' && !cnpjOk(p.cnpj)) return say('Informe um CNPJ válido da empresa mantenedora.');
    p.state = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
    p.ate = Date.now() + 300000;
    sessionStorage.setItem(KEY, JSON.stringify(p));
    $('ir').disabled = true;
    location.assign(API + 'auth/login?' + new URLSearchParams({ client_url: location.origin + '/', state: p.state }));
  });

  async function retorno() {
    const q = new URLSearchParams(location.search);
    if (![...q.keys()].length) return;
    history.replaceState(null, '', '/');
    let p = null;
    try { p = JSON.parse(sessionStorage.getItem(KEY)); } catch {}
    sessionStorage.removeItem(KEY);
    const sid = q.get('session_id');
    if (!p || Date.now() > p.ate || !sid || q.getAll('session_id').length !== 1 || q.get('state') !== p.state)
      return show('Retorno recusado: não corresponde ao login iniciado nesta aba.');
    $('ir').disabled = true;
    let token = null;
    try {
      const a = await fetch(API + 'auth/token?' + new URLSearchParams({ session_id: sid }), { credentials: 'omit', cache: 'no-store', redirect: 'error' });
      r.http_token = a.status;
      if (a.ok) { const j = await a.json(); if (typeof j.access_token === 'string' && j.access_token) token = j.access_token; }
    } catch { r.http_token = r.http_token ?? 'SEM_RESPOSTA_OU_CORS'; }
    if (!token) return show('O login voltou, mas o token não foi entregue.');
    r.login = 'CONCLUIDO';
    if (p.modo === 'LOGIN') { token = null; return show('Login concluído. O token foi recebido e descartado.'); }
    // Prova pelo servidor: o token vai uma única vez à função de teste, que faz o pedido. Sem repetição.
    if (p.modo === 'RCE_SERVIDOR') {
      r.via = 'SERVIDOR';
      try {
        const b = await fetch(SERVIDOR, { method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tipo: 'RCE', documento: p.documento, uf: p.uf, token }) });
        token = null; r.http_servidor = b.status;
        const j = await b.json().catch(() => ({}));
        if (b.status !== 200) { r.http_numeracao = b.status < 500 ? 'NAO_PEDIDA' : 'INDETERMINADO'; r.resposta = { mensagem: j.codigo }; return show(b.status < 500 ? 'O servidor de teste recusou. Nenhuma numeração foi pedida.' : 'Resultado indeterminado. Não repita.'); }
        r.http_numeracao = j.http; r.resposta = { inicio: j.inicio, fim: j.fim, quantidade: j.quantidade, mensagem: j.mensagem, json: j.json };
        show(j.http === 201 ? 'Numeração fictícia recebida pelo servidor.' : j.http === 'INDETERMINADO' || j.http >= 500 ? 'Resultado indeterminado. Não repita.' : 'A Anvisa recusou o pedido do servidor. Veja a resposta abaixo.');
      } catch { token = null; r.http_numeracao = 'INDETERMINADO'; show('Resultado indeterminado. Não repita: confira antes no portal de treinamento.'); }
      return;
    }
    // Uma única chamada. O manual indica token de 30 segundos e numeração consumida na entrega: nunca repetir.
    try {
      const b = await fetch(API + 'numeracoes/receita-especial-retencao', { method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ conselho: 'CRM', tipo: p.modo, documento: p.documento, uf: p.uf, cnpj: p.cnpj }) });
      token = null; r.http_numeracao = b.status;
      const j = await b.json().catch(() => ({}));
      r.resposta = { inicio: j.inicio, fim: j.fim, quantidade: j.quantidade, mensagem: j.mensagem ?? j.message };
      show(b.status === 201 ? 'Numeração fictícia recebida.' : 'A API recusou o pedido. Veja a mensagem abaixo.');
    } catch { token = null; r.http_numeracao = r.http_numeracao ?? 'INDETERMINADO'; show('Resultado indeterminado. Não repita: confira antes no portal de treinamento.'); }
  }
  retorno();
})();
