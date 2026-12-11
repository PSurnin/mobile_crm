const statusNames = {
  new: "Новая",
  in_progress: "В работе",
  won: "Выполнена",
  lost: "Отклонена",
};
const transitions = {
  new: ["in_progress", "lost"],
  in_progress: ["won", "lost"],
};
const pageSize = 20;
const byId = (id) => document.getElementById(id);
const loginForm = byId("login-form");
const filters = byId("filters");
const leadList = byId("lead-list");
const statusForm = byId("status-form");
const statusInput = byId("status");
const amountInput = byId("amount");
const reasonInput = byId("reason");
const inviteDialog = byId("invite-dialog");
const inviteInput = byId("invite-url");
let session = null;
let listRequest = null;
let statusFilter = "new";
let offset = 0;
let selectedLead = null;
let saving = false;

class ApiError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function request(path, { method = "GET", data, signal } = {}) {
  const activeSession = session;
  const headers = {};
  if (activeSession) headers.Authorization = `Bearer ${activeSession.token}`;
  if (data !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(path, {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: signal ?? activeSession?.controller.signal,
    cache: "no-store",
  });

  if (response.status === 401 && activeSession === session && activeSession) {
    showLogin("Сеанс завершён. Войдите снова.");
  }
  if (session !== activeSession) throw new DOMException("Session changed", "AbortError");
  if (!response.ok) throw new ApiError(response.status);
  return response.json();
}

function showLogin(message = "") {
  session?.controller.abort();
  session = null;
  listRequest?.abort();
  listRequest = null;
  statusFilter = "new";
  offset = 0;
  saving = false;
  leadList.replaceChildren();
  renderDetail(null);
  inviteDialog.close();
  inviteInput.value = "";
  byId("workspace").hidden = true;
  byId("account-actions").hidden = true;
  byId("login-view").hidden = false;
  byId("login-error").textContent = message;
  byId("email").focus();
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter;
  const email = byId("email").value.trim();
  const password = byId("password").value;
  button.disabled = true;
  byId("login-error").textContent = "";
  try {
    const { access_token: token } = await request("/auth/login", {
      method: "POST",
      data: { email, password },
    });
    session = { token, controller: new AbortController() };
    loginForm.reset();
    byId("login-view").hidden = true;
    byId("workspace").hidden = false;
    byId("account-actions").hidden = false;
    byId("refresh").focus();
    void loadLeads();
  } catch (error) {
    byId("login-error").textContent = error.status === 401
      ? "Неверный email или пароль."
      : "Не удалось войти. Попробуйте ещё раз.";
  } finally {
    button.disabled = false;
  }
});

function setBadge(badge, status) {
  badge.dataset.status = status;
  badge.textContent = Object.hasOwn(statusNames, status) ? statusNames[status] : status;
}

function markSelectedRow() {
  for (const row of leadList.querySelectorAll("button")) {
    if (row.dataset.id === selectedLead?.public_id) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  }
}

function createLeadRow(lead) {
  const row = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lead-row";
  button.dataset.id = lead.public_id;

  const summary = document.createElement("span");
  const name = document.createElement("span");
  name.className = "lead-name";
  name.textContent = lead.name;
  const phone = document.createElement("span");
  phone.className = "lead-phone";
  phone.textContent = lead.phone;
  summary.append(name, phone);

  const badge = document.createElement("span");
  badge.className = "badge";
  setBadge(badge, lead.status);
  button.append(summary, badge);
  button.addEventListener("click", () => {
    renderDetail(lead);
    byId("detail-title").focus();
  });
  row.append(button);
  return row;
}

async function loadLeads(pageOffset = 0) {
  listRequest?.abort();
  const controller = new AbortController();
  listRequest = controller;
  const message = byId("list-message");
  const pagination = byId("pagination");
  const query = new URLSearchParams({ limit: pageSize + 1, offset: pageOffset });
  if (statusFilter) query.set("status", statusFilter);
  for (const button of filters.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.status === statusFilter));
  }
  leadList.replaceChildren();
  pagination.hidden = true;
  message.textContent = "Загружаем заявки…";
  try {
    const leads = await request(`/leads/list?${query}`, { signal: controller.signal });
    if (listRequest !== controller || !session) return;
    if (!leads.length && pageOffset > 0) {
      void loadLeads(Math.max(0, pageOffset - pageSize));
      return;
    }

    offset = pageOffset;
    leadList.replaceChildren(...leads.slice(0, pageSize).map(createLeadRow));
    markSelectedRow();
    message.textContent = leads.length ? "" : "Заявок с этим фильтром пока нет.";
    const hasNext = leads.length > pageSize;
    pagination.hidden = !offset && !hasNext;
    byId("previous").disabled = offset === 0;
    byId("next").disabled = !hasNext;
    byId("page-number").textContent = `Страница ${offset / pageSize + 1}`;
  } catch (error) {
    if (error.name !== "AbortError" && listRequest === controller) {
      message.textContent = "Не удалось загрузить заявки. Нажмите «Обновить».";
    }
  }
}

function setContact(id, value, href) {
  const link = byId(id);
  link.textContent = value;
  if (href) link.href = href;
  else link.removeAttribute("href");
}

function renderDetail(lead) {
  selectedLead = lead;
  const detailStatus = byId("detail-status");
  byId("detail-title").textContent = lead?.name ?? "Карточка заявки";
  detailStatus.hidden = !lead;
  byId("detail-placeholder").hidden = Boolean(lead);
  byId("detail-content").hidden = !lead;
  byId("detail-message").textContent = "";
  statusForm.reset();
  markSelectedRow();

  const phone = lead?.phone ?? "";
  const number = phone.replace(/[^\d+]/g, "");
  const email = lead?.email ?? "";
  setContact("detail-phone", phone, number ? `tel:${number}` : "");
  setContact("detail-email", email, email ? `mailto:${encodeURIComponent(email).replace("%40", "@")}` : "");

  const outcome = lead?.amount ?? lead?.lost_reason ?? "";
  byId("outcome-label").textContent = lead?.status === "won" ? "Сумма" : "Причина отказа";
  byId("outcome-value").textContent = outcome;
  byId("outcome-label").hidden = byId("outcome-value").hidden = outcome === "";

  if (lead) setBadge(detailStatus, lead.status);
  const options = transitions[lead?.status] ?? [];
  statusInput.replaceChildren(new Option("Выберите статус", ""));
  for (const status of options) statusInput.add(new Option(statusNames[status], status));
  statusForm.hidden = options.length === 0;
  byId("save-status").disabled = saving;
  updateStatusFields();
}

function updateStatusFields() {
  const needsAmount = statusInput.value === "won";
  const needsReason = statusInput.value === "lost";
  byId("amount-field").hidden = !needsAmount;
  byId("reason-field").hidden = !needsReason;
  amountInput.required = needsAmount;
  reasonInput.required = needsReason;
}

statusForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (saving || !session || !selectedLead) return;
  const activeSession = session;
  const leadId = selectedLead.public_id;
  const message = byId("detail-message");
  const data = { status: statusInput.value };
  if (data.status === "won") {
    const amount = amountInput.value.trim().replace(",", ".");
    if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(amount)) {
      message.textContent = "Введите сумму до 10 цифр и до двух знаков после запятой.";
      amountInput.focus();
      return;
    }
    data.amount = amount;
  }
  if (data.status === "lost") {
    data.lost_reason = reasonInput.value.trim();
    if (!data.lost_reason) {
      message.textContent = "Укажите причину отказа.";
      reasonInput.focus();
      return;
    }
  }

  saving = true;
  byId("save-status").disabled = true;
  message.textContent = "Сохраняем статус…";
  try {
    const lead = await request(`/leads/update/${encodeURIComponent(leadId)}/status`, {
      method: "PATCH",
      data,
    });
    if (activeSession !== session) return;
    if (selectedLead?.public_id === leadId) {
      renderDetail(lead);
      message.textContent = "Статус обновлён.";
    }
    void loadLeads(offset);
  } catch (error) {
    if (error.name === "AbortError" || activeSession !== session) return;
    if (error.status === 404 || error.status === 409) {
      if (selectedLead?.public_id === leadId) renderDetail(null);
      await loadLeads(offset);
      if (activeSession === session && !byId("list-message").textContent) {
        byId("list-message").textContent = "Заявка изменилась. Выберите её из обновлённого списка.";
      }
    } else if (error.status === 422 && selectedLead?.public_id === leadId) {
      message.textContent = "Не удалось изменить статус. Проверьте поля и актуальный статус заявки.";
    } else {
      const notice = selectedLead?.public_id === leadId ? message : byId("list-message");
      notice.textContent = "Не удалось подтвердить обновление. Обновите список перед повтором.";
    }
  } finally {
    if (activeSession === session) {
      saving = false;
      byId("save-status").disabled = false;
    }
  }
});

byId("open-invite").addEventListener("click", async () => {
  const message = byId("invite-message");
  const copy = byId("copy-invite");
  inviteInput.value = "";
  copy.disabled = true;
  message.textContent = "Получаем ссылку…";
  inviteDialog.showModal();
  try {
    const { url } = await request("/users/invite-link");
    const link = new URL(url.startsWith("t.me/") ? `https://${url}` : url);
    if (link.origin !== "https://t.me") throw new Error("Invalid invite URL");
    if (!inviteDialog.open) return;
    inviteInput.value = link.href;
    copy.disabled = false;
    message.textContent = "";
  } catch (error) {
    if (error.name !== "AbortError" && inviteDialog.open) {
      message.textContent = "Не удалось получить ссылку. Откройте окно ещё раз.";
    }
  }
});

byId("copy-invite").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(inviteInput.value);
    byId("invite-message").textContent = "Ссылка скопирована.";
  } catch {
    inviteInput.select();
    byId("invite-message").textContent = "Скопируйте выделенную ссылку.";
  }
});

filters.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-status]");
  if (!button || statusFilter === button.dataset.status) return;
  statusFilter = button.dataset.status;
  offset = 0;
  renderDetail(null);
  void loadLeads();
});
byId("refresh").addEventListener("click", () => {
  renderDetail(null);
  void loadLeads(offset);
});
byId("previous").addEventListener("click", () => {
  renderDetail(null);
  void loadLeads(Math.max(0, offset - pageSize));
});
byId("next").addEventListener("click", () => {
  renderDetail(null);
  void loadLeads(offset + pageSize);
});
byId("logout").addEventListener("click", () => showLogin());
statusInput.addEventListener("change", updateStatusFields);
