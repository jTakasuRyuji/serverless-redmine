const STORAGE_KEY = 'serverless_redmine_settings_v1';
const PAGE_LIMIT = 15;

const DEFAULT_SETTINGS = {
  baseUrl: 'http://127.0.0.1:8788',
  apiKey: 'test-api-key-12345',
  authMode: 'header', // 'header' | 'query' | 'basic'
};

const state = {
  settings: loadSettings(),
  user: null,
  projects: [],
  trackers: [],
  statuses: [],
  priorities: [],
  issues: [],
  totalCount: 0,
  offset: 0,
  deferredInstallPrompt: null,
};

const el = {
  connectionBadge: document.getElementById('connectionBadge'),
  connectionLabel: document.getElementById('connectionLabel'),
  installPwaBtn: document.getElementById('installPwaBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  openCreateBtn: document.getElementById('openCreateBtn'),
  statTotal: document.getElementById('statTotal'),
  statUser: document.getElementById('statUser'),
  statEndpoint: document.getElementById('statEndpoint'),
  statAuthMode: document.getElementById('statAuthMode'),
  filterProject: document.getElementById('filterProject'),
  filterStatus: document.getElementById('filterStatus'),
  filterTracker: document.getElementById('filterTracker'),
  filterPriority: document.getElementById('filterPriority'),
  filterSort: document.getElementById('filterSort'),
  refreshBtn: document.getElementById('refreshBtn'),
  issuesContainer: document.getElementById('issuesContainer'),
  prevPageBtn: document.getElementById('prevPageBtn'),
  nextPageBtn: document.getElementById('nextPageBtn'),
  pageInfo: document.getElementById('pageInfo'),
  settingsDialog: document.getElementById('settingsDialog'),
  settingsForm: document.getElementById('settingsForm'),
  inputBaseUrl: document.getElementById('inputBaseUrl'),
  inputApiKey: document.getElementById('inputApiKey'),
  inputAuthMode: document.getElementById('inputAuthMode'),
  testConnectionBtn: document.getElementById('testConnectionBtn'),
  connectionTestResult: document.getElementById('connectionTestResult'),
  issueDialog: document.getElementById('issueDialog'),
  issueForm: document.getElementById('issueForm'),
  issueModalTitle: document.getElementById('issueModalTitle'),
  issueIdInput: document.getElementById('issueIdInput'),
  issueProjectInput: document.getElementById('issueProjectInput'),
  issueTrackerInput: document.getElementById('issueTrackerInput'),
  issueStatusInput: document.getElementById('issueStatusInput'),
  issuePriorityInput: document.getElementById('issuePriorityInput'),
  issueSubjectInput: document.getElementById('issueSubjectInput'),
  issueDescriptionInput: document.getElementById('issueDescriptionInput'),
  issueDoneRatioInput: document.getElementById('issueDoneRatioInput'),
  issueDoneRatioValue: document.getElementById('issueDoneRatioValue'),
  issueMetaInfo: document.getElementById('issueMetaInfo'),
  deleteIssueBtn: document.getElementById('deleteIssueBtn'),
  toast: document.getElementById('toast'),
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      baseUrl: (parsed.baseUrl || DEFAULT_SETTINGS.baseUrl).replace(/\/+$/, ''),
      apiKey: parsed.apiKey || DEFAULT_SETTINGS.apiKey,
      authMode: ['header', 'query', 'basic'].includes(parsed.authMode)
        ? parsed.authMode
        : DEFAULT_SETTINGS.authMode,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, 3000);
}

function authModeLabel(mode) {
  if (mode === 'header') return 'X-Redmine-API-Key';
  if (mode === 'query') return '?key= Query';
  return 'HTTP Basic';
}

async function apiRequest(path, options = {}, overrideSettings = null) {
  const cfg = overrideSettings || state.settings;
  const baseUrl = cfg.baseUrl.replace(/\/+$/, '');
  const url = new URL(`${baseUrl}${path}`);

  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (cfg.authMode === 'header') {
    headers.set('X-Redmine-API-Key', cfg.apiKey);
  } else if (cfg.authMode === 'query') {
    url.searchParams.set('key', cfg.apiKey);
  } else if (cfg.authMode === 'basic') {
    headers.set('Authorization', `Basic ${btoa(`${cfg.apiKey}:unused`)}`);
  }

  const res = await fetch(url.toString(), {
    ...options,
    headers,
  });

  if (res.status === 204) {
    return null;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = Array.isArray(data.errors) ? data.errors.join(', ') : `HTTP ${res.status}`;
    throw new Error(errMsg);
  }

  return data;
}

function setConnectionStatus(ok, label) {
  el.connectionBadge.classList.remove('status-idle', 'status-ok', 'status-error');
  el.connectionBadge.classList.add(ok ? 'status-ok' : 'status-error');
  el.connectionLabel.textContent = label;
}

function renderSummary() {
  el.statEndpoint.textContent = state.settings.baseUrl;
  el.statAuthMode.textContent = authModeLabel(state.settings.authMode);
  el.statUser.textContent = state.user
    ? `${state.user.firstname} ${state.user.lastname} (${state.user.login})`
    : '-';
  el.statTotal.textContent = `${state.issues.length} / ${state.totalCount}`;
}

function populateSelect(selectEl, items, defaultLabel = null) {
  const prev = selectEl.value;
  selectEl.innerHTML = '';

  if (defaultLabel !== null) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = defaultLabel;
    selectEl.appendChild(opt);
  }

  for (const item of items) {
    const opt = document.createElement('option');
    opt.value = String(item.id);
    opt.textContent = item.name;
    selectEl.appendChild(opt);
  }

  if (prev && [...selectEl.options].some((o) => o.value === prev)) {
    selectEl.value = prev;
  }
}

function populateStatusFilter() {
  const prev = el.filterStatus.value || 'open';
  el.filterStatus.innerHTML = `
    <option value="open">未完了 (open)</option>
    <option value="closed">完了 (closed)</option>
    <option value="*">すべて (*)</option>
  `;
  for (const s of state.statuses) {
    const opt = document.createElement('option');
    opt.value = String(s.id);
    opt.textContent = `${s.name}${s.is_closed ? ' (終了)' : ''}`;
    el.filterStatus.appendChild(opt);
  }
  if ([...el.filterStatus.options].some((o) => o.value === prev)) {
    el.filterStatus.value = prev;
  }
}

function renderIssues() {
  if (state.issues.length === 0) {
    el.issuesContainer.innerHTML = `
      <div class="empty-state">
        <p>該当するチケットがありません。「+ 新規チケット」から作成できます。</p>
      </div>
    `;
  } else {
    el.issuesContainer.innerHTML = '';
    for (const issue of state.issues) {
      const card = document.createElement('article');
      card.className = 'issue-card';
      card.tabIndex = 0;

      const statusClass = issue.status?.is_closed ? 'badge-closed' : 'badge-open';
      const priorityClass = issue.priority?.id >= 3 ? 'badge-priority-high' : '';
      const updated = issue.updated_on ? issue.updated_on.replace('T', ' ').replace('Z', ' UTC') : '';

      card.innerHTML = `
        <div class="issue-card-top">
          <div class="issue-title-wrap">
            <span class="issue-id">#${issue.id}</span>
            <h3 class="issue-subject"></h3>
          </div>
          <div class="badges">
            <span class="badge">${escapeHtml(issue.tracker?.name || '')}</span>
            <span class="badge ${statusClass}">${escapeHtml(issue.status?.name || '')}</span>
            <span class="badge ${priorityClass}">${escapeHtml(issue.priority?.name || '')}</span>
          </div>
        </div>
        <div class="issue-card-bottom">
          <span>${escapeHtml(issue.project?.name || '')} • 作成: ${escapeHtml(issue.author?.name || '')}</span>
          <div class="progress-wrap">
            <div class="progress-bar"><div class="progress-fill" style="width:${Number(issue.done_ratio || 0)}%"></div></div>
            <span>${Number(issue.done_ratio || 0)}%</span>
            <span>• ${escapeHtml(updated)}</span>
          </div>
        </div>
      `;
      card.querySelector('.issue-subject').textContent = issue.subject;
      card.addEventListener('click', () => openEditIssueModal(issue.id));
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          openEditIssueModal(issue.id);
        }
      });

      el.issuesContainer.appendChild(card);
    }
  }

  const start = state.totalCount === 0 ? 0 : state.offset + 1;
  const end = Math.min(state.offset + state.issues.length, state.totalCount);
  el.pageInfo.textContent = `${start} - ${end} / ${state.totalCount}`;
  el.prevPageBtn.disabled = state.offset <= 0;
  el.nextPageBtn.disabled = state.offset + PAGE_LIMIT >= state.totalCount;
  renderSummary();
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function loadBootstrapAndIssues() {
  try {
    const [userRes, projRes, trackerRes, statusRes, prioRes] = await Promise.all([
      apiRequest('/users/current.json'),
      apiRequest('/projects.json?limit=100'),
      apiRequest('/trackers.json'),
      apiRequest('/issue_statuses.json'),
      apiRequest('/enumerations/issue_priorities.json'),
    ]);

    state.user = userRes.user;
    state.projects = projRes.projects || [];
    state.trackers = trackerRes.trackers || [];
    state.statuses = statusRes.issue_statuses || [];
    state.priorities = prioRes.issue_priorities || [];

    populateSelect(el.filterProject, state.projects, 'すべて');
    populateSelect(el.filterTracker, state.trackers, 'すべて');
    populateSelect(el.filterPriority, state.priorities, 'すべて');
    populateStatusFilter();

    populateSelect(el.issueProjectInput, state.projects);
    populateSelect(el.issueTrackerInput, state.trackers);
    populateSelect(el.issueStatusInput, state.statuses);
    populateSelect(el.issuePriorityInput, state.priorities);

    setConnectionStatus(true, `接続済: ${state.user.login}`);
    await loadIssues();
  } catch (err) {
    setConnectionStatus(false, '接続エラー');
    renderSummary();
    el.issuesContainer.innerHTML = `
      <div class="empty-state">
        <p>バックエンドへの接続に失敗しました: <strong>${escapeHtml(err.message)}</strong></p>
        <p>右上の「接続設定」から API URL / API キーを確認してください。</p>
      </div>
    `;
  }
}

async function loadIssues() {
  const params = new URLSearchParams();
  params.set('limit', String(PAGE_LIMIT));
  params.set('offset', String(state.offset));
  params.set('status_id', el.filterStatus.value || 'open');
  params.set('sort', el.filterSort.value || 'id:desc');

  if (el.filterProject.value) params.set('project_id', el.filterProject.value);
  if (el.filterTracker.value) params.set('tracker_id', el.filterTracker.value);
  if (el.filterPriority.value) params.set('priority_id', el.filterPriority.value);

  const res = await apiRequest(`/issues.json?${params.toString()}`);
  state.issues = res.issues || [];
  state.totalCount = Number(res.total_count ?? state.issues.length);
  renderIssues();
}

function openSettingsModal() {
  el.inputBaseUrl.value = state.settings.baseUrl;
  el.inputApiKey.value = state.settings.apiKey;
  el.inputAuthMode.value = state.settings.authMode;
  el.connectionTestResult.classList.add('hidden');
  el.settingsDialog.showModal();
}

function openCreateIssueModal() {
  if (state.projects.length === 0) {
    showToast('先にバックエンドへ接続してください');
    openSettingsModal();
    return;
  }

  el.issueModalTitle.textContent = '新規チケット作成';
  el.issueIdInput.value = '';
  el.issueProjectInput.value = String(state.projects[0]?.id || 1);
  el.issueTrackerInput.value = String(state.trackers[0]?.id || 1);
  el.issueStatusInput.value = String(state.statuses.find((s) => !s.is_closed)?.id || state.statuses[0]?.id || 1);
  el.issuePriorityInput.value = String(state.priorities.find((p) => p.is_default)?.id || state.priorities[0]?.id || 1);
  el.issueSubjectInput.value = '';
  el.issueDescriptionInput.value = '';
  el.issueDoneRatioInput.value = '0';
  el.issueDoneRatioValue.textContent = '0%';
  el.issueMetaInfo.classList.add('hidden');
  el.deleteIssueBtn.classList.add('hidden');
  el.issueDialog.showModal();
}

async function openEditIssueModal(issueId) {
  try {
    const res = await apiRequest(`/issues/${issueId}.json`);
    const issue = res.issue;

    el.issueModalTitle.textContent = `チケット #${issue.id} を編集`;
    el.issueIdInput.value = String(issue.id);
    el.issueProjectInput.value = String(issue.project.id);
    el.issueTrackerInput.value = String(issue.tracker.id);
    el.issueStatusInput.value = String(issue.status.id);
    el.issuePriorityInput.value = String(issue.priority.id);
    el.issueSubjectInput.value = issue.subject;
    el.issueDescriptionInput.value = issue.description || '';
    el.issueDoneRatioInput.value = String(issue.done_ratio || 0);
    el.issueDoneRatioValue.textContent = `${issue.done_ratio || 0}%`;
    el.issueMetaInfo.textContent = `作成: ${issue.created_on} | 更新: ${issue.updated_on}`;
    el.issueMetaInfo.classList.remove('hidden');
    el.deleteIssueBtn.classList.remove('hidden');
    el.issueDialog.showModal();
  } catch (err) {
    showToast(`詳細の取得に失敗しました: ${err.message}`);
  }
}

function bindEvents() {
  el.openSettingsBtn.addEventListener('click', openSettingsModal);
  el.connectionBadge.addEventListener('click', openSettingsModal);
  el.openCreateBtn.addEventListener('click', openCreateIssueModal);

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dialogId = btn.getAttribute('data-close-dialog');
      document.getElementById(dialogId)?.close();
    });
  });

  document.querySelectorAll('[data-preset-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      el.inputBaseUrl.value = btn.getAttribute('data-preset-url');
    });
  });

  el.testConnectionBtn.addEventListener('click', async () => {
    const candidate = {
      baseUrl: el.inputBaseUrl.value.trim().replace(/\/+$/, ''),
      apiKey: el.inputApiKey.value.trim(),
      authMode: el.inputAuthMode.value,
    };
    el.connectionTestResult.classList.remove('hidden', 'ok', 'err');
    el.connectionTestResult.textContent = '接続テスト中...';

    try {
      const res = await apiRequest('/users/current.json', {}, candidate);
      el.connectionTestResult.classList.add('ok');
      el.connectionTestResult.textContent = `接続成功: ${res.user.firstname} ${res.user.lastname} (${res.user.login})`;
    } catch (err) {
      el.connectionTestResult.classList.add('err');
      el.connectionTestResult.textContent = `接続失敗: ${err.message}`;
    }
  });

  el.settingsForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    state.settings = {
      baseUrl: el.inputBaseUrl.value.trim().replace(/\/+$/, ''),
      apiKey: el.inputApiKey.value.trim(),
      authMode: el.inputAuthMode.value,
    };
    saveSettings(state.settings);
    state.offset = 0;
    el.settingsDialog.close();
    await loadBootstrapAndIssues();
    showToast('接続設定を保存しました');
  });

  [el.filterProject, el.filterStatus, el.filterTracker, el.filterPriority, el.filterSort].forEach(
    (select) => {
      select.addEventListener('change', () => {
        state.offset = 0;
        loadIssues().catch((err) => showToast(`取得エラー: ${err.message}`));
      });
    }
  );

  el.refreshBtn.addEventListener('click', () => {
    loadIssues()
      .then(() => showToast('最新の一覧を取得しました'))
      .catch((err) => showToast(`取得エラー: ${err.message}`));
  });

  el.prevPageBtn.addEventListener('click', () => {
    state.offset = Math.max(0, state.offset - PAGE_LIMIT);
    loadIssues().catch((err) => showToast(`取得エラー: ${err.message}`));
  });

  el.nextPageBtn.addEventListener('click', () => {
    state.offset += PAGE_LIMIT;
    loadIssues().catch((err) => showToast(`取得エラー: ${err.message}`));
  });

  el.issueDoneRatioInput.addEventListener('input', () => {
    el.issueDoneRatioValue.textContent = `${el.issueDoneRatioInput.value}%`;
  });

  el.issueForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const issueId = el.issueIdInput.value;
    const payload = {
      issue: {
        project_id: Number(el.issueProjectInput.value),
        tracker_id: Number(el.issueTrackerInput.value),
        status_id: Number(el.issueStatusInput.value),
        priority_id: Number(el.issuePriorityInput.value),
        subject: el.issueSubjectInput.value.trim(),
        description: el.issueDescriptionInput.value,
        done_ratio: Number(el.issueDoneRatioInput.value),
      },
    };

    try {
      if (issueId) {
        await apiRequest(`/issues/${issueId}.json`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast(`チケット #${issueId} を更新しました`);
      } else {
        const res = await apiRequest('/issues.json', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(`チケット #${res.issue.id} を作成しました`);
      }
      el.issueDialog.close();
      await loadIssues();
    } catch (err) {
      showToast(`保存エラー: ${err.message}`);
    }
  });

  el.deleteIssueBtn.addEventListener('click', async () => {
    const issueId = el.issueIdInput.value;
    if (!issueId) return;
    if (!confirm(`チケット #${issueId} を削除しますか？`)) return;

    try {
      await apiRequest(`/issues/${issueId}.json`, { method: 'DELETE' });
      el.issueDialog.close();
      showToast(`チケット #${issueId} を削除しました`);
      await loadIssues();
    } catch (err) {
      showToast(`削除エラー: ${err.message}`);
    }
  });

  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    state.deferredInstallPrompt = ev;
    el.installPwaBtn.classList.remove('hidden');
  });

  el.installPwaBtn.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    el.installPwaBtn.classList.add('hidden');
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service Worker registration failed:', err);
    });
  });
}

bindEvents();
loadBootstrapAndIssues();
