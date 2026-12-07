require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const { calculateImport } = require('./lib/calculator');
const { getLiveRates } = require('./lib/rates');
const { askAiConsultant, getAiStatus } = require('./lib/ai');
const {
  getLeads,
  createLead,
  updateLeadStatus,
  notifyManagerTelegram
} = require('./lib/leads');
const { startTelegramBot } = require('./lib/telegramBot');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const BRANDS_PATH = path.join(__dirname, 'config', 'brands.json');

app.use(cors());
app.use(express.json({ limit: '1mb' }));

const INDEX_HTML_PATH = path.join(__dirname, 'public', 'index.html');

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getDefaultPresetForBrand(brand) {
  const firstRegion = Array.isArray(brand.regions) && brand.regions[0] ? brand.regions[0] : 'europe';
  if (firstRegion === 'usa') {
    return {
      presetKey: 'usa_equinox',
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
    };
  }
  if (firstRegion === 'china') {
    return {
      presetKey: 'cn_byd',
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
    };
  }
  return {
    presetKey: 'eu_tiguan',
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
  };
}

// Главная страница с мгновенной SSR-подстановкой бренда и расчёта (ноль миганий при загрузке)
app.get(['/', '/index.html'], async (req, res) => {
  try {
    const cfg = loadConfig();
    const brand = getBrandConfig(req.query.brand);
    const liveRates = await getLiveRates(cfg.rates);
    const initialPreset = getDefaultPresetForBrand(brand);
    const initialCalc = calculateImport(initialPreset, brand, liveRates);

    const allBrands = Object.values(cfg.brands).map((b) => ({
      id: b.id,
      name: b.name,
      website: b.website,
      phone: b.phone,
      regions: b.regions
    }));

    const bootstrapPayload = {
      brand,
      rates: liveRates,
      allBrands,
      aiMode: process.env.GEMINI_API_KEY ? 'gemini_live' : 'demo_fallback',
      telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      initialPreset,
      initialCalc
    };

    const safeJson = JSON.stringify(bootstrapPayload).replace(/</g, '\\u003c');
    const nf = new Intl.NumberFormat('ru-RU');
    const sym = initialCalc.display.symbol;
    const usdRate = Number(liveRates.USD_TO_BYN || 3.04).toFixed(2);
    const eurRate = Number(liveRates.EUR_TO_BYN || 3.28).toFixed(2);
    const ratesLine = `${liveRates.dateLabel || 'Курс НБРБ'} · 1$ = ${usdRate} · 1€ = ${eurRate} BYN`;
    const altTotal =
      initialCalc.display.currency === 'EUR'
        ? `~$${nf.format(initialCalc.totals.totalUsd)}`
        : `~€${nf.format(initialCalc.totals.totalEur)}`;

    const brandCss = `<style>:root{--accent:${brand.accent || '#0F766E'};--accent-hover:${brand.accentHover || '#0D635C'};--accent-tint:${brand.accentTint || 'rgba(15,118,110,0.16)'};}</style><script>window.__INITIAL_DATA__=${safeJson};</script>`;

    let html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    html = html
      .replace('<!--__BOOTSTRAP__-->', brandCss)
      .replace(/__BRAND_TITLE__/g, escapeHtmlAttr(`${brand.name} — Расчёт пригона авто в Минск под ключ`))
      .replace(/__BRAND_SHORT__/g, escapeHtmlAttr(brand.shortName || 'AM'))
      .replace(/__BRAND_NAME__/g, escapeHtmlAttr(brand.name))
      .replace(/__BRAND_TAGLINE__/g, escapeHtmlAttr(brand.tagline))
      .replace(/__BRAND_PHONE__/g, escapeHtmlAttr(brand.phone))
      .replace(/__BRAND_PHONE_HREF__/g, escapeHtmlAttr(brand.phone.replace(/[^\d+]/g, '')))
      .replace(/__RATES_BADGE__/g, escapeHtmlAttr(ratesLine))
      .replace(/__INIT_PRICE__/g, String(initialPreset.price))
      .replace(/__INIT_CURR__/g, escapeHtmlAttr(initialPreset.currency))
      .replace(/__INIT_TOTAL__/g, escapeHtmlAttr(`${sym}${nf.format(initialCalc.display.total)}`))
      .replace(/__INIT_BYN__/g, escapeHtmlAttr(`~${nf.format(initialCalc.totals.totalByn)}\u00A0BYN`))
      .replace(/__INIT_ALT__/g, escapeHtmlAttr(altTotal))
      .replace(/__INIT_TIME__/g, escapeHtmlAttr(initialCalc.totals.deliveryTime))
      .replace(/__INIT_PHOTO__/g, escapeHtmlAttr(initialPreset.photo))
      .replace(/__INIT_PHOTO_ALT__/g, escapeHtmlAttr(initialPreset.photoAlt))
      .replace(/__INIT_PHOTO_LABEL__/g, escapeHtmlAttr(initialPreset.photoLabel));

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(html);
  } catch (err) {
    console.error('[SSR index error]', err);
    res.sendFile(INDEX_HTML_PATH);
  }
});

app.use(express.static(path.join(__dirname, 'public')));

function loadConfig() {
  const raw = fs.readFileSync(BRANDS_PATH, 'utf8');
  return JSON.parse(raw);
}

function getBrandConfig(brandId) {
  const cfg = loadConfig();
  const key = String(brandId || process.env.DEFAULT_BRAND || 'demo').toLowerCase();
  return cfg.brands[key] || cfg.brands.demo;
}

// 1. Получить конфиг бренда (и список брендов для режима продаж ?sales=1)
app.get('/api/config', async (req, res) => {
  const cfg = loadConfig();
  const brand = getBrandConfig(req.query.brand);
  const liveRates = await getLiveRates(cfg.rates);
  const allBrands = Object.values(cfg.brands).map((b) => ({
    id: b.id,
    name: b.name,
    website: b.website,
    phone: b.phone,
    regions: b.regions
  }));
  res.json({
    brand,
    rates: liveRates,
    allBrands,
    aiMode: process.env.GEMINI_API_KEY ? 'gemini_live' : 'demo_fallback',
    aiStatus: getAiStatus(),
    telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN)
  });
});

// 2. Расчёт стоимости пригона и растаможки в РБ
app.post('/api/calculate', async (req, res) => {
  try {
    const cfg = loadConfig();
    const brand = getBrandConfig(req.body.brandId);
    const liveRates = await getLiveRates(cfg.rates);
    const result = calculateImport(req.body, brand, liveRates);
    res.json({ ok: true, result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// 3. Чат с ИИ-консультантом
app.post('/api/chat', async (req, res) => {
  try {
    const { message, history, brandId, calculationContext } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ ok: false, error: 'Пустое сообщение' });
    }
    const brand = getBrandConfig(brandId);
    const data = await askAiConsultant({
      message: String(message).trim(),
      history,
      brand,
      calculationContext
    });
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 4. Приём горячего лида + мгновенная отправка менеджеру в Telegram
app.post('/api/leads', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.phone && !body.telegramUsername) {
      return res.status(400).json({
        ok: false,
        error: 'Укажите номер телефона или Telegram для связи'
      });
    }
    const brand = getBrandConfig(body.brandId);
    const lead = createLead({
      ...body,
      brandId: brand.id,
      brandName: brand.name
    });
    const tgNotify = await notifyManagerTelegram(lead);
    res.json({ ok: true, lead, telegramNotified: tgNotify.sent });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 5. CRM-панель заявок (/admin)
app.get('/api/leads', (req, res) => {
  const leads = getLeads(req.query.brand || 'all');
  res.json({ ok: true, leads });
});

app.patch('/api/leads/:id', (req, res) => {
  const updated = updateLeadStatus(req.params.id, req.body?.status);
  if (!updated) {
    return res.status(404).json({ ok: false, error: 'Заявка не найдена или неверный статус' });
  }
  res.json({ ok: true, lead: updated });
});

// Страница админки для менеджеров и презентации клиенту
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.listen(PORT, () => {
  console.log(`\n🚀 AutoPrigon AI запущен: http://localhost:${PORT}`);
  console.log(`💼 Режим продаж (переключатель брендов + ссылки): http://localhost:${PORT}/?sales=1`);
  console.log(`📊 CRM-панель заявок для менеджеров: http://localhost:${PORT}/admin\n`);
  startTelegramBot({ getBrandConfig });
});
