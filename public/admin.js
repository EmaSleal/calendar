const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const RANGE_DATE_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const state = {
  events: [],
  selectedEventId: null,
  creatingNew: false,
};

const els = {
  logoutBtn: document.getElementById('logoutBtn'),
  defaultPasswordWarning: document.getElementById('defaultPasswordWarning'),
  loginSection: document.getElementById('loginSection'),
  loginError: document.getElementById('loginError'),
  loginForm: document.getElementById('loginForm'),
  passwordInput: document.getElementById('passwordInput'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),
  adminDashboard: document.getElementById('adminDashboard'),
  adminEventsCount: document.getElementById('adminEventsCount'),
  newEventBtn: document.getElementById('newEventBtn'),
  adminEventList: document.getElementById('adminEventList'),
  editorHeading: document.getElementById('editorHeading'),
  editorSubheading: document.getElementById('editorSubheading'),
  existingEventLinks: document.getElementById('existingEventLinks'),
  openPublicEventBtn: document.getElementById('openPublicEventBtn'),
  copyEventLinkBtn: document.getElementById('copyEventLinkBtn'),
  configAlert: document.getElementById('configAlert'),
  outOfRangeAlert: document.getElementById('outOfRangeAlert'),
  eventConfigForm: document.getElementById('eventConfigForm'),
  titleInput: document.getElementById('titleInput'),
  descriptionInput: document.getElementById('descriptionInput'),
  startDateInput: document.getElementById('startDateInput'),
  endDateInput: document.getElementById('endDateInput'),
  finalDateInput: document.getElementById('finalDateInput'),
  clearFinalDateBtn: document.getElementById('clearFinalDateBtn'),
  votingOpenInput: document.getElementById('votingOpenInput'),
  activeInput: document.getElementById('activeInput'),
  saveConfigBtn: document.getElementById('saveConfigBtn'),
  cancelNewBtn: document.getElementById('cancelNewBtn'),
  deleteEventBtn: document.getElementById('deleteEventBtn'),
  rankingCard: document.getElementById('rankingCard'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  adminRankingContainer: document.getElementById('adminRankingContainer'),
  participantsCard: document.getElementById('participantsCard'),
  adminParticipantCount: document.getElementById('adminParticipantCount'),
  adminParticipantsContainer: document.getElementById('adminParticipantsContainer'),
  resetVotesBtn: document.getElementById('resetVotesBtn'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('is-visible');
  }, 2400);
}

function capitalizeFirst(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

function parseIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatDate(iso) {
  return capitalizeFirst(SHORT_DATE_FORMATTER.format(parseIsoDate(iso)));
}

function formatShortRange(startIso, endIso) {
  return `${RANGE_DATE_FORMATTER.format(parseIsoDate(startIso))} – ${RANGE_DATE_FORMATTER.format(
    parseIsoDate(endIso)
  )}`;
}

function getTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso, days) {
  const dt = parseIsoDate(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function showConfigAlert(kind, message) {
  if (!message) {
    els.configAlert.className = 'alert hidden';
    els.configAlert.textContent = '';
    return;
  }
  els.configAlert.className = `alert alert-${kind}`;
  els.configAlert.textContent = message;
}

function setAuthenticatedUI(authenticated, usingDefaultPassword) {
  els.defaultPasswordWarning.classList.toggle('hidden', !usingDefaultPassword);
  els.loginSection.classList.toggle('hidden', authenticated);
  els.adminDashboard.classList.toggle('hidden', !authenticated);
  els.logoutBtn.classList.toggle('hidden', !authenticated);
}

function getSelectedEventItem() {
  if (state.creatingNew || !state.selectedEventId) return null;
  return state.events.find((item) => item.event.id === state.selectedEventId) || null;
}

function syncUrlQuery() {
  const url = new URL(window.location.href);
  if (state.creatingNew) {
    url.searchParams.set('new', '1');
    url.searchParams.delete('event');
  } else if (state.selectedEventId) {
    url.searchParams.set('event', state.selectedEventId);
    url.searchParams.delete('new');
  } else {
    url.searchParams.delete('event');
    url.searchParams.delete('new');
  }
  window.history.replaceState({}, '', url);
}

function startNewEventMode() {
  state.creatingNew = true;
  showConfigAlert('', '');
  syncUrlQuery();
  renderAll();
  els.titleInput.focus();
}

function selectEvent(eventId) {
  state.creatingNew = false;
  state.selectedEventId = eventId;
  showConfigAlert('', '');
  syncUrlQuery();
  renderAll();
}

function renderEventList() {
  els.adminEventsCount.textContent = String(state.events.length);
  els.adminEventList.innerHTML = '';

  if (state.events.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Sin eventos todavía. Crea el primero con "+ Nuevo".';
    els.adminEventList.appendChild(empty);
    return;
  }

  for (const item of state.events) {
    const { event, stats } = item;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'admin-event-item';
    if (!state.creatingNew && state.selectedEventId === event.id) {
      btn.classList.add('is-selected');
    }

    const title = document.createElement('div');
    title.className = 'admin-event-item-title';
    title.textContent = event.title;

    const meta = document.createElement('div');
    meta.className = 'admin-event-item-meta';

    const rangeSpan = document.createElement('span');
    rangeSpan.textContent = formatShortRange(event.startDate, event.endDate);

    const statusSpan = document.createElement('span');
    statusSpan.textContent = !event.active
      ? 'Archivado'
      : event.votingOpen
        ? `${stats.activeParticipants} votos`
        : 'Cerrado';

    meta.append(rangeSpan, statusSpan);
    btn.append(title, meta);
    btn.addEventListener('click', () => selectEvent(event.id));
    els.adminEventList.appendChild(btn);
  }
}

function populateFormForNew() {
  const today = getTodayIso();
  const end = addDaysIso(today, 21);

  els.editorHeading.textContent = 'Nuevo evento';
  els.editorSubheading.textContent =
    'Al guardarlo se generará automáticamente su enlace único /evento/[uuid].';
  els.existingEventLinks.classList.add('hidden');
  els.outOfRangeAlert.classList.add('hidden');
  els.saveConfigBtn.textContent = 'Crear evento';
  els.cancelNewBtn.classList.toggle('hidden', state.events.length === 0);
  els.deleteEventBtn.classList.add('hidden');
  els.rankingCard.classList.add('hidden');
  els.participantsCard.classList.add('hidden');

  els.titleInput.value = '';
  els.descriptionInput.value = '';
  els.startDateInput.value = today;
  els.endDateInput.value = end;
  els.finalDateInput.value = '';
  els.finalDateInput.min = today;
  els.finalDateInput.max = end;
  els.votingOpenInput.checked = true;
  els.activeInput.checked = true;
}

function populateFormForExisting(item) {
  const { event, stats } = item;
  const eventPath = `/evento/${event.id}`;

  els.editorHeading.textContent = `Editando: ${event.title}`;
  els.editorSubheading.textContent = `Ruta pública: ${eventPath}`;
  els.existingEventLinks.classList.remove('hidden');
  els.openPublicEventBtn.href = eventPath;
  els.saveConfigBtn.textContent = 'Guardar cambios';
  els.cancelNewBtn.classList.add('hidden');
  els.deleteEventBtn.classList.remove('hidden');
  els.rankingCard.classList.remove('hidden');
  els.participantsCard.classList.remove('hidden');

  els.titleInput.value = event.title;
  els.descriptionInput.value = event.description || '';
  els.startDateInput.value = event.startDate;
  els.endDateInput.value = event.endDate;
  els.finalDateInput.value = event.finalDate || '';
  els.finalDateInput.min = event.startDate;
  els.finalDateInput.max = event.endDate;
  els.votingOpenInput.checked = Boolean(event.votingOpen);
  els.activeInput.checked = Boolean(event.active);

  if (stats.outOfRangeCount > 0) {
    els.outOfRangeAlert.textContent = `Hay ${stats.outOfRangeCount} votos guardados fuera del rango de fechas actual (no se muestran en el ranking).`;
    els.outOfRangeAlert.classList.remove('hidden');
  } else {
    els.outOfRangeAlert.classList.add('hidden');
  }
}

function renderAdminRanking(item) {
  const { ranking, stats, event } = item;
  els.adminRankingContainer.innerHTML = '';

  if (ranking.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Todavía no hay votos registrados dentro del rango actual.';
    els.adminRankingContainer.appendChild(empty);
    return;
  }

  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  const table = document.createElement('table');
  table.className = 'admin-table';

  const thead = document.createElement('thead');
  thead.innerHTML = '<tr><th>Fecha</th><th>Votos</th><th>Disponibles</th><th>Acción</th></tr>';
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const rowItem of ranking) {
    const tr = document.createElement('tr');

    const dateTd = document.createElement('td');
    const isTop = rowItem.count === stats.maxVotes;
    dateTd.textContent = `${isTop ? '★ ' : ''}${formatDate(rowItem.date)}`;
    dateTd.style.fontWeight = '600';
    dateTd.style.whiteSpace = 'nowrap';

    const countTd = document.createElement('td');
    countTd.textContent = `${rowItem.count} / ${stats.activeParticipants}`;
    countTd.style.whiteSpace = 'nowrap';

    const votersTd = document.createElement('td');
    const chips = document.createElement('div');
    chips.className = 'voter-chips';
    for (const v of rowItem.voters) {
      const chip = document.createElement('span');
      chip.className = 'voter-chip';
      chip.textContent = v;
      chips.appendChild(chip);
    }
    votersTd.appendChild(chips);

    const actionTd = document.createElement('td');
    const isCurrentFinal = event.finalDate === rowItem.date;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isCurrentFinal ? 'btn btn-sm btn-primary' : 'btn btn-sm';
    btn.textContent = isCurrentFinal ? 'Fecha elegida ✓' : 'Elegir fecha';
    btn.disabled = isCurrentFinal;
    btn.addEventListener('click', () => pinFinalDate(rowItem.date));
    actionTd.appendChild(btn);

    tr.append(dateTd, countTd, votersTd, actionTd);
    tbody.appendChild(tr);
  }

  table.appendChild(tbody);
  wrap.appendChild(table);
  els.adminRankingContainer.appendChild(wrap);
}

function renderAdminParticipants(item) {
  const { participants } = item;
  els.adminParticipantCount.textContent = String(participants.length);
  els.adminParticipantsContainer.innerHTML = '';

  if (participants.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No hay participantes todavía.';
    els.adminParticipantsContainer.appendChild(empty);
    return;
  }

  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  const table = document.createElement('table');
  table.className = 'admin-table';

  const thead = document.createElement('thead');
  thead.innerHTML = '<tr><th>Persona</th><th>Días en rango</th><th>Fechas</th><th>Acción</th></tr>';
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const p of participants) {
    const tr = document.createElement('tr');

    const nameTd = document.createElement('td');
    nameTd.textContent = p.name;
    nameTd.style.fontWeight = '700';

    const countTd = document.createElement('td');
    countTd.textContent = String(p.dates.length);

    const datesTd = document.createElement('td');
    if (p.dates.length > 0) {
      const chips = document.createElement('div');
      chips.className = 'voter-chips';
      for (const d of p.dates) {
        const chip = document.createElement('span');
        chip.className = 'voter-chip';
        chip.textContent = d;
        chips.appendChild(chip);
      }
      datesTd.appendChild(chips);
    } else {
      datesTd.textContent = 'Sin días en el rango actual';
      datesTd.className = 'form-hint';
    }

    const actionTd = document.createElement('td');
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-danger';
    delBtn.textContent = 'Eliminar';
    delBtn.addEventListener('click', () => deleteParticipant(p));
    actionTd.appendChild(delBtn);

    tr.append(nameTd, countTd, datesTd, actionTd);
    tbody.appendChild(tr);
  }

  table.appendChild(tbody);
  wrap.appendChild(table);
  els.adminParticipantsContainer.appendChild(wrap);
}

function renderAll() {
  renderEventList();
  const selected = getSelectedEventItem();
  if (state.creatingNew || !selected) {
    state.creatingNew = true;
    populateFormForNew();
    return;
  }
  populateFormForExisting(selected);
  renderAdminRanking(selected);
  renderAdminParticipants(selected);
}

function replaceEventInState(updatedItem) {
  const idx = state.events.findIndex((item) => item.event.id === updatedItem.event.id);
  if (idx !== -1) {
    state.events[idx] = updatedItem;
  } else {
    state.events.unshift(updatedItem);
  }
}

async function loadAllEvents() {
  const res = await fetch('/api/admin/events', { cache: 'no-store' });
  if (res.status === 401) {
    setAuthenticatedUI(false, false);
    return;
  }
  if (!res.ok) throw new Error('No se pudieron cargar los eventos');
  const data = await res.json();
  state.events = data.events || [];

  const params = new URLSearchParams(window.location.search);
  const requestedId = params.get('event');
  const wantsNew = params.get('new') === '1';

  if (wantsNew) {
    state.creatingNew = true;
    state.selectedEventId = state.events[0]?.event.id || null;
  } else if (requestedId && state.events.some((e) => e.event.id === requestedId)) {
    state.creatingNew = false;
    state.selectedEventId = requestedId;
  } else if (state.selectedEventId && state.events.some((e) => e.event.id === state.selectedEventId)) {
    state.creatingNew = false;
  } else if (state.events.length > 0) {
    state.creatingNew = false;
    state.selectedEventId = state.events[0].event.id;
  } else {
    state.creatingNew = true;
    state.selectedEventId = null;
  }

  renderAll();
}

async function saveEventPayload(payload) {
  const isNew = state.creatingNew || !state.selectedEventId;
  const endpoint = isNew
    ? '/api/admin/events'
    : `/api/admin/events/${encodeURIComponent(state.selectedEventId)}`;
  const method = isNew ? 'POST' : 'PUT';

  const res = await fetch(endpoint, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (res.status === 401) {
    setAuthenticatedUI(false, false);
    throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
  }
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo guardar el evento');
  }

  replaceEventInState(data);
  state.creatingNew = false;
  state.selectedEventId = data.event.id;
  syncUrlQuery();
  renderAll();
  return isNew;
}

async function pinFinalDate(dateIso) {
  const selected = getSelectedEventItem();
  if (!selected) return;
  try {
    await saveEventPayload({
      ...selected.event,
      finalDate: dateIso,
    });
    showToast(`Fecha final fijada: ${dateIso}`);
  } catch (err) {
    showConfigAlert('danger', err.message);
  }
}

async function deleteParticipant(participant) {
  const selected = getSelectedEventItem();
  if (!selected) return;
  if (!window.confirm(`¿Eliminar a "${participant.name}" y todos sus votos de este evento?`)) {
    return;
  }
  try {
    const res = await fetch(
      `/api/admin/events/${encodeURIComponent(selected.event.id)}/participants/${participant.id}`,
      { method: 'DELETE' }
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo eliminar');
    }
    replaceEventInState(data);
    renderAll();
    showToast(`Eliminado: ${participant.name}`);
  } catch (err) {
    showToast(err.message || 'Error al eliminar');
  }
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function exportCsv() {
  const selected = getSelectedEventItem();
  if (!selected) return;
  const rows = [['Fecha', 'Total votos', 'Personas disponibles']];
  for (const item of selected.ranking) {
    rows.push([item.date, item.count, item.voters.join('; ')]);
  }
  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `disponibilidad-${selected.event.id.slice(0, 8)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Event listeners
els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.loginError.classList.add('hidden');
  els.loginSubmitBtn.disabled = true;

  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: els.passwordInput.value }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo iniciar sesión');
    }
    els.passwordInput.value = '';
    setAuthenticatedUI(true, data.usingDefaultPassword);
    await loadAllEvents();
  } catch (err) {
    els.loginError.textContent = err.message;
    els.loginError.classList.remove('hidden');
  } finally {
    els.loginSubmitBtn.disabled = false;
  }
});

els.logoutBtn.addEventListener('click', async () => {
  await fetch('/api/admin/logout', { method: 'POST' });
  setAuthenticatedUI(false, !els.defaultPasswordWarning.classList.contains('hidden'));
  els.passwordInput.focus();
});

els.newEventBtn.addEventListener('click', startNewEventMode);

els.cancelNewBtn.addEventListener('click', () => {
  if (state.events.length > 0) {
    selectEvent(state.selectedEventId || state.events[0].event.id);
  }
});

els.eventConfigForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showConfigAlert('', '');
  els.saveConfigBtn.disabled = true;

  try {
    const wasCreated = await saveEventPayload({
      title: els.titleInput.value,
      description: els.descriptionInput.value,
      startDate: els.startDateInput.value,
      endDate: els.endDateInput.value,
      finalDate: els.finalDateInput.value || null,
      votingOpen: els.votingOpenInput.checked,
      active: els.activeInput.checked,
    });
    showConfigAlert(
      'success',
      wasCreated ? 'Evento creado correctamente.' : 'Configuración guardada correctamente.'
    );
    showToast(wasCreated ? 'Evento creado' : 'Evento actualizado');
  } catch (err) {
    showConfigAlert('danger', err.message);
  } finally {
    els.saveConfigBtn.disabled = false;
  }
});

els.startDateInput.addEventListener('change', () => {
  els.finalDateInput.min = els.startDateInput.value;
});

els.endDateInput.addEventListener('change', () => {
  els.finalDateInput.max = els.endDateInput.value;
});

els.clearFinalDateBtn.addEventListener('click', () => {
  els.finalDateInput.value = '';
});

els.deleteEventBtn.addEventListener('click', async () => {
  const selected = getSelectedEventItem();
  if (!selected) return;
  if (
    !window.confirm(
      `¿Seguro que quieres eliminar el evento "${selected.event.title}" y todos sus votos? Esta acción no se puede deshacer.`
    )
  ) {
    return;
  }
  try {
    const res = await fetch(`/api/admin/events/${encodeURIComponent(selected.event.id)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo eliminar el evento');
    }
    state.events = data.events || [];
    state.selectedEventId = state.events[0]?.event.id || null;
    state.creatingNew = state.events.length === 0;
    syncUrlQuery();
    renderAll();
    showToast('Evento eliminado');
  } catch (err) {
    showToast(err.message);
  }
});

els.resetVotesBtn.addEventListener('click', async () => {
  const selected = getSelectedEventItem();
  if (!selected) return;
  if (
    !window.confirm(
      `¿Seguro que quieres borrar TODOS los participantes y votos de "${selected.event.title}"?`
    )
  ) {
    return;
  }
  try {
    const res = await fetch(
      `/api/admin/events/${encodeURIComponent(selected.event.id)}/reset-votes`,
      { method: 'POST' }
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudieron borrar los votos');
    }
    replaceEventInState(data);
    renderAll();
    showToast('Votos eliminados');
  } catch (err) {
    showToast(err.message);
  }
});

els.exportCsvBtn.addEventListener('click', exportCsv);

els.copyEventLinkBtn.addEventListener('click', async () => {
  const selected = getSelectedEventItem();
  if (!selected) return;
  const url = `${window.location.origin}/evento/${selected.event.id}`;
  try {
    await navigator.clipboard.writeText(url);
    showToast('Enlace del evento copiado');
  } catch {
    showToast(url);
  }
});

async function boot() {
  const res = await fetch('/api/admin/session', { cache: 'no-store' });
  const session = await res.json();
  setAuthenticatedUI(session.authenticated, session.usingDefaultPassword);
  if (session.authenticated) {
    await loadAllEvents();
  } else {
    els.passwordInput.focus();
  }
}

boot().catch(() => {
  showToast('Error al conectar con el servidor');
});
