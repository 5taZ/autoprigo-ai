const { askAiConsultant } = require('./ai');
const { createLead, notifyManagerTelegram } = require('./leads');

/**
 * Встроенный Telegram-бот (нативный long polling через fetch, без лишних зависимостей).
 * Запускается автоматически, если в .env указан TELEGRAM_BOT_TOKEN.
 */
function startTelegramBot({ getBrandConfig }) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.log('[Telegram Bot] TELEGRAM_BOT_TOKEN не задан — бот в режиме ожидания (веб-приложение и /admin полностью активны).');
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

  function getMainKeyboard(brandId) {
    const rows = [];
    if (isHttps) {
      rows.push([
        {
          text: '🚘 Открыть калькулятор пригона (Mini App)',
          web_app: { url: `${publicUrl}/?brand=${encodeURIComponent(brandId)}` }
        }
      ]);
    }
    rows.push([
      { text: '🔥 Подобрать авто (оставить заявку)' },
      { text: '📋 Условия и 140-й указ' }
    ]);
    return {
      keyboard: rows,
      resize_keyboard: true
    };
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

    // Deep-link поддержка: /start imex или /start wagen — мгновенное переключение бренда!
    if (text.startsWith('/start')) {
      const parts = text.split(/\s+/);
      if (parts[1]) {
        const requestedBrand = getBrandConfig(parts[1]);
        if (requestedBrand) session.brandId = requestedBrand.id;
      }
      session.awaitingLead = false;
      userSessions.set(chatId, session);

      const brand = getBrandConfig(session.brandId);
      const welcome =
        `👋 Привет! Я ИИ-менеджер **${brand.name}** (Минск).\n\n` +
        `Что я умею за 15 секунд:\n` +
        `• Точно посчитать авто под ключ из США, Европы или Китая (включая льготу по 140-му указу)\n` +
        `• Ответить на любой вопрос по подбору, срокам и бюджету\n` +
        `• Передать запрос менеджеру, чтобы вам скинули 3 живых лота сегодня\n\n` +
        (isHttps
          ? `👇 Жмите кнопку ниже, чтобы открыть калькулятор, или просто напишите свой вопрос прямо сюда!`
          : `💬 Напишите прямо сюда, какую машину и в каком бюджете ищете — я сразу сделаю расчёт!`);

      await tg('sendMessage', {
        chat_id: chatId,
        text: welcome.replace(/\*\*/g, ''),
        reply_markup: getMainKeyboard(brand.id)
      });
      return;
    }

    const brand = getBrandConfig(session.brandId);

    // Если клиент поделился контактом через кнопку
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

      await tg('sendMessage', {
        chat_id: chatId,
        text: `✅ Заявка ${lead.id} принята!\nМенеджер ${brand.name} уже получил ваши данные и свяжется с вами в ближайшее время.`,
        reply_markup: getMainKeyboard(brand.id)
      });
      return;
    }

    if (text === '🔥 Подобрать авто (оставить заявку)') {
      session.awaitingLead = true;
      userSessions.set(chatId, session);
      await tg('sendMessage', {
        chat_id: chatId,
        text: `Отлично! Нажмите кнопку ниже, чтобы отправить номер телефона, или напишите в одном сообщении: желаемую марку, бюджет и номер телефона.`,
        reply_markup: {
          keyboard: [
            [{ text: '📞 Отправить мой номер телефона', request_contact: true }],
            [{ text: '⬅️ Назад в меню' }]
          ],
          resize_keyboard: true,
          one_time_keyboard: true
        }
      });
      return;
    }

    if (text === '⬅️ Назад в меню') {
      session.awaitingLead = false;
      userSessions.set(chatId, session);
      await tg('sendMessage', {
        chat_id: chatId,
        text: 'Вы в главном меню. Задайте любой вопрос или откройте калькулятор:',
        reply_markup: getMainKeyboard(brand.id)
      });
      return;
    }

    // Если пользователь в режиме заявки прислал текст с телефоном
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

      await tg('sendMessage', {
        chat_id: chatId,
        text: `✅ Спасибо! Заявка ${lead.id} передана менеджеру ${brand.name}. Скоро пришлём варианты под ваш бюджет!`,
        reply_markup: getMainKeyboard(brand.id)
      });
      return;
    }

    if (!text) return;

    session.lastUserQuery = text;
    await tg('sendChatAction', { chat_id: chatId, action: 'typing' });

    const aiResult = await askAiConsultant({
      message: text,
      history: session.history,
      brand
    });

    session.history.push({ role: 'user', text });
    session.history.push({ role: 'assistant', text: aiResult.reply });
    if (session.history.length > 10) session.history = session.history.slice(-10);
    userSessions.set(chatId, session);

    await tg('sendMessage', {
      chat_id: chatId,
      text: aiResult.reply.replace(/\*\*/g, ''),
      reply_markup: getMainKeyboard(brand.id)
    });
  }

  async function poll() {
    while (true) {
      try {
        const resp = await fetch(
          `${baseApi}/getUpdates?timeout=25&offset=${offset}`
        );
        const data = await resp.json();
        if (data.ok && Array.isArray(data.result)) {
          for (const upd of data.result) {
            offset = upd.update_id + 1;
            if (upd.message) {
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

  console.log('[Telegram Bot] Запущен (long polling active)');
  poll();
}

module.exports = { startTelegramBot };
