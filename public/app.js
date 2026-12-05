const STORAGE_NAME_KEY = 'calendar_poll_user_name_v1';

const MONTH_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const LONG_DATE_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const RANGE_DATE_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function extractEventIdFromUrl() {
  const match = window.location.pathname.match(/^\/evento\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

const eventId = extractEventIdFromUrl();

const state = {
  data: null,
  currentName: '',
  myDates: new Set(),
  inspectedDate: null,
  filterParticipantId: null,
  showAllRanking: false,
  saveInFlight: false,
  saveQueued: false,
};

const els = {
  shareBtn: document.getElementById('shareBtn'),
  adminLinkBtn: document.getElementById('adminLinkBtn'),
  notFoundSection: document.getElementById('notFoundSection'),
  eventContent: document.getElementById('eventContent'),
  eventTitle: document.getElementById('eventTitle'),
  eventDescription: document.getElementById('eventDescription'),
  votingStatusPill: document.getElementById('votingStatusPill'),
  eventRangePill: document.getElementById('eventRangePill'),
  participantsCountPill: document.getElementById('participantsCountPill'),
  bestDayPill: document.getElementById('bestDayPill'),
  finalDateBanner: document.getElementById('finalDateBanner'),
  identityCard: document.getElementById('identityCard'),
  identityPromptView: document.getElementById('identityPromptView'),
  identityActiveView: document.getElementById('identityActiveView'),
  identityForm: document.getElementById('identityForm'),
  nameInput: document.getElementById('nameInput'),
  existingNamesRow: document.getElementById('existingNamesRow'),
  existingNamesList: document.getElementById('existingNamesList'),
  userAvatar: document.getElementById('userAvatar'),
  currentUserName: document.getElementById('currentUserName'),
  currentUserSummary: document.getElementById('currentUserSummary'),
  saveStatus: document.getElementById('saveStatus'),
  changeUserBtn: document.getElementById('changeUserBtn'),
  calendarHint: document.getElementById('calendarHint'),
  quickSelectActions: document.getElementById('quickSelectActions'),
  selectWeekendsBtn: document.getElementById('selectWeekendsBtn'),
  selectAllDaysBtn: document.getElementById('selectAllDaysBtn'),
  clearMyDaysBtn: document.getElementById('clearMyDaysBtn'),
  calendarMonths: document.getElementById('calendarMonths'),
  rankingContainer: document.getElementById('rankingContainer'),
  detailDateHeading: document.getElementById('detailDateHeading'),
  dayDetailContainer: document.getElementById('dayDetailContainer'),
  participantsContainer: document.getElementById('participantsContainer'),
  clearFilterBtn: document.getElementById('clearFilterBtn'),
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

function normalizeNameKey(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function parseIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatIso(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatShortDate(iso) {
  return capitalizeFirst(SHORT_DATE_FORMATTER.format(parseIsoDate(iso)));
}

function formatLongDate(iso) {
  return capitalizeFirst(LONG_DATE_FORMATTER.format(parseIsoDate(iso)));
}

function formatRangeDate(iso) {
  return RANGE_DATE_FORMATTER.format(parseIsoDate(iso));
}

function enumerateRangeDates(startIso, endIso) {
  const dates = [];
  const cursor = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  while (cursor <= end) {
    dates.push(
      formatIso(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate())
    );
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function getMonthsInRange(startIso, endIso) {
  const [sy, sm] = startIso.split('-').map(Number);
  const [ey, em] = endIso.split('-').map(Number);
  const months = [];
  let y = sy;
  let m = sm - 1;
  while (y < ey || (y === ey && m <= em - 1)) {
    months.push({ year: y, month: m });
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return months;
}

function setSaveStatus(kind, label) {
  els.saveStatus.className = 'save-status';
  if (kind) {
    els.saveStatus.classList.add(`is-${kind}`);
  }
  els.saveStatus.textContent = label;
}

function showNotFound() {
  els.eventContent.classList.add('hidden');
  els.shareBtn.classList.add('hidden');
  els.notFoundSection.classList.remove('hidden');
  document.title = 'Evento no encontrado · Calendario';
}

function syncMyDatesFromServer() {
  state.myDates.clear();
  if (!state.data || !state.currentName) return;
  const key = normalizeNameKey(state.currentName);
  const found = state.data.participants.find((p) => normalizeNameKey(p.name) === key);
  if (found) {
    state.currentName = found.name;
    for (const d of found.dates) {
      state.myDates.add(d);
    }
  }
}

function getVotesByDateMap() {
  const map = new Map();
  if (!state.data) return map;
  for (const item of state.data.ranking) {
    map.set(item.date, item);
  }
  return map;
}

function getHeatLevel(count, maxVotes) {
  if (count <= 0 || maxVotes <= 0) return 0;
  const ratio = count / maxVotes;
  if (ratio >= 0.85) return 4;
  if (ratio >= 0.6) return 3;
  if (ratio >= 0.35) return 2;
  return 1;
}

function applyOptimisticLocalVote() {
  if (!state.data || !state.currentName) return;
  const { event } = state.data;
  const key = normalizeNameKey(state.currentName);
  const dates = Array.from(state.myDates)
    .filter((d) => d >= event.startDate && d <= event.endDate)
    .sort();

  const others = state.data.participants.filter((p) => normalizeNameKey(p.name) !== key);
  if (dates.length > 0) {
    const existing = state.data.participants.find((p) => normalizeNameKey(p.name) === key);
    others.push({
      id: existing ? existing.id : -1,
      name: state.currentName,
      dates,
      totalStoredDates: dates.length,
      updatedAt: new Date().toISOString(),
    });
  }

  others.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));

  const votesMap = new Map();
  for (const p of others) {
    for (const d of p.dates) {
      let arr = votesMap.get(d);
      if (!arr) {
        arr = [];
        votesMap.set(d, arr);
      }
      arr.push(p.name);
    }
  }

  const ranking = Array.from(votesMap.entries())
    .map(([date, voters]) => ({
      date,
      count: voters.length,
      voters: [...voters].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })),
    }))
    .sort((a, b) => b.count - a.count || a.date.localeCompare(b.date));

  const maxVotes = ranking.length > 0 ? ranking[0].count : 0;
  state.data = {
    ...state.data,
    participants: others,
    ranking,
    stats: {
      ...state.data.stats,
      totalParticipants: others.length,
      activeParticipants: others.filter((p) => p.dates.length > 0).length,
      totalDaysVoted: ranking.length,
      maxVotes,
      topDates: ranking.filter((r) => r.count === maxVotes).map((r) => r.date),
    },
  };
}

async function flushVoteSave() {
  if (!state.currentName || !state.data || !eventId) return;
  if (state.saveInFlight) {
    state.saveQueued = true;
    return;
  }

  state.saveInFlight = true;
  setSaveStatus('saving', 'Guardando…');

  try {
    const dates = Array.from(state.myDates).sort();
    const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/votes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: state.currentName, dates }),
    });
    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload.error || 'No se pudo guardar tu disponibilidad');
    }

    if (!state.saveQueued) {
      state.data = payload.state;
      syncMyDatesFromServer();
      setSaveStatus('saved', 'Guardado ✓');
      renderAll();
    }
  } catch (err) {
    setSaveStatus('error', 'Error al guardar');
    showToast(err.message || 'Error al guardar');
    await loadEvent(false);
  } finally {
    state.saveInFlight = false;
    if (state.saveQueued) {
      state.saveQueued = false;
      flushVoteSave();
    }
  }
}

function identifyAs(rawName) {
  const cleaned = rawName.trim().replace(/\s+/g, ' ');
  if (!cleaned) return;
  state.currentName = cleaned;
  try {
    localStorage.setItem(STORAGE_NAME_KEY, cleaned);
  } catch {
    // ignore storage quota errors
  }
  syncMyDatesFromServer();
  setSaveStatus(
    state.myDates.size > 0 ? 'saved' : '',
    state.myDates.size > 0 ? 'Cargado' : 'Listo para votar'
  );
  renderAll();
}

function clearIdentity() {
  state.currentName = '';
  state.myDates.clear();
  try {
    localStorage.removeItem(STORAGE_NAME_KEY);
  } catch {
    // ignore
  }
  els.nameInput.value = '';
  renderAll();
  els.nameInput.focus();
}

function toggleDate(dateIso) {
  if (!state.data) return;
  state.inspectedDate = dateIso;

  if (!state.data.event.votingOpen) {
    renderAll();
    showToast('La votación está cerrada. Solo puedes consultar la disponibilidad.');
    return;
  }

  if (!state.currentName) {
    renderAll();
    els.identityCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    els.nameInput.focus();
    showToast('Primero dinos quién eres para guardar tus días.');
    return;
  }

  if (state.myDates.has(dateIso)) {
    state.myDates.delete(dateIso);
  } else {
    state.myDates.add(dateIso);
  }

  applyOptimisticLocalVote();
  renderAll();
  flushVoteSave();
}

function renderHero() {
  const { event, stats } = state.data;
  document.title = `${event.title} · Calendario`;
  els.adminLinkBtn.href = `/admin?event=${encodeURIComponent(event.id)}`;
  els.eventTitle.textContent = event.title;

  if (event.description) {
    els.eventDescription.textContent = event.description;
    els.eventDescription.classList.remove('hidden');
  } else {
    els.eventDescription.classList.add('hidden');
  }

  els.eventRangePill.textContent = `Rango: ${formatRangeDate(event.startDate)} – ${formatRangeDate(event.endDate)}`;
  els.participantsCountPill.textContent =
    stats.activeParticipants === 1
      ? '1 participante'
      : `${stats.activeParticipants} participantes`;

  if (event.votingOpen) {
    els.votingStatusPill.textContent = 'Votación abierta';
    els.votingStatusPill.className = 'pill pill-accent';
  } else {
    els.votingStatusPill.textContent = 'Votación cerrada';
    els.votingStatusPill.className = 'pill pill-danger';
  }

  if (stats.topDates.length > 0) {
    const label =
      stats.topDates.length === 1
        ? `Más votado: ${formatShortDate(stats.topDates[0])} (${stats.maxVotes})`
        : `Empate (${stats.maxVotes} votos): ${stats.topDates
            .slice(0, 2)
            .map(formatShortDate)
            .join(', ')}${stats.topDates.length > 2 ? ` +${stats.topDates.length - 2}` : ''}`;
    els.bestDayPill.textContent = label;
    els.bestDayPill.classList.remove('hidden');
  } else {
    els.bestDayPill.classList.add('hidden');
  }

  if (event.finalDate) {
    els.finalDateBanner.textContent = `Fecha confirmada para el evento: ${formatLongDate(event.finalDate)}`;
    els.finalDateBanner.classList.remove('hidden');
  } else {
    els.finalDateBanner.classList.add('hidden');
  }
}

function renderIdentity() {
  const { participants, event } = state.data;

  if (!state.currentName) {
    els.identityPromptView.classList.remove('hidden');
    els.identityActiveView.classList.add('hidden');
    els.quickSelectActions.classList.add('hidden');

    if (participants.length > 0) {
      els.existingNamesRow.classList.remove('hidden');
      els.existingNamesList.innerHTML = '';
      for (const p of participants) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip-btn';
        btn.textContent = p.name;
        btn.addEventListener('click', () => identifyAs(p.name));
        els.existingNamesList.appendChild(btn);
      }
    } else {
      els.existingNamesRow.classList.add('hidden');
    }
  } else {
    els.identityPromptView.classList.add('hidden');
    els.identityActiveView.classList.remove('hidden');
    els.userAvatar.textContent = state.currentName.charAt(0).toUpperCase();
    els.currentUserName.textContent = state.currentName;

    const count = state.myDates.size;
    if (!event.votingOpen) {
      els.currentUserSummary.textContent =
        count > 0
          ? `Tienes ${count} ${count === 1 ? 'día marcado' : 'días marcados'} (votación cerrada).`
          : 'La votación está cerrada.';
      els.quickSelectActions.classList.add('hidden');
    } else {
      els.currentUserSummary.textContent =
        count > 0
          ? `Has seleccionado ${count} ${count === 1 ? 'día disponible' : 'días disponibles'}.`
          : 'Toca los días del calendario en los que puedes asistir.';
      els.quickSelectActions.classList.remove('hidden');
    }
  }

  els.calendarHint.textContent = !event.votingOpen
    ? 'La votación está cerrada. Toca cualquier día para ver quién está disponible.'
    : state.currentName
      ? 'Haz clic en los días habilitados para marcar o quitar tu disponibilidad.'
      : 'Identifícate arriba para votar, o toca un día para ver quién está disponible.';
}

function renderCalendar() {
  const { event, stats, participants } = state.data;
  const votesByDate = getVotesByDateMap();
  const topDateSet = new Set(stats.topDates);
  const filteredParticipant = state.filterParticipantId
    ? participants.find((p) => p.id === state.filterParticipantId)
    : null;
  const filteredDatesSet = filteredParticipant ? new Set(filteredParticipant.dates) : null;

  const months = getMonthsInRange(event.startDate, event.endDate);
  els.calendarMonths.innerHTML = '';

  for (const { year, month } of months) {
    const block = document.createElement('div');
    block.className = 'month-block';

    const heading = document.createElement('h3');
    heading.className = 'month-heading';
    heading.textContent = capitalizeFirst(
      MONTH_FORMATTER.format(new Date(Date.UTC(year, month, 1)))
    );
    block.appendChild(heading);

    const weekdaysRow = document.createElement('div');
    weekdaysRow.className = 'weekdays-row';
    for (const dayName of WEEKDAYS) {
      const lbl = document.createElement('div');
      lbl.className = 'weekday-label';
      lbl.textContent = dayName;
      weekdaysRow.appendChild(lbl);
    }
    block.appendChild(weekdaysRow);

    const daysGrid = document.createElement('div');
    daysGrid.className = 'days-grid';

    const firstWeekday = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

    for (let i = 0; i < firstWeekday; i += 1) {
      const spacer = document.createElement('div');
      spacer.className = 'day-spacer';
      daysGrid.appendChild(spacer);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = formatIso(year, month, day);
      const inRange = iso >= event.startDate && iso <= event.endDate;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-cell';
      btn.dataset.date = iso;

      const numSpan = document.createElement('span');
      numSpan.className = 'day-number';
      numSpan.textContent = String(day);
      btn.appendChild(numSpan);

      if (!inRange) {
        btn.classList.add('is-outside');
        btn.disabled = true;
        btn.setAttribute('aria-hidden', 'true');
        daysGrid.appendChild(btn);
        continue;
      }

      const voteInfo = votesByDate.get(iso);
      const count = voteInfo ? voteInfo.count : 0;
      const isMine = state.myDates.has(iso);
      const isTop = count > 0 && topDateSet.has(iso);
      const isFinal = event.finalDate === iso;

      const heat = getHeatLevel(count, stats.maxVotes);
      if (heat > 0) btn.classList.add(`is-heat-${heat}`);
      if (isMine) btn.classList.add('is-mine');
      if (isTop) btn.classList.add('is-top');
      if (isFinal) btn.classList.add('is-final');
      if (state.inspectedDate === iso) btn.classList.add('is-inspected');

      if (filteredDatesSet) {
        if (filteredDatesSet.has(iso)) {
          btn.classList.add('is-filtered-match');
        } else {
          btn.classList.add('is-filtered-dim');
        }
      }

      if (isTop || isFinal) {
        const star = document.createElement('span');
        star.className = 'day-star';
        star.textContent = '★';
        star.setAttribute('aria-hidden', 'true');
        btn.appendChild(star);
      }

      if (isMine) {
        const check = document.createElement('span');
        check.className = 'day-check';
        check.textContent = '✓';
        check.setAttribute('aria-hidden', 'true');
        btn.appendChild(check);
      }

      if (count > 0) {
        const badge = document.createElement('span');
        badge.className = 'day-count';
        badge.textContent = String(count);
        btn.appendChild(badge);
      }

      const ariaParts = [formatLongDate(iso)];
      ariaParts.push(count === 1 ? '1 persona disponible' : `${count} personas disponibles`);
      if (isMine) ariaParts.push('seleccionado por ti');
      btn.setAttribute('aria-label', ariaParts.join(', '));
      btn.setAttribute('aria-pressed', String(isMine));

      btn.addEventListener('click', () => toggleDate(iso));
      btn.addEventListener('mouseenter', () => {
        if (state.inspectedDate !== iso) {
          state.inspectedDate = iso;
          renderDayDetail();
        }
      });

      daysGrid.appendChild(btn);
    }

    block.appendChild(daysGrid);
    els.calendarMonths.appendChild(block);
  }
}

function renderRanking() {
  const { ranking, stats } = state.data;
  els.rankingContainer.innerHTML = '';

  if (ranking.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Todavía nadie ha marcado días disponibles. ¡Sé el primero!';
    els.rankingContainer.appendChild(empty);
    return;
  }

  const limit = state.showAllRanking ? ranking.length : 7;
  const visible = ranking.slice(0, limit);
  const myKey = state.currentName ? normalizeNameKey(state.currentName) : '';
  const denom = Math.max(stats.activeParticipants, 1);

  const list = document.createElement('div');
  list.className = 'ranking-list';

  for (const item of visible) {
    const isTop = item.count === stats.maxVotes;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ranking-item';
    if (isTop) btn.classList.add('is-top');
    if (state.inspectedDate === item.date) btn.classList.add('is-inspected');

    const row = document.createElement('div');
    row.className = 'ranking-row';

    const dateEl = document.createElement('span');
    dateEl.className = 'ranking-date';
    dateEl.textContent = `${isTop ? '★ ' : ''}${formatShortDate(item.date)}`;

    const scoreEl = document.createElement('span');
    scoreEl.className = 'ranking-score';
    scoreEl.textContent = `${item.count} / ${stats.activeParticipants} ${
      item.count === 1 ? 'voto' : 'votos'
    }`;

    row.append(dateEl, scoreEl);
    btn.appendChild(row);

    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${Math.round((item.count / denom) * 100)}%`;
    track.appendChild(fill);
    btn.appendChild(track);

    const chips = document.createElement('div');
    chips.className = 'voter-chips';
    for (const voter of item.voters) {
      const chip = document.createElement('span');
      chip.className = 'voter-chip';
      if (myKey && normalizeNameKey(voter) === myKey) {
        chip.classList.add('is-me');
      }
      chip.textContent = voter;
      chips.appendChild(chip);
    }
    btn.appendChild(chips);

    btn.addEventListener('click', () => {
      state.inspectedDate = item.date;
      renderCalendar();
      renderRanking();
      renderDayDetail();
    });

    list.appendChild(btn);
  }

  els.rankingContainer.appendChild(list);

  if (ranking.length > 7) {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'btn btn-sm';
    toggleBtn.style.marginTop = '10px';
    toggleBtn.style.width = '100%';
    toggleBtn.textContent = state.showAllRanking
      ? 'Mostrar menos'
      : `Ver los ${ranking.length} días votados`;
    toggleBtn.addEventListener('click', () => {
      state.showAllRanking = !state.showAllRanking;
      renderRanking();
    });
    els.rankingContainer.appendChild(toggleBtn);
  }
}

function renderDayDetail() {
  const { ranking, participants, event } = state.data;
  const fallbackDate = ranking.length > 0 ? ranking[0].date : event.startDate;
  const activeDate =
    state.inspectedDate &&
    state.inspectedDate >= event.startDate &&
    state.inspectedDate <= event.endDate
      ? state.inspectedDate
      : fallbackDate;

  els.detailDateHeading.textContent = formatLongDate(activeDate);
  els.dayDetailContainer.innerHTML = '';

  const entry = ranking.find((r) => r.date === activeDate);
  const availableNames = entry ? entry.voters : [];
  const availableSet = new Set(availableNames.map(normalizeNameKey));
  const unavailableNames = participants
    .filter((p) => p.dates.length > 0 && !availableSet.has(normalizeNameKey(p.name)))
    .map((p) => p.name);
  const myKey = state.currentName ? normalizeNameKey(state.currentName) : '';

  const availLabel = document.createElement('div');
  availLabel.className = 'detail-section-label';
  availLabel.textContent = `Disponibles (${availableNames.length})`;
  els.dayDetailContainer.appendChild(availLabel);

  if (availableNames.length > 0) {
    const chips = document.createElement('div');
    chips.className = 'voter-chips';
    for (const name of availableNames) {
      const chip = document.createElement('span');
      chip.className = 'voter-chip';
      if (myKey && normalizeNameKey(name) === myKey) {
        chip.classList.add('is-me');
      }
      chip.textContent = name;
      chips.appendChild(chip);
    }
    els.dayDetailContainer.appendChild(chips);
  } else {
    const empty = document.createElement('div');
    empty.className = 'card-subtitle';
    empty.textContent = 'Nadie ha marcado este día todavía.';
    els.dayDetailContainer.appendChild(empty);
  }

  if (unavailableNames.length > 0) {
    const missingLabel = document.createElement('div');
    missingLabel.className = 'detail-section-label';
    missingLabel.textContent = `Sin marcar (${unavailableNames.length})`;
    els.dayDetailContainer.appendChild(missingLabel);

    const missingChips = document.createElement('div');
    missingChips.className = 'voter-chips';
    for (const name of unavailableNames) {
      const chip = document.createElement('span');
      chip.className = 'voter-chip is-missing';
      chip.textContent = name;
      missingChips.appendChild(chip);
    }
    els.dayDetailContainer.appendChild(missingChips);
  }
}

function renderParticipants() {
  const { participants } = state.data;
  els.participantsContainer.innerHTML = '';

  const active = participants.filter((p) => p.dates.length > 0);
  if (state.filterParticipantId && !active.some((p) => p.id === state.filterParticipantId)) {
    state.filterParticipantId = null;
  }

  els.clearFilterBtn.classList.toggle('hidden', !state.filterParticipantId);

  if (active.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Aún no hay participantes registrados.';
    els.participantsContainer.appendChild(empty);
    return;
  }

  const wrap = document.createElement('div');
  wrap.className = 'participants-list';
  for (const p of active) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    if (state.filterParticipantId === p.id) {
      btn.classList.add('is-active');
    }
    btn.textContent = `${p.name} (${p.dates.length})`;
    btn.addEventListener('click', () => {
      state.filterParticipantId = state.filterParticipantId === p.id ? null : p.id;
      renderCalendar();
      renderParticipants();
    });
    wrap.appendChild(btn);
  }
  els.participantsContainer.appendChild(wrap);
}

function renderAll() {
  if (!state.data) return;
  renderHero();
  renderIdentity();
  renderCalendar();
  renderRanking();
  renderDayDetail();
  renderParticipants();
}

async function loadEvent(restoreSavedName = true) {
  if (!eventId) {
    showNotFound();
    return;
  }
  const res = await fetch(`/api/events/${encodeURIComponent(eventId)}`, { cache: 'no-store' });
  if (res.status === 404) {
    showNotFound();
    return;
  }
  if (!res.ok) {
    throw new Error('No se pudo cargar el evento');
  }
  state.data = await res.json();

  if (restoreSavedName && !state.currentName) {
    try {
      const saved = localStorage.getItem(STORAGE_NAME_KEY);
      if (saved && saved.trim()) {
        state.currentName = saved.trim();
      }
    } catch {
      // ignore
    }
  }

  syncMyDatesFromServer();
  if (!state.inspectedDate && state.data.ranking.length > 0) {
    state.inspectedDate = state.data.ranking[0].date;
  }
  renderAll();
}

// Event listeners
els.identityForm.addEventListener('submit', (e) => {
  e.preventDefault();
  identifyAs(els.nameInput.value);
});

els.changeUserBtn.addEventListener('click', clearIdentity);

els.clearFilterBtn.addEventListener('click', () => {
  state.filterParticipantId = null;
  renderCalendar();
  renderParticipants();
});

els.selectWeekendsBtn.addEventListener('click', () => {
  if (!state.data || !state.currentName || !state.data.event.votingOpen) return;
  const allDates = enumerateRangeDates(state.data.event.startDate, state.data.event.endDate);
  let added = 0;
  for (const iso of allDates) {
    const dow = parseIsoDate(iso).getUTCDay();
    if (dow === 0 || dow === 6) {
      if (!state.myDates.has(iso)) {
        state.myDates.add(iso);
        added += 1;
      }
    }
  }
  if (added === 0) {
    showToast('Todos los fines de semana del rango ya están seleccionados.');
    return;
  }
  applyOptimisticLocalVote();
  renderAll();
  flushVoteSave();
});

els.selectAllDaysBtn.addEventListener('click', () => {
  if (!state.data || !state.currentName || !state.data.event.votingOpen) return;
  const allDates = enumerateRangeDates(state.data.event.startDate, state.data.event.endDate);
  state.myDates = new Set(allDates);
  applyOptimisticLocalVote();
  renderAll();
  flushVoteSave();
});

els.clearMyDaysBtn.addEventListener('click', () => {
  if (!state.data || !state.currentName || !state.data.event.votingOpen) return;
  if (state.myDates.size === 0) return;
  state.myDates.clear();
  applyOptimisticLocalVote();
  renderAll();
  flushVoteSave();
});

els.shareBtn.addEventListener('click', async () => {
  const url = `${window.location.origin}/evento/${encodeURIComponent(eventId || '')}`;
  try {
    await navigator.clipboard.writeText(url);
    showToast('Enlace del evento copiado');
  } catch {
    showToast(url);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !state.saveInFlight && eventId) {
    loadEvent(false).catch(() => {});
  }
});

loadEvent(true).catch(() => {
  els.eventTitle.textContent = 'No se pudo cargar el evento';
  showToast('Error de conexión con el servidor');
});
