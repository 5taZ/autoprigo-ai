const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const LEADS_FILE = path.join(DATA_DIR, 'leads.json');

function ensureStorage() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(LEADS_FILE)) {
    fs.writeFileSync(LEADS_FILE, '[]', 'utf8');
  }
}

function getLeads(brandFilter = null) {
  ensureStorage();
  try {
    const raw = fs.readFileSync(LEADS_FILE, 'utf8');
    const leads = JSON.parse(raw);
    if (!Array.isArray(leads)) return [];
    const sorted = leads.sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );
    if (brandFilter && brandFilter !== 'all') {
      return sorted.filter((l) => l.brandId === brandFilter);
    }
    return sorted;
  } catch {
    return [];
  }
}

function saveLeads(leads) {
  ensureStorage();
  fs.writeFileSync(LEADS_FILE, JSON.stringify(leads, null, 2), 'utf8');
}

function createLead(payload) {
  const leads = getLeads();
  const lead = {
    id: `LD-${Date.now().toString(36).toUpperCase()}`,
    brandId: payload.brandId || 'demo',
    brandName: payload.brandName || 'AutoImport Minsk',
    source: payload.source || 'web_mini_app',
    name: String(payload.name || '').trim().slice(0, 100),
    phone: String(payload.phone || '').trim().slice(0, 60),
    telegramUsername: String(payload.telegramUsername || '').trim().slice(0, 60),
    desiredCar: String(payload.desiredCar || '').trim().slice(0, 160),
    budgetUsd: payload.budgetUsd ? Number(payload.budgetUsd) : null,
    comment: String(payload.comment || '').trim().slice(0, 500),
    calculation: payload.calculation || null,
    status: 'new',
    createdAt: new Date().toISOString()
  };

  leads.unshift(lead);
  saveLeads(leads);
  return lead;
}

function updateLeadStatus(id, status) {
  const allowed = ['new', 'in_work', 'won', 'closed'];
  if (!allowed.includes(status)) return null;
  const leads = getLeads();
  const idx = leads.findIndex((l) => l.id === id);
  if (idx === -1) return null;
  leads[idx].status = status;
  leads[idx].updatedAt = new Date().toISOString();
  saveLeads(leads);
  return leads[idx];
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatLeadForTelegram(lead, useCustomEmoji = true) {
  const icon = (id, fb) =>
    useCustomEmoji ? `<tg-emoji emoji-id="${id}">${fb}</tg-emoji>` : fb;

  const lines = [
    `${icon('5222148368955877900', '🔥')} <b>Новая заявка · ${escapeHtml(lead.brandName)}</b>`,
    `<code>${lead.id}</code> · ${lead.source === 'telegram_bot' ? 'Telegram-бот' : 'Калькулятор'}`,
    ``,
    `${icon('5771887475421090729', '👤')} <b>Клиент:</b> ${escapeHtml(lead.name || 'Не указано')}`,
    `${icon('5258020476977946656', '📞')} <b>Телефон:</b> ${escapeHtml(lead.phone || 'Не указан')}`,
    lead.telegramUsername ? `${icon('5258215846450305872', '💬')} <b>Telegram:</b> ${escapeHtml(lead.telegramUsername)}` : null,
    lead.desiredCar ? `${icon('5445085952194124000', '🚗')} <b>Интересует:</b> ${escapeHtml(lead.desiredCar)}` : null,
    lead.budgetUsd ? `${icon('5258204546391351475', '💰')} <b>Бюджет:</b> ~$${Number(lead.budgetUsd).toLocaleString('ru-RU')}` : null
  ];

  if (lead.calculation && lead.calculation.input && lead.calculation.totals) {
    const c = lead.calculation;
    const sym = c.display?.symbol || '$';
    const totalShown = c.display?.total || c.totals.totalUsd;
    lines.push(
      ``,
      `<blockquote><b>Расчёт из калькулятора</b>\n` +
        `${escapeHtml(c.input.regionName)} · ${escapeHtml(c.input.engineLabel)} · ${escapeHtml(c.input.ageLabel)}\n` +
        `Лот: ${Number(c.input.rawPrice).toLocaleString('ru-RU')} ${escapeHtml(c.input.currency)} · Указ №140: ${c.input.useDecree140 ? 'да' : 'нет'}\n` +
        `<b>Итого под ключ: ${sym}${Number(totalShown).toLocaleString('ru-RU')}</b> (~${Number(c.totals.totalByn).toLocaleString('ru-RU')} BYN)</blockquote>`
    );
  }

  if (lead.comment) {
    lines.push(``, `<b>Комментарий:</b> ${escapeHtml(lead.comment)}`);
  }

  return lines.filter(Boolean).join('\n');
}

async function notifyManagerTelegram(lead) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_MANAGER_CHAT_ID;
  if (!token || !chatId) {
    return { sent: false, reason: 'not_configured' };
  }

  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;

  try {
    let resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: formatLeadForTelegram(lead, true),
        parse_mode: 'HTML'
      })
    });
    let data = await resp.json();

    // Фолбэк без tg-emoji, если у бота нет прав на кастомные эмодзи
    if (!data.ok) {
      resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: formatLeadForTelegram(lead, false),
          parse_mode: 'HTML'
        })
      });
      data = await resp.json();
    }

    return { sent: Boolean(data.ok), data };
  } catch (err) {
    console.error('[Telegram notify error]', err.message);
    return { sent: false, reason: err.message };
  }
}

module.exports = {
  getLeads,
  createLead,
  updateLeadStatus,
  notifyManagerTelegram,
  formatLeadForTelegram
};
