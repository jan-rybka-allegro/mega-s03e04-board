import { ack, fetchIncidents } from './api.js';

const list = document.querySelector('[data-testid="incident-list"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const error = document.querySelector('[role="alert"]');
const confirmDialog = document.querySelector('[data-testid="confirm"]');
const confirmId = confirmDialog.querySelector('[data-confirm-id]');
const rows = new Map();
const acked = new Set();
const pending = new Set();
const formatter = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZoneName: 'short',
});
let fetching = false;
let confirmationId = null;

function showError(message) {
  error.textContent = message;
  error.hidden = !message;
}

function updateAction(row, id) {
  const action = row.querySelector('.action');
  if (acked.has(id)) {
    const mark = document.createElement('span');
    mark.dataset.testid = 'acked';
    mark.textContent = 'Acked';
    action.replaceChildren(mark);
    return;
  }
  let button = action.querySelector('button');
  if (!button) {
    button = document.createElement('button');
    button.type = 'button';
    button.dataset.testid = 'ack';
    button.textContent = 'Ack';
    button.setAttribute('aria-label', `Ack incident ${id}`);
    button.addEventListener('click', () => confirmAcknowledge(id));
    action.replaceChildren(button);
  }
  button.disabled = pending.has(id);
}

function confirmAcknowledge(id) {
  if (pending.has(id) || acked.has(id) || confirmDialog.open) return;
  confirmationId = id;
  confirmId.textContent = id;
  confirmDialog.returnValue = '';
  confirmDialog.showModal();
}

confirmDialog.addEventListener('close', () => {
  const id = confirmationId;
  confirmationId = null;
  if (id && confirmDialog.returnValue === 'ack') acknowledge(id);
});

async function acknowledge(id) {
  if (pending.has(id) || acked.has(id)) return;
  if (!rows.has(id)) {
    showError(`Incident ${id} is no longer available.`);
    return;
  }
  pending.add(id);
  updateAction(rows.get(id), id);
  try {
    await ack(id);
    acked.add(id);
    showError('');
  } catch {
    showError(`Could not acknowledge incident ${id}. Try again.`);
  } finally {
    pending.delete(id);
    if (rows.has(id)) updateAction(rows.get(id), id);
  }
}

function createRow(id) {
  const row = document.createElement('li');
  row.className = 'row';
  row.dataset.testid = 'incident-row';
  row.dataset.id = id;
  for (const className of ['id', 'sev', 'what']) {
    const span = document.createElement('span');
    span.className = className;
    row.append(span);
  }
  row.append(document.createElement('time'));
  const action = document.createElement('span');
  action.className = 'action';
  row.append(action);
  return row;
}

function render(incidents) {
  const ordered = [...incidents].sort((first, second) => Date.parse(second.openedAt) - Date.parse(first.openedAt));
  const present = new Set(ordered.map((incident) => incident.id));
  for (const [id, row] of rows) {
    if (!present.has(id)) {
      row.remove();
      rows.delete(id);
    }
  }
  let position = list.firstElementChild;
  for (const incident of ordered) {
    let row = rows.get(incident.id);
    if (!row) {
      row = createRow(incident.id);
      rows.set(incident.id, row);
    }
    row.dataset.severity = incident.severity;
    row.querySelector('.id').textContent = incident.id;
    row.querySelector('.sev').textContent = incident.severity;
    row.querySelector('.what').textContent = `${incident.service} · ${incident.region} · ${incident.summary}`;
    const time = row.querySelector('time');
    time.dateTime = incident.openedAt;
    time.textContent = formatter.format(new Date(incident.openedAt));
    updateAction(row, incident.id);
    if (row !== position) list.insertBefore(row, position);
    position = row.nextElementSibling;
  }
  empty.hidden = ordered.length > 0;
}

async function refresh() {
  if (fetching) return;
  fetching = true;
  try {
    const page = await fetchIncidents();
    render(page.incidents);
    loader.remove();
    showError('');
  } catch {
    showError('Could not load incidents. Retrying.');
  } finally {
    fetching = false;
  }
}

refresh();
setInterval(refresh, 2000);
