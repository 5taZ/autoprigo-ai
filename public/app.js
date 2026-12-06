const urlParams = new URLSearchParams(window.location.search);
let currentBrandId = urlParams.get('brand') || 'demo';
const isSalesMode = urlParams.get('sales') === '1';

let appConfig = null;
let lastCalculation = null;
let chatHistory = [];
let calcTimer = null;
let lastFocusedBeforeModal = null;

const numFmt = new Intl.NumberFormat('ru-RU');

const state = {
  region: 'europe',
  engineType: 'ice',
  ageGroup: '3to5',
  price: 14000,
  currency: 'USD',
  engineCc: 1500,
  useDecree140: false
};

// Инициализация Telegram Mini App SDK (если открыто внутри Telegram)
const tgApp = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
if (tgApp) {
  tgApp.ready();
  tgApp.expand();
}

function fmtUsd(n) {
  return '$' + numFmt.format(Math.round(Number(n) || 0));
}

function fmtByn(n) {
  return numFmt.format(Math.round(Number(n) || 0)) + '\u00A0BYN';
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.setAttribute('aria-hidden', 'false');
  el.classList.add('visible');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    el.classList.remove('visible');
    el.setAttribute('aria-hidden', 'true');
  }, 2600);
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMessageHtml(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

function appendChatMessage(role, text) {
  const container = document.getElementById('chatMessages');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.innerHTML = formatMessageHtml(text);
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  return div;
}

function setSegmentGroup(selector, attr, activeValue) {
  document.querySelectorAll(selector).forEach((btn) => {
    const isMatch = btn.dataset[attr] === activeValue;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-checked', isMatch ? 'true' : 'false');
  });
}

function setActiveNav(sectionId) {
  document.querySelectorAll('.nav-link').forEach((link) => {
    const isMatch = link.dataset.nav === sectionId;
    link.classList.toggle('active', isMatch);
    if (isMatch) {
      link.setAttribute('aria-current', 'location');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

async function loadBrand(brandId) {
  currentBrandId = brandId;
  const resp = await fetch(`/api/config?brand=${encodeURIComponent(brandId)}`);
  const data = await resp.json();
  appConfig = data;

  const b = data.brand;
  document.documentElement.style.setProperty('--accent', b.accent || '#0F766E');
  document.documentElement.style.setProperty('--accent-hover', b.accentHover || '#0D635C');
  document.documentElement.style.setProperty('--accent-tint', b.accentTint || 'rgba(15, 118, 110, 0.16)');

  document.title = `${b.name} — Расчёт пригона авто в Минск под ключ`;
  document.getElementById('brandLogo').textContent = b.shortName || 'AM';
  document.getElementById('brandName').textContent = b.name;
  document.getElementById('brandTagline').textContent = b.tagline;

  const headerPhone = document.getElementById('headerPhone');
  headerPhone.textContent = b.phone;
  headerPhone.href = `tel:${b.phone.replace(/[^\d+]/g, '')}`;

  document.getElementById('ratesBadge').textContent = `Ставки РБ · ${data.rates.UPDATED_LABEL}`;
  document.getElementById('bCommissionLabel').textContent = `Комиссия ${b.name}`;
  document.getElementById('aiHeading').textContent = `ИИ-Консультант ${b.name} 24/7`;
  document.getElementById('aiModeBadge').textContent =
    data.aiMode === 'gemini_live' ? 'Gemini Live' : 'Онлайн 24/7';
  document.getElementById('modalBrandName').textContent = b.name;
  document.getElementById('footerBrand').textContent = `${b.name} · Минск`;

  // Раздел «Условия»
  document.getElementById('aboutTitle').textContent = `${b.name} — условия и офис в Минске`;
  document.getElementById('aboutTagline').textContent = b.tagline;
  const aboutPhone = document.getElementById('aboutPhone');
  aboutPhone.textContent = b.phone;
  aboutPhone.href = `tel:${b.phone.replace(/[^\d+]/g, '')}`;
  document.getElementById('aboutAddress').textContent = b.address;
  document.getElementById('aboutCommission').textContent = `$${b.commissionUsd} (фикс в договоре)`;
  document.getElementById('aboutWebsite').textContent = b.website;

  const benefitsEl = document.getElementById('aboutBenefits');
  benefitsEl.innerHTML = (b.benefits || [])
    .map(
      (item) =>
        `<li>
          <svg class="clause-mark" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M2.5 8.5l3.5 3.5L13.5 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/>
          </svg>
          <span>${escapeHtml(item)}</span>
        </li>`
    )
    .join('');

  // Приоритетный регион бренда
  if (Array.isArray(b.regions) && b.regions.length > 0 && !b.regions.includes(state.region)) {
    state.region = b.regions[0];
    setSegmentGroup('#regionPills .seg-btn', 'region', state.region);
  }

  // Режим презентации (?sales=1)
  if (isSalesMode) {
    const bar = document.getElementById('salesBar');
    bar.classList.remove('hidden');
    const switcher = document.getElementById('brandSwitcher');
    if (switcher.options.length === 0) {
      data.allBrands.forEach((item) => {
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = `${item.name} (${item.website})`;
        switcher.appendChild(opt);
      });
    }
    switcher.value = b.id;
  }

  // Приветственное сообщение ИИ-консультанта
  chatHistory = [];
  document.getElementById('chatMessages').innerHTML = '';
  appendChatMessage(
    'assistant',
    `Здравствуйте. Я ИИ-менеджер **${b.name}** в Минске. Отвечаю по актуальным ставкам ЕТТ ЕАЭС, льготе Указа №140, срокам логистики и подбору моделей под бюджет. Спросите прямо здесь или нажмите на любой вопрос выше.`
  );

  // Автозаполнение из Telegram WebApp
  if (tgApp && tgApp.initDataUnsafe && tgApp.initDataUnsafe.user) {
    const u = tgApp.initDataUnsafe.user;
    const fullName = [u.first_name, u.last_name].filter(Boolean).join(' ');
    const nameInput = document.getElementById('leadName');
    if (fullName && !nameInput.value) nameInput.value = fullName;
  }

  await recalculate(true);
}

async function recalculate(immediate = false) {
  const totalEl = document.getElementById('totalUsd');
  if (!immediate) {
    totalEl.classList.add('updating');
  }

  try {
    const resp = await fetch('/api/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...state,
        brandId: currentBrandId
      })
    });
    const data = await resp.json();
    if (!data.ok) return;

    const r = data.result;
    lastCalculation = r;

    totalEl.textContent = fmtUsd(r.totals.totalUsd);
    document.getElementById('totalByn').textContent = `~${fmtByn(r.totals.totalByn)}`;
    document.getElementById('deliveryTime').textContent = `Доставка ${r.totals.deliveryTime}`;

    const mobUsd = document.getElementById('mobileTotalUsd');
    const mobByn = document.getElementById('mobileTotalByn');
    if (mobUsd) mobUsd.textContent = fmtUsd(r.totals.totalUsd);
    if (mobByn) mobByn.textContent = `~${fmtByn(r.totals.totalByn)}`;

    const savBadge = document.getElementById('savingsBadge');
    if (r.breakdown.decree140SavingsUsd > 0) {
      savBadge.classList.remove('hidden');
      document.getElementById('savingsAmount').textContent = `−${fmtUsd(r.breakdown.decree140SavingsUsd)}`;
    } else {
      savBadge.classList.add('hidden');
    }

    document.getElementById('bCarPrice').textContent = fmtUsd(r.breakdown.carPriceUsd);
    document.getElementById('bAuction').textContent = fmtUsd(r.breakdown.auctionFeeUsd);
    document.getElementById('bDelivery').textContent = fmtUsd(r.breakdown.deliveryUsd);
    document.getElementById('bDuty').textContent = fmtUsd(r.breakdown.finalDutyUsd);
    document.getElementById('bDutyRule').textContent = r.meta.dutyRuleLabel;

    const vatRow = document.getElementById('bVatRow');
    if (r.breakdown.vatUsd > 0) {
      vatRow.classList.remove('hidden');
      document.getElementById('bVat').textContent = fmtUsd(r.breakdown.vatUsd);
    } else {
      vatRow.classList.add('hidden');
    }

    const totalSmallFees = r.breakdown.recyclingFeeUsd + r.breakdown.customsClearanceUsd;
    document.getElementById('bFees').textContent = fmtUsd(totalSmallFees);
    document.getElementById('bFeesSub').textContent =
      `Утильсбор ${r.breakdown.recyclingFeeByn} BYN + 120 BYN`;
    document.getElementById('bBroker').textContent = fmtUsd(r.breakdown.brokerAndSvhUsd);
    document.getElementById('bCommission').textContent = fmtUsd(r.breakdown.commissionUsd);
  } catch (err) {
    console.error('Calc error:', err);
  } finally {
    requestAnimationFrame(() => totalEl.classList.remove('updating'));
  }
}

function scheduleRecalc() {
  clearTimeout(calcTimer);
  calcTimer = setTimeout(() => recalculate(false), 60);
}

async function sendChatMessage(text) {
  const clean = String(text || '').trim();
  if (!clean) return;

  appendChatMessage('user', clean);
  chatHistory.push({ role: 'user', text: clean });

  const input = document.getElementById('chatInput');
  const btn = document.getElementById('chatSendBtn');
  input.value = '';
  btn.disabled = true;

  const typingEl = appendChatMessage('assistant', 'Формирую ответ…');

  try {
    const resp = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: clean,
        history: chatHistory.slice(-8),
        brandId: currentBrandId,
        calculationContext: lastCalculation
      })
    });
    const data = await resp.json();
    const reply = data.reply || 'Не удалось получить ответ. Повторите запрос или оставьте заявку менеджеру.';
    typingEl.innerHTML = formatMessageHtml(reply);
    chatHistory.push({ role: 'assistant', text: reply });
  } catch {
    typingEl.textContent = 'Нет связи с сервером. Проверьте подключение и отправьте вопрос ещё раз.';
  } finally {
    btn.disabled = false;
    const container = document.getElementById('chatMessages');
    container.scrollTop = container.scrollHeight;
  }
}

function clearFormErrors() {
  const errBox = document.getElementById('leadFormError');
  errBox.classList.add('hidden');
  errBox.textContent = '';
  document.querySelectorAll('#leadForm [aria-invalid="true"]').forEach((el) => {
    el.removeAttribute('aria-invalid');
  });
}

function getModalFocusable() {
  const modal = document.getElementById('leadModal');
  return Array.from(
    modal.querySelectorAll('button:not([disabled]):not(.hidden), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
  ).filter((el) => el.offsetParent !== null);
}

function openLeadModal() {
  lastFocusedBeforeModal = document.activeElement;
  const modal = document.getElementById('leadModal');
  const form = document.getElementById('leadForm');
  const success = document.getElementById('leadSuccess');
  clearFormErrors();
  form.classList.remove('hidden');
  success.classList.add('hidden');
  modal.classList.remove('closing');

  const summaryEl = document.getElementById('modalCalcSummary');
  if (lastCalculation) {
    const c = lastCalculation;
    summaryEl.textContent =
      `${c.input.regionName} · ${c.input.engineLabel} · ${c.input.ageLabel} → ${fmtUsd(c.totals.totalUsd)} под ключ` +
      (c.input.useDecree140 ? ' · Указ №140' : '');
    summaryEl.classList.remove('hidden');
  } else {
    summaryEl.classList.add('hidden');
  }

  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => {
    modal.classList.add('is-open');
    document.getElementById('leadName').focus();
  });
}

function closeLeadModal() {
  const modal = document.getElementById('leadModal');
  if (modal.classList.contains('hidden')) return;
  modal.classList.remove('is-open');
  modal.classList.add('closing');
  setTimeout(() => {
    modal.classList.add('hidden');
    modal.classList.remove('closing');
    modal.setAttribute('aria-hidden', 'true');
    if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
      lastFocusedBeforeModal.focus();
    }
  }, 150);
}

// Активный пункт верхней навигации + IntersectionObserver
document.querySelectorAll('.nav-link').forEach((link) => {
  link.addEventListener('click', () => setActiveNav(link.dataset.nav));
});

if ('IntersectionObserver' in window) {
  const navObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          setActiveNav(entry.target.id);
        }
      });
    },
    { rootMargin: '-25% 0px -60% 0px' }
  );
  ['calculator', 'ai-section', 'conditions-section'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) navObserver.observe(el);
  });
}

// Регион
document.querySelectorAll('#regionPills .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.region = btn.dataset.region;
    setSegmentGroup('#regionPills .seg-btn', 'region', state.region);
    recalculate();
  });
});

// Силовая установка
document.querySelectorAll('#enginePills .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.engineType = btn.dataset.engine;
    setSegmentGroup('#enginePills .seg-btn', 'engine', state.engineType);
    document.getElementById('engineCcGroup').classList.toggle('hidden', state.engineType === 'electric');
    recalculate();
  });
});

// Возраст
document.querySelectorAll('#agePills .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.ageGroup = btn.dataset.age;
    setSegmentGroup('#agePills .seg-btn', 'age', state.ageGroup);
    recalculate();
  });
});

// Валюта
document.querySelectorAll('.curr-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.curr-btn').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    state.currency = btn.dataset.currency;
    document.getElementById('priceCurrSuffix').textContent = state.currency;
    recalculate();
  });
});

// Цена
const priceInput = document.getElementById('priceInput');
const priceRange = document.getElementById('priceRange');
priceInput.addEventListener('input', () => {
  state.price = Number(priceInput.value) || 1000;
  priceRange.value = Math.min(65000, Math.max(3000, state.price));
  scheduleRecalc();
});
priceRange.addEventListener('input', () => {
  state.price = Number(priceRange.value);
  priceInput.value = state.price;
  scheduleRecalc();
});

// Объём двигателя
const ccInput = document.getElementById('ccInput');
const ccRange = document.getElementById('ccRange');
function syncCcLabel() {
  document.getElementById('ccLitersLabel').textContent = (state.engineCc / 1000).toFixed(1) + '\u00A0л';
}
ccInput.addEventListener('input', () => {
  state.engineCc = Number(ccInput.value) || 1500;
  ccRange.value = Math.min(4500, Math.max(900, state.engineCc));
  syncCcLabel();
  scheduleRecalc();
});
ccRange.addEventListener('input', () => {
  state.engineCc = Number(ccRange.value);
  ccInput.value = state.engineCc;
  syncCcLabel();
  scheduleRecalc();
});

// Указ №140
document.getElementById('decree140Toggle').addEventListener('change', (e) => {
  state.useDecree140 = e.target.checked;
  recalculate();
});

// Модалка заявки + focus trap
document.getElementById('openLeadHeaderBtn').addEventListener('click', openLeadModal);
document.getElementById('openLeadFromCalcBtn').addEventListener('click', openLeadModal);
document.getElementById('openLeadFromAboutBtn').addEventListener('click', openLeadModal);
const mobileStickyCta = document.getElementById('mobileStickyCta');
if (mobileStickyCta) mobileStickyCta.addEventListener('click', openLeadModal);

document.getElementById('closeLeadModal').addEventListener('click', closeLeadModal);
document.getElementById('leadSuccessClose').addEventListener('click', closeLeadModal);
document.getElementById('leadModal').addEventListener('click', (e) => {
  if (e.target.id === 'leadModal') closeLeadModal();
});

document.addEventListener('keydown', (e) => {
  const modal = document.getElementById('leadModal');
  if (modal.classList.contains('hidden')) return;

  if (e.key === 'Escape') {
    e.preventDefault();
    closeLeadModal();
    return;
  }

  if (e.key === 'Tab') {
    const focusables = getModalFocusable();
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

// Спросить ИИ о текущем расчёте
document.getElementById('askAiAboutCalcBtn').addEventListener('click', () => {
  document.getElementById('ai-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  setActiveNav('ai-section');
  if (lastCalculation) {
    sendChatMessage(
      `Прокомментируй мой расчёт: ${lastCalculation.input.regionName}, ${lastCalculation.input.engineLabel}, ${lastCalculation.input.ageLabel}, итого ~${fmtUsd(lastCalculation.totals.totalUsd)}. Какие модели лучше рассмотреть в этот бюджет?`
    );
  }
});

// Отправка вопроса в чат
document.getElementById('chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  sendChatMessage(document.getElementById('chatInput').value);
});

document.querySelectorAll('.suggest-btn').forEach((btn) => {
  btn.addEventListener('click', () => sendChatMessage(btn.dataset.q));
});

// Отправка формы заявки с inline-валидацией
document.getElementById('leadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFormErrors();

  const nameEl = document.getElementById('leadName');
  const phoneEl = document.getElementById('leadPhone');
  const errBox = document.getElementById('leadFormError');

  if (!nameEl.value.trim()) {
    nameEl.setAttribute('aria-invalid', 'true');
    errBox.textContent = 'Укажите ваше имя, чтобы менеджер знал, как к вам обратиться.';
    errBox.classList.remove('hidden');
    nameEl.focus();
    return;
  }

  if (phoneEl.value.trim().length < 7) {
    phoneEl.setAttribute('aria-invalid', 'true');
    errBox.textContent = 'Введите корректный номер телефона (например, +375 29 123-45-67).';
    errBox.classList.remove('hidden');
    phoneEl.focus();
    return;
  }

  const submitBtn = document.getElementById('leadSubmitBtn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Отправка…';

  const tgUser =
    tgApp && tgApp.initDataUnsafe && tgApp.initDataUnsafe.user && tgApp.initDataUnsafe.user.username
      ? '@' + tgApp.initDataUnsafe.user.username
      : '';

  try {
    const resp = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandId: currentBrandId,
        source: tgApp && tgApp.initData ? 'telegram_mini_app' : 'web_calculator',
        name: nameEl.value.trim(),
        phone: phoneEl.value.trim(),
        telegramUsername: tgUser,
        desiredCar: document.getElementById('leadCar').value.trim(),
        budgetUsd: lastCalculation ? lastCalculation.totals.totalUsd : null,
        comment: document.getElementById('leadComment').value.trim(),
        calculation: lastCalculation
      })
    });
    const data = await resp.json();
    if (!data.ok) {
      errBox.textContent = data.error || 'Не удалось сохранить заявку. Попробуйте ещё раз.';
      errBox.classList.remove('hidden');
      return;
    }
    document.getElementById('leadForm').classList.add('hidden');
    document.getElementById('leadSuccess').classList.remove('hidden');
    document.getElementById('leadSuccessText').textContent =
      `Заявка ${data.lead.id} передана менеджеру ${appConfig.brand.name}. Свяжемся в ближайшее время.`;
    document.getElementById('leadForm').reset();
    document.getElementById('leadSuccessClose').focus();
  } catch {
    errBox.textContent = 'Нет соединения с сервером. Проверьте интернет и отправьте заявку повторно.';
    errBox.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Отправить заявку менеджеру';
  }
});

// Переключатель брендов в режиме презентации
document.getElementById('brandSwitcher').addEventListener('change', (e) => {
  const newBrand = e.target.value;
  const nextUrl = `${window.location.pathname}?brand=${encodeURIComponent(newBrand)}&sales=1`;
  window.history.replaceState({}, '', nextUrl);
  loadBrand(newBrand);
});

document.getElementById('copyClientLinkBtn').addEventListener('click', async () => {
  const btn = document.getElementById('copyClientLinkBtn');
  const clientUrl = `${window.location.origin}/?brand=${encodeURIComponent(currentBrandId)}`;
  try {
    await navigator.clipboard.writeText(clientUrl);
    btn.textContent = 'Ссылка скопирована';
    showToast(`Скопировано: ${clientUrl}`);
    setTimeout(() => {
      btn.textContent = 'Скопировать ссылку клиенту';
    }, 1800);
  } catch {
    showToast(clientUrl);
  }
});

// Старт
loadBrand(currentBrandId);
