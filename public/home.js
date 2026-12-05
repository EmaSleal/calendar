const RANGE_DATE_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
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

const state = {
  events: [],
  openEventId: null,
};

const els = {
  totalEventsPill: document.getElementById('totalEventsPill'),
  openEventsPill: document.getElementById('openEventsPill'),
  totalVotesPill: document.getElementById('totalVotesPill'),
  eventsContainer: document.getElementById('eventsContainer'),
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

function formatRangeDate(iso) {
  return RANGE_DATE_FORMATTER.format(parseIsoDate(iso));
}

function formatShortDate(iso) {
  return capitalizeFirst(SHORT_DATE_FORMATTER.format(parseIsoDate(iso)));
}

function formatLongDate(iso) {
  return capitalizeFirst(LONG_DATE_FORMATTER.format(parseIsoDate(iso)));
}

function renderStats() {
  const total = state.events.length;
  const openCount = state.events.filter((item) => item.event.votingOpen).length;
  const totalParticipants = state.events.reduce(
    (sum, item) => sum + item.stats.activeParticipants,
    0
  );

  els.totalEventsPill.textContent =
    total === 1 ? '1 evento activo' : `${total} eventos activos`;

  if (total > 0) {
    els.openEventsPill.textContent =
      openCount === 1 ? '1 votación abierta' : `${openCount} votaciones abiertas`;
    els.openEventsPill.classList.remove('hidden');

    els.totalVotesPill.textContent =
      totalParticipants === 1
        ? '1 participación registrada'
        : `${totalParticipants} participaciones registradas`;
    els.totalVotesPill.classList.remove('hidden');
  } else {
    els.openEventsPill.classList.add('hidden');
    els.totalVotesPill.classList.add('hidden');
  }
}

function buildEventCard(item) {
  const { event, participants, ranking, stats } = item;
  const isOpen = state.openEventId === event.id;
  const eventPath = `/evento/${event.id}`;
  const eventUrl = `${window.location.origin}${eventPath}`;

  const article = document.createElement('article');
  article.className = 'event-accordion';
  if (isOpen) article.classList.add('is-open');

  // Clickable header trigger
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'event-accordion-trigger';
  trigger.setAttribute('aria-expanded', String(isOpen));

  const main = document.createElement('div');
  main.className = 'event-accordion-main';

  const title = document.createElement('h2');
  title.className = 'event-accordion-title';
  title.textContent = event.title;
  main.appendChild(title);

  if (event.description && !isOpen) {
    const preview = document.createElement('p');
    preview.className = 'event-accordion-desc-preview';
    preview.textContent = event.description;
    main.appendChild(preview);
  }

  const pills = document.createElement('div');
  pills.className = 'pill-row';
  pills.style.marginTop = '10px';

  const rangePill = document.createElement('span');
  rangePill.className = 'pill';
  rangePill.textContent = `${formatRangeDate(event.startDate)} – ${formatRangeDate(event.endDate)}`;
  pills.appendChild(rangePill);

  const countPill = document.createElement('span');
  countPill.className = 'pill';
  countPill.textContent =
    stats.activeParticipants === 1
      ? '1 participante'
      : `${stats.activeParticipants} participantes`;
  pills.appendChild(countPill);

  if (event.finalDate) {
    const finalPill = document.createElement('span');
    finalPill.className = 'pill pill-gold';
    finalPill.textContent = `Confirmado: ${formatShortDate(event.finalDate)}`;
    pills.appendChild(finalPill);
  } else if (stats.topDates.length > 0) {
    const topPill = document.createElement('span');
    topPill.className = 'pill pill-gold';
    topPill.textContent =
      stats.topDates.length === 1
        ? `★ ${formatShortDate(stats.topDates[0])} (${stats.maxVotes})`
        : `★ Empate (${stats.maxVotes} votos)`;
    pills.appendChild(topPill);
  }

  main.appendChild(pills);

  const aside = document.createElement('div');
  aside.className = 'event-accordion-aside';

  const statusPill = document.createElement('span');
  statusPill.className = event.votingOpen ? 'pill pill-accent' : 'pill pill-danger';
  statusPill.textContent = event.votingOpen ? 'Abierta' : 'Cerrada';
  aside.appendChild(statusPill);

  const chevron = document.createElement('span');
  chevron.className = 'accordion-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  chevron.textContent = '▾';
  aside.appendChild(chevron);

  trigger.append(main, aside);
  trigger.addEventListener('click', () => {
    state.openEventId = state.openEventId === event.id ? null : event.id;
    renderEvents();
  });

  article.appendChild(trigger);

  // Expandable info & actions panel
  if (isOpen) {
    const panel = document.createElement('div');
    panel.className = 'event-accordion-panel';

    if (event.description) {
      const desc = document.createElement('p');
      desc.className = 'event-description';
      desc.style.margin = '0';
      desc.textContent = event.description;
      panel.appendChild(desc);
    }

    if (event.finalDate) {
      const banner = document.createElement('div');
      banner.className = 'final-date-banner';
      banner.style.marginTop = '0';
      banner.textContent = `Fecha confirmada: ${formatLongDate(event.finalDate)}`;
      panel.appendChild(banner);
    }

    const infoGrid = document.createElement('div');
    infoGrid.className = 'event-accordion-info-grid';

    // Box 1: Top days
    const topBox = document.createElement('div');
    topBox.className = 'info-box';
    const topTitle = document.createElement('h3');
    topTitle.className = 'info-box-title';
    topTitle.textContent = 'Días más votados';
    topBox.appendChild(topTitle);

    if (ranking.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'card-subtitle';
      empty.textContent = 'Todavía no hay votos registrados.';
      topBox.appendChild(empty);
    } else {
      const miniList = document.createElement('div');
      miniList.className = 'mini-ranking-list';
      for (const entry of ranking.slice(0, 3)) {
        const row = document.createElement('div');
        row.className = 'mini-ranking-row';

        const dateLabel = document.createElement('strong');
        dateLabel.textContent = `${entry.count === stats.maxVotes ? '★ ' : ''}${formatShortDate(entry.date)}`;

        const countLabel = document.createElement('span');
        countLabel.className = 'ranking-score';
        countLabel.textContent = `${entry.count} / ${stats.activeParticipants}`;

        row.append(dateLabel, countLabel);
        miniList.appendChild(row);
      }
      topBox.appendChild(miniList);
    }

    // Box 2: Participants
    const peopleBox = document.createElement('div');
    peopleBox.className = 'info-box';
    const peopleTitle = document.createElement('h3');
    peopleTitle.className = 'info-box-title';
    peopleTitle.textContent = `Participantes (${stats.activeParticipants})`;
    peopleBox.appendChild(peopleTitle);

    const activePeople = participants.filter((p) => p.dates.length > 0);
    if (activePeople.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'card-subtitle';
      empty.textContent = 'Aún no ha votado nadie.';
      peopleBox.appendChild(empty);
    } else {
      const chips = document.createElement('div');
      chips.className = 'voter-chips';
      for (const p of activePeople) {
        const chip = document.createElement('span');
        chip.className = 'voter-chip';
        chip.textContent = `${p.name} (${p.dates.length})`;
        chips.appendChild(chip);
      }
      peopleBox.appendChild(chips);
    }

    infoGrid.append(topBox, peopleBox);
    panel.appendChild(infoGrid);

    // Actions bar
    const actionsRow = document.createElement('div');
    actionsRow.className = 'event-accordion-actions';

    const actionsGroup = document.createElement('div');
    actionsGroup.className = 'event-actions-group';

    const openLink = document.createElement('a');
    openLink.href = eventPath;
    openLink.className = 'btn btn-primary';
    openLink.textContent = event.votingOpen ? 'Abrir calendario y votar →' : 'Ver calendario →';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn';
    copyBtn.textContent = 'Copiar enlace';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(eventUrl);
        showToast('Enlace del evento copiado');
      } catch {
        showToast(eventUrl);
      }
    });

    const adminLink = document.createElement('a');
    adminLink.href = `/admin?event=${encodeURIComponent(event.id)}`;
    adminLink.className = 'btn';
    adminLink.textContent = 'Administrar';

    actionsGroup.append(openLink, copyBtn, adminLink);

    const urlCode = document.createElement('span');
    urlCode.className = 'event-uuid-code';
    urlCode.textContent = eventPath;

    actionsRow.append(actionsGroup, urlCode);
    panel.appendChild(actionsRow);

    article.appendChild(panel);
  }

  return article;
}

function renderEvents() {
  renderStats();
  els.eventsContainer.innerHTML = '';

  if (state.events.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'card empty-state';
    empty.innerHTML =
      '<p style="margin: 0 0 12px">No hay eventos activos en este momento.</p>';
    const link = document.createElement('a');
    link.href = '/admin?new=1';
    link.className = 'btn btn-primary';
    link.textContent = 'Crear primer evento en /admin';
    empty.appendChild(link);
    els.eventsContainer.appendChild(empty);
    return;
  }

  for (const item of state.events) {
    els.eventsContainer.appendChild(buildEventCard(item));
  }
}

async function loadEvents() {
  const res = await fetch('/api/events', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('No se pudieron cargar los eventos');
  }
  const data = await res.json();
  state.events = data.events || [];
  if (state.openEventId && !state.events.some((e) => e.event.id === state.openEventId)) {
    state.openEventId = null;
  }
  renderEvents();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    loadEvents().catch(() => {});
  }
});

loadEvents().catch(() => {
  els.totalEventsPill.textContent = 'Error al cargar';
  showToast('Error de conexión con el servidor');
});
