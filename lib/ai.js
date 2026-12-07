/**
 * ИИ-консультант на базе Gemini API с естественным человеческим fallback-режимом
 * и учётом канала (web vs telegram), чтобы ответы всегда были к месту.
 */

const DEFAULT_CANDIDATE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash'
];

let cachedWorkingModel = null;
let discoveredModelsCache = { models: [], fetchedAt: 0 };
const aiDiagnostics = {
  activeModel: null,
  lastStatus: null,
  lastError: null,
  discoveredModels: []
};

function getCleanApiKey() {
  return String(process.env.GEMINI_API_KEY || '')
    .trim()
    .replace(/^["']|["']$/g, '');
}

function sanitizeErrorText(text, apiKey) {
  let clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (apiKey) {
    clean = clean.split(apiKey).join('[REDACTED]');
  }
  return clean.slice(0, 260);
}

function getAiStatus() {
  return {
    configured: Boolean(getCleanApiKey()),
    activeModel: aiDiagnostics.activeModel,
    lastStatus: aiDiagnostics.lastStatus,
    lastError: aiDiagnostics.lastError,
    discoveredModels: aiDiagnostics.discoveredModels
  };
}

async function discoverAvailableModels(apiKey) {
  const now = Date.now();
  if (discoveredModelsCache.models.length > 0 && now - discoveredModelsCache.fetchedAt < 60 * 60 * 1000) {
    return discoveredModelsCache.models;
  }

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!resp.ok) {
      const errText = await resp.text();
      aiDiagnostics.lastStatus = resp.status;
      aiDiagnostics.lastError = `ListModels HTTP ${resp.status}: ${sanitizeErrorText(errText, apiKey)}`;
      return [];
    }
    const data = await resp.json();
    const raw = Array.isArray(data?.models) ? data.models : [];
    const usable = raw
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((name) => name && !/(embedding|imagen|veo|tts|audio|robotics|computer-use|aqa|bison|gecko|learnlm|gemma)/i.test(name));

    // Сортируем: стабильные flash / lite модели выше, preview-модели в конце (они чаще отдают 503)
    const score = (name) => {
      let s = 0;
      if (/flash/i.test(name)) s += 60;
      if (/lite/i.test(name)) s += 25;
      if (/flash-latest/i.test(name)) s += 20;
      if (/gemini-4/i.test(name)) s += 25;
      if (/gemini-3/i.test(name)) s += 20;
      if (/gemini-2\.5/i.test(name)) s += 15;
      if (/preview|exp/i.test(name)) {
        s -= 35;
      } else {
        s += 30;
      }
      return s;
    };

    const sorted = [...new Set(usable)].sort((a, b) => score(b) - score(a));
    discoveredModelsCache = { models: sorted, fetchedAt: now };
    aiDiagnostics.discoveredModels = sorted.slice(0, 12);
    return sorted;
  } catch (err) {
    aiDiagnostics.lastError = `ListModels error: ${sanitizeErrorText(err.message, apiKey)}`;
    return [];
  }
}

function normalizeContents(history, message) {
  const safeHistory = Array.isArray(history) ? history.slice(-8) : [];
  const rawTurns = safeHistory
    .filter((item) => item && String(item.text || '').trim())
    .map((item) => ({
      role: item.role === 'assistant' || item.role === 'model' ? 'model' : 'user',
      text: String(item.text).trim().slice(0, 1000)
    }));

  const currentText = String(message || '').trim().slice(0, 1000);
  const lastTurn = rawTurns[rawTurns.length - 1];
  if (!lastTurn || lastTurn.role !== 'user' || lastTurn.text !== currentText) {
    rawTurns.push({ role: 'user', text: currentText });
  }

  // Gemini требует начинать историю с роли user
  while (rawTurns.length > 1 && rawTurns[0].role !== 'user') {
    rawTurns.shift();
  }

  // Склеиваем подряд идущие сообщения одной роли
  const merged = [];
  for (const turn of rawTurns) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts[0].text += `\n${turn.text}`;
    } else {
      merged.push({
        role: turn.role,
        parts: [{ text: turn.text }]
      });
    }
  }
  return merged;
}

function extractReplyText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  const visible = parts
    .filter((p) => typeof p?.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
  if (visible) return visible;
  return parts
    .filter((p) => typeof p?.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
}

function buildSystemPrompt(brand, calculationContext, channel = 'web') {
  const calcSnippet = calculationContext
    ? `\nПоследний расчёт клиента:
- Регион: ${calculationContext.input?.regionName}
- Двигатель и возраст: ${calculationContext.input?.engineLabel}, ${calculationContext.input?.ageLabel}
- Цена лота: ${calculationContext.input?.rawPrice} ${calculationContext.input?.currency}
- Льгота по Указу №140: ${calculationContext.input?.useDecree140 ? 'Включена (-50% пошлины)' : 'Без льготы'}
- Итого под ключ в Минске: ~${calculationContext.display?.symbol || '$'}${calculationContext.display?.total || calculationContext.totals?.totalUsd} (~${calculationContext.totals?.totalByn} BYN), доставка ${calculationContext.totals?.deliveryTime}.`
    : '';

  const channelHint =
    channel === 'telegram'
      ? 'Ты общаешься с клиентом в Telegram-боте. Если упоминаешь калькулятор, говори «откройте калькулятор по кнопке ниже» (не пиши «выше на странице»).'
      : 'Ты общаешься с клиентом на сайте рядом с калькулятором.';

  return `Ты — опытный специалист по пригону авто из компании "${brand.name}" в Минске.
Направления: ${brand.tagline}.
Телефон: ${brand.phone}. Офис: ${brand.address}. Сайт: ${brand.website}.
Комиссия под ключ: $${brand.commissionUsd}.
${channelHint}

Факты по таможне Беларуси (придерживайся строго):
- Авто 3–5 лет с ДВС или гибридом — самый выгодный сегмент по ЕТТ ЕАЭС (1.5л — 1.7 €/см³, 2.0л — 2.7 €/см³).
- По Указу №140 многодетным семьям и инвалидам I/II группы возвращают 50% только от таможенной пошлины. Утильсбор (624,92 BYN до 3 лет; 1 282,02 BYN старше 3 лет) и таможенный сбор 120 BYN оплачиваются полностью.
- Чистые электромобили (BEV): пошлина 15%, но до конца 2028 года в РБ действует 0% НДС на электрокары до 5 лет. Гибриды считаются по объёму ДВС.
- Средние сроки до Минска: Европа 2–4 недели, Китай 5–8 недель, США 2.5–3.5 месяца.
${calcSnippet}

Как писать (живой человеческий стиль):
- Отвечай спокойно, коротко и по делу (3–5 предложений), как реальный менеджер из Минска в переписке.
- Никакого канцелярита, никаких «Отличный вопрос!», «Рад помочь!», длинных списков с тремя пунктами и восклицательных знаков в каждом предложении.
- Приводи реальные модели и понятные цифры. В конце спокойно предложи оставить контакт, чтобы скинуть 3 живых варианта под бюджет.`;
}

function smartFallbackReply(message, brand, calc, channel = 'web') {
  const q = String(message || '').toLowerCase();
  const calcHint =
    channel === 'telegram'
      ? 'Откройте калькулятор по кнопке ниже и включите переключатель «Указ №140» — сразу покажет экономию в евро, долларах и BYN.'
      : 'Включите переключатель «Указ №140» в калькуляторе — сразу увидите точную экономию по пошлине.';

  if (q.includes('140') || q.includes('льгот') || q.includes('многодет') || q.includes('инвалид') || q.includes('услов')) {
    return (
      `По Указу №140 многодетным семьям и инвалидам I и II группы возвращают 50% от таможенной пошлины.\n\n` +
      `Скидка работает только на саму пошлину. Утильсбор (624,92 BYN до 3 лет или 1 282,02 BYN старше 3 лет) и сбор за оформление 120 BYN платятся целиком.\n\n` +
      `${calcHint} Если нужно, менеджер ${brand.name} распишет порядок оформления и подберёт 3 живых варианта под ваш бюджет.`
    );
  }

  if (q.includes('электр') || q.includes('кита') || q.includes('zeekr') || q.includes('byd') || q.includes('geely') || q.includes('лисян') || q.includes('li ')) {
    return (
      `Из Китая сейчас чаще всего берут чистые электромобили до 5 лет — BYD Song Plus, Yuan Plus, Zeekr 001 или VW ID.4. По ним в Беларуси действует 0% НДС до конца 2028 года, платится только 15% пошлины и льготный утильсбор.\n\n` +
      `Доставка до Минска обычно занимает ${brand.deliveryTime?.china || '5–8 недель'}, комиссия ${brand.name} фиксирована ($${brand.commissionUsd}). Напишите желаемую модель и бюджет — скинем 3 проверенных варианта с расчётом под ключ.`
    );
  }

  if (q.includes('срок') || q.includes('сколько едет') || q.includes('сколько плыв') || q.includes('долго')) {
    return (
      `По срокам доставки до Минска сейчас так:\n` +
      `Европа — ${brand.deliveryTime?.europe || '2–4 недели'}.\n` +
      `Китай — ${brand.deliveryTime?.china || '5–8 недель'}.\n` +
      `США — ${brand.deliveryTime?.usa || '2.5–3.5 месяца'}.\n\n` +
      `На каждом этапе скидываем фото и видео с погрузки. Если машина нужна к конкретной дате, оставьте контакт — посмотрим свежие лоты уже сегодня.`
    );
  }

  if (q.includes('сша') || q.includes('copart') || q.includes('iaai') || q.includes('биты') || q.includes('аукцион')) {
    return (
      `С американских аукционов (Copart, IAAI) лучше всего заходят проходные машины 3–5 лет с мотором 1.5–2.0 л — Chevrolet Equinox, Ford Escape, Mazda CX-5, BMW X3. Даже с ремонтом обычно выходит на 20–30% дешевле минского рынка.\n\n` +
      `Перед ставкой обязательно пробиваем Carfax и прикидываем смету по запчастям, чтобы не было сюрпризов. Оставьте номер — подберём 3 лота с минимальными повреждениями с ближайших торгов.`
    );
  }

  if (q.match(/\d{2}\s?000|\d{2}к|\d{2}k|бюджет|посоветуй|что взять|до\s+\d/)) {
    return (
      `В бюджете $15 000–$22 000 под ключ в Минске сейчас хорошо заходят такие варианты:\n` +
      `Из Европы (3–5 лет, 1.5 л): VW Tiguan, Passat, Peugeot 3008, Skoda Octavia.\n` +
      `Из США (3–5 лет): Chevrolet Equinox 1.5T, Ford Escape, Mazda CX-5.\n` +
      `Из Китая: BYD Yuan Plus или Song Plus EV.\n\n` +
      `Если напишете, что важнее — кузов, привод или год, менеджер ${brand.name} пришлёт 3 реальных варианта с точной сметой.`
    );
  }

  const carMention = q.match(
    /(bmw|бмв|mercedes|мерседес|audi|ауди|porsche|порше|lexus|лексус|toyota|тойота|volkswagen|фольксваген|vw|tiguan|passat|skoda|шкода|volvo|вольво|ford|форд|mazda|мазда|honda|хонда|chevrolet|шевроле|tesla|тесла|kia|киа|hyundai|хендай|peugeot|пежо|renault|рено|x[1-7]|gle|glc|q[3578]|cayenne|camry|rav4)/i
  );
  if (carMention) {
    return (
      `Точную цену под ключ в Минске по этой модели считаем от года выпуска, объёма мотора и комплектации — разброс по таможне и ставкам на аукционах может быть в несколько тысяч долларов.\n\n` +
      `Выставьте примерную цену лота и объём двигателя в калькуляторе, чтобы увидеть смету по ЕТТ ЕАЭС и курсу НБРБ, либо оставьте контакт — менеджер ${brand.name} скинет 3 живых варианта с точным расчётом.`
    );
  }

  if (calc && calc.totals) {
    const sym = calc.display?.symbol || '$';
    const totalShown = calc.display?.total || calc.totals.totalUsd;
    return (
      `По вашему расчёту (${calc.input.regionName}, ${calc.input.engineLabel}, ${calc.input.ageLabel}) под ключ в Минске выходит около ${sym}${Number(totalShown).toLocaleString('ru-RU')} (${Number(calc.totals.totalByn).toLocaleString('ru-RU')} BYN), по срокам ${calc.totals.deliveryTime}.\n\n` +
      `Сюда уже заложены таможня, утильсбор, доставка, СВХ и комиссия ${brand.name} ($${brand.commissionUsd}). Можем подобрать 3 живых автомобиля под этот бюджет и проверить их историю — просто оставьте контакт.`
    );
  }

  return (
    `Напишите, какую машину и в каком бюджете ищете — прикину цену под ключ в Минске с учётом таможни и доставки.\n\n` +
    `Можно спросить про конкретную модель, сроки или Указ №140, либо сразу открыть калькулятор.`
  );
}

async function callGeminiModel({ apiKey, model, systemInstruction, contents }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.65,
          maxOutputTokens: 1200
        }
      })
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!resp.ok) {
    const errText = await resp.text();
    return {
      ok: false,
      status: resp.status,
      error: sanitizeErrorText(errText, apiKey)
    };
  }

  const data = await resp.json();
  const replyText = extractReplyText(data);
  if (!replyText) {
    return {
      ok: false,
      status: 200,
      error: `Empty candidate text (finishReason=${data?.candidates?.[0]?.finishReason || 'unknown'})`
    };
  }

  return { ok: true, reply: replyText, model };
}

async function askAiConsultant({ message, history = [], brand, calculationContext, channel = 'web' }) {
  const apiKey = getCleanApiKey();

  if (!apiKey) {
    return {
      reply: smartFallbackReply(message, brand, calculationContext, channel),
      mode: 'demo_fallback'
    };
  }

  const systemInstruction = buildSystemPrompt(brand, calculationContext, channel);
  const contents = normalizeContents(history, message);

  const tried = new Set();
  const initialQueue = [
    process.env.GEMINI_MODEL ? process.env.GEMINI_MODEL.trim() : null,
    cachedWorkingModel,
    ...DEFAULT_CANDIDATE_MODELS
  ].filter(Boolean);

  const tryQueue = async (models) => {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);

      try {
        const res = await callGeminiModel({ apiKey, model, systemInstruction, contents });
        if (res.ok) {
          cachedWorkingModel = model;
          aiDiagnostics.activeModel = model;
          aiDiagnostics.lastStatus = 200;
          aiDiagnostics.lastError = null;
          return {
            reply: res.reply,
            mode: 'gemini_live',
            model
          };
        }

        aiDiagnostics.lastStatus = res.status;
        aiDiagnostics.lastError = `[${model}] HTTP ${res.status}: ${res.error}`;
        console.error('[Gemini API error]', model, res.status, res.error);

        // Если ключ невалидный или регион заблокирован — перебор моделей не поможет
        if (res.status === 401 || res.status === 403 || /API_KEY_INVALID|API key not valid|location is not supported/i.test(res.error)) {
          return { fatal: true };
        }
      } catch (err) {
        aiDiagnostics.lastStatus = 0;
        aiDiagnostics.lastError = `[${model}] Network: ${sanitizeErrorText(err.message, apiKey)}`;
        console.error('[Gemini fetch error]', model, err.message);
      }
    }
    return null;
  };

  // 1. Пробуем приоритетные / кэшированные модели
  const firstPass = await tryQueue(initialQueue);
  if (firstPass && firstPass.reply) return firstPass;

  // 2. Если не фатальная ошибка ключа/региона — подтягиваем реальный список моделей из API и пробуем до 10 стабильных
  if (!firstPass?.fatal) {
    const discovered = await discoverAvailableModels(apiKey);
    const secondPass = await tryQueue(discovered.slice(0, 10));
    if (secondPass && secondPass.reply) return secondPass;
  }

  return {
    reply: smartFallbackReply(message, brand, calculationContext, channel),
    mode: 'fallback_on_error',
    aiError: aiDiagnostics.lastError
  };
}

module.exports = { askAiConsultant, getAiStatus };
