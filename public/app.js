const form = document.querySelector('#organize-form');
const directoryInput = document.querySelector('#directory');
const organizeButton = document.querySelector('#organize-button');
const connectionStatus = document.querySelector('#connection-status');
const connectionDot = document.querySelector('#connection-dot');
const activityDot = document.querySelector('#activity-dot');
const activityList = document.querySelector('#activity-list');
const activityEmpty = document.querySelector('#activity-empty');
const activityCount = document.querySelector('#activity-count');
const runStatus = document.querySelector('#run-status');
const groupingPicker = document.querySelector('.grouping-picker');
const groupingMemoryStatus = document.querySelector('#grouping-memory-status');
const activityById = new Map();
const approvalCards = new Map();

let running = false;
let stopAvailable = false;
let currentDirectory = '';
let groupingLoaded = false;
let groupingTouched = false;
let groupingSaveFailed = false;
let groupingSavePromise = Promise.resolve();

const groupingLabels = {
  by_type: 'By file type',
  by_topic: 'By project or topic',
  balanced: 'Balanced mix',
};

function setRunStatus(message, state) {
  runStatus.textContent = message;
  runStatus.dataset.state = state;
  activityDot.dataset.running = String(state === 'running');
}

async function checkStatus() {
  try {
    const response = await fetch('/api/status');
    const status = await response.json();
    connectionStatus.textContent = status.message;
    connectionDot.dataset.ready = status.ready ? 'true' : 'false';
    if (!groupingLoaded) {
      if (!groupingTouched && groupingLabels[status.savedGrouping]) {
        const savedOption = form.querySelector(`input[name="grouping"][value="${status.savedGrouping}"]`);
        if (savedOption) savedOption.checked = true;
      }
      groupingMemoryStatus.textContent = groupingLabels[status.savedGrouping]
        ? `Saved: ${groupingLabels[status.savedGrouping]}`
        : 'Default: balanced mix';
      groupingLoaded = true;
    }
  } catch {
    connectionStatus.textContent = 'Agent connection unavailable';
    connectionDot.dataset.ready = 'false';
  }
}

function resetActivity() {
  activityById.clear();
  approvalCards.clear();
  activityList.replaceChildren(activityEmpty);
  activityEmpty.hidden = false;
  activityCount.textContent = '0 calls';
}

function displayToolName(name) {
  return String(name || 'tool').replace(/^files_[a-f0-9]+__/, '').replace(/^files\./, '');
}

function showTool(event) {
  activityEmpty.hidden = true;
  const mapKey = event.callId ? `${event.turnId || ''}:${event.callId}` : `${event.source}:${event.name}:${JSON.stringify(event.arguments || {})}`;
  let row = activityById.get(mapKey);
  if (!row) {
    row = document.createElement('li');
    row.className = 'activity-item';
    row.dataset.phase = event.phase;
    const icon = document.createElement('span');
    icon.className = 'activity-icon';
    icon.textContent = event.phase === 'finished' ? '✓' : '↗';
    const main = document.createElement('div');
    main.className = 'activity-main';
    const name = document.createElement('div');
    name.className = 'activity-name';
    const args = document.createElement('div');
    args.className = 'activity-args';
    const phase = document.createElement('span');
    phase.className = 'activity-phase';
    main.append(name, args);
    row.append(icon, main, phase);
    row._parts = { icon, name, args, phase };
    activityById.set(mapKey, row);
    activityList.append(row);
  }
  row.dataset.phase = event.phase === 'finished' && event.result?.ok === false ? 'error' : event.phase;
  const { icon, name, args, phase } = row._parts;
  icon.textContent = row.dataset.phase === 'finished' ? '✓' : row.dataset.phase === 'error' ? '!' : '↗';
  name.textContent = displayToolName(event.name);
  const details = event.arguments && Object.keys(event.arguments).length
    ? JSON.stringify(event.arguments)
    : 'Arguments unavailable';
  args.textContent = `${details}${event.source === 'automatic completion' ? ' · automatic completion' : ''}`;
  phase.textContent = row.dataset.phase === 'finished' ? 'done' : row.dataset.phase === 'error' ? 'error' : 'running';
  activityCount.textContent = `${activityById.size} ${activityById.size === 1 ? 'call' : 'calls'}`;
}

function showApproval(event) {
  activityEmpty.hidden = true;
  const row = document.createElement('li');
  row.className = 'approval-item';
  row.dataset.state = 'pending';
  const heading = document.createElement('div');
  heading.className = 'approval-heading';
  heading.textContent = 'Approval needed';
  const message = document.createElement('p');
  message.className = 'approval-message';
  message.textContent = event.message || 'The agent wants to move a file into Confidential/.';
  const tool = document.createElement('div');
  tool.className = 'approval-tool';
  tool.textContent = displayToolName(event.tool);
  const args = document.createElement('pre');
  args.className = 'approval-args';
  args.textContent = JSON.stringify(event.arguments || {}, null, 2);
  const actions = document.createElement('div');
  actions.className = 'approval-actions';
  const approve = document.createElement('button');
  approve.className = 'approval-allow';
  approve.type = 'button';
  approve.textContent = 'Approve move';
  const deny = document.createElement('button');
  deny.className = 'approval-deny';
  deny.type = 'button';
  deny.textContent = 'Deny';
  actions.append(approve, deny);
  const responseStatus = document.createElement('div');
  responseStatus.className = 'approval-response';
  row.append(heading, message, tool, args, actions, responseStatus);
  activityList.append(row);
  approvalCards.set(event.approvalId, { row, actions, responseStatus });

  async function respond(decision) {
    approve.disabled = true;
    deny.disabled = true;
    responseStatus.textContent = 'Sending your response…';
    try {
      const response = await fetch('/api/approval', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ approvalId: event.approvalId, decision }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not send your response.');
      responseStatus.textContent = decision === 'approve' ? 'Approval sent.' : 'Denial sent.';
    } catch (error) {
      responseStatus.textContent = String(error?.message || error);
      approve.disabled = false;
      deny.disabled = false;
    }
  }
  approve.addEventListener('click', () => { void respond('approve'); });
  deny.addEventListener('click', () => { void respond('deny'); });
}

function resolveApproval(event) {
  const card = approvalCards.get(event.approvalId);
  if (!card) return;
  card.row.dataset.state = event.approved ? 'approved' : 'denied';
  card.actions.remove();
  card.responseStatus.textContent = event.approved ? 'Approved — the agent can move this file.' : 'Denied — the file will not be moved into Confidential/.';
}

function saveGroupingChoice() {
  groupingTouched = true;
  groupingSaveFailed = false;
  const grouping = form.querySelector('input[name="grouping"]:checked')?.value || 'balanced';
  groupingMemoryStatus.textContent = 'Saving choice…';
  groupingSavePromise = groupingSavePromise.catch(() => {}).then(async () => {
    const response = await fetch('/api/grouping', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grouping }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Could not save grouping choice.');
    groupingSaveFailed = false;
    groupingMemoryStatus.textContent = `Saved: ${groupingLabels[result.savedGrouping] || groupingLabels[grouping]}`;
  }).catch((error) => {
    groupingSaveFailed = true;
    groupingMemoryStatus.textContent = 'Could not save choice';
    setRunStatus(String(error?.message || error), 'error');
  });
}

async function stopOrganizer() {
  organizeButton.disabled = true;
  organizeButton.classList.add('stop-mode');
  organizeButton.querySelector('.button-label').textContent = 'Stopping…';
  try {
    const response = await fetch('/api/cancel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: currentDirectory || directoryInput.value }),
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 404) {
      stopAvailable = false;
      setRunStatus('No active organize run remains for this folder.', 'idle');
    } else if (!response.ok) {
      throw new Error(result.error || `Stop request failed (${response.status}).`);
    } else {
      stopAvailable = !result.stopped;
      setRunStatus(result.message || (result.stopped ? 'Organizer stopped.' : 'Stop requested.'), result.stopped ? 'done' : 'running');
    }
  } catch (error) {
    stopAvailable = true;
    setRunStatus(String(error?.message || error), 'error');
  } finally {
    organizeButton.disabled = false;
    const stoppingAvailable = running || stopAvailable;
    organizeButton.classList.toggle('stop-mode', stoppingAvailable);
    organizeButton.querySelector('.button-label').textContent = running ? 'Stop organizing' : stopAvailable ? 'Stop active run' : 'Organize folder';
    organizeButton.querySelector('.button-arrow').textContent = stoppingAvailable ? '×' : '↗';
  }
}

function handleEvent(event) {
  if (event.type === 'phase') {
    setRunStatus(event.message, 'running');
    return;
  }
  if (event.type === 'flatten-progress') {
    setRunStatus(`Flattening ${event.index} of ${event.total}: ${event.name}`, 'running');
    return;
  }
  if (event.type === 'flatten-warning' || event.type === 'notice') {
    setRunStatus(event.message, 'running');
    return;
  }
  if (event.type === 'scan-progress') {
    setRunStatus(`Checking for API-key patterns: ${event.index} of ${event.total} files`, 'running');
    return;
  }
  if (event.type === 'scan-warning') {
    setRunStatus(event.message, 'running');
    return;
  }
  if (event.type === 'tool') {
    showTool(event);
    return;
  }
  if (event.type === 'approval_required') {
    setRunStatus('Waiting for your approval before moving a confidential file.', 'running');
    showApproval(event);
    return;
  }
  if (event.type === 'approval_resolved') {
    resolveApproval(event);
    return;
  }
  if (event.type === 'done') {
    setRunStatus(event.message, event.status === 'completed' || event.status === 'cancelled' ? 'done' : 'error');
    return;
  }
  if (event.type === 'error') setRunStatus(event.message, 'error');
}

async function consumeEvents(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() || '';
    for (const chunk of chunks) {
      const line = chunk.split('\n').find((part) => part.startsWith('data: '));
      if (!line) continue;
      try { handleEvent(JSON.parse(line.slice(6))); } catch { /* Ignore malformed stream records. */ }
    }
    if (done) break;
  }
  if (buffer.trim()) {
    const line = buffer.split('\n').find((part) => part.startsWith('data: '));
    if (line) {
      try { handleEvent(JSON.parse(line.slice(6))); } catch { /* Ignore malformed final record. */ }
    }
  }
}

form.querySelectorAll('input[name="grouping"]').forEach((input) => {
  input.addEventListener('change', saveGroupingChoice);
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (running || stopAvailable) {
    await stopOrganizer();
    return;
  }
  if (!groupingLoaded) {
    setRunStatus('Loading the saved grouping choice…', 'running');
    return;
  }
  if (groupingSaveFailed) saveGroupingChoice();
  await groupingSavePromise;
  if (groupingSaveFailed) return;
  const grouping = form.querySelector('input[name="grouping"]:checked')?.value || 'balanced';
  void startOrganizer(grouping);
});

async function startOrganizer(grouping) {
  currentDirectory = directoryInput.value;
  running = true;
  groupingPicker.disabled = true;
  organizeButton.disabled = false;
  organizeButton.classList.add('stop-mode');
  organizeButton.querySelector('.button-label').textContent = 'Stop organizing';
  organizeButton.querySelector('.button-arrow').textContent = '×';
  resetActivity();
  const groupingLabel = groupingLabels[grouping] || groupingLabels.balanced;
  setRunStatus(`Starting the flattening pass · grouping ${groupingLabel.toLowerCase()}…`, 'running');

  try {
    const response = await fetch('/api/organize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: currentDirectory, grouping }),
    });
    if (!response.ok) {
      const problem = await response.json().catch(() => ({}));
      if (response.status === 409 && problem.active) {
        stopAvailable = true;
        setRunStatus(problem.error || 'An organize run is already active for this folder.', 'error');
        return;
      }
      throw new Error(problem.error || `Request failed (${response.status}).`);
    }
    await consumeEvents(response);
  } catch (error) {
    setRunStatus(String(error?.message || error), 'error');
  } finally {
    running = false;
    groupingPicker.disabled = false;
    organizeButton.disabled = false;
    organizeButton.classList.toggle('stop-mode', stopAvailable);
    organizeButton.querySelector('.button-label').textContent = stopAvailable ? 'Stop active run' : 'Organize folder';
    organizeButton.querySelector('.button-arrow').textContent = stopAvailable ? '×' : '↗';
    void checkStatus();
  }
}

void checkStatus();
setInterval(() => { if (!running) void checkStatus(); }, 10000);
