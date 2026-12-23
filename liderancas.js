'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const days = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
let employees = [], rules = [], dirty = false, busy = false, loaded = false;
let employeeMessaging = { enabled: false, globalRealEnabled: false }, employeeBusy = false;
let manualBusy = false, preview = null, previewKey = '', presetIssues = [];
const requests = new Map();
const byId = id => employees.find(employee => employee.id === id);
const teamIds = rule => [...new Set([...(rule.employeeIds || []), ...(rule.includeLeader && rule.leaderId ? [rule.leaderId] : [])])];
function transferMember(rule, employeeId) {
  const owners = rules.filter(other => other !== rule && teamIds(other).includes(employeeId));
  if (!owners.length) return true;
  const person = byId(employeeId)?.name || 'Este colaborador';
  const previous = owners.map(other => byId(other.leaderId)?.name || 'liderança anterior').join(', ');
  const next = byId(rule.leaderId)?.name || 'nova liderança';
  if (!confirm(`${person} já pertence à equipe de ${previous}. Transferir para a equipe de ${next}? O vínculo anterior será removido. Se a equipe anterior ficar vazia, seu agendamento será desativado.`)) return false;
  for (const owner of owners) {
    owner.employeeIds = owner.employeeIds.filter(id => id !== employeeId);
    if (owner.leaderId === employeeId) owner.includeLeader = false;
    if (!teamIds(owner).length) owner.enabled = false;
  }
  return true;
}
const options = (items, value) => items.map(([id, text]) => `<option value="${esc(id)}" ${String(id) === String(value) ? 'selected' : ''}>${esc(text)}</option>`).join('');
const issueText = issue => typeof issue === 'string' ? issue : issue?.message || issue?.reason || 'Revise o cadastro e o vínculo da equipe.';
function brasiliaDefaults(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const value = name => parts.find(part => part.type === name).value;
  const today = `${value('year')}-${value('month')}-${value('day')}`;
  const yesterday = new Date(`${today}T12:00:00Z`); yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  return { date: yesterday.toISOString().slice(0, 10), month: today.slice(0, 7) };
}
async function api(method = 'GET', payload, url = '/api/relatorios/liderancas') {
  const headers = {}, token = sessionStorage.getItem('hc_admin_token');
  if (token) headers.Authorization = `Bearer ${token}`;
  if (payload) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, { method, headers, body: payload ? JSON.stringify(payload) : undefined });
  const value = await HCHttp.readJson(response);
  if (!response.ok) throw Error(value.error || 'Não foi possível concluir. Tente novamente.');
  return value;
}
function feedback(message, error = false) { $('#leader-feedback').textContent = message; $('#leader-feedback').classList.toggle('leader-feedback-error', error); }
function manualFeedback(message, error = false) { $('#manual-feedback').textContent = message; $('#manual-feedback').classList.toggle('leader-feedback-error', error); }
function invalidatePreview() {
  preview = null; previewKey = '';
  $('#manual-result').innerHTML = '<p class="helper">Confira a prévia para confirmar a equipe e os arquivos deste envio.</p>';
}
function mark() { dirty = true; invalidatePreview(); feedback('Alterações não salvas. Salve a configuração antes de conferir e enviar.'); controls(); }
function selected() { return { leaderId: $('#manual-leader').value, date: $('#manual-date').value, month: $('#manual-month').value }; }
function selectionKey() { const value = selected(); return `${value.leaderId}|${value.date}|${value.month}`; }
function selectedRule() { return rules.find(rule => rule.leaderId === $('#manual-leader').value); }
function manualProblem() {
  if (!loaded) return 'Carregue as configurações primeiro.';
  if (dirty) return 'Salve as alterações antes de conferir e enviar o relatório.';
  const { leaderId, date, month } = selected(), rule = selectedRule();
  if (!leaderId || !rule) return 'Escolha uma liderança configurada.';
  if (!byId(leaderId)) return 'O líder não está ativo no cadastro. Revise a configuração.';
  if (!/^\+?[\d\s().-]+$/.test(rule.phone || '') || !/^\d{10,15}$/.test((rule.phone || '').replace(/\D/g, ''))) return 'Cadastre um WhatsApp válido para esta liderança e salve a configuração.';
  if (!date || !$('#manual-date').checkValidity() || !month || !$('#manual-month').checkValidity()) return 'Selecione uma data do ponto e um mês do banco válidos.';
  return '';
}
function controls() {
  const blocked = busy || manualBusy || !loaded;
  for (const element of document.querySelectorAll('#new-leader,#leader-list input,#leader-list select,#leader-list button,#leader-reload')) element.disabled = blocked || element.dataset.assigned === 'true';
  $('#leader-save').disabled = blocked || !dirty;
  $('#employee-messaging-enabled').disabled = !loaded || employeeBusy;
  for (const element of document.querySelectorAll('#manual-leader,#manual-date,#manual-month')) element.disabled = blocked;
  $('#manual-preview').disabled = blocked || Boolean(manualProblem());
  $('#manual-send').disabled = blocked || Boolean(manualProblem()) || !employeeMessaging.globalRealEnabled || !preview || previewKey !== selectionKey() || Boolean(preview.issues?.length);
  $('#manual-send').textContent = manualBusy ? 'Aguarde…' : requests.get(selectionKey())?.accepted ? 'Enviar novamente' : 'Enviar agora';
}
function drawMembers(card, rule) {
  const normalize = value => String(value).toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const query = normalize(card.querySelector('.leader-query').value);
  const others = new Set(rules.filter(other => other !== rule).flatMap(other => teamIds(other)));
  const matches = employees.filter(employee => employee.id !== rule.leaderId && normalize(`${employee.name} ${employee.unit || ''}`).includes(query));
  card.querySelector('.leader-members').innerHTML = matches.length ? matches.map(employee => `<label><input type="checkbox" data-member="${esc(employee.id)}" ${rule.employeeIds.includes(employee.id) ? 'checked' : ''} ><span>${esc(employee.name)}<small>${esc(employee.unit || 'Sem unidade')}${others.has(employee.id) ? ' · Outra liderança — selecione para transferir' : ''}</small></span></label>`).join('') : '<p class="helper">Nenhum colaborador encontrado.</p>';
  card.querySelector('.member-count').textContent = `${teamIds(rule).length} na equipe`;
}
function renderMessaging() {
  $('#employee-messaging-enabled').checked = employeeMessaging.enabled === true;
  $('#employee-messaging-state').textContent = employeeMessaging.enabled ? 'Ativado' : 'Desativado';
  $('#leader-global-state').textContent = employeeMessaging.globalRealEnabled ? 'Habilitados' : 'Desativados';
  $('#leader-global-state').classList.toggle('state-active', employeeMessaging.globalRealEnabled);
}
function renderManualOptions() {
  const value = $('#manual-leader').value;
  $('#manual-leader').innerHTML = options([['', 'Escolha uma liderança'], ...rules.filter(rule => rule.leaderId).map(rule => [rule.leaderId, byId(rule.leaderId)?.name || 'Líder não está mais ativo'])], value);
  if (!$('#manual-leader').value && rules.length === 1) $('#manual-leader').value = rules[0].leaderId;
}
function render() {
  const states = new Map();
  for (const card of document.querySelectorAll('.leader-card')) {
    const key = card.dataset.leader || '@'+card.dataset.index;
    states.set(key, {open: card.querySelector('details').open, query: card.querySelector('.leader-query').value, top: card.querySelector('.leader-members').scrollTop, focused: card.contains(document.activeElement) ? document.activeElement.dataset.member : null});
  }
  const stateFor = (rule,index) => states.get(rule.leaderId || '@'+index) || states.get('@'+index);
  const sorted = employees.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  $('#leader-total').textContent = rules.length;
  $('#leader-members-total').textContent = new Set(rules.flatMap(teamIds)).size;
  $('#leader-active-total').textContent = rules.filter(rule => rule.enabled).length;
  $('#leader-list').innerHTML = rules.length ? rules.map((rule, index) => {
    const leader = byId(rule.leaderId), others = new Set(rules.filter(other => other !== rule).map(other => other.leaderId));
    const candidates = sorted.filter(employee => !others.has(employee.id));
    const phones = (leader?.phones || []).map(phone => [phone, phone]);
    if (rule.phone && !phones.some(([phone]) => phone === rule.phone)) phones.push([rule.phone, `${rule.phone} (revise o cadastro)`]);
    return `<article class="leader-card" data-index="${index}" data-leader="${esc(rule.leaderId)}"><div class="leader-card-header"><div class="leader-identity"><span class="leader-avatar" aria-hidden="true">${esc((leader?.name || '?').trim().slice(0, 1))}</span><div><h3>${esc(leader?.name || 'Nova liderança')}</h3><span class="member-count"></span></div></div><span class="leader-status ${rule.enabled ? 'state-active' : ''}">${rule.enabled ? 'Agendado' : 'Agendamento desativado'}</span><button type="button" class="btn small" data-manual ${!rule.leaderId ? 'disabled' : ''}>Envio avulso</button></div><div class="leader-card-summary"><span>WhatsApp: <strong>${esc(rule.phone || 'Pendente de cadastro')}</strong></span><span>${esc({daily: 'Diário', weekly: 'Semanal', monthly: 'Mensal'}[rule.frequency] || 'Diário')} · ${esc(rule.sendAt || '09:00')}</span><span>Ponto + banco + imagens</span></div><details ${stateFor(rule,index)?.open ? 'open' : ''}><summary>Equipe e agendamento</summary><div class="leader-configuration"><div class="leader-fields"><label>Líder<select data-field="leaderId">${options([['', 'Escolher líder'], ...(rule.leaderId && !leader ? [[rule.leaderId, 'Líder não está mais ativo']] : []), ...candidates.map(employee => [employee.id, employee.name + (employee.unit ? ` · ${employee.unit}` : '')])], rule.leaderId)}</select></label><label>WhatsApp do líder<select data-field="phone">${options([['', 'Escolher telefone'], ...phones], rule.phone)}</select></label><label>Frequência<select data-field="frequency">${options([['daily', 'Diariamente'], ['weekly', 'Semanalmente'], ['monthly', 'Mensalmente']], rule.frequency)}</select></label><label>Horário de Brasília<input type="time" data-field="sendAt" value="${esc(rule.sendAt)}" required></label><label ${rule.frequency !== 'daily' ? 'hidden' : ''}>Referência diária<select data-field="dailyReference">${options([['previous_day', 'Dia anterior'], ['same_day', 'Mesmo dia (após fechamento)']], rule.dailyReference)}</select></label><label ${rule.frequency !== 'weekly' ? 'hidden' : ''}>Dia da semana<select data-field="weekday">${options(days.map((day, dayIndex) => [dayIndex, day]), rule.weekday)}</select></label><label ${rule.frequency !== 'monthly' ? 'hidden' : ''}>Dia do mês<input type="number" min="1" max="31" data-field="dayOfMonth" value="${esc(rule.dayOfMonth)}"></label></div><p class="helper">${rule.frequency === 'weekly' ? 'Semana anterior completa, de segunda a domingo.' : rule.frequency === 'monthly' ? 'Mês anterior completo. Nos meses mais curtos, usa o último dia.' : rule.dailyReference === 'same_day' ? 'Aguarda o fechamento da jornada; pode enviar no dia seguinte.' : 'Ponto do dia anterior, após fechamento.'}</p><label class="check-inline"><input type="checkbox" data-field="enabled" ${rule.enabled ? 'checked' : ''}> Ativar agendamento de relatórios para este líder</label><label class="check-inline"><input type="checkbox" data-field="includeLeader" ${rule.includeLeader ? 'checked' : ''}> Incluir o próprio líder no relatório</label><label class="check-inline"><input type="checkbox" data-field="includeDetails" ${rule.includeDetails ? 'checked' : ''}> Incluir detalhes e motivos das justificativas</label><div class="leader-team-head"><strong>Colaboradores da equipe</strong><small>Selecione quem responde a esta liderança.</small></div><label class="leader-search">Pesquisar nome ou unidade<input class="leader-query" type="search" placeholder="Filtrar colaboradores"></label><div class="leader-members"></div>${rule.employeeIds.some(id => !byId(id)) ? '<p class="leader-feedback-error">A equipe contém colaboradores que não estão mais ativos. Revise antes de enviar.</p><button class="btn small" type="button" data-clear-inactive>Remover inativos da equipe</button>' : ''}<div class="leader-remove"><button type="button" class="btn small danger" data-remove>Remover liderança</button></div></div></details></article>`;
  }).join('') : '<p class="empty">Nenhuma liderança configurada. Adicione um líder para organizar a equipe.</p>';
  document.querySelectorAll('.leader-card').forEach(card => {
    const index=Number(card.dataset.index),rule=rules[index],state=stateFor(rule,index);
    if(state)card.querySelector('.leader-query').value=state.query;
    drawMembers(card,rule);
    if(state)card.querySelector('.leader-members').scrollTop=state.top;
    if(state?.focused)[...card.querySelectorAll('[data-member]')].find(el=>el.dataset.member===state.focused)?.focus({preventScroll:true});
  });
  $('#leader-preset-issues').hidden = !presetIssues.length;
  $('#leader-preset-issues').innerHTML = presetIssues.length ? `<strong>Vínculos que precisam de revisão</strong><ul>${presetIssues.map(issue => `<li>${esc(issueText(issue))}</li>`).join('')}</ul>` : '';
  renderMessaging(); renderManualOptions(); if (!preview) manualFeedback(manualProblem()); controls();
}
function date(value) { return String(value || '').split('-').reverse().join('/'); }
function renderHistory(history = []) {
  const labels = { pending: 'Pendente / aguardando nova tentativa', sending: 'Enviando', unknown: 'Envio incerto', accepted: 'Aceito pelo WhatsApp', failed: 'Falha no envio' };
  $('#leader-history').innerHTML = history.length ? history.map((record, index) => `<tr><td>${esc(byId(record.leaderId)?.name || 'Liderança não disponível')}</td><td>${esc(date(record.pointDate || record.from))}${record.to && record.to !== record.from ? ` – ${esc(date(record.to))}` : ''}${record.bankMonth ? `<small>Banco: ${esc(record.bankMonth.split('-').reverse().join('/'))}</small>` : ''}</td><td>${esc(new Date(record.at).toLocaleString('pt-BR', {timeZone: 'America/Sao_Paulo'}))}</td><td>${esc(record.status === 'accepted' ? ({ delivered: 'Entrega confirmada', server_ack: 'Servidor confirmou; entrega pendente', failed: 'WhatsApp informou falha', unknown: 'Aceito; entrega não comprovada' })[record.deliveryPhase] || labels.accepted : labels[record.status] || 'Aguardando confirmação')}${record.error ? `<div class="helper">${esc(record.error)}</div>` : ''}${record.warning ? `<div class="helper">${esc(record.warning)}</div>` : ''}</td><td>${record.status === 'unknown' || record.status === 'accepted' && record.deliveryPhase === 'failed' ? `<button class="btn small" data-release="${index}">Liberar tentativa</button>` : '—'}</td></tr>`).join('') : '<tr><td colspan="5">Nenhum envio registrado.</td></tr>';
  $('#leader-history').onclick = async event => {
    const button = event.target.closest('[data-release]');
    if (!button || !confirm('Você conferiu que o relatório não chegou ao líder? Liberar nova tentativa pode duplicar um envio.')) return;
    const record = history[Number(button.dataset.release)]; button.disabled = true;
    try { await api('POST', {key: record.key, leaderId: record.leaderId, from: record.from, to: record.to, bankMonth: record.bankMonth, requestId: record.requestId, confirmation: 'CONFERIDO'}, '/api/relatorios/liderancas/liberar'); await historyOnly(); }
    catch (error) { feedback(error.message, true); button.disabled = false; }
  };
}
async function historyOnly() { try { const result = await api(); renderHistory(result.history); } catch (error) { feedback(error.message, true); } }
async function load() {
  busy = true; controls();
  try {
    const result = await api(); employees = result.employees || []; rules = result.rules || []; presetIssues = result.presetIssues || [];
    employeeMessaging = {enabled: result.employeeMessaging?.enabled === true, globalRealEnabled: result.employeeMessaging?.globalRealEnabled === true};
    dirty = false; loaded = true; invalidatePreview(); renderHistory(result.history); feedback('Configurações carregadas.');
  } catch (error) { feedback(error.message, true); } finally { busy = false; render(); }
}
$('#leader-list').addEventListener('change', event => {
  const element = event.target, card = element.closest('.leader-card'); if (!card || busy || manualBusy) return;
  const rule = rules[Number(card.dataset.index)];
  if (element.dataset.member) {
    if (element.checked) {
      if (!transferMember(rule, element.dataset.member)) { render(); return; }
      rule.employeeIds = [...new Set([...rule.employeeIds, element.dataset.member])];
    }
    else rule.employeeIds = rule.employeeIds.filter(id => id !== element.dataset.member);
    mark(); render(); return;
  }
  const field = element.dataset.field; if (!field) return;
  const value = element.type === 'checkbox' ? element.checked : ['weekday', 'dayOfMonth'].includes(field) ? Number(element.value) : element.value;
  if (field === 'includeDetails' && value && !confirm('Autorizar o envio dos motivos e textos de justificativa ao líder selecionado?')) { element.checked = false; return; }
  if (field === 'includeLeader' && value && !transferMember(rule, rule.leaderId)) { render(); return; }
  if(field==='leaderId')card.dataset.leader=value;
  rule[field] = value;
  if (field === 'leaderId') { rule.phone = byId(value)?.phones?.[0] || ''; rule.employeeIds = rule.employeeIds.filter(id => id !== value); rule.enabled = false; rule.includeDetails = false; rule.includeLeader = false; }
  mark(); render();
});
$('#leader-list').addEventListener('input', event => { if (event.target.matches('.leader-query')) { const card = event.target.closest('.leader-card'); drawMembers(card, rules[Number(card.dataset.index)]); controls(); } });
$('#leader-list').addEventListener('click', event => {
  const card = event.target.closest('.leader-card'); if (!card || busy || manualBusy) return;
  const index = Number(card.dataset.index);
  if (event.target.closest('[data-manual]')) { $('#manual-leader').value = rules[index].leaderId; manualChanged(); $('#manual-title').scrollIntoView({behavior: 'smooth', block: 'center'}); }
  else if (event.target.closest('[data-remove]')) { if (!confirm('Remover a configuração desta liderança? O histórico de envios será preservado.')) return; rules.splice(index, 1); mark(); render(); }
  else if (event.target.closest('[data-clear-inactive]')) { rules[index].employeeIds = rules[index].employeeIds.filter(id => byId(id)); mark(); render(); }
});
$('#new-leader').onclick = () => { if (busy || manualBusy || !loaded) return; rules.push({leaderId: '', phone: '', employeeIds: [], includeLeader: false, enabled: false, frequency: 'daily', dailyReference: 'previous_day', weekday: 1, dayOfMonth: 1, sendAt: '09:00', includeDetails: false}); mark(); render(); const card = $('#leader-list').lastElementChild; card.querySelector('details').open = true; card.scrollIntoView({behavior: 'smooth', block: 'center'}); };
$('#leader-save').onclick = async () => {
  if (busy || manualBusy || !dirty) return; busy = true; controls();
  const button=$('#leader-save'),label=button.textContent;
  button.textContent='Salvando…'; feedback('Salvando configurações…');
  try { const result = await api('PATCH', {rules}); rules = result.rules; dirty = false; invalidatePreview(); feedback('Configurações salvas. Confira a prévia antes de enviar.'); }
  catch (error) { feedback(error.message, true); } finally { busy = false; button.textContent=label; render(); }
};
$('#employee-messaging-enabled').onchange = async () => {
  if (employeeBusy || !loaded) return;
  const enabled = $('#employee-messaging-enabled').checked;
  if (enabled && !confirm('Ativar mensagens para funcionários? Cobranças, lembretes e respostas automáticas poderão ser enviados. Mensagens antigas canceladas não serão reenviadas automaticamente.')) { renderMessaging(); return; }
  employeeBusy = true; controls(); $('#employee-messaging-feedback').textContent = 'Salvando…';
  try { employeeMessaging = await api('PATCH', {enabled, ...(enabled ? {confirmation: 'ATIVAR'} : {})}, '/api/funcionarios/envios'); $('#employee-messaging-feedback').textContent = enabled ? 'Mensagens ativadas. Os relatórios de liderança mantêm sua própria configuração.' : 'Mensagens desativadas. Os relatórios de liderança mantêm sua própria configuração.'; }
  catch (error) { $('#employee-messaging-feedback').textContent = error.message; }
  finally { employeeBusy = false; renderMessaging(); controls(); }
};
function manualChanged() { invalidatePreview(); manualFeedback(manualProblem()); controls(); }
for (const id of ['#manual-leader', '#manual-date', '#manual-month']) $(id).addEventListener('change', manualChanged);
$('#manual-preview').onclick = async () => {
  if (busy || manualBusy || manualProblem()) { manualFeedback(manualProblem(), true); return; }
  const value = selected(), key = selectionKey(); manualBusy = true; invalidatePreview(); controls(); manualFeedback('Preparando prévia…');
  try {
    const result = await api('GET', undefined, `/api/relatorios/liderancas/previa?${new URLSearchParams({leaderId: value.leaderId, data: value.date, mes: value.month})}`);
    if (key !== selectionKey() || dirty) return;
    preview = result; previewKey = key;
    const issues = result.issues || [], members = result.employees || [], parts = result.parts || [];
    $('#manual-result').innerHTML = `<div class="manual-preview-heading"><div><span class="section-kicker">DESTINATÁRIO</span><h3>${esc(result.leaderName)}</h3><p>${esc(selectedRule()?.phone || 'Telefone pendente')}</p></div><div><span>Ponto: <strong>${esc(date(result.pointDate || value.date))}</strong></span><span>Banco: <strong>${esc((result.bankMonth || value.month).split('-').reverse().join('/'))}</strong></span></div></div><div class="manual-preview-columns"><div><h4>Equipe · ${members.length}</h4><ul class="manual-preview-team">${members.length ? members.map(member => `<li>${esc(member.name)}<small>${esc(member.unit || 'Sem unidade')}</small></li>`).join('') : '<li>Nenhum colaborador disponível.</li>'}</ul></div><div><h4>Arquivos previstos · ${parts.length}</h4><ul class="manual-preview-files">${parts.length ? parts.map(part => `<li><span class="file-kind">${esc(/png|image/i.test(part.kind || '') ? 'PNG' : /xlsx|excel/i.test((part.kind || '') + (part.name || '')) ? 'EXCEL' : 'ARQUIVO')}</span>${esc(part.name)}</li>`).join('') : '<li>Nenhum arquivo disponível.</li>'}</ul></div></div>${issues.length ? `<div class="leader-issues"><strong>Revise antes de enviar</strong><ul>${issues.map(issue => `<li>${esc(issueText(issue))}</li>`).join('')}</ul></div>` : ''}`;
    manualFeedback(issues.length ? 'Há pendências na equipe ou no destinatário. Corrija antes de enviar.' : !employeeMessaging.globalRealEnabled ? 'Envios reais estão desativados no sistema. A prévia pode ser conferida.' : 'Confira o destinatário, a equipe e os arquivos.');
  } catch (error) { manualFeedback(error.message, true); }
  finally { manualBusy = false; controls(); }
};
function requestId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16)); bytes[6] = bytes[6] & 15 | 64; bytes[8] = bytes[8] & 63 | 128;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
$('#manual-send').onclick = async () => {
  if (busy || manualBusy || manualProblem() || !employeeMessaging.globalRealEnabled || !preview || previewKey !== selectionKey() || preview.issues?.length) return;
  const value = selected(), key = selectionKey(); let request = requests.get(key);
  if (!confirm(request?.accepted ? 'Este pacote já foi aceito pelo WhatsApp. Enviar uma nova cópia ao mesmo líder pode duplicar o relatório. Confirmar reenvio?' : `Enviar ponto de ${date(value.date)} e banco de ${value.month.split('-').reverse().join('/')} para ${preview.leaderName}, WhatsApp ${selectedRule().phone}?`)) return;
  try { if (!request || request.accepted) { request = {requestId: requestId(), accepted: false}; requests.set(key, request); } }
  catch { manualFeedback('Não foi possível preparar o envio com segurança. Atualize a página e tente novamente.', true); return; }
  manualBusy = true; controls(); manualFeedback('Enviando o pacote. Aguarde a confirmação…');
  try {
    const result = await api('POST', {...value, requestId: request.requestId}, '/api/relatorios/liderancas/enviar');
    request.accepted = result.sent === true || result.alreadySent === true;
    manualFeedback(request.accepted ? (result.warning ? 'Excel aceitos pelo WhatsApp. '+result.warning : 'Aceito pelo WhatsApp. A entrega deve ser acompanhada no histórico.') : result.reason || 'O pacote não foi concluído. Confira o histórico antes de tentar novamente.', !request.accepted);
    await historyOnly();
  } catch (error) { manualFeedback(`${error.message} Uma nova tentativa retomará o mesmo envio.`, true); }
  finally { manualBusy = false; controls(); }
};
$('#leader-reload').onclick = () => { if (!busy && !manualBusy && (!dirty || confirm('Descartar alterações não salvas?'))) load(); };
$('#leader-history-refresh').onclick = historyOnly;
window.addEventListener('beforeunload', event => { if (dirty || manualBusy) { event.preventDefault(); event.returnValue = ''; } });
const defaults = brasiliaDefaults(); $('#manual-date').value = defaults.date; $('#manual-month').value = defaults.month;
load();
