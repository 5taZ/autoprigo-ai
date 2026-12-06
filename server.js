require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const { calculateImport } = require('./lib/calculator');
const { getLiveRates } = require('./lib/rates');
const { askAiConsultant } = require('./lib/ai');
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
