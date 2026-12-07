const { askAiConsultant } = require('./ai');
const { getLeads, createLead, notifyManagerTelegram } = require('./leads');

/**
 * Верифицированные минималистичные анимированные custom_emoji_id Telegram
 * (паки tgmacicons, vector_icons_by_fStikBot и официальный RestrictedEmoji).
 * Можно переопределить через переменные окружения TG_EMOJI_CAR и др.
 */
const EMOJI_IDS = {
  car: process.env.TG_EMOJI_CAR || '5445085952194124000',       // 🚗 RestrictedEmoji (animated)
  calc: process.env.TG_EMOJI_CALC || '5472404950673791399',     // 🧮 RestrictedEmoji (animated)
  search: process.env.TG_EMOJI_SEARCH || '5258274739041883702', // 🔍 vector_icons_by_fStikBot
  doc: process.env.TG_EMOJI_DOC || '5258477770735885832',       // 📄 tgmacicons (minimalist)
  bolt: process.env.TG_EMOJI_BOLT || '5258152182150077732',     // ⚡️ tgmacicons (minimalist)
  chat: process.env.TG_EMOJI_CHAT || '5258215846450305872',     // 💬 tgmacicons (minimalist)
  phone: process.env.TG_EMOJI_PHONE || '5258020476977946656',   // 📞 tgmacicons (minimalist)
  check: process.env.TG_EMOJI_CHECK || '5260726538302660868',   // ✅ tgmacicons (minimalist)
  back: process.env.TG_EMOJI_BACK || '5258236805890710909'      // ⬅️ tgmacicons (minimalist)
};

function ce(key, fallback) {
  const id = EMOJI_IDS[key];
  return id ? `<tg-emoji emoji-id="${id}">${fallback}</tg-emoji>` : fallback;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function stripCustomEmojiTags(html) {
  return String(html || '').replace(/<tg-emoji[^>]*>(.*?)<\/tg-emoji>/g, '$1');
}

function stripMarkupKeys(replyMarkup, keysToRemove) {
  if (!replyMarkup || typeof replyMarkup !== 'object') return replyMarkup;
  const clone = JSON.parse(JSON.stringify(replyMarkup));
  const cleanRow = (row) =>
    row.map((btn) => {
      const next = { ...btn };
      for (const k of keysToRemove) delete next[k];
      return next;
    });
  if (Array.isArray(clone.inline_keyboard)) {
    clone.inline_keyboard = clone.inline_keyboard.map(cleanRow);
  }
  if (Array.isArray(clone.keyboard)) {
    clone.keyboard = clone.keyboard.map(cleanRow);
  }
  return clone;
}

/**
 * Встроенный Telegram-бот (Bot API 9.4+ с анимированными минималистичными эмодзи,
 * цветными кнопками style, inline-меню, callback_query и автофолбэком).
 */
function startTelegramBot({ getBrandConfig }) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.log('[Telegram Bot] TELEGRAM_BOT_TOKEN не задан — бот в режиме ожидания.');
    return;
  }

  const baseApi = `https://api.telegram.org/bot${token}`;
  const defaultBrandId = process.env.DEFAULT_BRAND || 'demo';
  const publicUrl = (process.env.PUBLIC_WEBAPP_URL || '').replace(/\/$/, '');
  const isHttps = publicUrl.startsWith('https://');

  const userSessions = new Map();
  let offset = 0;

  async function tg(method, body) {
    const resp = await fetch(`${baseApi}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return resp.json();
  }

  /**
   * Умная отправка: сначала пробуем полную версию Bot API 9.4
   * (анимированные custom emoji в тексте + icon_custom_emoji_id + style на кнопках).
   * Если Telegram отклоняет кастомные иконки (например, без Premium/Fragment),
   * мягко откатываемся без сбоя и без потери стиля.
   */
  async function sendSmartMessage(chatId, htmlText, replyMarkup) {
    const basePayload = {
      chat_id: chatId,
      text: htmlText,
      parse_mode: 'HTML',
      ...(replyMarkup ? { reply_markup: replyMarkup } : {})
    };

    let res = await tg('sendMessage', basePayload);
    if (res.ok) return res;

    // Попытка 2: убираем icon_custom_emoji_id на кнопках, но оставляем style и <tg-emoji>
    if (replyMarkup) {
      res = await tg('sendMessage', {
        ...basePayload,
        reply_markup: stripMarkupKeys(replyMarkup, ['icon_custom_emoji_id'])
      });
      if (res.ok) return res;
    }

    // Попытка 3: убираем <tg-emoji> и style (универсальный безопасный фолбэк)
    return tg('sendMessage', {
      chat_id: chatId,
      text: stripCustomEmojiTags(htmlText),
      parse_mode: 'HTML',
      ...(replyMarkup
        ? { reply_markup: stripMarkupKeys(replyMarkup, ['icon_custom_emoji_id', 'style']) }
        : {})
    });
  }

  function getWelcomeInlineKeyboard(brandId) {
    const rows = [];
    if (isHttps) {
      rows.push([
        {
          text: 'Рассчитать авто под ключ',
          web_app: { url: `${publicUrl}/?brand=${encodeURIComponent(brandId)}` },
          style: 'primary',
          icon_custom_emoji_id: EMOJI_IDS.car
        }
      ]);
    }
    rows.push([
      {
        text: 'Подобрать авто',
        callback_data: 'action_lead',
        style: 'success',
        icon_custom_emoji_id: EMOJI_IDS.search
      },
      {
        text: 'Указ №140',
        callback_data: 'action_decree140',
        icon_custom_emoji_id: EMOJI_IDS.doc
      }
    ]);
    return { inline_keyboard: rows };
  }

  function getMainReplyKeyboard(brandId) {
    const rows = [];
    if (isHttps) {
      rows.push([
        {
          text: 'Калькулятор пригона',
          web_app: { url: `${publicUrl}/?brand=${encodeURIComponent(brandId)}` },
          style: 'primary',
          icon_custom_emoji_id: EMOJI_IDS.calc
        }
      ]);
    }
    rows.push([
      {
        text: 'Подобрать авто',
        icon_custom_emoji_id: EMOJI_IDS.search
      },
      {
        text: 'Указ №140 и условия',
        icon_custom_emoji_id: EMOJI_IDS.doc
      }
    ]);
    return {
      keyboard: rows,
      resize_keyboard: true
    };
  }

  function getPhoneReplyKeyboard() {
    return {
      keyboard: [
        [
          {
            text: 'Отправить мой номер',
            request_contact: true,
            style: 'success',
            icon_custom_emoji_id: EMOJI_IDS.phone
          }
        ],
        [
          {
            text: 'Назад в меню',
            icon_custom_emoji_id: EMOJI_IDS.back
          }
        ]
      ],
      resize_keyboard: true,
      one_time_keyboard: true
    };
  }

  function buildWelcomeHtml(brand) {
    const hint = isHttps
      ? 'Откройте калькулятор ниже или просто напишите сюда марку и бюджет — отвечу сразу.'
      : 'Напишите прямо сюда марку и примерный бюджет — сразу прикину смету под ключ.';

    return [
      `${ce('car', '🚗')} <b>${escapeHtml(brand.name)}</b> · Минск`,
      ``,
      `Посчитаю пригон авто из Европы, США, Китая или Кореи по сегодняшнему курсу НБРБ и актуальным ставкам таможни РБ.`,
      ``,
      `<blockquote>${ce('bolt', '⚡️')} Пошлина ЕТТ ЕАЭС и льгота по Указу №140\n${ce('doc', '📄')} Утильсбор, доставка и СВХ без скрытых доплат\n${ce('chat', '💬')} Подбор 3 живых вариантов под ваш бюджет</blockquote>`,
      ``,
      hint
    ].join('\n');
  }

  function buildDecreeHtml(brand) {
    return [
      `${ce('doc', '📄')} <b>Льготная растаможка по Указу №140</b>`,
      ``,
      `Многодетным семьям и инвалидам I и II группы возвращают <b>50% от таможенной пошлины</b>.`,
      ``,
      `Скидка действует только на пошлину. Утильсбор (624,92 BYN до 3 лет и 1 282,02 BYN старше 3 лет) и таможенный сбор 120 BYN идут по полной ставке.`,
      ``,
      `Откройте калькулятор по кнопке ниже и включите переключатель «Указ №140» — сумма экономии посчитается сразу. Если нужна помощь с оформлением, менеджер <b>${escapeHtml(brand.name)}</b> распишет всё по шагам.`
    ].join('\n');
  }

  async function askForLeadContact(chatId, session) {
    session.awaitingLead = true;
    userSessions.set(chatId, session);
    const text =
      `${ce('phone', '📞')} Оставьте номер кнопкой ниже — или напишите в одном сообщении марку, бюджет и телефон.\n\n` +
      `Менеджер свяжется с вами и пришлёт 3 проверенных варианта под ключ.`;
    await sendSmartMessage(chatId, text, getPhoneReplyKeyboard());
  }

  async function handleCallbackQuery(cbq) {
    const chatId = cbq.message?.chat?.id;
    const data = cbq.data || '';
    await tg('answerCallbackQuery', { callback_query_id: cbq.id });
    if (!chatId) return;

    const session = userSessions.get(chatId) || {
      brandId: defaultBrandId,
      history: [],
      awaitingLead: false
    };
    const brand = getBrandConfig(session.brandId);

    if (data === 'action_lead') {
      await askForLeadContact(chatId, session);
      return;
    }

    if (data === 'action_decree140') {
      await sendSmartMessage(chatId, buildDecreeHtml(brand), getWelcomeInlineKeyboard(brand.id));
    }
  }

  async function handleMessage(msg) {
    const chatId = msg.chat.id;
    const text = (msg.text || '').trim();
    const userName = [msg.from?.first_name, msg.from?.last_name]
      .filter(Boolean)
      .join(' ');
    const tgUsername = msg.from?.username ? `@${msg.from.username}` : '';

    let session = userSessions.get(chatId) || {
      brandId: defaultBrandId,
      history: [],
      awaitingLead: false
    };

    // Админ-панель прямо внутри Telegram (доступна только владельцу / менеджеру из TELEGRAM_MANAGER_CHAT_ID)
    if (text === '/admin' || text.startsWith('/admin@')) {
      const allowedIds = String(process.env.TELEGRAM_ADMIN_IDS || process.env.TELEGRAM_MANAGER_CHAT_ID || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const senderId = String(msg.from?.id || '');
      const isAllowed = allowedIds.length === 0 || allowedIds.includes(senderId) || allowedIds.includes(String(chatId));

      if (!isAllowed) {
        const brand = getBrandConfig(session.brandId);
        await sendSmartMessage(chatId, buildWelcomeHtml(brand), getWelcomeInlineKeyboard(brand.id));
        return;
      }

      const leads = getLeads('all');
      const total = leads.length;
      const fresh = leads.filter((l) => l.status === 'new').length;
      const inWork = leads.filter((l) => l.status === 'in_work').length;
      const won = leads.filter((l) => l.status === 'won').length;

      const latestLines = leads.slice(0, 3).map((l) => {
        const budget = l.budgetUsd ? ` · ~$${Number(l.budgetUsd).toLocaleString('ru-RU')}` : '';
        return `• <code>${escapeHtml(l.id)}</code> ${escapeHtml(l.name || 'Без имени')} (${escapeHtml(l.phone || '—')})${budget}`;
      });

      const adminHtml = [
        `${ce('calc', '📊')} <b>Панель менеджера</b>`,
        ``,
        `<blockquote>Всего заявок: <b>${total}</b>\nНовые: <b>${fresh}</b> · В работе: <b>${inWork}</b> · Договор: <b>${won}</b></blockquote>`,
        latestLines.length ? `\n<b>Последние заявки:</b>\n${latestLines.join('\n')}` : `\nЗаявок пока нет.`
      ].join('\n');

      const adminButtons = [];
      if (isHttps) {
        adminButtons.push([
          {
            text: 'Открыть CRM заявок',
            web_app: { url: `${publicUrl}/admin` },
            style: 'primary',
            icon_custom_emoji_id: EMOJI_IDS.doc
          }
        ]);
        adminButtons.push([
          {
            text: 'Режим презентации (бренды)',
            web_app: { url: `${publicUrl}/?sales=1` },
            icon_custom_emoji_id: EMOJI_IDS.car
          }
        ]);
      }

      await sendSmartMessage(
        chatId,
        adminHtml,
        adminButtons.length ? { inline_keyboard: adminButtons } : undefined
      );
      return;
    }

    // Deep-link: /start imex, /start wagen и т.д.
    if (text.startsWith('/start')) {
      const parts = text.split(/\s+/);
      if (parts[1]) {
        const requestedBrand = getBrandConfig(parts[1]);
        if (requestedBrand) session.brandId = requestedBrand.id;
      }
      session.awaitingLead = false;
      userSessions.set(chatId, session);

      const brand = getBrandConfig(session.brandId);
      // Одно чистое приветствие с inline-кнопками, без лишнего второго сообщения
      await sendSmartMessage(chatId, buildWelcomeHtml(brand), getWelcomeInlineKeyboard(brand.id));
      return;
    }

    const brand = getBrandConfig(session.brandId);

    // Если клиент поделился номером через кнопку
    if (msg.contact) {
      const lead = createLead({
        brandId: brand.id,
        brandName: brand.name,
        source: 'telegram_bot',
        name: userName || msg.contact.first_name || 'Клиент из Telegram',
        phone: msg.contact.phone_number,
        telegramUsername: tgUsername,
        comment: session.lastUserQuery || 'Запрос подбора авто из Telegram-бота'
      });
      await notifyManagerTelegram(lead);
      session.awaitingLead = false;
      userSessions.set(chatId, session);

      await sendSmartMessage(
        chatId,
        `${ce('check', '✅')} Заявка <code>${lead.id}</code> у менеджера <b>${escapeHtml(brand.name)}</b>.\n\nСвяжемся с вами в ближайшее время и скинем варианты под бюджет.`,
        { remove_keyboard: true }
      );
      return;
    }

    // Обработка кнопок меню (совместимо со старыми и новыми названиями)
    if (text.includes('Подобрать авто')) {
      await askForLeadContact(chatId, session);
      return;
    }

    if (text.includes('Указ №140') || text.includes('140-й указ')) {
      await sendSmartMessage(chatId, buildDecreeHtml(brand), getWelcomeInlineKeyboard(brand.id));
      return;
    }

    if (text.includes('Назад в меню')) {
      session.awaitingLead = false;
      userSessions.set(chatId, session);
      await sendSmartMessage(chatId, buildWelcomeHtml(brand), getWelcomeInlineKeyboard(brand.id));
      return;
    }

    // Если пользователь в режиме заявки прислал текст с номером телефона
    if (session.awaitingLead && /\+?\d[\d\s\-()]{7,}/.test(text)) {
      const lead = createLead({
        brandId: brand.id,
        brandName: brand.name,
        source: 'telegram_bot',
        name: userName || 'Клиент из Telegram',
        phone: text.match(/\+?\d[\d\s\-()]{7,}/)[0].trim(),
        telegramUsername: tgUsername,
        desiredCar: text,
        comment: text
      });
      await notifyManagerTelegram(lead);
      session.awaitingLead = false;
      userSessions.set(chatId, session);

      await sendSmartMessage(
        chatId,
        `${ce('check', '✅')} Заявка <code>${lead.id}</code> передана в <b>${escapeHtml(brand.name)}</b>.\n\nМенеджер посмотрит лоты и свяжется с вами.`,
        { remove_keyboard: true }
      );
      return;
    }

    if (!text) return;

    session.lastUserQuery = text;
    await tg('sendChatAction', { chat_id: chatId, action: 'typing' });

    const aiResult = await askAiConsultant({
      message: text,
      history: session.history,
      brand,
      channel: 'telegram'
    });

    session.history.push({ role: 'user', text });
    session.history.push({ role: 'assistant', text: aiResult.reply });
    if (session.history.length > 10) session.history = session.history.slice(-10);
    userSessions.set(chatId, session);

    const formattedReply = escapeHtml(aiResult.reply).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    await sendSmartMessage(chatId, formattedReply, getWelcomeInlineKeyboard(brand.id));
  }

  // Настраиваем нативную кнопку меню Telegram слева от поля ввода (открывает Mini App в 1 тап)
  if (isHttps) {
    tg('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: 'Калькулятор',
        web_app: { url: `${publicUrl}/?brand=${encodeURIComponent(defaultBrandId)}` }
      }
    }).catch(() => {});
  }

  async function poll() {
    while (true) {
      try {
        const resp = await fetch(
          `${baseApi}/getUpdates?timeout=25&offset=${offset}&allowed_updates=${encodeURIComponent(JSON.stringify(['message', 'callback_query']))}`
        );
        const data = await resp.json();
        if (data.ok && Array.isArray(data.result)) {
          for (const upd of data.result) {
            offset = upd.update_id + 1;
            if (upd.callback_query) {
              handleCallbackQuery(upd.callback_query).catch((e) =>
                console.error('[TG callback error]', e.message)
              );
            } else if (upd.message) {
              handleMessage(upd.message).catch((e) =>
                console.error('[TG handler error]', e.message)
              );
            }
          }
        }
      } catch (err) {
        console.error('[TG poll error]', err.message);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  console.log('[Telegram Bot] Запущен (Bot API 9.4 animated emojis + inline callbacks + polling)');
  poll();
}

module.exports = { startTelegramBot };
