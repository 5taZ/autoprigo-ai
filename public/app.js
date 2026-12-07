const urlParams = new URLSearchParams(window.location.search);
let currentBrandId = urlParams.get('brand') || 'demo';
const isSalesMode = urlParams.get('sales') === '1';

let appConfig = null;
let lastCalculation = null;
let chatHistory = [];
let calcTimer = null;
let lastFocusedBeforeModal = null;

const numFmt = new Intl.NumberFormat('ru-RU');

const PRESETS = {
  eu_tiguan: {
    region: 'europe',
    engineType: 'ice',
    ageGroup: '3to5',
    price: 13500,
    currency: 'EUR',
    engineCc: 1500,
    useDecree140: false,
    photo: '/assets/car-tiguan.jpg',
    photoAlt: 'Volkswagen Tiguan 1.5 — пример авто из Европы',
    photoLabel: 'VW Tiguan 1.5 · Европа'
  },
  usa_equinox: {
    region: 'usa',
    engineType: 'ice',
    ageGroup: '3to5',
    price: 9500,
    currency: 'USD',
    engineCc: 1500,
    useDecree140: false,
    photo: '/assets/car-equinox.jpg',
    photoAlt: 'Chevrolet Equinox 1.5T — пример авто из США',
    photoLabel: 'Chevrolet Equinox 1.5T · США'
  },
  cn_byd: {
    region: 'china',
    engineType: 'electric',
    ageGroup: 'under3',
    price: 17500,
    currency: 'USD',
    engineCc: 0,
    useDecree140: false,
    photo: '/assets/car-byd.jpg',
    photoAlt: 'BYD Song Plus EV — пример электромобиля из Китая',
    photoLabel: 'BYD Song Plus EV · Китай'
  },
  eu_x3: {
    region: 'europe',
    engineType: 'ice',
    ageGroup: '3to5',
    price: 23500,
    currency: 'EUR',
    engineCc: 2000,
    useDecree140: false,
    photo: '/assets/car-bmwx3.jpg',
    photoAlt: 'BMW X3 2.0 — пример авто из Европы',
    photoLabel: 'BMW X3 2.0 · Европа'
  }
};

const REGION_DEFAULT_PHOTOS = {
  europe: { photo: '/assets/car-tiguan.jpg', alt: 'Volkswagen Tiguan — пример авто из Европы', label: 'VW Tiguan · Европа' },
  usa: { photo: '/assets/car-equinox.jpg', alt: 'Chevrolet Equinox — пример авто из США', label: 'Chevrolet Equinox · США' },
  china: { photo: '/assets/car-byd.jpg', alt: 'BYD Song Plus EV — пример авто из Китая', label: 'BYD Song Plus EV · Китай' },
  korea: { photo: '/assets/car-bmwx3.jpg', alt: 'BMW X3 — пример авто из Южной Кореи', label: 'BMW X3 · Южная Корея' }
};

function updateSpecimenPhoto(photoUrl, altText, labelText) {
  const img = document.getElementById('specimenImg');
  const cap = document.getElementById('specimenCaption');
  if (cap && labelText) cap.textContent = labelText;
  if (!img || !photoUrl) return;
  if (img.getAttribute('src') === photoUrl) return;
  img.classList.add('swapping');
  img.onload = () => img.classList.remove('swapping');
  img.onerror = () => img.classList.remove('swapping');
  img.src = photoUrl;
  if (altText) img.alt = altText;
}

const state = { ...PRESETS.eu_tiguan };

// Инициализация Telegram Mini App SDK (цвет шапки + тактильная отдача HapticFeedback)
const tgApp = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
if (tgApp) {
  tgApp.ready();
  tgApp.expand();
  try {
    if (typeof tgApp.setHeaderColor === 'function') tgApp.setHeaderColor('#EDEBE6');
    if (typeof tgApp.setBackgroundColor === 'function') tgApp.setBackgroundColor('#EDEBE6');
  } catch {
    // Игнорируем в старых версиях Telegram
  }
}

function haptic(type = 'select') {
  if (!tgApp || !tgApp.HapticFeedback) return;
  try {
    if (type === 'select') tgApp.HapticFeedback.selectionChanged();
    else if (type === 'light') tgApp.HapticFeedback.impactOccurred('light');
    else if (type === 'success') tgApp.HapticFeedback.notificationOccurred('success');
  } catch {
    // Без тактильной отдачи на десктопе
  }
}

function fmtMoney(n, symbol = '$') {
  return symbol + numFmt.format(Math.round(Number(n) || 0));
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

function setCurrencyButtons(currency) {
  document.querySelectorAll('.curr-btn').forEach((btn) => {
    const active = btn.dataset.currency === currency;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  document.getElementById('priceCurrSuffix').textContent = currency;
}

function clearPresetHighlight() {
  document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
}

function syncControlsFromState() {
  setSegmentGroup('#regionPills .seg-btn', 'region', state.region);
  setSegmentGroup('#enginePills .seg-btn', 'engine', state.engineType);
  setSegmentGroup('#agePills .seg-btn', 'age', state.ageGroup);
  setCurrencyButtons(state.currency);

  const priceInput = document.getElementById('priceInput');
  const priceRange = document.getElementById('priceRange');
  priceInput.value = state.price;
  priceRange.value = Math.min(65000, Math.max(3000, state.price));

  const ccGroup = document.getElementById('engineCcGroup');
  ccGroup.classList.toggle('hidden', state.engineType === 'electric');
  if (state.engineType !== 'electric') {
    const cc = state.engineCc || 1500;
    state.engineCc = cc;
    document.getElementById('ccInput').value = cc;
    document.getElementById('ccRange').value = Math.min(4500, Math.max(900, cc));
    document.getElementById('ccLitersLabel').textContent = (cc / 1000).toFixed(1) + '\u00A0л';
  }

  document.getElementById('decree140Toggle').checked = Boolean(state.useDecree140);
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

function applyCalculationResult(r) {
  const totalEl = document.getElementById('totalMain');
  const d = r.display;
  const sym = d.symbol;
  lastCalculation = r;

  totalEl.textContent = fmtMoney(d.total, sym);
  document.getElementById('totalByn').textContent = `~${fmtByn(r.totals.totalByn)}`;
  document.getElementById('totalAlt').textContent =
    d.currency === 'EUR'
      ? `~${fmtMoney(r.totals.totalUsd, '$')}`
      : `~${fmtMoney(r.totals.totalEur, '€')}`;
  document.getElementById('deliveryTime').textContent = r.totals.deliveryTime;

  const mobMain = document.getElementById('mobileTotalUsd');
  const mobByn = document.getElementById('mobileTotalByn');
  if (mobMain) mobMain.textContent = fmtMoney(d.total, sym);
  if (mobByn) mobByn.textContent = `~${fmtByn(r.totals.totalByn)} · смета ↓`;

  const savBadge = document.getElementById('savingsBadge');
  if (d.decree140Savings > 0) {
    savBadge.classList.remove('hidden');
    document.getElementById('savingsAmount').textContent = `−${fmtMoney(d.decree140Savings, sym)}`;
  } else {
    savBadge.classList.add('hidden');
  }

  const noteEl = document.getElementById('regionNote');
  if (r.totals.note) {
    noteEl.textContent = r.totals.note;
    noteEl.classList.remove('hidden');
  } else {
    noteEl.classList.add('hidden');
  }

  document.getElementById('bCarPrice').textContent = fmtMoney(d.carPrice, sym);
  document.getElementById('bAuction').textContent = fmtMoney(d.auctionFee, sym);
  document.getElementById('bDelivery').textContent = fmtMoney(d.delivery, sym);
  document.getElementById('bDuty').textContent = fmtMoney(d.finalDuty, sym);
  document.getElementById('bDutyRule').textContent = r.meta.dutyRuleLabel;

  const vatRow = document.getElementById('bVatRow');
  if (d.vat > 0) {
    vatRow.classList.remove('hidden');
    document.getElementById('bVat').textContent = fmtMoney(d.vat, sym);
  } else {
    vatRow.classList.add('hidden');
  }

  document.getElementById('bFees').textContent = fmtMoney(d.smallFees, sym);
  document.getElementById('bFeesSub').textContent =
    `Утильсбор ${r.breakdown.recyclingFeeByn} BYN + 120 BYN`;
  document.getElementById('bBroker').textContent = fmtMoney(d.brokerAndSvh, sym);
  document.getElementById('bBrokerSub').textContent = `~${r.breakdown.brokerAndSvhByn} BYN`;
  document.getElementById('bCommission').textContent = fmtMoney(d.commission, sym);
}

function applyBrandData(data) {
  appConfig = data;
  const b = data.brand;
  const r = data.rates || {};
  currentBrandId = b.id;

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

  const usdRate = Number(r.USD_TO_BYN || 3.04).toFixed(2);
  const eurRate = Number(r.EUR_TO_BYN || 3.28).toFixed(2);
  document.getElementById('ratesBadge').textContent =
    `${r.dateLabel || 'Курс НБРБ'} · 1$ = ${usdRate} · 1€ = ${eurRate} BYN`;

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

  if (data.initialPreset) {
    Object.assign(state, data.initialPreset);
    updateSpecimenPhoto(data.initialPreset.photo, data.initialPreset.photoAlt, data.initialPreset.photoLabel);
    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === data.initialPreset.presetKey);
    });
  } else if (Array.isArray(b.regions) && b.regions.length > 0 && !b.regions.includes(state.region)) {
    const fallbackPreset =
      b.regions[0] === 'usa'
        ? 'usa_equinox'
        : b.regions[0] === 'china'
          ? 'cn_byd'
          : 'eu_tiguan';
    Object.assign(state, PRESETS[fallbackPreset]);
    updateSpecimenPhoto(
      PRESETS[fallbackPreset].photo,
      PRESETS[fallbackPreset].photoAlt,
      PRESETS[fallbackPreset].photoLabel
    );
    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === fallbackPreset);
    });
  }

  syncControlsFromState();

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

  // Приветственное сообщение ИИ-консультанта (живой человеческий тон)
  chatHistory = [];
  document.getElementById('chatMessages').innerHTML = '';
  appendChatMessage(
    'assistant',
    `Напишите, какую машину и в каком бюджете рассматриваете — прикину цену под ключ в Минске по ставкам ЕТТ ЕАЭС и подскажу нюансы по Указу №140 или доставке.`
  );

  // Автозаполнение из Telegram WebApp
  if (tgApp && tgApp.initDataUnsafe && tgApp.initDataUnsafe.user) {
    const u = tgApp.initDataUnsafe.user;
    const fullName = [u.first_name, u.last_name].filter(Boolean).join(' ');
    const nameInput = document.getElementById('leadName');
    if (fullName && !nameInput.value) nameInput.value = fullName;
  }
}

async function loadBrand(brandId) {
  currentBrandId = brandId;
  const resp = await fetch(`/api/config?brand=${encodeURIComponent(brandId)}`);
  const data = await resp.json();
  applyBrandData(data);
  await recalculate(true);
}

async function recalculate(immediate = false) {
  const totalEl = document.getElementById('totalMain');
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
    applyCalculationResult(data.result);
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
        history: chatHistory.slice(0, -1).slice(-8),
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
      `${c.input.regionName} · ${c.input.engineLabel} · ${c.input.ageLabel} → ${fmtMoney(c.display.total, c.display.symbol)} под ключ` +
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

// Пресеты реальных авто
document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    haptic('select');
    Object.assign(state, preset);
    updateSpecimenPhoto(preset.photo, preset.photoAlt, preset.photoLabel);
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.toggle('active', b === btn));
    syncControlsFromState();
    recalculate();
  });
});

// Клавиатурная навигация стрелками для WAI-ARIA radiogroup (WCAG 2.2)
['#regionPills', '#enginePills', '#agePills'].forEach((groupSelector) => {
  const group = document.querySelector(groupSelector);
  if (!group) return;
  group.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const buttons = Array.from(group.querySelectorAll('.seg-btn'));
    const idx = buttons.indexOf(document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = buttons.length - 1;
    buttons[nextIdx].focus();
    buttons[nextIdx].click();
  });
});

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
    haptic('select');
    clearPresetHighlight();
    state.region = btn.dataset.region;
    setSegmentGroup('#regionPills .seg-btn', 'region', state.region);
    const regionMedia = REGION_DEFAULT_PHOTOS[state.region];
    if (regionMedia) updateSpecimenPhoto(regionMedia.photo, regionMedia.alt, regionMedia.label);
    recalculate();
  });
});

// Силовая установка
document.querySelectorAll('#enginePills .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    haptic('select');
    clearPresetHighlight();
    state.engineType = btn.dataset.engine;
    setSegmentGroup('#enginePills .seg-btn', 'engine', state.engineType);
    document.getElementById('engineCcGroup').classList.toggle('hidden', state.engineType === 'electric');
    if (state.engineType !== 'electric' && !state.engineCc) {
      state.engineCc = 1500;
      document.getElementById('ccInput').value = 1500;
      document.getElementById('ccRange').value = 1500;
      document.getElementById('ccLitersLabel').textContent = '1.5\u00A0л';
    }
    recalculate();
  });
});

// Возраст
document.querySelectorAll('#agePills .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    haptic('select');
    clearPresetHighlight();
    state.ageGroup = btn.dataset.age;
    setSegmentGroup('#agePills .seg-btn', 'age', state.ageGroup);
    recalculate();
  });
});

// Валюта: честная конвертация стоимости и мгновенная смена всех значков $ ↔ €
document.querySelectorAll('.curr-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextCurrency = btn.dataset.currency;
    if (nextCurrency === state.currency) return;
    haptic('select');

    const eurToUsd = (appConfig && appConfig.rates && Number(appConfig.rates.EUR_TO_USD)) || 1.0805;
    if (nextCurrency === 'EUR') {
      state.price = Math.max(1000, Math.round(state.price / eurToUsd / 100) * 100);
    } else {
      state.price = Math.max(1000, Math.round((state.price * eurToUsd) / 100) * 100);
    }

    state.currency = nextCurrency;
    clearPresetHighlight();
    setCurrencyButtons(nextCurrency);

    document.getElementById('priceInput').value = state.price;
    document.getElementById('priceRange').value = Math.min(65000, Math.max(3000, state.price));
    recalculate();
  });
});

// Цена
const priceInput = document.getElementById('priceInput');
const priceRange = document.getElementById('priceRange');
priceInput.addEventListener('input', () => {
  clearPresetHighlight();
  state.price = Number(priceInput.value) || 1000;
  priceRange.value = Math.min(65000, Math.max(3000, state.price));
  scheduleRecalc();
});
priceRange.addEventListener('input', () => {
  clearPresetHighlight();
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
  clearPresetHighlight();
  state.engineCc = Number(ccInput.value) || 1500;
  ccRange.value = Math.min(4500, Math.max(900, state.engineCc));
  syncCcLabel();
  scheduleRecalc();
});
ccRange.addEventListener('input', () => {
  clearPresetHighlight();
  state.engineCc = Number(ccRange.value);
  ccInput.value = state.engineCc;
  syncCcLabel();
  scheduleRecalc();
});

// Указ №140
document.getElementById('decree140Toggle').addEventListener('change', (e) => {
  haptic('select');
  state.useDecree140 = e.target.checked;
  recalculate();
});

// Модалка заявки + focus trap + скролл к смете с мобильной плашки
document.getElementById('openLeadHeaderBtn').addEventListener('click', () => { haptic('light'); openLeadModal(); });
document.getElementById('openLeadFromCalcBtn').addEventListener('click', () => { haptic('light'); openLeadModal(); });
document.getElementById('openLeadFromAboutBtn').addEventListener('click', () => { haptic('light'); openLeadModal(); });
const mobileStickyCta = document.getElementById('mobileStickyCta');
if (mobileStickyCta) mobileStickyCta.addEventListener('click', () => { haptic('light'); openLeadModal(); });
const mobileScrollReceiptBtn = document.getElementById('mobileScrollReceiptBtn');
if (mobileScrollReceiptBtn) {
  mobileScrollReceiptBtn.addEventListener('click', () => {
    haptic('select');
    const receipt = document.getElementById('receipt-section');
    if (receipt) receipt.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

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
      `Прокомментируй мой расчёт: ${lastCalculation.input.regionName}, ${lastCalculation.input.engineLabel}, ${lastCalculation.input.ageLabel}, итого ~${fmtMoney(lastCalculation.display.total, lastCalculation.display.symbol)}. Какие модели лучше рассмотреть в этот бюджет?`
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
    haptic('success');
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

// Мгновенный старт из SSR-данных (ноль мигания при обновлении страницы)
if (window.__INITIAL_DATA__ && window.__INITIAL_DATA__.brand) {
  applyBrandData(window.__INITIAL_DATA__);
  if (window.__INITIAL_DATA__.initialCalc) {
    applyCalculationResult(window.__INITIAL_DATA__.initialCalc);
  }
} else {
  loadBrand(currentBrandId);
}
