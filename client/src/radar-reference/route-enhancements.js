let app;
let routeSuggestions = [];
let candidateSearchResults = [];
let segmentData = { taxonomy: [], mappings: [] };
let searchTimer;
let searchRequest = 0;
let activeRouteId = null;
let savedRoutes = [];
let agendaRows = [];
const MAX_VISIT_PHOTO_BYTES = 5 * 1024 * 1024;

const $ = (selector, root = document) => root.querySelector(selector);
const escapeHtml = (value = '') => String(value).replace(/[&<>'"]/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
}[char]));
const validPoint = (item) => item?.latitude != null && item.latitude !== ''
  && item?.longitude != null && item.longitude !== ''
  && Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude));
const stateName = (prefix) => $(`#${prefix}State`).value.trim().toUpperCase();

function installVisitCaptureFields() {
  const form = $('#visitForm');
  if (!form || form.dataset.captureFieldsInstalled) return;
  const footer = $('.modal-footer', form);
  if (!footer) return;
  const submitButton = $('button.primary-button', form);
  if (submitButton && !submitButton.hasAttribute('type')) submitButton.type = 'submit';
  footer.insertAdjacentHTML('beforebegin', `<div class="form-grid visit-capture-fields">
    <div class="form-field full">
      <label>Localização do celular (opcional)</label>
      <div class="visit-location-controls">
        <button class="secondary-button" type="button" data-visit-action="capture-location">Capturar minha localização</button>
        <small id="visitLocationStatus" aria-live="polite">A localização só é capturada quando você tocar no botão.</small>
      </div>
      <input type="hidden" name="latitude">
      <input type="hidden" name="longitude">
      <input type="hidden" name="locationAccuracy">
    </div>
    <div class="form-field full">
      <label for="visitPhotoInput">Foto da visita (opcional)</label>
      <input id="visitPhotoInput" name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment">
      <small id="visitPhotoStatus" aria-live="polite">JPG, PNG ou WebP, até 5 MB.</small>
    </div>
  </div>`);
  form.dataset.captureFieldsInstalled = 'true';
}

function captureVisitLocation(button) {
  const form = $('#visitForm');
  const status = $('#visitLocationStatus');
  if (!form || !status) return;
  if (!window.isSecureContext || !navigator.geolocation) {
    status.textContent = 'A localização exige HTTPS e suporte à geolocalização neste dispositivo.';
    return;
  }
  button.disabled = true;
  status.textContent = 'Obtendo localização…';
  navigator.geolocation.getCurrentPosition((position) => {
    form.elements.latitude.value = String(position.coords.latitude);
    form.elements.longitude.value = String(position.coords.longitude);
    form.elements.locationAccuracy.value = String(position.coords.accuracy);
    status.textContent = `Localização capturada (precisão aproximada de ${Math.round(position.coords.accuracy)} m).`;
    button.disabled = false;
  }, (error) => {
    status.textContent = error.code === error.PERMISSION_DENIED
      ? 'Permissão negada. Você ainda pode registrar a visita sem localização.'
      : error.code === error.TIMEOUT
        ? 'Tempo esgotado ao obter a localização. Tente novamente ou continue sem ela.'
        : 'Não foi possível obter a localização. Você ainda pode registrar a visita sem ela.';
    button.disabled = false;
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}

function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) return reject(new Error('A confirmação de chegada exige HTTPS e geolocalização.'));
    navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('Não foi possível obter a localização para confirmar a chegada.')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

function routeBuilderMarkup() {
  const today = new Date();
  const localDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return `<article id="routeBuilder" class="panel route-builder">
    <div class="panel-header"><div><span class="eyebrow">TRAJETO E PARADAS</span><h2>Defina saída e destino</h2></div></div>
    <p class="route-builder-help">Informe cidade e UF. As coordenadas usam o centro do município e servem para estimar proximidade, não o caminho real das ruas.</p>
    <div class="route-endpoints">
      <label>Ponto de saída (A)<input id="routeOriginCity" autocomplete="address-level2" placeholder="Ex.: Campinas" required></label>
      <label>UF<input id="routeOriginState" maxlength="2" placeholder="SP" required></label>
      <label>Ponto final (B)<input id="routeDestinationCity" autocomplete="address-level2" placeholder="Ex.: Jundiaí" required></label>
      <label>UF<input id="routeDestinationState" maxlength="2" placeholder="SP" required></label>
    </div>
    <div class="route-builder-controls route-schedule-controls">
      <label>Nome da rota<input id="routeName" value="Rota ${localDate}"></label>
      <label>Data<input id="routeDate" type="date" value="${localDate}"></label>
      <label>Vendedor<input id="routeSellerName" placeholder="Vendedor externo"></label>
      <label>Saída<input id="routeStartTime" type="time" value="08:00"></label>
      <label>Minutos por visita<input id="routeVisitDuration" type="number" min="10" max="240" value="30"></label>
      <label>Faixa do trajeto (km)<input id="routeCorridorKm" type="number" min="1" max="50" value="15"></label>
      <label>Máximo de sugestões<input id="routeMaxStops" type="number" min="1" max="50" value="20"></label>
      <button class="primary-button" type="button" data-route-action="suggest">Sugerir paradas no trajeto</button>
    </div>
    <div class="route-filter-controls">
      <fieldset><legend>Situação comercial</legend>
        <label><input type="checkbox" name="routeStatus" value="active" checked> Ativo</label>
        <label><input type="checkbox" name="routeStatus" value="inactive" checked> Inativo</label>
        <label><input type="checkbox" name="routeStatus" value="prospect" checked> Prospect CNAE/CNPJ</label>
      </fieldset>
      <label>Segmentação<select id="routeSegmentFilter"><option value="">Todas</option></select></label>
      <label>Produto comprado<input id="routeProductFilter" list="routeProductOptions" placeholder="Código ou descrição"><datalist id="routeProductOptions"></datalist></label>
      <label>Nível de faturamento<select id="routeRevenueFilter"><option value="">Todos</option><option value="0:5000">Até R$ 5 mil</option><option value="5000:20000">R$ 5 mil a R$ 20 mil</option><option value="20000:100000">R$ 20 mil a R$ 100 mil</option><option value="100000:">Acima de R$ 100 mil</option></select></label>
      <label>CNAE do prospect<input id="routeCnaeFilter" inputmode="numeric" placeholder="Ex.: 2511000"></label>
    </div>
    <div id="routeSuggestionStatus" class="route-builder-help" aria-live="polite"></div>
    <div id="routeSuggestions" class="route-suggestions"></div>
    <div class="route-candidate-search">
      <label for="routeCandidateSearch">Adicionar cliente ou prospect manualmente</label>
      <input id="routeCandidateSearch" autocomplete="off" placeholder="Pesquise por empresa, cidade ou CNPJ">
      <div id="routeCandidateResults" class="route-suggestions"></div>
    </div>
    <div class="route-builder-footer">
      <button class="secondary-button" type="button" data-route-manage="new">Nova rota</button>
      <button class="secondary-button" type="button" data-route-action="optimize">Reordenar por proximidade</button>
      <button class="primary-button" type="button" data-route-action="save" id="saveRouteButton">Salvar rota</button>
    </div>
  </article>`;
}

function savedRoutesMarkup() {
  return `<article id="savedRoutesPanel" class="panel saved-routes-panel">
    <div class="panel-header"><div><span class="eyebrow">ROTAS SALVAS</span><h2>Agenda e execução</h2></div><button class="text-button" type="button" data-route-manage="refresh">Atualizar</button></div>
    <div id="savedRoutesList" class="saved-routes-list"><p class="route-builder-help">Carregando rotas...</p></div>
  </article>`;
}

const routeStatusLabel = (status) => ({ draft: 'Rascunho', ready: 'Pronta', in_progress: 'Em andamento', completed: 'Concluída', cancelled: 'Cancelada' }[status] || status);

function renderSavedRoutes() {
  const target = $('#savedRoutesList');
  if (!target) return;
  target.innerHTML = savedRoutes.length ? savedRoutes.map((route) => {
    const nextAction = route.status === 'draft' ? 'ready' : route.status === 'ready' ? 'in_progress' : route.status === 'in_progress' ? 'completed' : null;
    return `<article class="saved-route ${escapeHtml(route.status)}">
      <div><span class="route-status">${escapeHtml(routeStatusLabel(route.status))}</span><strong>${escapeHtml(route.name)}</strong><small>${new Date(`${String(route.route_date).slice(0,10)}T12:00:00`).toLocaleDateString('pt-BR')} às ${escapeHtml(String(route.start_time || '').slice(0,5))} · ${escapeHtml(route.seller_name || 'Sem vendedor')}</small></div>
      <div class="saved-route-progress"><strong>${Number(route.visited_count || 0)}/${Number(route.stop_count || 0)}</strong><small>visitas</small></div>
      <div class="saved-route-actions">
        ${['draft','ready'].includes(route.status) ? `<button class="secondary-button" data-route-manage="edit" data-route-id="${route.id}">Editar</button>` : ''}
        ${nextAction ? `<button class="primary-button" data-route-manage="status" data-route-status="${nextAction}" data-route-id="${route.id}">${escapeHtml(routeStatusLabel(nextAction))}</button>` : ''}
        <button class="secondary-button" data-route-manage="share" data-route-id="${route.id}">Compartilhar</button>
        <button class="secondary-button" data-route-manage="duplicate" data-route-id="${route.id}">Duplicar</button>
        ${!['completed','cancelled'].includes(route.status) ? `<button class="secondary-button danger" data-route-manage="cancel" data-route-id="${route.id}">Cancelar</button>` : ''}
      </div>
    </article>`;
  }).join('') : '<div class="empty-state" style="display:block"><h3>Nenhuma rota salva</h3><p>Monte a primeira rota usando os clientes do CRM.</p></div>';
}

async function loadSavedRoutes() {
  try { savedRoutes = await app.api('/api/routes'); renderSavedRoutes(); } catch (error) { app.showToast(error.message); }
}

function agendaMarkup() {
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
  return `<article id="visitAgendaPanel" class="panel visit-agenda-panel">
    <div class="panel-header"><div><span class="eyebrow">AGENDA EXTERNA</span><h2>Visitas planejadas</h2></div></div>
    <div class="agenda-filters"><select id="agendaPeriod"><option value="day">Dia</option><option value="week">Semana</option><option value="month">Mês</option></select><input id="agendaDate" type="date" value="${date}"><input id="agendaSeller" placeholder="Filtrar vendedor"><select id="agendaRegion"><option value="">Todas as regiões</option></select><button class="secondary-button" type="button" data-agenda-action="load">Atualizar agenda</button></div>
    <div id="agendaRows" class="agenda-rows"><p class="route-builder-help">Carregando agenda...</p></div>
  </article>`;
}

function renderAgenda() {
  const target = $('#agendaRows');
  if (!target) return;
  target.innerHTML = agendaRows.length ? agendaRows.map((item) => {
    const scheduled = new Date(item.appointment_at);
    return `<article class="agenda-item ${item.visit_id ? 'done' : item.arrived_at ? 'arrived' : ''}">
      <time><strong>${scheduled.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})}</strong><span>${scheduled.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</span></time>
      <div><strong>${escapeHtml(item.company_name)}</strong><small>${escapeHtml([item.address,item.city,item.state].filter(Boolean).join(' · '))}</small><span>${escapeHtml(item.route_name)} · ${escapeHtml(item.seller_name||'Sem vendedor')} · ${escapeHtml(item.region_name||'Sem região')}</span></div>
      <div class="agenda-item-status">${item.visit_id ? `<b>Relatório: ${escapeHtml(item.result)}</b>` : item.arrived_at ? '<b>Chegada confirmada</b>' : '<b>Planejada</b>'}<small>${item.next_action ? `Próxima: ${escapeHtml(item.next_action)}` : `${item.planned_duration_minutes} min`}</small></div>
      <div class="agenda-item-actions">${!item.visit_id ? `<button class="secondary-button" data-agenda-action="message" data-message-kind="confirmation" data-stop-id="${item.route_stop_id}">Confirmar visita</button><button class="secondary-button" data-agenda-action="message" data-message-kind="reminder" data-stop-id="${item.route_stop_id}">Lembrete</button><button class="secondary-button" data-agenda-action="message" data-message-kind="location" data-stop-id="${item.route_stop_id}">Local</button>` : ''}${!item.arrived_at && !item.visit_id ? `<button class="secondary-button" data-agenda-action="arrival" data-stop-id="${item.route_stop_id}">Confirmar chegada</button>` : ''}${!item.visit_id ? `<button class="primary-button" data-agenda-action="report" data-stop-id="${item.route_stop_id}">Registrar resultado</button>` : ''}</div>
    </article>`;
  }).join('') : '<div class="empty-state" style="display:block"><h3>Nenhuma visita no período</h3><p>As paradas das rotas prontas aparecem aqui.</p></div>';
}

async function loadAgenda() {
  const regionSelect = $('#agendaRegion');
  if (regionSelect && regionSelect.options.length === 1 && app.state.regions.length) regionSelect.insertAdjacentHTML('beforeend', app.state.regions.map((region) => `<option value="${region.id}">${escapeHtml(region.name)}</option>`).join(''));
  const params = new URLSearchParams({ period: $('#agendaPeriod')?.value || 'day', date: $('#agendaDate')?.value || new Date().toISOString().slice(0,10) });
  const seller = $('#agendaSeller')?.value.trim(), regionId = $('#agendaRegion')?.value;
  if (seller) params.set('seller', seller); if (regionId) params.set('regionId', regionId);
  try { agendaRows = await app.api(`/api/agenda?${params}`); renderAgenda(); } catch (error) { app.showToast(error.message); }
}

function mount() {
  if (!app || $('#routeBuilder')) return;
  const regionExplorer = $('#routesView .region-explorer');
  if (!regionExplorer) return;
  regionExplorer.insertAdjacentHTML('afterend', routeBuilderMarkup());
  $('#routeBuilder').insertAdjacentHTML('afterend', savedRoutesMarkup());
  const visitStats = $('#visitsView .visit-stats');
  if (visitStats && !$('#visitAgendaPanel')) visitStats.insertAdjacentHTML('beforebegin', agendaMarkup());
  const section = $('.nav-section');
  if (section) section.insertAdjacentHTML('beforeend', '<button class="nav-item" data-feature-action="open-segments"><svg><use href="#icon-sliders"></use></svg><span>Segmentos e CNAEs</span></button>');
  const overviewGrid = $('#overviewView .overview-grid');
  if (overviewGrid && !$('#mapCustomerFilters')) overviewGrid.insertAdjacentHTML('beforebegin', `<article id="mapCustomerFilters" class="panel map-customer-filters">
    <div><span class="eyebrow">CARTEIRA NO MAPA</span><strong id="mapFilterResult">Carregando clientes...</strong></div>
    <label>Canal<select id="mapChannelFilter"><option value="">Todos</option><option value="retail">Varejo</option><option value="wholesale">Atacado</option></select></label>
    <label>Situação<select id="mapPortfolioFilter"><option value="">Todos</option><option value="active">Ativos</option><option value="inactive">Inativos</option><option value="prospect">Prospects</option><option value="unknown">Sem classificação</option></select></label>
    <label>Cidade<input id="mapCityFilter" placeholder="Ex.: Pouso Alegre"></label>
    <label>Vendedor<input id="mapSellerFilter" placeholder="Nome do vendedor"></label>
    <button class="secondary-button" type="button" data-feature-action="apply-map-filters">Aplicar filtros</button>
    <button class="secondary-button" type="button" data-feature-action="geocode-addresses">Aprimorar pontos por CEP</button>
    <small id="geocodingStatus" class="map-geocoding-status">Consultando precisão dos pontos...</small>
  </article>`);
  restoreEndpoints();
  loadRouteFilterOptions();
  loadGeocodingStatus();
  loadSavedRoutes();
  loadAgenda();
}

async function loadRouteFilterOptions() {
  try {
    const options = await app.api('/api/routes/filter-options');
    const segment = $('#routeSegmentFilter');
    const products = $('#routeProductOptions');
    if (segment) segment.insertAdjacentHTML('beforeend', (options.segments || []).map(item => `<option value="${escapeHtml(item.segment)}">${escapeHtml(item.segment)} (${Number(item.amount).toLocaleString('pt-BR')})</option>`).join(''));
    if (products) products.innerHTML = (options.products || []).map(item => `<option value="${escapeHtml(item.product)}">${Number(item.amount).toLocaleString('pt-BR')} registros</option>`).join('');
  } catch (error) {
    const status = $('#routeSuggestionStatus');
    if (status) status.textContent = `Filtros indisponíveis: ${error.message}`;
  }
}

async function loadGeocodingStatus() {
  const target = $('#geocodingStatus');
  if (!target || !app) return;
  try {
    const status = await app.api('/api/geocoding/status');
    target.textContent = `${Number(status.rooftop || 0).toLocaleString('pt-BR')} no endereço exato · ${Number(status.address || 0).toLocaleString('pt-BR')} no endereço/rua · ${Number(status.postal_code || 0).toLocaleString('pt-BR')} por CEP · ${Number(status.municipality_center || 0).toLocaleString('pt-BR')} no centro do município · ${Number(status.address_pending || status.pending || 0).toLocaleString('pt-BR')} aguardando endereço`;
  } catch (error) {
    target.textContent = `Precisão indisponível: ${error.message}`;
  }
}

function endpointFromInputs(prefix) {
  const city = $(`#${prefix}City`).value.trim();
  const stateCode = stateName(prefix);
  if (!city || !/^[A-Z]{2}$/.test(stateCode)) throw new Error(`Informe cidade e UF válidas para o ponto ${prefix === 'routeOrigin' ? 'A' : 'B'}.`);
  return { name: city, city, state: stateCode };
}

function saveEndpoints() {
  localStorage.setItem('radar-route-endpoints', JSON.stringify({
    origin: app.state.routeOrigin,
    destination: app.state.routeDestination,
  }));
}

function restoreEndpoints() {
  try {
    const saved = JSON.parse(localStorage.getItem('radar-route-endpoints') || '{}');
    app.state.routeOrigin = saved.origin || null;
    app.state.routeDestination = saved.destination || null;
    if (saved.origin) {
      $('#routeOriginCity').value = saved.origin.city || '';
      $('#routeOriginState').value = saved.origin.state || '';
    }
    if (saved.destination) {
      $('#routeDestinationCity').value = saved.destination.city || '';
      $('#routeDestinationState').value = saved.destination.state || '';
    }
  } catch (error) {
    console.error('Não foi possível restaurar os pontos da rota:', error);
    localStorage.removeItem('radar-route-endpoints');
  }
}

function routeStop(candidate) {
  return {
    ...candidate,
    id: candidate.id || `${candidate.kind}-${candidate.entityId}`,
    name: candidate.name || candidate.companyName,
    companyName: candidate.companyName || candidate.name,
    cityName: candidate.city || '',
    latitude: candidate.latitude == null ? null : Number(candidate.latitude),
    longitude: candidate.longitude == null ? null : Number(candidate.longitude),
    locationAccuracy: candidate.locationAccuracy || candidate.location_accuracy || (candidate.customerId ? 'municipality_center' : null),
  };
}

function hasStop(candidate) {
  return app.state.routeStops.some((stop) =>
    (candidate.customerId && stop.customerId === candidate.customerId)
    || (candidate.prospectId && stop.prospectId === candidate.prospectId));
}

function addCandidate(candidate) {
  if (hasStop(candidate)) return;
  if (app.state.routeStops.length >= 50) {
    app.showToast('Uma rota pode ter no máximo 50 paradas.');
    return;
  }
  app.state.routeStops.push(routeStop(candidate));
  app.renderRoute();
  renderSuggestions();
  renderCandidateSearchResults();
}

function renderCandidate(candidate, index, alreadyAdded) {
  const kindLabel = candidate.kind === 'prospect'
    ? 'PROSPECT / NOVO CLIENTE'
    : candidate.portfolioStatus === 'inactive' ? 'CLIENTE INATIVO' : 'CLIENTE';
  return `<article class="route-suggestion">
    <div><strong>${index == null ? '' : `${index + 1}. `}${escapeHtml(candidate.name)}</strong>
      <p>${escapeHtml([candidate.address, candidate.city, candidate.state].filter(Boolean).join(' · ') || 'Endereço não informado')}</p>
      <small>${escapeHtml([candidate.macroSegment, candidate.microSegment].filter(Boolean).join(' · ') || 'Segmento não classificado')} · ${kindLabel}</small>
      ${candidate.primaryCnae ? `<small>CNAE ${escapeHtml(candidate.primaryCnae)}${candidate.cnaeDescription ? ` · ${escapeHtml(candidate.cnaeDescription)}` : ''}</small>` : ''}
      ${candidate.historicalRevenue == null ? '' : `<small>Faturamento histórico: ${Number(candidate.historicalRevenue).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}${candidate.products?.length ? ` · Produtos: ${escapeHtml(candidate.products.slice(0,3).join(', '))}` : ''}</small>`}
      ${candidate.distanceFromRouteKm == null ? '' : `<small> ${candidate.distanceFromRouteKm} km do eixo</small>`}
    </div>
    <button class="secondary-button" type="button" data-route-action="add-candidate" data-candidate-id="${escapeHtml(candidate.id)}" ${alreadyAdded ? 'disabled' : ''}>${alreadyAdded ? 'Adicionado' : 'Adicionar à rota'}</button>
  </article>`;
}

function renderSuggestions() {
  const container = $('#routeSuggestions');
  if (!container) return;
  const selected = routeSuggestions.filter(hasStop).length;
  $('#routeSuggestionStatus').textContent = routeSuggestions.length
    ? `${selected} de ${routeSuggestions.length} sugestões estão na rota. Prospects aparecem antes de clientes inativos.`
    : 'As sugestões são calculadas por distância geográfica aproximada ao segmento A–B.';
  container.innerHTML = routeSuggestions.map((candidate, index) =>
    renderCandidate(candidate, index, hasStop(candidate))).join('');
}

async function suggestStops(button) {
  const origin = endpointFromInputs('routeOrigin');
  const destination = endpointFromInputs('routeDestination');
  const corridorKm = Number($('#routeCorridorKm').value);
  const maxStops = Number($('#routeMaxStops').value);
  const statuses = [...document.querySelectorAll('input[name="routeStatus"]:checked')].map(input => input.value);
  if (!statuses.length) throw new Error('Selecione ao menos uma situação comercial.');
  const revenue = ($('#routeRevenueFilter')?.value || '').split(':');
  const minRevenue = revenue[0] === '' ? null : Number(revenue[0]);
  const maxRevenue = revenue[1] === '' || revenue[1] == null ? null : Number(revenue[1]);
  const filters = {
    statuses,
    segment: $('#routeSegmentFilter')?.value || '',
    product: $('#routeProductFilter')?.value.trim() || '',
    cnae: $('#routeCnaeFilter')?.value.trim() || '',
    minRevenue,
    maxRevenue,
  };
  button.disabled = true;
  try {
    const result = await app.api('/api/routes/suggestions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin, destination, corridorKm, maxStops, ...filters }),
    });
    app.state.routeOrigin = result.origin;
    app.state.routeDestination = result.destination;
    saveEndpoints();
    routeSuggestions = result.suggestions.map(routeStop);
    const merged = new Map(app.state.routeStops.map((stop) => [stop.id, stop]));
    for (const candidate of routeSuggestions) {
      if (merged.size >= 50) break;
      if (!hasStop(candidate)) merged.set(candidate.id, candidate);
    }
    app.state.routeStops = [...merged.values()];
    app.renderRoute();
    renderSuggestions();
    app.showToast(`${routeSuggestions.length} paradas sugeridas no trajeto.`);
  } catch (error) {
    app.showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

function optimizeStops() {
  const stops = [...app.state.routeStops];
  const located = stops.filter(validPoint);
  const unlocated = stops.filter((stop) => !validPoint(stop));
  if (located.length < 2) {
    app.showToast('São necessárias ao menos duas paradas geolocalizadas.');
    return;
  }
  const origin = validPoint(app.state.routeOrigin) ? app.state.routeOrigin : located.shift();
  const ordered = [];
  let current = origin;
  while (located.length) {
    located.sort((left, right) => {
      const score = (stop) => app.distanceKm(current, stop)
        + (validPoint(app.state.routeDestination) ? app.distanceKm(stop, app.state.routeDestination) * 0.15 : 0);
      const delta = score(left) - score(right);
      return delta || (left.kind === 'prospect' ? -1 : 1);
    });
    current = located.shift();
    ordered.push(current);
  }
  app.state.routeStops = [...ordered, ...unlocated];
  app.renderRoute();
  app.showToast('Paradas reordenadas por proximidade; o trajeto é estimado em linha geográfica.');
}

function wazeUrl(stop) {
  const params = new URLSearchParams({ navigate: 'yes', utm_source: 'radar_comercial' });
  const approximate = ['municipality_center', 'postal_code', 'city'].includes(stop.locationAccuracy);
  if (validPoint(stop) && !approximate) {
    params.set('ll', `${Number(stop.latitude)},${Number(stop.longitude)}`);
  } else {
    const query = [stop.companyName || stop.name, stop.address, stop.postalCode, stop.city || stop.cityName, stop.state]
      .filter(Boolean).join(', ');
    if (!query) throw new Error(`Não há endereço ou coordenadas para ${stop.name || 'esta parada'}.`);
    params.set('q', query);
  }
  return `https://waze.com/ul?${params.toString()}`;
}

function shareRoute() {
  if (!app.state.routeStops.length) {
    app.showToast('Adicione paradas antes de compartilhar.');
    return;
  }
  const lines = [
    `Rota: ${$('#routeName').value.trim() || 'Radar Comercial'}`,
    $('#routeDate').value ? `Data: ${$('#routeDate').value}` : '',
    app.state.routeOrigin ? `Saída: ${app.state.routeOrigin.name}` : '',
    '',
    'Abra cada link do Waze na ordem indicada para seguir para a próxima parada.',
    '',
    ...app.state.routeStops.flatMap((stop, index) => [
      `${index + 1} - ${stop.name}`,
      [stop.address, stop.city || stop.cityName, stop.state].filter(Boolean).join(', '),
      `Waze: ${wazeUrl(stop)}`,
      '',
    ]),
    app.state.routeDestination ? `Chegada: ${app.state.routeDestination.name}` : '',
  ].filter(Boolean);
  window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener');
}

async function saveRoute(button) {
  if (!app.state.routeStops.length) throw new Error('Adicione ao menos uma parada antes de salvar.');
  const origin = endpointFromInputs('routeOrigin');
  const destination = endpointFromInputs('routeDestination');
  const region = app.selectedRegion();
  button.disabled = true;
  try {
    const route = await app.api(activeRouteId ? `/api/routes/${encodeURIComponent(activeRouteId)}` : '/api/routes', {
      method: activeRouteId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: $('#routeName').value.trim() || 'Rota comercial',
        routeDate: $('#routeDate').value,
        sellerName: $('#routeSellerName').value.trim() || undefined,
        startTime: $('#routeStartTime').value || '08:00',
        visitDurationMinutes: Number($('#routeVisitDuration').value || 30),
        regionId: region?.id || null,
        origin,
        destination,
        stops: app.state.routeStops.map((stop) => ({
          prospectId: stop.prospectId || null,
          customerId: stop.customerId || null,
          companyName: stop.companyName || stop.name,
          address: stop.address || null,
          city: stop.city || stop.cityName || null,
          state: stop.state || null,
          latitude: stop.latitude,
          longitude: stop.longitude,
          kind: stop.kind,
        })),
      }),
    });
    const navigation = await app.api(`/api/routes/${encodeURIComponent(route.id)}/navigation`);
    activeRouteId = route.id;
    $('#saveRouteButton').textContent = 'Atualizar rota';
    app.state.routeStops = navigation.stops.map((stop) => routeStop({
      ...stop,
      id: stop.customer_id ? `customer-${stop.customer_id}` : stop.prospect_id || stop.id,
      routeStopId: stop.id,
      customerId: stop.customer_id,
      prospectId: stop.prospect_id,
      name: stop.company_name,
      kind: stop.customer_id ? 'customer' : 'prospect',
    }));
    app.state.routeOrigin = {
      name: navigation.route.origin_name, city: navigation.route.origin_city,
      state: navigation.route.origin_state, latitude: Number(navigation.route.origin_latitude),
      longitude: Number(navigation.route.origin_longitude),
    };
    app.state.routeDestination = {
      name: navigation.route.destination_name, city: navigation.route.destination_city,
      state: navigation.route.destination_state, latitude: Number(navigation.route.destination_latitude),
      longitude: Number(navigation.route.destination_longitude),
    };
    saveEndpoints();
    await app.loadLiveData();
    await loadSavedRoutes();
    app.renderRoute();
    const customerCount = navigation.stops.filter((stop) => stop.customer_id).length;
    app.showToast(customerCount
      ? `Rota salva. ${customerCount} cliente(s) da rota também está(ão) disponível(is) para registrar visita como prospect.`
      : 'Rota salva. Use “Enviar rota para o WhatsApp” para compartilhar.');
  } finally {
    button.disabled = false;
  }
}

async function searchCandidates(term) {
  const requestId = ++searchRequest;
  const results = $('#routeCandidateResults');
  if (term.length < 2) {
    results.innerHTML = '';
    return;
  }
  results.innerHTML = '<p class="route-builder-help">Pesquisando…</p>';
  try {
    const candidates = await app.api(`/api/route-candidates?q=${encodeURIComponent(term)}&limit=15`);
    if (requestId !== searchRequest) return;
    candidateSearchResults = candidates.map(routeStop);
    renderCandidateSearchResults();
  } catch (error) {
    if (requestId === searchRequest) {
      results.innerHTML = `<p class="route-error">${escapeHtml(error.message)}</p>`;
    }
  }
}

function renderCandidateSearchResults() {
  const results = $('#routeCandidateResults');
  if (!results) return;
  const term = $('#routeCandidateSearch').value.trim();
  const matches = candidateSearchResults.filter((candidate) =>
    `${candidate.name} ${candidate.city} ${candidate.cnpj || ''}`.toLowerCase().includes(term.toLowerCase()));
  results.innerHTML = term.length < 2 ? '' : matches.length
    ? matches.map((candidate) => renderCandidate(candidate, null, hasStop(candidate))).join('')
    : '<p class="route-builder-help">Nenhum cliente ou prospect encontrado.</p>';
}

function segmentsModalMarkup(data, enrichmentStatus) {
  const options = data.taxonomy.map((item) =>
    `<option value="${item.micro_segment_id}">${escapeHtml(item.macro_segment)} · ${escapeHtml(item.micro_segment)}</option>`).join('');
  const mappings = data.mappings.length
    ? data.mappings.slice(0, 40).map((item) => `<article class="segment-mapping-row">
        <strong>${escapeHtml(item.cnae_fiscal)}</strong><span>${escapeHtml(item.macro_segment)} · ${escapeHtml(item.micro_segment)}</span>
        <small>${escapeHtml(item.review_status)} · ${escapeHtml(item.source_name)}</small>
      </article>`).join('')
    : '<p class="route-builder-help">Ainda não há CNAEs associados. A planilha de referência não contém CNAEs; o sistema cria associações somente ao reconciliar os nomes de clientes e consultar seus CNPJs, ou após revisão manual.</p>';
  return `<p class="eyebrow">INTELIGÊNCIA DE MERCADO</p><h2 id="modalTitle">Segmentos e CNAEs</h2>
    <p class="lead">A Tabela 1 relaciona clientes aos macro e microssegmentos. A Tabela 2 guarda os CNAEs principal e secundários; o lookalike cruza ambas para atribuir o segmento do cliente espelho.</p>
    <div class="enrichment-status"><strong>Clientes enriquecidos:</strong> ${Number(enrichmentStatus.enriched || 0).toLocaleString('pt-BR')}
      · pendentes ${Number(enrichmentStatus.pending || 0).toLocaleString('pt-BR')}
      · falhas ${Number(enrichmentStatus.failed || 0).toLocaleString('pt-BR')}
      · sem CNPJ válido ${Number(enrichmentStatus.missing_cnpj || 0).toLocaleString('pt-BR')}</div>
    <button class="secondary-button" type="button" data-feature-action="enrich-cnae">Consultar próximo lote de 5 CNPJs</button>
    <button class="secondary-button" type="button" data-feature-action="sync-reference-cnaes">Sincronizar clientes e CNAEs da planilha</button>
    <button class="secondary-button" type="button" data-feature-action="reconcile-segments">Cruzar CNAEs existentes com clientes de referência</button>
    <form id="cnaeSegmentForm" class="segment-mapping-form">
      <label>CNAE fiscal<input name="cnae" inputmode="numeric" pattern="[0-9]{7}" maxlength="7" placeholder="7 dígitos" required></label>
      <label>Microssegmento<select name="microSegmentId" required><option value="">Selecione</option>${options}</select></label>
      <button class="primary-button" type="submit">Aprovar mapeamento</button>
    </form>
    <h3>Mapeamentos de CNAE</h3><div class="segment-mapping-list">${mappings}</div>`;
}

async function openSegments() {
  app.openModal('<p class="eyebrow">INTELIGÊNCIA DE MERCADO</p><h2 id="modalTitle">Segmentos e CNAEs</h2><p class="lead">Carregando taxonomia…</p>', { wide: true });
  try {
    const [data, enrichmentStatus] = await Promise.all([
      app.api('/api/segments'),
      app.api('/api/enrichment/cnae/status'),
    ]);
    segmentData = data;
    app.openModal(segmentsModalMarkup(data, enrichmentStatus), { wide: true });
  } catch (error) {
    app.closeModal();
    app.showToast(error.message);
  }
}

document.addEventListener('radar:ready', () => {
  app = window.radarApp;
  mount();
});
if (window.radarApp) {
  app = window.radarApp;
  mount();
}

document.addEventListener('click', async (event) => {
  const featureAction = event.target.closest('[data-feature-action]')?.dataset.featureAction;
  const routeAction = event.target.closest('[data-route-action]')?.dataset.routeAction;
  const mainAction = event.target.closest('[data-action]')?.dataset.action;
  const visitAction = event.target.closest('[data-visit-action]')?.dataset.visitAction;
  const routeManage = event.target.closest('[data-route-manage]')?.dataset.routeManage;
  const moveStop = event.target.closest('[data-move-stop]');
  const agendaAction = event.target.closest('[data-agenda-action]')?.dataset.agendaAction;
  if (!app) return;
  if (mainAction === 'register-visit') {
    window.setTimeout(installVisitCaptureFields, 0);
    return;
  }
  if (visitAction) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (visitAction === 'capture-location') captureVisitLocation(event.target.closest('button'));
    return;
  }
  if (featureAction || routeAction || routeManage || moveStop || agendaAction || ['share-whatsapp', 'optimize-route', 'add-route-stop'].includes(mainAction)) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  if (agendaAction) {
    if (agendaAction === 'load') return loadAgenda();
    const stopId = event.target.closest('[data-stop-id]')?.dataset.stopId;
    const item = agendaRows.find((row) => row.route_stop_id === stopId);
    if (!item) return app.showToast('Visita não encontrada na agenda atual.');
    if (agendaAction === 'message') {
      const button = event.target.closest('button'); button.disabled = true;
      try {
        const kind = button.dataset.messageKind;
        await app.api(`/api/route-stops/${encodeURIComponent(stopId)}/messages`, { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ kind }) });
        app.showToast(kind === 'reminder' ? 'Lembrete enviado e registrado.' : kind === 'confirmation' ? 'Confirmação enviada e registrada.' : 'Local da visita enviado e registrado.');
      } catch (error) { app.showToast(error.message); } finally { button.disabled = false; }
      return;
    }
    if (agendaAction === 'arrival') {
      const button = event.target.closest('button'); button.disabled = true;
      try {
        const position = await currentPosition();
        await app.api(`/api/route-stops/${encodeURIComponent(stopId)}/arrival`, { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy }) });
        await loadAgenda(); app.showToast('Chegada confirmada com localização.');
      } catch (error) { app.showToast(error.message); } finally { button.disabled = false; }
      return;
    }
    if (agendaAction === 'report') {
      const temporary = { id:`customer-${item.contact_id}`,customerId:item.contact_id,routeStopId:item.route_stop_id,name:item.company_name,companyName:item.company_name,kind:'customer',address:item.address,cityName:item.city,state:item.state };
      const previous = app.state.routeStops;
      if (!previous.some((stop) => stop.routeStopId === item.route_stop_id)) app.state.routeStops = [temporary, ...previous];
      app.openModal(app.visitForm()); installVisitCaptureFields();
      app.state.routeStops = previous;
      const select = $('#visitForm select[name="contactId"]'); if (select) select.value = item.contact_id;
      return;
    }
  }
  if (moveStop) {
    const index = app.state.routeStops.findIndex((stop) => stop.id === moveStop.dataset.stopId);
    const target = moveStop.dataset.moveStop === 'up' ? index - 1 : index + 1;
    if (index >= 0 && target >= 0 && target < app.state.routeStops.length) {
      [app.state.routeStops[index], app.state.routeStops[target]] = [app.state.routeStops[target], app.state.routeStops[index]];
      app.renderRoute();
    }
    return;
  }
  if (featureAction === 'open-segments') return openSegments();
  if (routeManage) {
    const routeId = event.target.closest('[data-route-id]')?.dataset.routeId;
    if (routeManage === 'refresh') return loadSavedRoutes();
    if (routeManage === 'new') {
      activeRouteId = null;
      app.state.routeStops = [];
      app.state.routeOrigin = null;
      app.state.routeDestination = null;
      $('#routeName').value = `Rota ${$('#routeDate').value}`;
      $('#routeSellerName').value = '';
      $('#saveRouteButton').textContent = 'Salvar rota';
      app.renderRoute();
      return;
    }
    const route = savedRoutes.find((item) => item.id === routeId);
    if (!route) return app.showToast('Rota não encontrada na lista atual.');
    if (routeManage === 'edit') {
      try {
        const navigation = await app.api(`/api/routes/${encodeURIComponent(routeId)}/navigation`);
        activeRouteId = routeId;
        $('#routeName').value = navigation.route.name;
        $('#routeDate').value = String(navigation.route.route_date).slice(0, 10);
        $('#routeSellerName').value = navigation.route.seller_name || '';
        $('#routeStartTime').value = String(navigation.route.start_time || '08:00').slice(0, 5);
        $('#routeVisitDuration').value = navigation.route.default_visit_duration_minutes || 30;
        $('#saveRouteButton').textContent = 'Atualizar rota';
        if (navigation.route.region_id && $('#regionSelect')) $('#regionSelect').value = navigation.route.region_id;
        app.state.routeStops = navigation.stops.map((stop) => routeStop({
          ...stop, id: stop.customer_id ? `customer-${stop.customer_id}` : stop.prospect_id || stop.id,
          routeStopId: stop.id, customerId: stop.customer_id, prospectId: stop.prospect_id,
          name: stop.company_name, kind: stop.customer_id ? 'customer' : 'prospect',
        }));
        app.state.routeOrigin = { name: navigation.route.origin_name, city: navigation.route.origin_city, state: navigation.route.origin_state, latitude: Number(navigation.route.origin_latitude), longitude: Number(navigation.route.origin_longitude) };
        app.state.routeDestination = { name: navigation.route.destination_name, city: navigation.route.destination_city, state: navigation.route.destination_state, latitude: Number(navigation.route.destination_latitude), longitude: Number(navigation.route.destination_longitude) };
        $('#routeOriginCity').value = navigation.route.origin_city || '';
        $('#routeOriginState').value = navigation.route.origin_state || '';
        $('#routeDestinationCity').value = navigation.route.destination_city || '';
        $('#routeDestinationState').value = navigation.route.destination_state || '';
        app.renderRoute();
        $('#routeBuilder').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (error) { app.showToast(error.message); }
      return;
    }
    if (routeManage === 'duplicate') {
      const routeDate = window.prompt('Data da cópia (AAAA-MM-DD):', String(route.route_date).slice(0, 10));
      if (!routeDate) return;
      try {
        await app.api(`/api/routes/${encodeURIComponent(routeId)}/duplicate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ routeDate }) });
        await loadSavedRoutes(); app.showToast('Rota duplicada como rascunho.');
      } catch (error) { app.showToast(error.message); }
      return;
    }
    if (routeManage === 'share') {
      const recipient = window.prompt('WhatsApp do destinatário com DDD:');
      if (!recipient) return;
      try {
        await app.api(`/api/routes/${encodeURIComponent(routeId)}/share`, { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ recipient,kind:'summary' }) });
        app.showToast('Resumo da rota enviado e registrado.');
      } catch (error) { app.showToast(error.message); }
      return;
    }
    const status = routeManage === 'cancel' ? 'cancelled' : event.target.closest('[data-route-status]')?.dataset.routeStatus;
    const cancelReason = status === 'cancelled' ? window.prompt('Motivo do cancelamento:') : undefined;
    if (status === 'cancelled' && !cancelReason) return;
    try {
      await app.api(`/api/routes/${encodeURIComponent(routeId)}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, cancelReason }) });
      await loadSavedRoutes(); app.showToast(`Rota atualizada para ${routeStatusLabel(status)}.`);
    } catch (error) { app.showToast(error.message); }
    return;
  }
  if (featureAction === 'apply-map-filters') return app.loadOverviewCustomers();
  if (featureAction === 'geocode-addresses') {
    const button = event.target.closest('button');
    button.disabled = true;
    button.textContent = 'Aprimorando...';
    try {
      const result = await app.api('/api/geocoding/addresses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ limit: 20 }) });
      await Promise.all([app.loadOverviewCustomers(), loadGeocodingStatus()]);
      app.showToast(`${result.updated} pontos atualizados por CEP; ${result.failed} falhas; ${result.remaining} pendentes.`);
    } catch (error) {
      app.showToast(error.message);
    } finally {
      button.disabled = false;
      button.textContent = 'Aprimorar pontos por CEP';
    }
    return;
  }
  if (featureAction === 'enrich-cnae') {
    const button = event.target.closest('button');
    button.disabled = true;
    try {
      const result = await app.api('/api/enrichment/cnae', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 5 }),
      });
      await app.loadLiveData();
      await app.loadOverviewCustomers();
      await openSegments();
      app.showToast(`${result.processed} empresas enriquecidas com CNAEs; ${result.failed} falhas; ${result.remaining} pendentes.`);
    } catch (error) {
      app.showToast(error.message);
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (featureAction === 'sync-reference-cnaes') {
    const button = event.target.closest('button');
    button.disabled = true;
    try {
      const result = await app.api('/api/sync/reference-customers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      await Promise.all([app.loadLiveData(), app.loadOverviewCustomers()]);
      await openSegments();
      app.showToast(`${result.matched} clientes atualizados com CNAEs e segmentos.`);
    } catch (error) { app.showToast(error.message); }
    finally { button.disabled = false; }
    return;
  }
  if (featureAction === 'reconcile-segments') {
    const button = event.target.closest('button');
    button.disabled = true;
    try {
      const result = await app.api('/api/segments/reconcile', { method: 'POST' });
      await Promise.all([app.loadLiveData(), app.loadOverviewCustomers()]);
      await openSegments();
      app.showToast(`${result.mappedCnaes} CNAEs vinculados a partir de ${result.referenceCustomers} clientes já enriquecidos.`);
    } catch (error) {
      app.showToast(error.message);
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (routeAction === 'suggest') return suggestStops(event.target.closest('button'));
  if (routeAction === 'optimize' || mainAction === 'optimize-route') return optimizeStops();
  if (routeAction === 'save') {
    try { await saveRoute(event.target.closest('button')); } catch (error) { app.showToast(error.message); }
    return;
  }
  if (routeAction === 'add-candidate') {
    const id = event.target.closest('button').dataset.candidateId;
    const candidate = [...candidateSearchResults, ...routeSuggestions].find((item) => item.id === id);
    if (candidate) addCandidate(candidate);
    return;
  }
  if (mainAction === 'share-whatsapp') return shareRoute();
  if (mainAction === 'add-route-stop') {
    $('#routeCandidateSearch').focus();
    $('#routeCandidateSearch').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}, true);

document.addEventListener('change', (event) => {
  if (event.target.id !== 'visitPhotoInput') return;
  const file = event.target.files?.[0];
  const status = $('#visitPhotoStatus');
  if (!file) return;
  if (file.size > MAX_VISIT_PHOTO_BYTES) {
    event.target.value = '';
    status.textContent = 'A foto excede o limite de 5 MB. Selecione uma imagem menor.';
    return;
  }
  status.textContent = file.type
    ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB`
    : 'Tipo de arquivo não reconhecido. Selecione JPG, PNG ou WebP.';
}, true);

document.addEventListener('input', (event) => {
  if (!app) return;
  if (event.target.id === 'routeCandidateSearch') {
    clearTimeout(searchTimer);
    const term = event.target.value.trim();
    searchTimer = setTimeout(() => searchCandidates(term), 250);
  } else if (['routeOriginCity', 'routeOriginState'].includes(event.target.id)) {
    app.state.routeOrigin = null;
    saveEndpoints();
    app.renderRouteMap();
  } else if (['routeDestinationCity', 'routeDestinationState'].includes(event.target.id)) {
    app.state.routeDestination = null;
    saveEndpoints();
    app.renderRouteMap();
  }
}, true);

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.id !== 'visitForm') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const button = form.querySelector('button[type="submit"]');
  const values = new FormData(form);
  const contactId = String(values.get('contactId') || '');
  const selected = form.elements.contactId.selectedOptions[0];
  if (!contactId || !selected) {
    app.showToast('Selecione uma empresa válida para registrar a visita.');
    return;
  }
  const saleOutcome = String(values.get('saleOutcome') || 'opportunity');
  const lossReason = String(values.get('lossReason') || '').trim();
  if (saleOutcome === 'lost' && lossReason.length < 5) {
    app.showToast('Explique por que a visita não gerou venda.');
    form.elements.lossReason.focus();
    return;
  }
  const photo = values.get('photo');
  if (photo?.size > MAX_VISIT_PHOTO_BYTES) {
    app.showToast('A foto deve ter no máximo 5 MB.');
    return;
  }
  if (photo?.size && !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) {
    app.showToast('A foto deve estar no formato JPG, PNG ou WebP.');
    return;
  }
  let encodedPhoto = null;
  if (photo?.size) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Não foi possível ler a foto.'));
      reader.readAsDataURL(photo);
    });
    encodedPhoto = { dataBase64: dataUrl.slice(dataUrl.indexOf(',') + 1), mime: photo.type, name: photo.name };
  }
  const numeric = (value) => String(value || '').trim() ? Number(value) : null;
  const selectedResult = saleOutcome === 'sale' ? 'Venda realizada' : saleOutcome === 'lost' ? 'Venda perdida' : String(values.get('result') || 'Contato realizado');
  const submission = {
    contactId,
    routeStopId: selected.dataset.routeStopId || null,
    result: selectedResult,
    saleOutcome,
    lossReason: lossReason || undefined,
    nextAction: String(values.get('next') || '').trim() || undefined,
    nextActionAt: String(values.get('nextActionAt') || '').trim() ? new Date(String(values.get('nextActionAt'))).toISOString() : undefined,
    notes: String(values.get('notes') || '').trim() || undefined,
    latitude: numeric(values.get('latitude')),
    longitude: numeric(values.get('longitude')),
    locationAccuracy: numeric(values.get('locationAccuracy')),
    photo: encodedPhoto,
  };
  button.disabled = true;
  try {
    await app.api('/api/visits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(submission) });
    app.closeModal();
    await app.loadLiveData();
    await Promise.all([loadAgenda(), loadSavedRoutes()]);
    app.setView('visits');
    app.showToast('Visita registrada com sucesso.');
  } catch (error) {
    app.showToast(error.message);
  } finally {
    button.disabled = false;
  }
}, true);

document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'cnaeSegmentForm') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const form = event.target;
  const values = Object.fromEntries(new FormData(form));
  try {
    await app.api(`/api/segments/cnae-mappings/${encodeURIComponent(values.cnae)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ microSegmentId: Number(values.microSegmentId) }),
    });
    app.showToast('Mapeamento de CNAE aprovado.');
    await Promise.all([app.loadLiveData(), app.loadOverviewCustomers(), openSegments()]);
  } catch (error) {
    app.showToast(error.message);
  }
}, true);
